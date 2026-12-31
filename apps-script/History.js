/**
 * Historical sales backend (separate private Google Sheet).
 * The spreadsheet ID is read ONLY from Script Property HISTORY_SHEET_ID.
 *
 * Tabs managed in the History spreadsheet:
 *   - Sheet1  (staging input — never cleared or modified by import)
 *   - History (aggregated Brick x Brand rows, sorted by BrickKey, BrandKey; latest 12 months)
 *   - Index   (BrickKey, BrickName, StartRow, RowCount, Months; sorted by BrickKey)
 *
 * Every brick seen in raw staging is recorded in Index even if all its sales are zero
 * (StartRow = 0, RowCount = 0), so matched zero-sales bricks are never misreported as
 * missing / unmatched.
 */

var HISTORY_WRITE_CHUNK_ROWS_ = 10000;
var HISTORY_CACHE_MAX_BYTES_ = 95000;
var HISTORY_META_CACHE_MAX_BYTES_ = 90000;

function getHistoryVersion_() {
  var props = PropertiesService.getScriptProperties();
  var v = props.getProperty(SFU.HISTORY_PROP_VERSION);
  if (!v) {
    v = '1';
    props.setProperty(SFU.HISTORY_PROP_VERSION, v);
  }
  return v;
}

function bumpHistoryVersion_() {
  var props = PropertiesService.getScriptProperties();
  var cur = Number(props.getProperty(SFU.HISTORY_PROP_VERSION) || '0');
  var now = Date.now();
  var next = String(Math.max(cur + 1, now));
  props.setProperty(SFU.HISTORY_PROP_VERSION, next);
  return next;
}

function openHistorySpreadsheet_() {
  var props = PropertiesService.getScriptProperties();
  var id = props.getProperty(SFU.HISTORY_PROP_SHEET_ID);
  if (!id || !String(id).trim()) {
    throw apiError(
      'SERVER_ERROR',
      'History spreadsheet ID is not configured. Set Script Property HISTORY_SHEET_ID.',
    );
  }
  return SpreadsheetApp.openById(String(id).trim());
}

function sha256Hex_(text) {
  var digest = Utilities.computeDigest(
    Utilities.DigestAlgorithm.SHA_256,
    String(text),
    Utilities.Charset.UTF_8,
  );
  var hex = '';
  for (var i = 0; i < digest.length; i++) {
    var b = digest[i];
    if (b < 0) b += 256;
    var s = b.toString(16);
    hex += s.length === 1 ? '0' + s : s;
  }
  return hex;
}

function parseHistoryMonth_(raw, timeZone) {
  var s = cellToString(raw, 'month', timeZone);
  if (!/^\d{6}$/.test(s)) return '';
  var mo = Number(s.slice(4, 6));
  if (mo < 1 || mo > 12) return '';
  return s;
}

function getOrCreateHistoryTab_(histSs, tabName) {
  var sheet = histSs.getSheetByName(tabName);
  if (!sheet) {
    sheet = histSs.insertSheet(tabName);
  }
  return sheet;
}

function writeRowsChunked_(sheet, rows) {
  sheet.clearContents();
  if (!rows || rows.length === 0) return;
  var numCols = rows[0].length;
  var total = rows.length;
  for (var start = 0; start < total; start += HISTORY_WRITE_CHUNK_ROWS_) {
    var end = Math.min(start + HISTORY_WRITE_CHUNK_ROWS_, total);
    var chunk = rows.slice(start, end);
    sheet.getRange(start + 1, 1, chunk.length, numCols).setValues(chunk);
  }
  if (typeof sheet.setFrozenRows === 'function') {
    sheet.setFrozenRows(1);
  }
}

function parseHistoryHeaderMonths_(headerRow, timeZone) {
  var monthMap = Object.create(null);
  var months = [];
  for (var c = 0; c < headerRow.length; c++) {
    var h = cellToString(headerRow[c], 'text', timeZone);
    var m = /^(\d{6})_(Val|Units)$/.exec(h);
    if (!m) continue;
    var month = m[1];
    var kind = m[2];
    if (!monthMap[month]) {
      monthMap[month] = { valCol: -1, unitsCol: -1 };
      months.push(month);
    }
    if (kind === 'Val') monthMap[month].valCol = c;
    else monthMap[month].unitsCol = c;
  }
  months.sort();
  return { months: months, monthMap: monthMap };
}

function readExistingHistoryMetadata_(histSs) {
  var histSheet = histSs.getSheetByName(SFU.HISTORY_DATA_SHEET);
  var indexSheet = histSs.getSheetByName(SFU.HISTORY_INDEX_SHEET);
  if (!histSheet || !indexSheet) return null;

  var hLastRow = histSheet.getLastRow();
  var hLastCol = histSheet.getLastColumn();
  var iLastRow = indexSheet.getLastRow();
  var iLastCol = indexSheet.getLastColumn();
  if (hLastRow < 1 || hLastCol < 4 || iLastRow < 1 || iLastCol < 4) return null;

  var timeZone = histSs.getSpreadsheetTimeZone();
  var hHeaders = histSheet.getRange(1, 1, 1, hLastCol).getValues()[0];
  var parsed = parseHistoryHeaderMonths_(hHeaders, timeZone);

  var valCols = [];
  var unitsCols = [];
  for (var mi = 0; mi < parsed.months.length; mi++) {
    var info = parsed.monthMap[parsed.months[mi]];
    valCols.push(info.valCol);
    unitsCols.push(info.unitsCol);
  }

  var iHeaders = indexSheet.getRange(1, 1, 1, iLastCol).getValues()[0];
  var iHeaderIdx = buildHeaderIndex(iHeaders, timeZone);
  var kIdx = iHeaderIdx['BrickKey'];
  var nIdx = iHeaderIdx['BrickName'];
  var sIdx = iHeaderIdx['StartRow'];
  var cIdx = iHeaderIdx['RowCount'];
  if (kIdx === undefined || nIdx === undefined || sIdx === undefined || cIdx === undefined) {
    return null;
  }

  var indexByBrickKey = {};
  if (iLastRow > 1) {
    var colIndexes = [kIdx, nIdx, sIdx, cIdx];
    var cols = readColumns(indexSheet, colIndexes, iLastRow);
    var numRows = iLastRow - 1;
    for (var r = 0; r < numRows; r++) {
      var bk = normalizeKey(cols[kIdx][r]);
      if (!bk) continue;
      indexByBrickKey[bk] = {
        brickName: cellToString(cols[nIdx][r], 'text', timeZone),
        startRow: Math.floor(cellToNumber(cols[sIdx][r], timeZone)),
        rowCount: Math.floor(cellToNumber(cols[cIdx][r], timeZone)),
      };
    }
  }

  var hHeaderIdx = buildHeaderIndex(hHeaders, timeZone);
  var brandKeyCol = hHeaderIdx['BrandKey'];
  var brandNameCol = hHeaderIdx['BrandName'];
  if (brandKeyCol === undefined || brandNameCol === undefined) {
    return null;
  }

  return {
    months: parsed.months,
    valCols: valCols,
    unitsCols: unitsCols,
    numCols: hLastCol,
    brandKeyCol: brandKeyCol,
    brandNameCol: brandNameCol,
    indexByBrickKey: indexByBrickKey,
  };
}

function historyMetaCacheKey_(version) {
  return 'sfu_bh_meta_v' + SFU.HISTORY_CACHE_SCHEMA_VERSION + '_' + version;
}

function historyBrickCacheKey_(version, brickKey, normBrands) {
  var sig = sha256Hex_(brickKey + '|' + normBrands.join('\t')).slice(0, 32);
  return 'sfu_bh_v' + SFU.HISTORY_CACHE_SCHEMA_VERSION + '_' + version + '_' + sig;
}

function getCachedHistoryMeta_(version, histSs) {
  var cacheKey = historyMetaCacheKey_(version);
  try {
    var cached = CacheService.getScriptCache().get(cacheKey);
    if (cached) {
      return JSON.parse(cached);
    }
  } catch (e) {
    // Ignore cache errors and fall through to sheet read
  }

  var meta = readExistingHistoryMetadata_(histSs);
  if (!meta) return null;

  try {
    var json = JSON.stringify(meta);
    if (json.length < HISTORY_META_CACHE_MAX_BYTES_) {
      CacheService.getScriptCache().put(cacheKey, json, SFU.HISTORY_CACHE_TTL_SECONDS);
    }
  } catch (e) {
    // Non-fatal
  }
  return meta;
}

/**
 * Imports one or more raw YYYYMM months from staging tab (Sheet1) into History + Index.
 * - Aggregates (BrickName, BrandName, Date) summing SalesValue & SalesQuantity (tender + non-tender)
 * - Re-importing a month cleanly replaces it (never adds)
 * - Keeps only the latest 12 months
 * - Drops (Brick, Brand) rows that are 0 across all kept months from History
 * - Preserves every seen brick in Index (StartRow = 0, RowCount = 0 if all-zero)
 * - Leaves Sheet1 untouched
 * - Bumps HISTORY_VERSION to invalidate all cached brick history lookups
 */
function importHistoryMonth_() {
  var t0 = Date.now();
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(SFU.LOCK_WAIT_MS)) {
    throw apiError('SERVER_ERROR', 'Could not acquire lock for history import. Please retry.');
  }

  try {
    var histSs = openHistorySpreadsheet_();
    var timeZone = histSs.getSpreadsheetTimeZone();
    var staging = histSs.getSheetByName(SFU.HISTORY_STAGING_SHEET);
    if (!staging) {
      throw apiError(
        'SERVER_ERROR',
        'History spreadsheet is missing staging sheet "' + SFU.HISTORY_STAGING_SHEET + '".',
      );
    }

    var sLastRow = staging.getLastRow();
    var sLastCol = staging.getLastColumn();
    if (sLastRow <= 1 || sLastCol < 1) {
      throw apiError('VALIDATION_ERROR', 'Staging sheet "' + SFU.HISTORY_STAGING_SHEET + '" has no data rows.');
    }

    var sHeaders = staging.getRange(1, 1, 1, sLastCol).getValues()[0];
    var sHeaderIdx = buildHeaderIndex(sHeaders, timeZone);
    var required = ['BrickName', 'BrandName', 'Date', 'SalesValue', 'SalesQuantity'];
    var sColIdx = [];
    for (var ri = 0; ri < required.length; ri++) {
      var colName = required[ri];
      if (sHeaderIdx[colName] === undefined) {
        throw apiError(
          'SERVER_ERROR',
          'Missing column "' + colName + '" in staging sheet "' + SFU.HISTORY_STAGING_SHEET + '".',
        );
      }
      sColIdx.push(sHeaderIdx[colName]);
    }

    var sCols = readColumns(staging, sColIdx, sLastRow);
    var sNumRows = sLastRow - 1;
    var cBrick = sCols[sHeaderIdx['BrickName']];
    var cBrand = sCols[sHeaderIdx['BrandName']];
    var cDate = sCols[sHeaderIdx['Date']];
    var cVal = sCols[sHeaderIdx['SalesValue']];
    var cUnits = sCols[sHeaderIdx['SalesQuantity']];

    var importedMonthSet = Object.create(null);
    var brickDisplayName = Object.create(null);
    var brickMonths = Object.create(null); // brickKey -> { YYYYMM: true }
    var agg = Object.create(null); // brickKey -> brandKey -> { name, months: { YYYYMM: [val, units] } }

    for (var r = 0; r < sNumRows; r++) {
      var month = parseHistoryMonth_(cDate[r], timeZone);
      if (!month) continue;
      var rawBrick = cellToString(cBrick[r], 'text', timeZone);
      var brickKey = normalizeKey(rawBrick);
      if (!brickKey) continue;

      importedMonthSet[month] = true;
      if (!brickDisplayName[brickKey]) brickDisplayName[brickKey] = rawBrick;
      if (!brickMonths[brickKey]) brickMonths[brickKey] = Object.create(null);
      brickMonths[brickKey][month] = true;

      var rawBrand = cellToString(cBrand[r], 'text', timeZone);
      var brandKey = normalizeKey(rawBrand);
      if (!brandKey) continue;

      var val = cellToNumber(cVal[r], timeZone);
      var units = cellToNumber(cUnits[r], timeZone);

      var bBucket = agg[brickKey];
      if (!bBucket) {
        bBucket = Object.create(null);
        agg[brickKey] = bBucket;
      }
      var brEntry = bBucket[brandKey];
      if (!brEntry) {
        brEntry = { name: rawBrand, months: Object.create(null) };
        bBucket[brandKey] = brEntry;
      }
      var pair = brEntry.months[month];
      if (!pair) {
        brEntry.months[month] = [val, units];
      } else {
        pair[0] += val;
        pair[1] += units;
      }
    }

    var importedMonths = Object.keys(importedMonthSet).sort();
    if (importedMonths.length === 0) {
      throw apiError(
        'VALIDATION_ERROR',
        'No valid YYYYMM dates and BrickName rows found in staging sheet "' + SFU.HISTORY_STAGING_SHEET + '".',
      );
    }

    // Read existing Index to preserve bricks from kept months that are not being replaced
    var existingIndexSheet = histSs.getSheetByName(SFU.HISTORY_INDEX_SHEET);
    if (existingIndexSheet && existingIndexSheet.getLastRow() > 1 && existingIndexSheet.getLastColumn() >= 2) {
      var eiLastRow = existingIndexSheet.getLastRow();
      var eiLastCol = existingIndexSheet.getLastColumn();
      var eiHeaders = existingIndexSheet.getRange(1, 1, 1, eiLastCol).getValues()[0];
      var eiIdx = buildHeaderIndex(eiHeaders, timeZone);
      if (eiIdx['BrickKey'] !== undefined && eiIdx['BrickName'] !== undefined && eiIdx['Months'] !== undefined) {
        var eiCols = readColumns(existingIndexSheet, [eiIdx['BrickKey'], eiIdx['BrickName'], eiIdx['Months']], eiLastRow);
        var eiCount = eiLastRow - 1;
        for (var eir = 0; eir < eiCount; eir++) {
          var ebk = normalizeKey(eiCols[eiIdx['BrickKey']][eir]);
          if (!ebk) continue;
          var ebn = cellToString(eiCols[eiIdx['BrickName']][eir], 'text', timeZone);
          var eMonthsStr = cellToString(eiCols[eiIdx['Months']][eir], 'text', timeZone);
          if (!eMonthsStr) continue;
          var eMonthsArr = eMonthsStr.split(',');
          for (var emi = 0; emi < eMonthsArr.length; emi++) {
            var em = eMonthsArr[emi].trim();
            if (!em || importedMonthSet[em]) continue;
            if (!brickDisplayName[ebk]) brickDisplayName[ebk] = ebn;
            if (!brickMonths[ebk]) brickMonths[ebk] = Object.create(null);
            brickMonths[ebk][em] = true;
          }
        }
      }
    }

    // Read existing History rows for months NOT in importedMonthSet
    var existingMonthSet = Object.create(null);
    var existingHistSheet = histSs.getSheetByName(SFU.HISTORY_DATA_SHEET);
    if (existingHistSheet && existingHistSheet.getLastRow() > 1 && existingHistSheet.getLastColumn() >= 4) {
      var ehLastRow = existingHistSheet.getLastRow();
      var ehLastCol = existingHistSheet.getLastColumn();
      var ehHeaders = existingHistSheet.getRange(1, 1, 1, ehLastCol).getValues()[0];
      var ehIdx = buildHeaderIndex(ehHeaders, timeZone);
      var parsedEh = parseHistoryHeaderMonths_(ehHeaders, timeZone);
      var keepExistingMonths = [];
      var keepColIndexes = [];
      if (
        ehIdx['BrickKey'] !== undefined &&
        ehIdx['BrickName'] !== undefined &&
        ehIdx['BrandKey'] !== undefined &&
        ehIdx['BrandName'] !== undefined
      ) {
        keepColIndexes.push(ehIdx['BrickKey'], ehIdx['BrickName'], ehIdx['BrandKey'], ehIdx['BrandName']);
        for (var pmi = 0; pmi < parsedEh.months.length; pmi++) {
          var pm = parsedEh.months[pmi];
          if (importedMonthSet[pm]) continue; // Replaced by staging
          var pInfo = parsedEh.monthMap[pm];
          if (pInfo.valCol < 0 && pInfo.unitsCol < 0) continue;
          keepExistingMonths.push({ month: pm, valCol: pInfo.valCol, unitsCol: pInfo.unitsCol });
          existingMonthSet[pm] = true;
          if (pInfo.valCol >= 0) keepColIndexes.push(pInfo.valCol);
          if (pInfo.unitsCol >= 0) keepColIndexes.push(pInfo.unitsCol);
        }

        if (keepExistingMonths.length > 0) {
          var ehCols = readColumns(existingHistSheet, keepColIndexes, ehLastRow);
          var ehCount = ehLastRow - 1;
          var cEBk = ehCols[ehIdx['BrickKey']];
          var cEBn = ehCols[ehIdx['BrickName']];
          var cEBrk = ehCols[ehIdx['BrandKey']];
          var cEBrn = ehCols[ehIdx['BrandName']];

          for (var ehr = 0; ehr < ehCount; ehr++) {
            var hBk = normalizeKey(cEBk[ehr]);
            var hBrk = normalizeKey(cEBrk[ehr]);
            if (!hBk || !hBrk) continue;
            var hBn = cellToString(cEBn[ehr], 'text', timeZone);
            var hBrn = cellToString(cEBrn[ehr], 'text', timeZone);
            if (!brickDisplayName[hBk]) brickDisplayName[hBk] = hBn;
            if (!brickMonths[hBk]) brickMonths[hBk] = Object.create(null);

            var hbBucket = agg[hBk];
            if (!hbBucket) {
              hbBucket = Object.create(null);
              agg[hBk] = hbBucket;
            }
            var hBrEntry = hbBucket[hBrk];
            if (!hBrEntry) {
              hBrEntry = { name: hBrn, months: Object.create(null) };
              hbBucket[hBrk] = hBrEntry;
            }

            for (var km = 0; km < keepExistingMonths.length; km++) {
              var kmInfo = keepExistingMonths[km];
              var kv = kmInfo.valCol >= 0 ? cellToNumber(ehCols[kmInfo.valCol][ehr], timeZone) : 0;
              var ku = kmInfo.unitsCol >= 0 ? cellToNumber(ehCols[kmInfo.unitsCol][ehr], timeZone) : 0;
              if (kv !== 0 || ku !== 0) {
                hBrEntry.months[kmInfo.month] = [kv, ku];
                brickMonths[hBk][kmInfo.month] = true;
              }
            }
          }
        }
      }
    }

    // Merge months ascending and keep latest HISTORY_MAX_MONTHS
    var allMonthsMap = Object.create(null);
    var eKeys = Object.keys(existingMonthSet);
    for (var i = 0; i < eKeys.length; i++) allMonthsMap[eKeys[i]] = true;
    for (var j = 0; j < importedMonths.length; j++) allMonthsMap[importedMonths[j]] = true;
    var allMonths = Object.keys(allMonthsMap).sort();
    var keptMonths =
      allMonths.length > SFU.HISTORY_MAX_MONTHS
        ? allMonths.slice(allMonths.length - SFU.HISTORY_MAX_MONTHS)
        : allMonths;
    var keptMonthSet = Object.create(null);
    for (var k = 0; k < keptMonths.length; k++) keptMonthSet[keptMonths[k]] = true;

    var historyHeader = ['BrickKey', 'BrickName', 'BrandKey', 'BrandName'];
    for (var hm = 0; hm < keptMonths.length; hm++) {
      historyHeader.push(keptMonths[hm] + '_Val');
      historyHeader.push(keptMonths[hm] + '_Units');
    }

    var historyRows = [historyHeader];
    var indexRows = [['BrickKey', 'BrickName', 'StartRow', 'RowCount', 'Months']];

    var allBrickKeys = Object.keys(brickMonths).sort();
    for (var bi = 0; bi < allBrickKeys.length; bi++) {
      var bk = allBrickKeys[bi];
      var bmMap = brickMonths[bk];
      var activeMonths = [];
      for (var mk = 0; mk < keptMonths.length; mk++) {
        if (bmMap[keptMonths[mk]]) activeMonths.push(keptMonths[mk]);
      }
      if (activeMonths.length === 0) continue; // Brick only existed in pruned old months

      var brickName = brickDisplayName[bk] || bk;
      var brickStartRow = historyRows.length + 1; // 1-based sheet row
      var brickRowCount = 0;

      var bBrands = agg[bk];
      if (bBrands) {
        var brandKeys = Object.keys(bBrands).sort();
        for (var bri = 0; bri < brandKeys.length; bri++) {
          var brk = brandKeys[bri];
          var entry = bBrands[brk];
          var hasNonZero = false;
          var row = [bk, brickName, brk, entry.name];
          for (var cm = 0; cm < keptMonths.length; cm++) {
            var mKey = keptMonths[cm];
            var pairVal = entry.months[mKey];
            var mVal = pairVal ? pairVal[0] : 0;
            var mUnits = pairVal ? pairVal[1] : 0;
            if (mVal !== 0 || mUnits !== 0) hasNonZero = true;
            row.push(mVal);
            row.push(mUnits);
          }
          if (hasNonZero) {
            historyRows.push(row);
            brickRowCount++;
          }
        }
      }

      indexRows.push([
        bk,
        brickName,
        brickRowCount > 0 ? brickStartRow : 0,
        brickRowCount,
        activeMonths.join(','),
      ]);
    }

    var historySheet = getOrCreateHistoryTab_(histSs, SFU.HISTORY_DATA_SHEET);
    var indexSheet = getOrCreateHistoryTab_(histSs, SFU.HISTORY_INDEX_SHEET);
    writeRowsChunked_(historySheet, historyRows);
    writeRowsChunked_(indexSheet, indexRows);
    SpreadsheetApp.flush();

    var historyVersion = bumpHistoryVersion_();

    return {
      importedMonths: importedMonths,
      keptMonths: keptMonths,
      stagingRowsRead: sNumRows,
      historyRowCount: historyRows.length - 1,
      indexedBrickCount: indexRows.length - 1,
      historyVersion: historyVersion,
      durationMs: Date.now() - t0,
    };
  } finally {
    lock.releaseLock();
  }
}

/**
 * Compares active FFAllocation bricks (same filter rules as Snapshot.js) against
 * the History Index tab and returns a sorted unmatched-bricks report.
 */
function checkUnmatchedHistoryBricks_(mainSs) {
  var ffSheet = mainSs.getSheetByName(SFU.FF_SHEET);
  if (!ffSheet) {
    throw apiError('SERVER_ERROR', 'Workbook is missing required sheet "' + SFU.FF_SHEET + '".');
  }
  var timeZone = mainSs.getSpreadsheetTimeZone();
  var ffLastRow = ffSheet.getLastRow();
  var ffLastCol = ffSheet.getLastColumn();
  if (ffLastRow <= 1 || ffLastCol < 1) {
    return { totalMasterBricks: 0, matchedCount: 0, unmatchedCount: 0, unmatchedBricks: [] };
  }

  var ffHeaders = ffSheet.getRange(1, 1, 1, ffLastCol).getValues()[0];
  var ffIdx = buildHeaderIndex(ffHeaders, timeZone);
  var req = ['Brick', 'Line', 'Emp1Name', 'Emp2Name', 'Emp3Name', 'Emp4Name', 'Emp5Name'];
  var colIndexes = [];
  for (var i = 0; i < req.length; i++) {
    if (ffIdx[req[i]] === undefined) {
      throw apiError('SERVER_ERROR', 'Missing column "' + req[i] + '" in "' + SFU.FF_SHEET + '".');
    }
    colIndexes.push(ffIdx[req[i]]);
  }
  if (ffIdx['Position'] !== undefined) colIndexes.push(ffIdx['Position']);

  var cols = readColumns(ffSheet, colIndexes, ffLastRow);
  var numRows = ffLastRow - 1;
  var excludedBumSet = buildExcludedBumSet_();
  var excludedLineSet = buildExcludedLineSet_();
  var masterBricks = Object.create(null);

  for (var r = 0; r < numRows; r++) {
    var emp5 = cellToString(cols[ffIdx['Emp5Name']][r], 'text', timeZone);
    if (!emp5 || excludedBumSet[emp5.toLowerCase()]) continue;

    var line = cellToString(cols[ffIdx['Line']][r], 'text', timeZone);
    if (excludedLineSet[line.toLowerCase()]) continue;

    var emp1 = cellToString(cols[ffIdx['Emp1Name']][r], 'text', timeZone);
    var emp2 = cellToString(cols[ffIdx['Emp2Name']][r], 'text', timeZone);
    var emp3 = cellToString(cols[ffIdx['Emp3Name']][r], 'text', timeZone);
    var emp4 = cellToString(cols[ffIdx['Emp4Name']][r], 'text', timeZone);
    var pos = ffIdx['Position'] !== undefined ? cellToString(cols[ffIdx['Position']][r], 'text', timeZone) : '';
    if (
      SFU.IGNORED_EMPLOYEE_NAME_RE.test(emp1) ||
      SFU.IGNORED_EMPLOYEE_NAME_RE.test(emp2) ||
      SFU.IGNORED_EMPLOYEE_NAME_RE.test(emp3) ||
      SFU.IGNORED_EMPLOYEE_NAME_RE.test(emp4) ||
      SFU.IGNORED_EMPLOYEE_NAME_RE.test(emp5) ||
      (pos && SFU.IGNORED_EMPLOYEE_NAME_RE.test(pos))
    ) {
      continue;
    }

    var brick = cellToString(cols[ffIdx['Brick']][r], 'text', timeZone);
    var bk = normalizeKey(brick);
    if (bk && !masterBricks[bk]) {
      masterBricks[bk] = brick;
    }
  }

  var histSs = openHistorySpreadsheet_();
  var indexSheet = histSs.getSheetByName(SFU.HISTORY_INDEX_SHEET);
  var histBrickSet = Object.create(null);
  if (indexSheet && indexSheet.getLastRow() > 1 && indexSheet.getLastColumn() >= 1) {
    var ih = indexSheet.getRange(1, 1, 1, indexSheet.getLastColumn()).getValues()[0];
    var iIdx = buildHeaderIndex(ih, histSs.getSpreadsheetTimeZone());
    var kCol = iIdx['BrickKey'];
    if (kCol !== undefined) {
      var kCols = readColumns(indexSheet, [kCol], indexSheet.getLastRow());
      for (var ir = 0; ir < kCols[kCol].length; ir++) {
        var hbk = normalizeKey(kCols[kCol][ir]);
        if (hbk) histBrickSet[hbk] = true;
      }
    }
  }

  var masterKeys = Object.keys(masterBricks);
  var matchedCount = 0;
  var unmatchedBricks = [];
  for (var mk = 0; mk < masterKeys.length; mk++) {
    var key = masterKeys[mk];
    if (histBrickSet[key]) matchedCount++;
    else unmatchedBricks.push(masterBricks[key]);
  }
  unmatchedBricks.sort(function (a, b) {
    return a.localeCompare(b);
  });

  return {
    totalMasterBricks: masterKeys.length,
    matchedCount: matchedCount,
    unmatchedCount: unmatchedBricks.length,
    unmatchedBricks: unmatchedBricks,
  };
}

/**
 * Web app action handler: returns one brick's historical sales for requested brands.
 * Reads ONLY that brick's row slice from the History tab and caches results in CacheService.
 */
function handleBrickHistory_(params) {
  var rawBrick = params && params.brickName;
  if (typeof rawBrick !== 'string' || !rawBrick.trim()) {
    throw apiError('VALIDATION_ERROR', 'brickName is required.', 'brickName');
  }
  var brickKey = normalizeKey(rawBrick);

  var hasRequestedBrands = false;
  var requestedBrands = [];
  var normBrands = [];
  var seenBrands = Object.create(null);

  if (params.brands !== undefined && params.brands !== null) {
    if (!Array.isArray(params.brands)) {
      throw apiError('VALIDATION_ERROR', 'brands must be an array of strings.', 'brands');
    }
    for (var i = 0; i < params.brands.length; i++) {
      var rawBrand = params.brands[i];
      if (typeof rawBrand !== 'string') continue;
      var trimmed = rawBrand.trim();
      var bk = normalizeKey(trimmed);
      if (!bk || seenBrands[bk]) continue;
      seenBrands[bk] = true;
      requestedBrands.push(trimmed);
      normBrands.push(bk);
    }
    hasRequestedBrands = requestedBrands.length > 0;
  }

  var historyVersion = getHistoryVersion_();
  var cacheKey = historyBrickCacheKey_(historyVersion, brickKey, normBrands);
  try {
    var cachedStr = CacheService.getScriptCache().get(cacheKey);
    if (cachedStr) {
      var cachedObj = JSON.parse(cachedStr);
      cachedObj.cached = true;
      return cachedObj;
    }
  } catch (e) {
    // Cache read failure is non-fatal
  }

  var histSs = openHistorySpreadsheet_();
  var meta = getCachedHistoryMeta_(historyVersion, histSs);

  var result;
  if (!meta) {
    result = {
      found: false,
      matchedBrickName: null,
      months: [],
      brands: {},
      historyVersion: historyVersion,
      cached: false,
    };
  } else {
    var months = meta.months;
    var numMonths = months.length;
    var entry = Object.prototype.hasOwnProperty.call(meta.indexByBrickKey, brickKey)
      ? meta.indexByBrickKey[brickKey]
      : null;

    if (!entry) {
      result = {
        found: false,
        matchedBrickName: null,
        months: months,
        brands: {},
        historyVersion: historyVersion,
        cached: false,
      };
    } else {
      var outBrands = {};
      var zeroArray = function () {
        var arr = new Array(numMonths);
        for (var z = 0; z < numMonths; z++) arr[z] = 0;
        return arr;
      };

      var brickRowsByBrand = Object.create(null);
      if (entry.rowCount > 0 && entry.startRow >= 2) {
        var histSheet = histSs.getSheetByName(SFU.HISTORY_DATA_SHEET);
        if (histSheet) {
          var slice = histSheet.getRange(entry.startRow, 1, entry.rowCount, meta.numCols).getValues();
          for (var sr = 0; sr < slice.length; sr++) {
            var r = slice[sr];
            var brKey = normalizeKey(r[meta.brandKeyCol]);
            if (!brKey) continue;
            var brName = String(r[meta.brandNameCol] === null || r[meta.brandNameCol] === undefined ? '' : r[meta.brandNameCol]).trim();
            var vals = new Array(numMonths);
            var units = new Array(numMonths);
            for (var m = 0; m < numMonths; m++) {
              var vc = meta.valCols[m];
              var uc = meta.unitsCols[m];
              vals[m] = vc >= 0 ? cellToNumber(r[vc], histSs.getSpreadsheetTimeZone()) : 0;
              units[m] = uc >= 0 ? cellToNumber(r[uc], histSs.getSpreadsheetTimeZone()) : 0;
            }
            brickRowsByBrand[brKey] = { name: brName || brKey, value: vals, units: units };
          }
        }
      }

      if (hasRequestedBrands) {
        for (var rb = 0; rb < requestedBrands.length; rb++) {
          var reqName = requestedBrands[rb];
          var reqKey = normBrands[rb];
          var foundBrand = brickRowsByBrand[reqKey];
          outBrands[reqName] = foundBrand
            ? { value: foundBrand.value, units: foundBrand.units }
            : { value: zeroArray(), units: zeroArray() };
        }
      } else {
        var allFoundKeys = Object.keys(brickRowsByBrand).sort();
        for (var af = 0; af < allFoundKeys.length; af++) {
          var fk = allFoundKeys[af];
          var fb = brickRowsByBrand[fk];
          outBrands[fb.name] = { value: fb.value, units: fb.units };
        }
      }

      result = {
        found: true,
        matchedBrickName: entry.brickName,
        months: months,
        brands: outBrands,
        historyVersion: historyVersion,
        cached: false,
      };
    }
  }

  try {
    var payloadStr = JSON.stringify(result);
    if (payloadStr.length < HISTORY_CACHE_MAX_BYTES_) {
      CacheService.getScriptCache().put(cacheKey, payloadStr, SFU.HISTORY_CACHE_TTL_SECONDS);
    }
  } catch (e) {
    // Non-fatal
  }

  return result;
}

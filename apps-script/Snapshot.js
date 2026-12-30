/**
 * Reads FFAllocation and Sales (or Raw Data), filters FFAllocation with the
 * exact same rules as src/domain/parseExcel.ts, leaves Sales completely raw
 * (no aggregation, no matching on the server), dictionary-encodes strings,
 * and returns a gzipped + base64-encoded SnapshotV1 payload.
 */

function detectDominantDate_(counts) {
  var bestDate = null;
  var bestCount = 0;
  var keys = Object.keys(counts);
  for (var i = 0; i < keys.length; i++) {
    var d = keys[i];
    if (d && counts[d] > bestCount) {
      bestDate = d;
      bestCount = counts[d];
    }
  }
  return bestDate;
}

function makeDictEncoder_() {
  var dict = [];
  var map = Object.create(null);
  return {
    dict: dict,
    intern: function (str) {
      var s = str === null || str === undefined ? '' : String(str);
      var existing = map[s];
      if (existing !== undefined) return existing;
      var idx = dict.length;
      dict.push(s);
      map[s] = idx;
      return idx;
    },
  };
}

function addUnique_(arr, val) {
  if (arr.indexOf(val) === -1) arr.push(val);
}

function buildExcludedBumSet_() {
  var set = Object.create(null);
  for (var i = 0; i < SFU.EXCLUDED_BUM_NAMES.length; i++) {
    set[SFU.EXCLUDED_BUM_NAMES[i].toLowerCase()] = true;
  }
  return set;
}

function buildExcludedLineSet_() {
  var set = Object.create(null);
  for (var i = 0; i < SFU.EXCLUDED_LINES.length; i++) {
    set[SFU.EXCLUDED_LINES[i].toLowerCase()] = true;
  }
  return set;
}

function buildSnapshotData_(ss, version) {
  var timeZone = ss.getSpreadsheetTimeZone();
  var ffSheet = ss.getSheetByName(SFU.FF_SHEET);
  if (!ffSheet) {
    throw apiError('SERVER_ERROR', 'Workbook is missing required sheet "' + SFU.FF_SHEET + '".');
  }

  var ffLastRow = ffSheet.getLastRow();
  var ffLastCol = ffSheet.getLastColumn();
  if (ffLastRow < 1 || ffLastCol < 1) {
    throw apiError('SERVER_ERROR', 'Sheet "' + SFU.FF_SHEET + '" is empty.');
  }

  var ffHeaders = ffSheet.getRange(1, 1, 1, ffLastCol).getValues()[0];
  var ffHeaderIdx = buildHeaderIndex(ffHeaders, timeZone);

  var ffColIndexes = [];
  var ffColMap = {};
  for (var i = 0; i < SFU.FF_COLUMNS.length; i++) {
    var def = SFU.FF_COLUMNS[i];
    var ci = ffHeaderIdx[def.header];
    if (ci === undefined) {
      if (def.optional) {
        ffColMap[def.key] = undefined;
        continue;
      }
      throw apiError('SERVER_ERROR', 'Missing column "' + def.header + '" in "' + SFU.FF_SHEET + '".');
    }
    ffColMap[def.key] = ci;
    ffColIndexes.push(ci);
  }

  var ffColsRaw = readColumns(ffSheet, ffColIndexes, ffLastRow);
  var ffNumRows = Math.max(0, ffLastRow - 1);

  var enc = makeDictEncoder_();
  // Ensure empty string is index 0 for compactness
  enc.intern('');

  var ffOutCols = {};
  for (var fi = 0; fi < SFU.FF_COLUMNS.length; fi++) {
    ffOutCols[SFU.FF_COLUMNS[fi].key] = [];
  }

  var excludedSet = buildExcludedBumSet_();
  var excludedLineSet = buildExcludedLineSet_();
  var ffDateCounts = Object.create(null);
  var rawAllocationRowCount = 0;
  var droppedEmptyEmp5Count = 0;
  var droppedExcludedBumCounts = Object.create(null);
  var keptRowCount = 0;

  var dmUsernames = Object.create(null);
  var ownRowsByUsername = Object.create(null);
  var dmPosMap = Object.create(null);

  var colPosition = ffColMap.position !== undefined ? ffColsRaw[ffColMap.position] : null;
  var colLine = ffColsRaw[ffColMap.line];
  var colEmp5Name = ffColsRaw[ffColMap.emp5Name];
  var colEmp4Name = ffColsRaw[ffColMap.emp4Name];
  var colEmp3Name = ffColsRaw[ffColMap.emp3Name];
  var colEmp2Name = ffColsRaw[ffColMap.emp2Name];
  var colEmp1Username = ffColsRaw[ffColMap.emp1Username];
  var colEmp1Name = ffColsRaw[ffColMap.emp1Name];
  var colEmp2Username = ffColsRaw[ffColMap.emp2Username];
  var colHiringDate = ffColsRaw[ffColMap.hiringDate];
  var colDate = ffColsRaw[ffColMap.date];

  for (var r = 0; r < ffNumRows; r++) {
    rawAllocationRowCount++;

    var posVal = colPosition ? cellToString(colPosition[r], 'text', timeZone) : '';
    var emp5Name = cellToString(colEmp5Name[r], 'text', timeZone);
    if (!emp5Name) {
      droppedEmptyEmp5Count++;
      var ownUserNorm = normalizeKey(cellToString(colEmp1Username[r], 'text', timeZone));
      if (ownUserNorm) {
        if (posVal) {
          dmPosMap[normalizeKey(posVal)] = ownUserNorm;
        }
        var entry = ownRowsByUsername[ownUserNorm];
        if (!entry) {
          entry = { names: [], hiringDates: [] };
          ownRowsByUsername[ownUserNorm] = entry;
        }
        addUnique_(entry.names, cellToString(colEmp1Name[r], 'text', timeZone));
        addUnique_(entry.hiringDates, cellToString(colHiringDate[r], 'day', timeZone));
      }
      continue;
    }

    var emp5Lower = emp5Name.toLowerCase();
    if (excludedSet[emp5Lower]) {
      droppedExcludedBumCounts[emp5Name] = (droppedExcludedBumCounts[emp5Name] || 0) + 1;
      continue;
    }

    var lineVal = cellToString(colLine[r], 'text', timeZone);
    if (excludedLineSet[lineVal.toLowerCase()]) {
      continue;
    }

    var emp1NameVal = cellToString(colEmp1Name[r], 'text', timeZone);
    var emp2NameVal = cellToString(colEmp2Name[r], 'text', timeZone);
    var emp3NameVal = cellToString(colEmp3Name[r], 'text', timeZone);
    var emp4NameVal = cellToString(colEmp4Name[r], 'text', timeZone);
    if (
      SFU.IGNORED_EMPLOYEE_NAME_RE.test(emp1NameVal) ||
      SFU.IGNORED_EMPLOYEE_NAME_RE.test(emp2NameVal) ||
      SFU.IGNORED_EMPLOYEE_NAME_RE.test(emp3NameVal) ||
      SFU.IGNORED_EMPLOYEE_NAME_RE.test(emp4NameVal) ||
      SFU.IGNORED_EMPLOYEE_NAME_RE.test(emp5Name) ||
      (posVal && SFU.IGNORED_EMPLOYEE_NAME_RE.test(posVal))
    ) {
      continue;
    }

    var rowDate = cellToString(colDate[r], 'month', timeZone);
    if (rowDate) {
      ffDateCounts[rowDate] = (ffDateCounts[rowDate] || 0) + 1;
    }

    var emp2UserNorm = normalizeKey(cellToString(colEmp2Username[r], 'text', timeZone));
    if (emp2UserNorm) dmUsernames[emp2UserNorm] = true;

    for (var k = 0; k < SFU.FF_COLUMNS.length; k++) {
      var colDef = SFU.FF_COLUMNS[k];
      var cIdx = ffColMap[colDef.key];
      if (cIdx === undefined) {
        ffOutCols[colDef.key].push(colDef.kind === 'number' ? 0 : 0);
        continue;
      }
      var rawVal = ffColsRaw[cIdx][r];
      if (colDef.kind === 'number') {
        ffOutCols[colDef.key].push(cellToNumber(rawVal, timeZone));
      } else {
        var strVal =
          colDef.key === 'emp5Name'
            ? emp5Name
            : colDef.key === 'position'
              ? posVal
              : cellToString(rawVal, colDef.kind, timeZone);
        ffOutCols[colDef.key].push(enc.intern(strVal));
      }
    }
    keptRowCount++;
  }

  var plainDmPosMap = {};
  var posKeys = Object.keys(dmPosMap);
  for (var pi = 0; pi < posKeys.length; pi++) {
    plainDmPosMap[posKeys[pi]] = dmPosMap[posKeys[pi]];
  }

  var dmOwn = {};
  var dmKeys = Object.keys(dmUsernames);
  for (var di = 0; di < dmKeys.length; di++) {
    var dk = dmKeys[di];
    if (ownRowsByUsername[dk]) {
      dmOwn[dk] = ownRowsByUsername[dk];
    }
  }

  var allocationMonth = detectDominantDate_(ffDateCounts);

  // Convert null-prototype object to plain object for clean JSON serialization
  var plainDroppedBum = {};
  var bumKeys = Object.keys(droppedExcludedBumCounts);
  for (var bi = 0; bi < bumKeys.length; bi++) {
    plainDroppedBum[bumKeys[bi]] = droppedExcludedBumCounts[bumKeys[bi]];
  }

  // Sales sheet (accepts "Sales" or "Raw Data")
  var salesSheet = null;
  var salesSheetName = null;
  for (var si = 0; si < SFU.SALES_SHEETS.length; si++) {
    var candidate = ss.getSheetByName(SFU.SALES_SHEETS[si]);
    if (candidate) {
      salesSheet = candidate;
      salesSheetName = SFU.SALES_SHEETS[si];
      break;
    }
  }

  var salesPayload = null;
  var salesMonth = null;

  if (salesSheet) {
    var sLastRow = salesSheet.getLastRow();
    var sLastCol = salesSheet.getLastColumn();
    if (sLastRow >= 1 && sLastCol >= 1) {
      var sHeaders = salesSheet.getRange(1, 1, 1, sLastCol).getValues()[0];
      var sHeaderIdx = buildHeaderIndex(sHeaders, timeZone);

      var sColIndexes = [];
      var sColMap = {};
      for (var sc = 0; sc < SFU.SALES_COLUMNS.length; sc++) {
        var sDef = SFU.SALES_COLUMNS[sc];
        var sIdx = sHeaderIdx[sDef.header];
        if (sIdx === undefined) {
          if (sDef.required) {
            throw apiError('SERVER_ERROR', 'Missing column "' + sDef.header + '" in "' + salesSheetName + '".');
          }
          sColMap[sDef.key] = undefined;
        } else {
          sColMap[sDef.key] = sIdx;
          sColIndexes.push(sIdx);
        }
      }

      var sColsRaw = readColumns(salesSheet, sColIndexes, sLastRow);
      var sNumRows = Math.max(0, sLastRow - 1);

      var sOutCols = {};
      for (var sk = 0; sk < SFU.SALES_COLUMNS.length; sk++) {
        sOutCols[SFU.SALES_COLUMNS[sk].key] = [];
      }

      var sDateCounts = Object.create(null);
      var sDateCol = sColsRaw[sColMap.date];

      for (var sr = 0; sr < sNumRows; sr++) {
        var sDate = cellToString(sDateCol[sr], 'month', timeZone);
        if (sDate) {
          sDateCounts[sDate] = (sDateCounts[sDate] || 0) + 1;
        }

        for (var sf = 0; sf < SFU.SALES_COLUMNS.length; sf++) {
          var sd = SFU.SALES_COLUMNS[sf];
          var scIdx = sColMap[sd.key];
          if (scIdx === undefined) {
            sOutCols[sd.key].push(0); // dict[0] === ''
          } else {
            var sv = sColsRaw[scIdx][sr];
            if (sd.kind === 'number') {
              sOutCols[sd.key].push(cellToNumber(sv, timeZone));
            } else {
              var sStr = sd.key === 'date' ? sDate : cellToString(sv, sd.kind, timeZone);
              sOutCols[sd.key].push(enc.intern(sStr));
            }
          }
        }
      }

      salesMonth = detectDominantDate_(sDateCounts);
      salesPayload = {
        sheetName: salesSheetName,
        salesMonth: salesMonth,
        rawRowCount: sNumRows,
        rowCount: sNumRows,
        cols: sOutCols,
      };
    }
  }

  var snapshotObj = {
    schema: 1,
    version: version,
    builtAt: new Date().toISOString(),
    timeZone: timeZone,
    dict: enc.dict,
    ff: {
      sheetName: SFU.FF_SHEET,
      allocationMonth: allocationMonth,
      rawRowCount: rawAllocationRowCount,
      droppedEmptyEmp5Count: droppedEmptyEmp5Count,
      droppedExcludedBumCounts: plainDroppedBum,
      rowCount: keptRowCount,
      cols: ffOutCols,
    },
    sales: salesPayload,
    dmOwn: dmOwn,
    dmPosMap: plainDmPosMap,
  };

  var json = JSON.stringify(snapshotObj);
  var jsonBlob = Utilities.newBlob(json, 'application/json', 'snapshot.json');
  var jsonBytes = jsonBlob.getBytes().length;
  var gzBlob = Utilities.gzip(jsonBlob);
  var gzBytes = gzBlob.getBytes();
  var payload = Utilities.base64Encode(gzBytes);

  return {
    payload: payload,
    jsonBytes: jsonBytes,
    gzipBytes: gzBytes.length,
    allocationMonth: allocationMonth,
    salesMonth: salesMonth,
  };
}

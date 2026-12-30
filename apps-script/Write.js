/**
 * Write handlers: saveHire, removeHire, closeHire (owner role only).
 * All validation runs before taking the lock and before writing anything.
 * Rep and DM only; usernames and codes are never modified.
 */

function colToA1_(col0, row1) {
  var col = col0 + 1;
  var letters = '';
  while (col > 0) {
    var rem = (col - 1) % 26;
    letters = String.fromCharCode(65 + rem) + letters;
    col = Math.floor((col - 1) / 26);
  }
  return letters + row1;
}

function cleanAndValidateNewName_(raw) {
  if (typeof raw !== 'string') {
    throw apiError('VALIDATION_ERROR', 'New name is required.', 'newName');
  }
  // Remove ASCII control characters, collapse repeated spaces, trim
  var cleaned = raw.replace(/[\x00-\x1F\x7F]/g, '').replace(/\s+/g, ' ').trim();
  if (!cleaned) {
    throw apiError('VALIDATION_ERROR', 'New name cannot be empty.', 'newName');
  }
  if (cleaned.length > 120) {
    throw apiError('VALIDATION_ERROR', 'New name must be at most 120 characters.', 'newName');
  }
  if (SFU.VACANT_RE.test(cleaned)) {
    throw apiError('VALIDATION_ERROR', 'New name cannot contain "vac" / "vacant".', 'newName');
  }
  if (/^[=+\-@]/.test(cleaned)) {
    throw apiError('VALIDATION_ERROR', 'New name cannot start with =, +, -, or @.', 'newName');
  }
  return cleaned;
}

function validateExpectedCurrentName_(raw) {
  if (typeof raw !== 'string' || !raw.trim()) {
    throw apiError('VALIDATION_ERROR', 'expectedCurrentName is required.', 'expectedCurrentName');
  }
  return raw.trim();
}

function validateHiringDate_(raw, timeZone) {
  if (typeof raw !== 'string') {
    throw apiError('VALIDATION_ERROR', 'Hiring date is required (YYYY-MM-DD).', 'hiringDate');
  }
  var s = raw.trim();
  var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  if (!m) {
    throw apiError('VALIDATION_ERROR', 'Hiring date must be in YYYY-MM-DD format.', 'hiringDate');
  }
  var y = Number(m[1]);
  var mo = Number(m[2]);
  var d = Number(m[3]);
  var dt = new Date(Date.UTC(y, mo - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() + 1 !== mo || dt.getUTCDate() !== d) {
    throw apiError('VALIDATION_ERROR', 'Hiring date is not a valid calendar date.', 'hiringDate');
  }
  var today = Utilities.formatDate(new Date(), timeZone, 'yyyy-MM-dd');
  if (s > today) {
    throw apiError('VALIDATION_ERROR', 'Hiring date cannot be in the future (' + today + ').', 'hiringDate');
  }
  return s;
}

function validateSalary_(raw) {
  if (typeof raw !== 'number' || !isFinite(raw) || raw <= 0) {
    throw apiError('VALIDATION_ERROR', 'Salary must be a finite number greater than 0.', 'salary');
  }
  return raw;
}

function validateYears_(raw) {
  if (typeof raw !== 'number' || !isFinite(raw) || raw < 0 || raw > 50) {
    throw apiError('VALIDATION_ERROR', 'Years of experience must be between 0 and 50.', 'yearsOfExperience');
  }
  return raw;
}

/**
 * Inspects existing HiringDate values to write in the same representation.
 * Defaults to YYYYMMDD number when the column has no non-empty values.
 */
function buildHiringDateValue_(isoDate, existingValues) {
  var compact = isoDate.replace(/-/g, '');
  var parts = isoDate.split('-');
  var y = Number(parts[0]);
  var mo = Number(parts[1]);
  var d = Number(parts[2]);

  for (var i = 0; i < existingValues.length; i++) {
    var v = existingValues[i];
    if (v === null || v === undefined || v === '') continue;
    if (isDateValue_(v)) {
      return new Date(Date.UTC(y, mo - 1, d, 12, 0, 0));
    }
    if (typeof v === 'number' && isFinite(v)) {
      return Number(compact);
    }
    if (typeof v === 'string') {
      var trimmed = v.trim();
      if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return isoDate;
      if (/^\d{8}$/.test(trimmed)) return compact;
    }
  }
  return Number(compact);
}

function isEmptyCell_(v) {
  return v === null || v === undefined || v === '';
}

function checkUniformNames_(values, timeZone) {
  var distinct = [];
  var looseDistinct = [];
  for (var i = 0; i < values.length; i++) {
    var s = cellToString(values[i], 'text', timeZone);
    var l = looseName(s);
    if (looseDistinct.indexOf(l) === -1) {
      looseDistinct.push(l);
      distinct.push(s);
    }
  }
  return {
    uniform: looseDistinct.length === 1,
    distinct: distinct,
    sampleRaw: values.length > 0 ? values[0] : '',
    sampleLoose: looseDistinct.length > 0 ? looseDistinct[0] : '',
  };
}

function checkUniformDates_(values, timeZone) {
  var distinct = [];
  var keys = [];
  for (var i = 0; i < values.length; i++) {
    var v = values[i];
    var empty = isEmptyCell_(v);
    var norm = empty ? '' : cellToString(v, 'day', timeZone);
    var key = empty ? '__EMPTY__' : norm;
    if (keys.indexOf(key) === -1) {
      keys.push(key);
      distinct.push(empty ? '' : norm);
    }
  }
  return {
    uniform: keys.length === 1,
    distinct: distinct,
    sampleRaw: values.length > 0 ? (isEmptyCell_(values[0]) ? '' : values[0]) : '',
    sampleNorm: values.length > 0 ? (isEmptyCell_(values[0]) ? '' : cellToString(values[0], 'day', timeZone)) : '',
  };
}

function restoreRangeList_(sheet, a1s, originalValue) {
  if (!a1s || a1s.length === 0) return;
  var rl = sheet.getRangeList(a1s);
  if (isEmptyCell_(originalValue)) {
    rl.clearContent();
  } else {
    rl.setValue(toCellValue(originalValue));
  }
}

function getFFWriteContext_(ss) {
  var sheet = ss.getSheetByName(SFU.FF_SHEET);
  if (!sheet) {
    throw apiError('SERVER_ERROR', 'Workbook is missing required sheet "' + SFU.FF_SHEET + '".');
  }
  var timeZone = ss.getSpreadsheetTimeZone();
  var lastRow = sheet.getLastRow();
  var lastCol = sheet.getLastColumn();
  if (lastRow <= 1 || lastCol < 1) {
    throw apiError('NOT_FOUND', 'FFAllocation has no data rows.');
  }
  var headers = sheet.getRange(1, 1, 1, lastCol).getValues()[0];
  var hIdx = buildHeaderIndex(headers, timeZone);

  var needed = [
    'Emp5Name',
    'Emp1Name',
    'Emp2Name',
    'Emp1Username',
    'Emp2Username',
    'Emp3Username',
    'Emp4Username',
    'Emp5Username',
    'HiringDate',
  ];
  var colMap = {};
  var colIndexes = [];
  for (var i = 0; i < needed.length; i++) {
    var name = needed[i];
    if (hIdx[name] === undefined) {
      throw apiError('SERVER_ERROR', 'Missing column "' + name + '" in "' + SFU.FF_SHEET + '".');
    }
    colMap[name] = hIdx[name];
    colIndexes.push(hIdx[name]);
  }
  var cols = readColumns(sheet, colIndexes, lastRow);
  var dateColIdx = hIdx['Date'];
  if (dateColIdx !== undefined) {
    colMap.Date = dateColIdx;
    var dateCols = readColumns(sheet, [dateColIdx], lastRow);
    cols[dateColIdx] = dateCols[dateColIdx];
  }
  return {
    sheet: sheet,
    timeZone: timeZone,
    numRows: lastRow - 1,
    colMap: colMap,
    cols: cols,
  };
}

function detectStructureMonthFromCtx_(ctx) {
  var cDate = ctx.colMap.Date !== undefined ? ctx.cols[ctx.colMap.Date] : null;
  var cEmp5Name = ctx.cols[ctx.colMap.Emp5Name];
  if (cDate) {
    var counts = Object.create(null);
    for (var r = 0; r < ctx.numRows; r++) {
      if (!cellToString(cEmp5Name[r], 'text', ctx.timeZone)) continue;
      var m = cellToString(cDate[r], 'month', ctx.timeZone);
      if (m) counts[m] = (counts[m] || 0) + 1;
    }
    var best = '';
    var bestCount = 0;
    var keys = Object.keys(counts);
    for (var i = 0; i < keys.length; i++) {
      if (counts[keys[i]] > bestCount) {
        best = keys[i];
        bestCount = counts[keys[i]];
      }
    }
    if (best) return best;
  }
  return getVersionMeta_().allocationMonth || '';
}

/** Works out the position level strictly from kept rows across all 5 username columns. */
function resolveServerLevel_(ctx, targetNorm) {
  var excludedSet = buildExcludedBumSet_();
  var cEmp5Name = ctx.cols[ctx.colMap.Emp5Name];
  var levelCols = [
    { level: 'Rep', col: ctx.cols[ctx.colMap.Emp1Username] },
    { level: 'DM', col: ctx.cols[ctx.colMap.Emp2Username] },
    { level: 'AM', col: ctx.cols[ctx.colMap.Emp3Username] },
    { level: 'LM', col: ctx.cols[ctx.colMap.Emp4Username] },
    { level: 'BUM', col: ctx.cols[ctx.colMap.Emp5Username] },
  ];

  var foundLevels = [];
  for (var r = 0; r < ctx.numRows; r++) {
    var emp5 = cellToString(cEmp5Name[r], 'text', ctx.timeZone);
    if (!emp5) continue;
    if (excludedSet[emp5.toLowerCase()]) continue;

    for (var l = 0; l < levelCols.length; l++) {
      var u = normalizeKey(cellToString(levelCols[l].col[r], 'text', ctx.timeZone));
      if (u && u === targetNorm) {
        if (foundLevels.indexOf(levelCols[l].level) === -1) {
          foundLevels.push(levelCols[l].level);
        }
      }
    }
  }

  if (foundLevels.length === 0) {
    throw apiError(
      'VALIDATION_ERROR',
      'Position username not found in active FFAllocation rows.',
      'positionUsername',
    );
  }
  if (foundLevels.length > 1) {
    throw apiError(
      'VALIDATION_ERROR',
      'Position username appears at multiple levels (' + foundLevels.join(', ') + ').',
      'positionUsername',
    );
  }
  var level = foundLevels[0];
  if (level !== 'Rep' && level !== 'DM') {
    throw apiError(
      'VALIDATION_ERROR',
      'Only Rep and DM positions can be hired in Google Sheets (found ' + level + ').',
      'level',
    );
  }
  return level;
}

function findTargetRows_(ctx, targetNorm, level) {
  var cEmp1U = ctx.cols[ctx.colMap.Emp1Username];
  var cEmp2U = ctx.cols[ctx.colMap.Emp2Username];
  var repRows = [];
  var subRows = [];
  var ownRows = [];

  for (var r = 0; r < ctx.numRows; r++) {
    var row1 = r + 2;
    if (level === 'Rep') {
      if (normalizeKey(cellToString(cEmp1U[r], 'text', ctx.timeZone)) === targetNorm) {
        repRows.push({ row1: row1, idx: r });
      }
    } else {
      if (normalizeKey(cellToString(cEmp2U[r], 'text', ctx.timeZone)) === targetNorm) {
        subRows.push({ row1: row1, idx: r });
      }
      // DM's own rows often have empty Emp5Name — intentionally NOT filtered out!
      if (normalizeKey(cellToString(cEmp1U[r], 'text', ctx.timeZone)) === targetNorm) {
        ownRows.push({ row1: row1, idx: r });
      }
    }
  }
  return { repRows: repRows, subRows: subRows, ownRows: ownRows };
}

function handleSaveHire_(ss, params) {
  var timeZone = ss.getSpreadsheetTimeZone();
  var rawUsername = params && params.positionUsername;
  if (typeof rawUsername !== 'string' || !rawUsername.trim()) {
    throw apiError('VALIDATION_ERROR', 'positionUsername is required.', 'positionUsername');
  }
  var targetNorm = normalizeKey(rawUsername);

  var clientLevel = params && params.level;
  if (clientLevel !== 'Rep' && clientLevel !== 'DM') {
    throw apiError('VALIDATION_ERROR', 'Only Rep and DM positions can be hired.', 'level');
  }

  var expectedCurrentName = validateExpectedCurrentName_(params && params.expectedCurrentName);
  var cleanName = cleanAndValidateNewName_(params && params.newName);
  var hiringDate = validateHiringDate_(params && params.hiringDate, timeZone);
  var salary = validateSalary_(params && params.salary);
  var yearsOfExperience = validateYears_(params && params.yearsOfExperience);

  var lock = LockService.getScriptLock();
  if (!lock.tryLock(SFU.LOCK_WAIT_MS)) {
    throw apiError('SERVER_ERROR', 'Could not acquire write lock. Please retry.');
  }

  var previousVersion;
  var newVersion;
  var hireRaw;
  var rowsWritten = 0;
  var writtenHiringDateText = '';

  try {
    var ctx = getFFWriteContext_(ss);
    var serverLevel = resolveServerLevel_(ctx, targetNorm);
    if (serverLevel !== clientLevel) {
      throw apiError(
        'VALIDATION_ERROR',
        'Level mismatch: server found ' + serverLevel + ' but request sent ' + clientLevel + '.',
        'level',
      );
    }

    var existingHires = readAllHiresRaw_(ss);
    for (var hi = 0; hi < existingHires.length; hi++) {
      if (existingHires[hi].positionUsername === targetNorm && existingHires[hi].status === 'active') {
        throw apiError(
          'CONFLICT',
          'An active hire already exists for this position.',
          undefined,
          { hireId: existingHires[hi].hireId, sheetName: existingHires[hi].sheetName },
        );
      }
    }

    var targets = findTargetRows_(ctx, targetNorm, serverLevel);
    var cEmp1Name = ctx.cols[ctx.colMap.Emp1Name];
    var cEmp2Name = ctx.cols[ctx.colMap.Emp2Name];
    var cHiringDate = ctx.cols[ctx.colMap.HiringDate];

    var expectedLoose = looseName(expectedCurrentName);
    var writtenHiringDate = buildHiringDateValue_(hiringDate, cHiringDate);
    writtenHiringDateText = cellToString(writtenHiringDate, 'day', ctx.timeZone);

    var previousName = '';
    var previousHiringDate = '';
    var previousOwnName = '';
    var previousOwnHiringDate = '';

    if (serverLevel === 'Rep') {
      if (targets.repRows.length === 0) {
        throw apiError('NOT_FOUND', 'No rows found for Rep "' + targetNorm + '".');
      }
      var repNames = targets.repRows.map(function (t) { return cEmp1Name[t.idx]; });
      var repDates = targets.repRows.map(function (t) { return cHiringDate[t.idx]; });
      var nameCheck = checkUniformNames_(repNames, ctx.timeZone);
      var dateCheck = checkUniformDates_(repDates, ctx.timeZone);

      if (
        !nameCheck.uniform ||
        !dateCheck.uniform ||
        nameCheck.sampleLoose !== expectedLoose ||
        !SFU.VACANT_RE.test(nameCheck.distinct[0] || '')
      ) {
        throw apiError(
          'CONFLICT',
          'Position changed or target rows have mixed values. Nothing was written.',
          undefined,
          { names: nameCheck.distinct, hiringDates: dateCheck.distinct },
        );
      }

      previousName = nameCheck.sampleRaw;
      previousHiringDate = dateCheck.sampleRaw;

      var repNameA1s = targets.repRows.map(function (t) { return colToA1_(ctx.colMap.Emp1Name, t.row1); });
      var repDateA1s = targets.repRows.map(function (t) { return colToA1_(ctx.colMap.HiringDate, t.row1); });
      ctx.sheet.getRangeList(repNameA1s).setValue(toCellValue(cleanName));
      ctx.sheet.getRangeList(repDateA1s).setValue(toCellValue(writtenHiringDate));
      rowsWritten = targets.repRows.length;
    } else {
      if (targets.subRows.length === 0) {
        throw apiError('NOT_FOUND', 'No subordinate rows found for DM "' + targetNorm + '".');
      }
      var subNames = targets.subRows.map(function (t) { return cEmp2Name[t.idx]; });
      var subNameCheck = checkUniformNames_(subNames, ctx.timeZone);

      var ownNameCheck = null;
      var ownDateCheck = null;
      if (targets.ownRows.length > 0) {
        var ownNames = targets.ownRows.map(function (t) { return cEmp1Name[t.idx]; });
        var ownDates = targets.ownRows.map(function (t) { return cHiringDate[t.idx]; });
        ownNameCheck = checkUniformNames_(ownNames, ctx.timeZone);
        ownDateCheck = checkUniformDates_(ownDates, ctx.timeZone);
      }

      var subOk =
        subNameCheck.uniform &&
        subNameCheck.sampleLoose === expectedLoose &&
        SFU.VACANT_RE.test(subNameCheck.distinct[0] || '');
      var ownOk =
        !ownNameCheck ||
        (ownNameCheck.uniform &&
          ownDateCheck.uniform &&
          SFU.VACANT_RE.test(ownNameCheck.distinct[0] || ''));

      if (!subOk || !ownOk) {
        throw apiError(
          'CONFLICT',
          'DM position changed or target rows have mixed values. Nothing was written.',
          undefined,
          {
            names: subNameCheck.distinct,
            hiringDates: ownDateCheck ? ownDateCheck.distinct : [],
            ownNames: ownNameCheck ? ownNameCheck.distinct : [],
            ownHiringDates: ownDateCheck ? ownDateCheck.distinct : [],
          },
        );
      }

      previousName = subNameCheck.sampleRaw;
      if (ownNameCheck) {
        previousOwnName = ownNameCheck.sampleRaw;
        previousOwnHiringDate = ownDateCheck.sampleRaw;
      }

      var subA1s = targets.subRows.map(function (t) { return colToA1_(ctx.colMap.Emp2Name, t.row1); });
      ctx.sheet.getRangeList(subA1s).setValue(toCellValue(cleanName));
      rowsWritten = targets.subRows.length;

      if (targets.ownRows.length > 0) {
        var ownNameA1s = targets.ownRows.map(function (t) { return colToA1_(ctx.colMap.Emp1Name, t.row1); });
        var ownDateA1s = targets.ownRows.map(function (t) { return colToA1_(ctx.colMap.HiringDate, t.row1); });
        ctx.sheet.getRangeList(ownNameA1s).setValue(toCellValue(cleanName));
        ctx.sheet.getRangeList(ownDateA1s).setValue(toCellValue(writtenHiringDate));
        rowsWritten += targets.ownRows.length;
      }
    }

    var now = new Date().toISOString();
    var hireId = Utilities.getUuid();
    var structureMonth = detectStructureMonthFromCtx_(ctx);
    var record = {
      hireId: hireId,
      positionUsername: targetNorm,
      level: serverLevel,
      employeeName: cleanName,
      sheetName: cleanName,
      previousName: previousName,
      previousHiringDate: previousHiringDate,
      previousOwnName: previousOwnName,
      previousOwnHiringDate: previousOwnHiringDate,
      writtenHiringDate: writtenHiringDate,
      hiringDate: hiringDate,
      salaryEGP: salary,
      yearsOfExperience: yearsOfExperience,
      status: 'active',
      createdAt: now,
      updatedAt: now,
      structureMonth: structureMonth,
    };
    appendHireRow_(ss, record);
    SpreadsheetApp.flush();
    previousVersion = getDataVersion_();
    newVersion = bumpDataVersion_();

    hireRaw = {
      hireId: hireId,
      positionUsername: targetNorm,
      level: serverLevel,
      employeeName: cleanName,
      sheetName: cleanName,
      previousNameRaw: encodeTyped(previousName),
      previousHiringDateRaw: encodeTyped(previousHiringDate),
      previousOwnNameRaw: encodeTyped(previousOwnName),
      previousOwnHiringDateRaw: encodeTyped(previousOwnHiringDate),
      writtenHiringDateRaw: encodeTyped(writtenHiringDate),
      hiringDate: hiringDate,
      salaryEGP: salary,
      yearsOfExperience: yearsOfExperience,
      status: 'active',
      createdAt: now,
      updatedAt: now,
      structureMonth: structureMonth,
    };
  } finally {
    lock.releaseLock();
  }

  return {
    hire: serializeHireRow_(hireRaw, true),
    previousVersion: previousVersion,
    version: newVersion,
    cacheRebuilt: false,
    rowsWritten: rowsWritten,
    writtenHiringDateText: writtenHiringDateText,
  };
}

function handleRemoveHire_(ss, params) {
  var hireId = params && typeof params.hireId === 'string' ? params.hireId.trim() : '';
  if (!hireId) {
    throw apiError('VALIDATION_ERROR', 'hireId is required.', 'hireId');
  }

  var lock = LockService.getScriptLock();
  if (!lock.tryLock(SFU.LOCK_WAIT_MS)) {
    throw apiError('SERVER_ERROR', 'Could not acquire write lock. Please retry.');
  }

  var previousVersion;
  var newVersion;
  var updatedHireRaw;
  var restoredNameText = '';
  var restoredHiringDateText = '';
  var restoredOwnNameText = '';
  var restoredOwnHiringDateText = '';

  try {
    var all = readAllHiresRaw_(ss);
    var found = null;
    for (var i = 0; i < all.length; i++) {
      if (all[i].hireId === hireId) {
        found = all[i];
        break;
      }
    }
    if (!found) {
      throw apiError('NOT_FOUND', 'Hire record not found.');
    }
    if (found.status !== 'active') {
      throw apiError('CONFLICT', 'Hire is already ' + found.status + '.');
    }

    var ctx = getFFWriteContext_(ss);
    var level = found.level;
    var targetNorm = found.positionUsername;
    var prevNameVal = decodeTyped(found.previousNameRaw);
    var prevDateVal = decodeTyped(found.previousHiringDateRaw);
    var prevOwnNameVal = decodeTyped(found.previousOwnNameRaw);
    var prevOwnDateVal = decodeTyped(found.previousOwnHiringDateRaw);
    restoredNameText = cellToString(prevNameVal, 'text', ctx.timeZone);
    restoredHiringDateText = isEmptyCell_(prevDateVal) ? '' : cellToString(prevDateVal, 'day', ctx.timeZone);
    restoredOwnNameText = cellToString(prevOwnNameVal, 'text', ctx.timeZone);
    restoredOwnHiringDateText = isEmptyCell_(prevOwnDateVal) ? '' : cellToString(prevOwnDateVal, 'day', ctx.timeZone);
    var targets = findTargetRows_(ctx, targetNorm, level);
    var cEmp1Name = ctx.cols[ctx.colMap.Emp1Name];
    var cEmp2Name = ctx.cols[ctx.colMap.Emp2Name];
    var cHiringDate = ctx.cols[ctx.colMap.HiringDate];

    var expectedLoose = looseName(found.sheetName);
    var writtenDateVal = decodeTyped(found.writtenHiringDateRaw);
    var expectedDateNorm = isEmptyCell_(writtenDateVal)
      ? ''
      : cellToString(writtenDateVal, 'day', ctx.timeZone);

    if (level === 'Rep') {
      if (targets.repRows.length === 0) {
        throw apiError('CONFLICT', 'Rep position is no longer in FFAllocation.');
      }
      var repNames = targets.repRows.map(function (t) { return cEmp1Name[t.idx]; });
      var repDates = targets.repRows.map(function (t) { return cHiringDate[t.idx]; });
      var rnc = checkUniformNames_(repNames, ctx.timeZone);
      var rdc = checkUniformDates_(repDates, ctx.timeZone);
      if (
        !rnc.uniform ||
        rnc.sampleLoose !== expectedLoose ||
        !rdc.uniform ||
        rdc.sampleNorm !== expectedDateNorm
      ) {
        throw apiError(
          'CONFLICT',
          'Cells changed after this hire was saved. Cannot undo automatically.',
          undefined,
          { names: rnc.distinct, hiringDates: rdc.distinct },
        );
      }

      restoreRangeList_(
        ctx.sheet,
        targets.repRows.map(function (t) { return colToA1_(ctx.colMap.Emp1Name, t.row1); }),
        decodeTyped(found.previousNameRaw),
      );
      restoreRangeList_(
        ctx.sheet,
        targets.repRows.map(function (t) { return colToA1_(ctx.colMap.HiringDate, t.row1); }),
        decodeTyped(found.previousHiringDateRaw),
      );
    } else if (level === 'DM') {
      if (targets.subRows.length === 0) {
        throw apiError('CONFLICT', 'DM subordinate rows are no longer in FFAllocation.');
      }
      var subNames = targets.subRows.map(function (t) { return cEmp2Name[t.idx]; });
      var snc = checkUniformNames_(subNames, ctx.timeZone);

      var onc = null;
      var odc = null;
      if (targets.ownRows.length > 0) {
        var ownNames = targets.ownRows.map(function (t) { return cEmp1Name[t.idx]; });
        var ownDates = targets.ownRows.map(function (t) { return cHiringDate[t.idx]; });
        onc = checkUniformNames_(ownNames, ctx.timeZone);
        odc = checkUniformDates_(ownDates, ctx.timeZone);
      }

      var subMatch = snc.uniform && snc.sampleLoose === expectedLoose;
      var ownMatch =
        !onc ||
        (onc.uniform &&
          onc.sampleLoose === expectedLoose &&
          odc.uniform &&
          odc.sampleNorm === expectedDateNorm);

      if (!subMatch || !ownMatch) {
        throw apiError(
          'CONFLICT',
          'DM cells changed after this hire was saved. Cannot undo automatically.',
          undefined,
          {
            names: snc.distinct,
            hiringDates: odc ? odc.distinct : [],
            ownNames: onc ? onc.distinct : [],
            ownHiringDates: odc ? odc.distinct : [],
          },
        );
      }

      restoreRangeList_(
        ctx.sheet,
        targets.subRows.map(function (t) { return colToA1_(ctx.colMap.Emp2Name, t.row1); }),
        decodeTyped(found.previousNameRaw),
      );
      if (targets.ownRows.length > 0) {
        restoreRangeList_(
          ctx.sheet,
          targets.ownRows.map(function (t) { return colToA1_(ctx.colMap.Emp1Name, t.row1); }),
          decodeTyped(found.previousOwnNameRaw),
        );
        restoreRangeList_(
          ctx.sheet,
          targets.ownRows.map(function (t) { return colToA1_(ctx.colMap.HiringDate, t.row1); }),
          decodeTyped(found.previousOwnHiringDateRaw),
        );
      }
    } else {
      throw apiError('VALIDATION_ERROR', 'Unsupported hire level: ' + level, 'level');
    }

    var now = new Date().toISOString();
    updateHireStatus_(ss, found.rowNumber, 'removed', now);
    SpreadsheetApp.flush();
    previousVersion = getDataVersion_();
    newVersion = bumpDataVersion_();

    updatedHireRaw = Object.assign({}, found, { status: 'removed', updatedAt: now });
  } finally {
    lock.releaseLock();
  }

  return {
    hire: serializeHireRow_(updatedHireRaw, true),
    previousVersion: previousVersion,
    version: newVersion,
    cacheRebuilt: false,
    restoredNameText: restoredNameText,
    restoredHiringDateText: restoredHiringDateText,
    restoredOwnNameText: restoredOwnNameText,
    restoredOwnHiringDateText: restoredOwnHiringDateText,
  };
}

function handleCloseHire_(ss, params) {
  var hireId = params && typeof params.hireId === 'string' ? params.hireId.trim() : '';
  if (!hireId) {
    throw apiError('VALIDATION_ERROR', 'hireId is required.', 'hireId');
  }

  var lock = LockService.getScriptLock();
  if (!lock.tryLock(SFU.LOCK_WAIT_MS)) {
    throw apiError('SERVER_ERROR', 'Could not acquire write lock. Please retry.');
  }

  try {
    var all = readAllHiresRaw_(ss);
    var found = null;
    for (var i = 0; i < all.length; i++) {
      if (all[i].hireId === hireId) {
        found = all[i];
        break;
      }
    }
    if (!found) {
      throw apiError('NOT_FOUND', 'Hire record not found.');
    }
    if (found.status !== 'active') {
      throw apiError('CONFLICT', 'Hire is already ' + found.status + '.');
    }

    var now = new Date().toISOString();
    updateHireStatus_(ss, found.rowNumber, 'closed', now);
    SpreadsheetApp.flush();

    var updatedHireRaw = Object.assign({}, found, { status: 'closed', updatedAt: now });
    return {
      hire: serializeHireRow_(updatedHireRaw, true),
      version: getDataVersion_(),
    };
  } finally {
    lock.releaseLock();
  }
}

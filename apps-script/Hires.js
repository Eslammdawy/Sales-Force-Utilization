/**
 * Manages the Hires tab (created automatically on first write or read).
 * Undo columns are hidden for tidiness only — NOT for security.
 */

function hiresColIndex_(headerName) {
  return SFU.HIRES_HEADERS.indexOf(headerName);
}

function getOrCreateHiresSheet_(ss) {
  var sheet = ss.getSheetByName(SFU.HIRES_SHEET);
  if (sheet) return sheet;

  sheet = ss.insertSheet(SFU.HIRES_SHEET);
  sheet.getRange(1, 1, 1, SFU.HIRES_HEADERS.length).setValues([SFU.HIRES_HEADERS]);
  if (typeof sheet.setFrozenRows === 'function') {
    sheet.setFrozenRows(1);
  }
  if (typeof sheet.hideColumns === 'function') {
    for (var i = 0; i < SFU.HIRES_UNDO_HEADERS.length; i++) {
      var idx = hiresColIndex_(SFU.HIRES_UNDO_HEADERS[i]);
      if (idx >= 0) sheet.hideColumns(idx + 1);
    }
  }
  return sheet;
}

function formatIsoDate_(value, timeZone) {
  if (value === null || value === undefined || value === '') return '';
  if (isDateValue_(value)) return Utilities.formatDate(value, timeZone, 'yyyy-MM-dd');
  var s = String(value).trim();
  if (/^\d{8}$/.test(s)) return s.slice(0, 4) + '-' + s.slice(4, 6) + '-' + s.slice(6, 8);
  return s;
}

function formatIsoTimestamp_(value) {
  if (value === null || value === undefined || value === '') return '';
  if (isDateValue_(value)) return value.toISOString();
  return String(value).trim();
}

/**
 * Reads all rows from the Hires tab, including row numbers and raw encoded undo strings.
 * Returns [] if the Hires tab does not exist yet.
 */
function readAllHiresRaw_(ss) {
  var sheet = ss.getSheetByName(SFU.HIRES_SHEET);
  if (!sheet) return [];
  var lastRow = sheet.getLastRow();
  if (lastRow <= 1) return [];

  var timeZone = ss.getSpreadsheetTimeZone();
  var headerRow = sheet.getRange(1, 1, 1, Math.max(sheet.getLastColumn(), SFU.HIRES_HEADERS.length)).getValues()[0];
  var hIdx = buildHeaderIndex(headerRow, timeZone);
  var numCols = SFU.HIRES_HEADERS.length;
  var values = sheet.getRange(2, 1, lastRow - 1, Math.max(sheet.getLastColumn(), numCols)).getValues();

  function get(row, name) {
    var c = hIdx[name];
    return c === undefined ? '' : row[c];
  }

  var out = [];
  for (var r = 0; r < values.length; r++) {
    var row = values[r];
    var hireId = cellToString(get(row, 'hireId'), 'text', timeZone);
    if (!hireId) continue;

    out.push({
      rowNumber: r + 2,
      hireId: hireId,
      positionUsername: normalizeKey(get(row, 'positionUsername')),
      level: cellToString(get(row, 'level'), 'text', timeZone),
      employeeName: cellToString(get(row, 'employeeName'), 'text', timeZone),
      sheetName: cellToString(get(row, 'sheetName'), 'text', timeZone),
      previousNameRaw: get(row, 'previousName'),
      previousHiringDateRaw: get(row, 'previousHiringDate'),
      previousOwnNameRaw: get(row, 'previousOwnName'),
      previousOwnHiringDateRaw: get(row, 'previousOwnHiringDate'),
      writtenHiringDateRaw: get(row, 'writtenHiringDate'),
      hiringDate: formatIsoDate_(get(row, 'hiringDate'), timeZone),
      salaryEGP: cellToNumber(get(row, 'salaryEGP'), timeZone),
      yearsOfExperience: cellToNumber(get(row, 'yearsOfExperience'), timeZone),
      status: cellToString(get(row, 'status'), 'text', timeZone) || 'active',
      createdAt: formatIsoTimestamp_(get(row, 'createdAt')),
      updatedAt: formatIsoTimestamp_(get(row, 'updatedAt')),
      structureMonth: cellToString(get(row, 'structureMonth'), 'text', timeZone),
    });
  }
  return out;
}

/** Formats a raw hire row for API response, stripping sensitive fields for viewer. */
function serializeHireRow_(raw, includeSensitive) {
  var obj = {
    hireId: raw.hireId,
    positionUsername: raw.positionUsername,
    level: raw.level,
    employeeName: raw.employeeName,
    sheetName: raw.sheetName,
    hiringDate: raw.hiringDate,
    yearsOfExperience: raw.yearsOfExperience,
    status: raw.status,
    createdAt: raw.createdAt,
    updatedAt: raw.updatedAt,
    structureMonth: raw.structureMonth || '',
  };
  if (includeSensitive) {
    obj.salaryEGP = raw.salaryEGP;
    obj.previousName = decodeTyped(raw.previousNameRaw);
    obj.previousHiringDate = decodeTyped(raw.previousHiringDateRaw);
    obj.previousOwnName = decodeTyped(raw.previousOwnNameRaw);
    obj.previousOwnHiringDate = decodeTyped(raw.previousOwnHiringDateRaw);
    obj.writtenHiringDate = decodeTyped(raw.writtenHiringDateRaw);
  }
  return obj;
}

function readAllHires_(ss, includeSensitive) {
  var rows = readAllHiresRaw_(ss);
  var out = new Array(rows.length);
  for (var i = 0; i < rows.length; i++) {
    out[i] = serializeHireRow_(rows[i], includeSensitive);
  }
  return out;
}

function appendHireRow_(ss, data) {
  var sheet = getOrCreateHiresSheet_(ss);
  var timeZone = ss.getSpreadsheetTimeZone();
  var headerWidth = Math.max(sheet.getLastColumn(), SFU.HIRES_HEADERS.length);
  var headerRow = sheet.getRange(1, 1, 1, headerWidth).getValues()[0];
  var hIdx = buildHeaderIndex(headerRow, timeZone);
  if (hIdx['structureMonth'] === undefined) {
    var structMonthCol = hiresColIndex_('structureMonth');
    if (structMonthCol >= 0) {
      sheet.getRange(1, structMonthCol + 1).setValue('structureMonth');
    }
  }
  var rowValues = [
    toCellValue(data.hireId),
    toCellValue(data.positionUsername),
    toCellValue(data.level),
    toCellValue(data.employeeName),
    toCellValue(data.sheetName),
    toCellValue(encodeTyped(data.previousName)),
    toCellValue(encodeTyped(data.previousHiringDate)),
    toCellValue(encodeTyped(data.previousOwnName)),
    toCellValue(encodeTyped(data.previousOwnHiringDate)),
    toCellValue(encodeTyped(data.writtenHiringDate)),
    toCellValue(data.hiringDate),
    data.salaryEGP,
    data.yearsOfExperience,
    toCellValue(data.status),
    toCellValue(data.createdAt),
    toCellValue(data.updatedAt),
    toCellValue(data.structureMonth || ''),
  ];
  var targetRow = sheet.getLastRow() + 1;
  sheet.getRange(targetRow, 1, 1, SFU.HIRES_HEADERS.length).setValues([rowValues]);
  return targetRow;
}

function updateHireStatus_(ss, rowNumber, newStatus, updatedAt) {
  var sheet = getOrCreateHiresSheet_(ss);
  var timeZone = ss.getSpreadsheetTimeZone();
  var headerRow = sheet.getRange(1, 1, 1, Math.max(sheet.getLastColumn(), SFU.HIRES_HEADERS.length)).getValues()[0];
  var hIdx = buildHeaderIndex(headerRow, timeZone);
  var statusCol = hIdx['status'];
  var updatedCol = hIdx['updatedAt'];
  if (statusCol === undefined || updatedCol === undefined) {
    throw apiError('SERVER_ERROR', 'Hires tab is missing status or updatedAt column.');
  }
  sheet.getRange(rowNumber, statusCol + 1).setValue(toCellValue(newStatus));
  sheet.getRange(rowNumber, updatedCol + 1).setValue(toCellValue(updatedAt));
}

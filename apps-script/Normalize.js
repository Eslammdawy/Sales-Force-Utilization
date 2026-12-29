/**
 * Cell normalization. Output must equal cellToString / cellToNumber in
 * src/domain/parseExcel.ts so the sync path and the Excel path agree.
 */

function isDateValue_(value) {
  return Object.prototype.toString.call(value) === '[object Date]' && !isNaN(value.getTime());
}

/** Days since 1899-12-30 in the given time zone (what Excel stores for dates). */
function dateToSerial_(date, timeZone) {
  var ymd = Utilities.formatDate(date, timeZone, 'yyyy-MM-dd').split('-');
  var utc = Date.UTC(Number(ymd[0]), Number(ymd[1]) - 1, Number(ymd[2]));
  return Math.round((utc - Date.UTC(1899, 11, 30)) / 86400000);
}

/**
 * @param {*} value raw value from getValues()
 * @param {string} kind text | number | month | day
 * @param {string} timeZone spreadsheet time zone
 */
function cellToString(value, kind, timeZone) {
  if (value === null || value === undefined) return '';
  if (isDateValue_(value)) {
    if (kind === 'month') return Utilities.formatDate(value, timeZone, 'yyyyMM');
    if (kind === 'day') return Utilities.formatDate(value, timeZone, 'yyyyMMdd');
    return String(dateToSerial_(value, timeZone));
  }
  if (typeof value === 'string') return value.trim();
  if (typeof value === 'number') {
    if (!isFinite(value)) return '';
    if (Math.floor(value) === value) return value.toFixed(0);
    return String(value).trim();
  }
  if (typeof value === 'boolean') return value ? 'true' : 'false';
  return String(value).trim();
}

function cellToNumber(value, timeZone) {
  if (value === null || value === undefined || value === '') return 0;
  if (typeof value === 'number') return isFinite(value) ? value : 0;
  if (isDateValue_(value)) return dateToSerial_(value, timeZone);
  var cleaned = String(value).trim().replace(/,/g, '');
  if (!cleaned) return 0;
  var parsed = Number(cleaned);
  return isFinite(parsed) ? parsed : 0;
}

/** Header name -> 0-based column index (first occurrence, trimmed). */
function buildHeaderIndex(headerRow, timeZone) {
  var map = {};
  for (var i = 0; i < headerRow.length; i++) {
    var h = cellToString(headerRow[i], 'text', timeZone);
    if (h && !Object.prototype.hasOwnProperty.call(map, h)) map[h] = i;
  }
  return map;
}

/**
 * Reads the given 0-based columns of rows 2..lastRow. Contiguous columns are
 * read with one getValues() call. Returns { colIndex: values[] }.
 */
function readColumns(sheet, colIndexes, lastRow) {
  var out = {};
  var numRows = lastRow - 1;
  if (numRows <= 0) {
    colIndexes.forEach(function (c) { out[c] = []; });
    return out;
  }
  var sorted = colIndexes.slice().sort(function (a, b) { return a - b; });
  var unique = sorted.filter(function (c, i) { return i === 0 || sorted[i - 1] !== c; });
  var runs = [];
  unique.forEach(function (c) {
    var last = runs[runs.length - 1];
    if (last && c === last.end + 1) last.end = c;
    else runs.push({ start: c, end: c });
  });
  runs.forEach(function (run) {
    var width = run.end - run.start + 1;
    var block = sheet.getRange(2, run.start + 1, numRows, width).getValues();
    for (var w = 0; w < width; w++) {
      var col = new Array(numRows);
      for (var r = 0; r < numRows; r++) col[r] = block[r][w];
      out[run.start + w] = col;
    }
  });
  return out;
}

/** Type-preserving encoding for undo values stored in the Hires tab. */
function encodeTyped(value) {
  if (value === null || value === undefined || value === '') return JSON.stringify({ t: 'e' });
  if (isDateValue_(value)) return JSON.stringify({ t: 'd', v: value.toISOString() });
  if (typeof value === 'number') return JSON.stringify({ t: 'n', v: value });
  if (typeof value === 'boolean') return JSON.stringify({ t: 'b', v: value });
  return JSON.stringify({ t: 's', v: String(value) });
}

function decodeTyped(text) {
  if (text === null || text === undefined || text === '') return '';
  var obj;
  try {
    obj = JSON.parse(String(text));
  } catch (e) {
    return String(text);
  }
  if (!obj || typeof obj !== 'object') return String(text);
  if (obj.t === 'e') return '';
  if (obj.t === 'd') return new Date(obj.v);
  if (obj.t === 'n') return Number(obj.v);
  if (obj.t === 'b') return Boolean(obj.v);
  return String(obj.v);
}

/**
 * Prepares a value for setValue() so Sheets stores it with the same type.
 * Strings that Sheets would turn into numbers/dates/booleans get a leading
 * apostrophe (stored as plain text; getValues() returns the string).
 */
function toCellValue(value) {
  if (value === null || value === undefined) return '';
  if (typeof value !== 'string') return value;
  if (value === '') return '';
  if (/^[\s\d.,:\/+\-%$eE]+$/.test(value) || /^(true|false)$/i.test(value.trim())) {
    return "'" + value;
  }
  return value;
}

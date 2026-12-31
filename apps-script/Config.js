/**
 * Shared configuration. Mirrors src/config/sfuConfig.ts — keep both in sync.
 * No spreadsheet ID, URL, key or personal data belongs in this folder.
 */
var SFU = {
  FF_SHEET: 'FFAllocation',
  SALES_SHEETS: ['Sales', 'Raw Data'],
  HIRES_SHEET: 'Hires',
  VACANT_RE: /vac/i,
  // Lower-cased, trimmed. Must match EXCLUDED_BUM_NAMES in src/config/sfuConfig.ts.
  EXCLUDED_BUM_NAMES: ['bum_others', 'mohamrd amin', 'khalid tawfeek'],
  // Lower-cased, trimmed. Must match EXCLUDED_LINES in src/config/sfuConfig.ts.
  EXCLUDED_LINES: ['non_promoted'],
  // Must match IGNORED_EMPLOYEE_NAME_PATTERN in src/config/sfuConfig.ts.
  IGNORED_EMPLOYEE_NAME_RE: /unknown|others|dummy/i,
  CACHE_SCHEMA_VERSION: 2,

  // kind: text | number | month (Date cells -> YYYYMM) | day (Date cells -> YYYYMMDD)
  FF_COLUMNS: [
    { key: 'positionId', header: 'PositionID', kind: 'text' },
    { key: 'position', header: 'Position', kind: 'text', optional: true },
    { key: 'brickId', header: 'BrickID', kind: 'text' },
    { key: 'brick', header: 'Brick', kind: 'text' },
    { key: 'line', header: 'Line', kind: 'text' },
    { key: 'share', header: 'Share', kind: 'number' },
    { key: 'date', header: 'Date', kind: 'month' },
    { key: 'hiringDate', header: 'HiringDate', kind: 'day' },
    { key: 'emp1Code', header: 'Emp1Code', kind: 'text' },
    { key: 'emp1Name', header: 'Emp1Name', kind: 'text' },
    { key: 'emp1Username', header: 'Emp1Username', kind: 'text' },
    { key: 'emp2Name', header: 'Emp2Name', kind: 'text' },
    { key: 'emp2Username', header: 'Emp2Username', kind: 'text' },
    { key: 'emp3Name', header: 'Emp3Name', kind: 'text' },
    { key: 'emp3Username', header: 'Emp3Username', kind: 'text' },
    { key: 'emp4Name', header: 'Emp4Name', kind: 'text' },
    { key: 'emp4Username', header: 'Emp4Username', kind: 'text' },
    { key: 'emp5Name', header: 'Emp5Name', kind: 'text' },
    { key: 'emp5Username', header: 'Emp5Username', kind: 'text' },
  ],

  SALES_COLUMNS: [
    { key: 'l1Name', header: 'L1Name', kind: 'text', required: true },
    { key: 'l2Name', header: 'L2Name', kind: 'text', required: false },
    { key: 'l3Name', header: 'L3Name', kind: 'text', required: false },
    { key: 'l4Name', header: 'L4Name', kind: 'text', required: false },
    { key: 'l5Name', header: 'L5Name', kind: 'text', required: false },
    { key: 'l1PosName', header: 'L1PosName', kind: 'text', required: false },
    { key: 'l2PosName', header: 'L2PosName', kind: 'text', required: false },
    { key: 'employeeCode', header: 'EmployeeCode', kind: 'text', required: false },
    { key: 'lineName', header: 'LineName', kind: 'text', required: false },
    { key: 'brandName', header: 'BrandName', kind: 'text', required: true },
    { key: 'itemName', header: 'ItemName', kind: 'text', required: true },
    { key: 'targetValue', header: 'TargetValue', kind: 'number', required: true },
    { key: 'salesValue', header: 'SalesValue', kind: 'number', required: true },
    { key: 'date', header: 'Date', kind: 'month', required: true },
  ],

  HIRES_HEADERS: [
    'hireId',
    'positionUsername',
    'level',
    'employeeName',
    'sheetName',
    'previousName',
    'previousHiringDate',
    'previousOwnName',
    'previousOwnHiringDate',
    'writtenHiringDate',
    'hiringDate',
    'salaryEGP',
    'yearsOfExperience',
    'status',
    'createdAt',
    'updatedAt',
    'structureMonth',
  ],
  HIRES_UNDO_HEADERS: [
    'previousName',
    'previousHiringDate',
    'previousOwnName',
    'previousOwnHiringDate',
    'writtenHiringDate',
  ],

  CACHE_CHUNK_CHARS: 90000, // CacheService limit is 100 KB per value
  CACHE_TTL_SECONDS: 21600, // 6 hours (CacheService maximum)
  SNAPSHOT_FILE_NAME: 'sfu-snapshot-cache.txt',
  LOCK_WAIT_MS: 20000,

  // Separate historical sales spreadsheet (ID stored in Script Property HISTORY_SHEET_ID)
  HISTORY_STAGING_SHEET: 'Sheet1',
  HISTORY_DATA_SHEET: 'History',
  HISTORY_INDEX_SHEET: 'Index',
  HISTORY_MAX_MONTHS: 12,
  HISTORY_CACHE_TTL_SECONDS: 21600,
  HISTORY_CACHE_SCHEMA_VERSION: 1,
  HISTORY_PROP_SHEET_ID: 'HISTORY_SHEET_ID',
  HISTORY_PROP_VERSION: 'HISTORY_VERSION',
};

/** Error that is returned to the client as { ok:false, error }. */
function apiError(code, message, field, current) {
  var err = new Error(message);
  err.isApiError = true;
  err.code = code;
  if (field) err.field = field;
  if (current !== undefined) err.current = current;
  return err;
}

function normalizeKey(value) {
  return String(value === null || value === undefined ? '' : value).trim().toLowerCase();
}

/** Trim, collapse whitespace, lower-case: used to compare names. */
function looseName(value) {
  return String(value === null || value === undefined ? '' : value)
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

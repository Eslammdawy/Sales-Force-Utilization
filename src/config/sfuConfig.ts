export const EXCLUDED_BUM_NAMES = [
  'bum_others',
  'mohamrd amin',
  'khalid tawfeek',
] as const;

export const EXCLUDED_LINES = ['non_promoted'] as const;

export const IGNORED_EMPLOYEE_NAME_PATTERN = /unknown|others/i;

export const VACANT_PATTERN = /vac/i;

export const UTILIZATION_THRESHOLDS = {
  redBelow: 80,
  amberBelow: 90,
} as const;

export const ACHIEVEMENT_THRESHOLDS = {
  redBelow: 90,
  gaugeMax: 150,
} as const;

export const LEVEL_ORDER = ['BUM', 'LM', 'AM', 'DM', 'Rep'] as const;

export const REQUIRED_FF_SHEET = 'FFAllocation';
export const REQUIRED_SALES_SHEET = 'Raw Data';
export const ACCEPTED_SALES_SHEETS = ['Raw Data', 'Sales'] as const;

export const REQUIRED_FF_COLUMNS = [
  'PositionID',
  'BrickID',
  'Brick',
  'Line',
  'Share',
  'Date',
  'HiringDate',
  'Emp1Name',
  'Emp2Name',
  'Emp3Name',
  'Emp4Name',
  'Emp5Name',
  'Emp1Code',
  'Emp1Username',
  'Emp2Username',
  'Emp3Username',
  'Emp4Username',
  'Emp5Username',
] as const;

export const REQUIRED_SALES_COLUMNS = [
  'L1Name',
  'EmployeeCode',
  'LineName',
  'BrandName',
  'ItemName',
  'TargetValue',
  'SalesValue',
  'LastYearValue',
  'Date',
] as const;

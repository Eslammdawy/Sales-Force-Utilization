import * as XLSX from 'xlsx';
import {
  ACCEPTED_SALES_SHEETS,
  EXCLUDED_BUM_NAMES,
  EXCLUDED_LINES,
  IGNORED_EMPLOYEE_NAME_PATTERN,
  REQUIRED_FF_COLUMNS,
  REQUIRED_FF_SHEET,
  REQUIRED_SALES_COLUMNS,
  REQUIRED_SALES_SHEET,
} from '../config/sfuConfig.ts';
import type {
  AllocationRow,
  ParseFFResult,
  ParseSalesResult,
  SalesRow,
} from '../types/domain.ts';
import { validateRequiredColumns } from './schemas.ts';

const EXCLUDED_BUM_SET = new Set<string>(EXCLUDED_BUM_NAMES);
const EXCLUDED_LINE_SET = new Set<string>(EXCLUDED_LINES);

type CellKind = 'text' | 'month' | 'day';

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

function dateToSerial(date: Date): number {
  const utc = Date.UTC(date.getFullYear(), date.getMonth(), date.getDate());
  return Math.round((utc - Date.UTC(1899, 11, 30)) / 86400000);
}

function cellToString(value: unknown, kind: CellKind = 'text'): string {
  if (value === null || value === undefined) return '';
  if (value instanceof Date && !Number.isNaN(value.getTime())) {
    const y = value.getFullYear();
    const m = pad2(value.getMonth() + 1);
    const d = pad2(value.getDate());
    if (kind === 'month') return `${y}${m}`;
    if (kind === 'day') return `${y}${m}${d}`;
    return String(dateToSerial(value));
  }
  if (typeof value === 'string') return value.trim();
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) return '';
    // Avoid scientific notation for integer codes/dates
    if (Number.isInteger(value)) return value.toFixed(0);
    return String(value).trim();
  }
  if (typeof value === 'boolean') return value ? 'true' : 'false';
  return String(value).trim();
}

function cellToNumber(value: unknown): number {
  if (value === null || value === undefined || value === '') return 0;
  if (typeof value === 'number') {
    return Number.isFinite(value) ? value : 0;
  }
  if (value instanceof Date && !Number.isNaN(value.getTime())) {
    return dateToSerial(value);
  }
  const cleaned = String(value).trim().replace(/,/g, '');
  if (!cleaned) return 0;
  const parsed = Number(cleaned);
  return Number.isFinite(parsed) ? parsed : 0;
}

function buildHeaderIndex(rawHeaders: unknown[]): Map<string, number> {
  const map = new Map<string, number>();
  for (let i = 0; i < rawHeaders.length; i++) {
    const h = cellToString(rawHeaders[i]);
    if (h && !map.has(h)) {
      map.set(h, i);
    }
  }
  return map;
}

function detectDominantDate(dates: Map<string, number>): string | null {
  let bestDate: string | null = null;
  let bestCount = 0;
  for (const [date, count] of dates.entries()) {
    if (date && count > bestCount) {
      bestDate = date;
      bestCount = count;
    }
  }
  return bestDate;
}

export function parseFFAllocationBuffer(buffer: ArrayBuffer): ParseFFResult {
  const workbook = XLSX.read(buffer, {
    type: 'array',
    dense: true,
    cellDates: true,
    cellText: false,
    cellHTML: false,
    cellFormula: false,
  });
  const sheet = workbook.Sheets[REQUIRED_FF_SHEET];
  if (!sheet) {
    throw new Error(
      `Workbook is missing required sheet "${REQUIRED_FF_SHEET}". Found: ${workbook.SheetNames.join(', ')}`,
    );
  }

  const matrix = XLSX.utils.sheet_to_json<unknown[]>(sheet, {
    header: 1,
    defval: '',
    raw: true,
  });

  if (matrix.length === 0) {
    throw new Error(`Sheet "${REQUIRED_FF_SHEET}" is empty.`);
  }

  const headerRow = matrix[0] ?? [];
  const trimmedHeaders = headerRow.map((v) => cellToString(v));
  validateRequiredColumns(trimmedHeaders, REQUIRED_FF_COLUMNS, REQUIRED_FF_SHEET);

  const idx = buildHeaderIndex(headerRow);
  const col = (name: string): number => {
    const found = idx.get(name);
    if (found === undefined) {
      throw new Error(`Missing column "${name}" in "${REQUIRED_FF_SHEET}"`);
    }
    return found;
  };

  const iPositionId = col('PositionID');
  const iPosition = idx.get('Position');
  const iBrickId = col('BrickID');
  const iBrick = col('Brick');
  const iLine = col('Line');
  const iShare = col('Share');
  const iDate = col('Date');
  const iHiringDate = col('HiringDate');
  const iEmp1Code = col('Emp1Code');
  const iEmp1Name = col('Emp1Name');
  const iEmp1Username = col('Emp1Username');
  const iEmp2Name = col('Emp2Name');
  const iEmp2Username = col('Emp2Username');
  const iEmp3Name = col('Emp3Name');
  const iEmp3Username = col('Emp3Username');
  const iEmp4Name = col('Emp4Name');
  const iEmp4Username = col('Emp4Username');
  const iEmp5Name = col('Emp5Name');
  const iEmp5Username = col('Emp5Username');

  const rows: AllocationRow[] = [];
  const dateCounts = new Map<string, number>();
  const dmUsernameByPosition: Record<string, string> = {};
  let droppedEmptyEmp5Count = 0;
  const droppedExcludedBumCounts: Record<string, number> = {};
  let rawRowCount = 0;

  for (let r = 1; r < matrix.length; r++) {
    const raw = matrix[r];
    if (!raw || raw.length === 0) continue;
    rawRowCount++;

    const position = iPosition !== undefined ? cellToString(raw[iPosition]) : '';

    // Rule 1: Drop every row where Emp5Name is empty (keep DM/AM/LM position map)
    const emp5Name = cellToString(raw[iEmp5Name]);
    if (!emp5Name) {
      droppedEmptyEmp5Count++;
      const ownUser = cellToString(raw[iEmp1Username]);
      if (position && ownUser) {
        dmUsernameByPosition[position.toLowerCase()] = ownUser.toLowerCase();
      }
      continue;
    }

    // Rule 2: Drop rows where Emp5Name is in EXCLUDED_BUM_NAMES (trimmed, case-insensitive)
    const emp5Lower = emp5Name.toLowerCase();
    if (EXCLUDED_BUM_SET.has(emp5Lower)) {
      droppedExcludedBumCounts[emp5Name] =
        (droppedExcludedBumCounts[emp5Name] ?? 0) + 1;
      continue;
    }

    // Rule 3: Drop rows for excluded lines (e.g. Non_Promoted)
    const line = cellToString(raw[iLine]);
    if (EXCLUDED_LINE_SET.has(line.toLowerCase())) {
      continue;
    }

    // Rule 4: Drop rows where any level employee name or position contains Unknown, Others, or Dummy
    const emp1Name = cellToString(raw[iEmp1Name]);
    const emp2Name = cellToString(raw[iEmp2Name]);
    const emp3Name = cellToString(raw[iEmp3Name]);
    const emp4Name = cellToString(raw[iEmp4Name]);
    if (
      IGNORED_EMPLOYEE_NAME_PATTERN.test(emp1Name) ||
      IGNORED_EMPLOYEE_NAME_PATTERN.test(emp2Name) ||
      IGNORED_EMPLOYEE_NAME_PATTERN.test(emp3Name) ||
      IGNORED_EMPLOYEE_NAME_PATTERN.test(emp4Name) ||
      IGNORED_EMPLOYEE_NAME_PATTERN.test(emp5Name) ||
      (position && IGNORED_EMPLOYEE_NAME_PATTERN.test(position))
    ) {
      continue;
    }

    const date = cellToString(raw[iDate], 'month');
    if (date) {
      dateCounts.set(date, (dateCounts.get(date) ?? 0) + 1);
    }

    rows.push({
      positionId: cellToString(raw[iPositionId]),
      position,
      brickId: cellToString(raw[iBrickId]),
      brick: cellToString(raw[iBrick]),
      line,
      share: cellToNumber(raw[iShare]),
      date,
      hiringDate: cellToString(raw[iHiringDate], 'day'),
      emp1Code: cellToString(raw[iEmp1Code]),
      emp1Name,
      emp1Username: cellToString(raw[iEmp1Username]),
      emp2Name,
      emp2Username: cellToString(raw[iEmp2Username]),
      emp3Name,
      emp3Username: cellToString(raw[iEmp3Username]),
      emp4Name,
      emp4Username: cellToString(raw[iEmp4Username]),
      emp5Name,
      emp5Username: cellToString(raw[iEmp5Username]),
    });
  }

  return {
    rows,
    allocationMonth: detectDominantDate(dateCounts),
    rawRowCount,
    droppedEmptyEmp5Count,
    droppedExcludedBumCounts,
    dmUsernameByPosition,
  };
}

export function parseSalesBuffer(buffer: ArrayBuffer): ParseSalesResult {
  const workbook = XLSX.read(buffer, {
    type: 'array',
    dense: true,
    cellDates: true,
    cellText: false,
    cellHTML: false,
    cellFormula: false,
  });
  const matchedSheetName = ACCEPTED_SALES_SHEETS.find(
    (name) => workbook.Sheets[name] !== undefined,
  );
  const sheet = matchedSheetName ? workbook.Sheets[matchedSheetName] : undefined;
  const activeSheetName = matchedSheetName ?? REQUIRED_SALES_SHEET;
  if (!sheet) {
    throw new Error(
      `Workbook is missing required sheet "${REQUIRED_SALES_SHEET}" (or "Sales"). Found: ${workbook.SheetNames.join(', ')}`,
    );
  }

  const matrix = XLSX.utils.sheet_to_json<unknown[]>(sheet, {
    header: 1,
    defval: '',
    raw: true,
  });

  if (matrix.length === 0) {
    throw new Error(`Sheet "${activeSheetName}" is empty.`);
  }

  const headerRow = matrix[0] ?? [];
  const trimmedHeaders = headerRow.map((v) => cellToString(v));
  validateRequiredColumns(
    trimmedHeaders,
    REQUIRED_SALES_COLUMNS,
    activeSheetName,
  );

  const idx = buildHeaderIndex(headerRow);
  const col = (name: string): number => {
    const found = idx.get(name);
    if (found === undefined) {
      throw new Error(`Missing column "${name}" in "${activeSheetName}"`);
    }
    return found;
  };
  const optCol = (name: string): number | undefined => idx.get(name);

  const iL1Name = col('L1Name');
  const iL2Name = optCol('L2Name');
  const iL3Name = optCol('L3Name');
  const iL4Name = optCol('L4Name');
  const iL5Name = optCol('L5Name');
  const iL1PosName = optCol('L1PosName');
  const iL2PosName = optCol('L2PosName');
  const iEmployeeCode = optCol('EmployeeCode');
  const iLineName = optCol('LineName');
  const iBrandName = col('BrandName');
  const iItemName = col('ItemName');
  const iTargetValue = col('TargetValue');
  const iSalesValue = col('SalesValue');
  const iLastYearValue = optCol('LastYearValue');
  const iDate = col('Date');

  const rows: SalesRow[] = [];
  const dateCounts = new Map<string, number>();
  let rawRowCount = 0;

  for (let r = 1; r < matrix.length; r++) {
    const raw = matrix[r];
    if (!raw || raw.length === 0) continue;
    rawRowCount++;

    const date = cellToString(raw[iDate], 'month');
    if (date) {
      dateCounts.set(date, (dateCounts.get(date) ?? 0) + 1);
    }

    rows.push({
      l1Name: cellToString(raw[iL1Name]),
      l2Name: iL2Name !== undefined ? cellToString(raw[iL2Name]) : '',
      l3Name: iL3Name !== undefined ? cellToString(raw[iL3Name]) : '',
      l4Name: iL4Name !== undefined ? cellToString(raw[iL4Name]) : '',
      l5Name: iL5Name !== undefined ? cellToString(raw[iL5Name]) : '',
      l1PosName: iL1PosName !== undefined ? cellToString(raw[iL1PosName]) : '',
      l2PosName: iL2PosName !== undefined ? cellToString(raw[iL2PosName]) : '',
      employeeCode: iEmployeeCode !== undefined ? cellToString(raw[iEmployeeCode]) : '',
      lineName: iLineName !== undefined ? cellToString(raw[iLineName]) : '',
      brandName: cellToString(raw[iBrandName]),
      itemName: cellToString(raw[iItemName]),
      targetValue: cellToNumber(raw[iTargetValue]),
      salesValue: cellToNumber(raw[iSalesValue]),
      lastYearValue: iLastYearValue !== undefined ? cellToNumber(raw[iLastYearValue]) : 0,
      date,
    });
  }

  return {
    rows,
    salesMonth: detectDominantDate(dateCounts),
    rawRowCount,
  };
}

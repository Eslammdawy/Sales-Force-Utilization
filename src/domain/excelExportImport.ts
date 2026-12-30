import * as XLSX from 'xlsx';
import { LEVEL_ORDER } from '../config/sfuConfig.ts';
import type { DashboardMetricsResult } from './calculateMetrics.ts';
import { normalizeKey } from './buildOrgAndJoin.ts';
import { HireRecordSchema } from './schemas.ts';
import type {
  DataQualityReport,
  HireRecord,
  OrgLevel,
  ParsedDataset,
  ResolvedMonthPair,
} from '../types/domain.ts';

export type HiresImportMode = 'merge' | 'replace';

export interface ParsedHireImportRow {
  rowNumber: number;
  record: HireRecord;
  action: 'add' | 'update';
  salaryPreservedFromLocal: boolean;
}

export interface HireImportErrorRow {
  rowNumber: number;
  positionUsername: string;
  employeeName: string;
  reasons: string[];
}

export interface HiresImportPreview {
  sheetName: string;
  salaryColumnPresent: boolean;
  totalDataRows: number;
  validRows: ParsedHireImportRow[];
  errorRows: HireImportErrorRow[];
  willRemoveCount: number;
}

const LEVEL_INDEX: Record<OrgLevel, number> = {
  BUM: 0,
  LM: 1,
  AM: 2,
  DM: 3,
  Rep: 4,
};

const LEVEL_LOOKUP = new Map<string, OrgLevel>(
  LEVEL_ORDER.map((lvl) => [lvl.toLowerCase(), lvl]),
);

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

function cellToTrimmedString(value: unknown): string {
  if (value === null || value === undefined) return '';
  if (typeof value === 'string') return value.trim();
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) return '';
    if (Number.isInteger(value)) return value.toFixed(0);
    return String(value).trim();
  }
  if (typeof value === 'boolean') return value ? 'true' : 'false';
  return String(value).trim();
}

function parseBooleanCell(value: unknown): boolean {
  if (typeof value === 'boolean') return value;
  const s = cellToTrimmedString(value).toLowerCase();
  return s === 'true' || s === 'yes' || s === '1';
}

function parseHiringDateCell(value: unknown): string {
  if (value === null || value === undefined || value === '') return '';
  if (typeof value === 'number' && Number.isFinite(value)) {
    // 8-digit integer YYYYMMDD
    if (Number.isInteger(value) && value >= 19000101 && value <= 21001231) {
      const s = String(value);
      return `${s.slice(0, 4)}-${s.slice(4, 6)}-${s.slice(6, 8)}`;
    }
    // Excel serial date
    const decoded = XLSX.SSF.parse_date_code(value);
    if (decoded && decoded.y >= 1900 && decoded.y <= 2100) {
      return `${decoded.y}-${pad2(decoded.m)}-${pad2(decoded.d)}`;
    }
    return String(value);
  }
  const str = cellToTrimmedString(value);
  if (/^\d{8}$/.test(str)) {
    return `${str.slice(0, 4)}-${str.slice(4, 6)}-${str.slice(6, 8)}`;
  }
  return str;
}

function parseNumericCell(value: unknown): number | null {
  if (value === null || value === undefined || value === '') return null;
  if (typeof value === 'number') {
    return Number.isFinite(value) ? value : null;
  }
  const cleaned = cellToTrimmedString(value).replace(/,/g, '');
  if (!cleaned) return null;
  const num = Number(cleaned);
  return Number.isFinite(num) ? num : null;
}

function autoFitColumns(ws: XLSX.WorkSheet, rows: Array<Array<unknown>>): void {
  const maxCols = rows.reduce((max, r) => Math.max(max, r.length), 0);
  const cols: XLSX.ColInfo[] = [];
  for (let c = 0; c < maxCols; c++) {
    let best = 10;
    for (let r = 0; r < Math.min(rows.length, 200); r++) {
      const val = rows[r]?.[c];
      const len = val === null || val === undefined ? 0 : String(val).length;
      if (len + 2 > best) best = Math.min(len + 2, 48);
    }
    cols.push({ wch: best });
  }
  ws['!cols'] = cols;
}

export function buildHiresExportWorkbook(
  hires: HireRecord[],
  options: { includeSalaries: boolean; includeArchived: boolean },
): XLSX.WorkBook {
  const filtered = hires
    .filter((h) => (options.includeArchived ? true : !h.archived))
    .slice()
    .sort((a, b) => {
      const lvlDiff = LEVEL_INDEX[a.level] - LEVEL_INDEX[b.level];
      if (lvlDiff !== 0) return lvlDiff;
      return a.positionUsername.localeCompare(b.positionUsername);
    });

  const headers = options.includeSalaries
    ? [
        'positionUsername',
        'level',
        'employeeName',
        'hiringDate',
        'salaryEgp',
        'yearsOfExperience',
        'archived',
        'overrideAcceptedForMonth',
        'createdAt',
        'updatedAt',
      ]
    : [
        'positionUsername',
        'level',
        'employeeName',
        'hiringDate',
        'yearsOfExperience',
        'archived',
        'overrideAcceptedForMonth',
        'createdAt',
        'updatedAt',
      ];

  const aoa: Array<Array<unknown>> = [headers];
  for (const h of filtered) {
    if (options.includeSalaries) {
      aoa.push([
        h.positionUsername,
        h.level,
        h.employeeName,
        h.hiringDate,
        h.salaryEgp,
        h.yearsOfExperience,
        Boolean(h.archived),
        h.overrideAcceptedForMonth ?? '',
        h.createdAt,
        h.updatedAt,
      ]);
    } else {
      aoa.push([
        h.positionUsername,
        h.level,
        h.employeeName,
        h.hiringDate,
        h.yearsOfExperience,
        Boolean(h.archived),
        h.overrideAcceptedForMonth ?? '',
        h.createdAt,
        h.updatedAt,
      ]);
    }
  }

  const ws = XLSX.utils.aoa_to_sheet(aoa);
  autoFitColumns(ws, aoa);

  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Hires');
  return wb;
}

const REQUIRED_HIRE_IMPORT_COLS = [
  'positionusername',
  'level',
  'employeename',
  'hiringdate',
  'yearsofexperience',
] as const;

export function parseHiresImportBuffer(
  buffer: ArrayBuffer,
  existingHiresByUsername: Record<string, HireRecord>,
  mode: HiresImportMode,
): HiresImportPreview {
  const workbook = XLSX.read(buffer, { type: 'array', dense: true });
  if (workbook.SheetNames.length === 0) {
    throw new Error('The uploaded Excel file contains no sheets.');
  }

  const preferredName = workbook.SheetNames.find(
    (n) => n.trim().toLowerCase() === 'hires',
  );
  const sheetName = preferredName ?? workbook.SheetNames[0]!;
  const sheet = workbook.Sheets[sheetName];
  if (!sheet) {
    throw new Error(`Sheet "${sheetName}" could not be read.`);
  }

  const matrix = XLSX.utils.sheet_to_json<unknown[]>(sheet, {
    header: 1,
    defval: '',
    raw: true,
  });

  if (matrix.length === 0) {
    throw new Error(`Sheet "${sheetName}" is empty.`);
  }

  const headerRow = matrix[0] ?? [];
  const headerMap = new Map<string, number>();
  for (let i = 0; i < headerRow.length; i++) {
    const h = cellToTrimmedString(headerRow[i]).toLowerCase();
    if (h && !headerMap.has(h)) {
      headerMap.set(h, i);
    }
  }

  const missing = REQUIRED_HIRE_IMPORT_COLS.filter((c) => !headerMap.has(c));
  if (missing.length > 0) {
    throw new Error(
      `Sheet "${sheetName}" is missing required column(s): ${missing.join(', ')}`,
    );
  }

  const iPos = headerMap.get('positionusername')!;
  const iLevel = headerMap.get('level')!;
  const iName = headerMap.get('employeename')!;
  const iDate = headerMap.get('hiringdate')!;
  const iSalary = headerMap.get('salaryegp');
  const iExp = headerMap.get('yearsofexperience')!;
  const iArchived = headerMap.get('archived');
  const iOverride = headerMap.get('overrideacceptedformonth');
  const iCreated = headerMap.get('createdat');
  const iUpdated = headerMap.get('updatedat');

  const salaryColumnPresent = iSalary !== undefined;
  const now = new Date().toISOString();

  const seenUsernames = new Set<string>();
  const validRows: ParsedHireImportRow[] = [];
  const errorRows: HireImportErrorRow[] = [];
  let totalDataRows = 0;

  for (let r = 1; r < matrix.length; r++) {
    const raw = matrix[r];
    if (!raw || raw.length === 0) continue;

    // Skip completely empty rows
    const hasAnyValue = raw.some((cell) => cellToTrimmedString(cell) !== '');
    if (!hasAnyValue) continue;

    totalDataRows++;
    const rowNumber = r + 1;
    const rawPos = cellToTrimmedString(raw[iPos]);
    const positionUsername = normalizeKey(rawPos);
    const employeeName = cellToTrimmedString(raw[iName]);
    const rawLevel = cellToTrimmedString(raw[iLevel]);
    const normalizedLevel = LEVEL_LOOKUP.get(rawLevel.toLowerCase());
    const hiringDate = parseHiringDateCell(raw[iDate]);
    const expParsed = parseNumericCell(raw[iExp]);
    const reasons: string[] = [];

    if (!positionUsername) {
      reasons.push('Position username is required');
    } else if (seenUsernames.has(positionUsername)) {
      reasons.push('Duplicate positionUsername in file');
    } else {
      seenUsernames.add(positionUsername);
    }

    if (!normalizedLevel) {
      reasons.push(
        `Invalid level "${rawLevel || '(empty)'}" (expected one of: ${LEVEL_ORDER.join(', ')})`,
      );
    }

    const existing = positionUsername
      ? existingHiresByUsername[positionUsername]
      : undefined;

    let salaryEgp: number | null = null;
    let salaryPreservedFromLocal = false;

    const rawSalaryCell = iSalary !== undefined ? raw[iSalary] : undefined;
    const rawSalaryStr = cellToTrimmedString(rawSalaryCell);
    const salaryMissingOrRedacted =
      !salaryColumnPresent ||
      rawSalaryStr === '' ||
      /^redacted$/i.test(rawSalaryStr);

    if (salaryMissingOrRedacted) {
      if (
        existing &&
        Number.isFinite(existing.salaryEgp) &&
        existing.salaryEgp > 0
      ) {
        salaryEgp = existing.salaryEgp;
        salaryPreservedFromLocal = true;
      } else {
        reasons.push(
          'Salary (EGP) is required for new hires (export with "Include salaries" enabled for new records)',
        );
      }
    } else {
      const parsedSalary = parseNumericCell(rawSalaryCell);
      if (parsedSalary === null || parsedSalary <= 0) {
        reasons.push('Salary (EGP) must be a positive number');
      } else {
        salaryEgp = parsedSalary;
      }
    }

    if (expParsed === null) {
      reasons.push('Years of experience must be a number between 0 and 50');
    }

    const archived =
      iArchived !== undefined ? parseBooleanCell(raw[iArchived]) : false;
    const overrideAcceptedForMonth =
      iOverride !== undefined
        ? cellToTrimmedString(raw[iOverride]) || undefined
        : undefined;
    const createdAt =
      (iCreated !== undefined ? cellToTrimmedString(raw[iCreated]) : '') ||
      existing?.createdAt ||
      now;
    const updatedAt =
      (iUpdated !== undefined ? cellToTrimmedString(raw[iUpdated]) : '') || now;

    if (
      reasons.length > 0 ||
      !normalizedLevel ||
      salaryEgp === null ||
      expParsed === null
    ) {
      // Run schema check to capture any extra name/date issues
      const extraCheck = HireRecordSchema.safeParse({
        positionUsername: positionUsername || 'placeholder',
        level: normalizedLevel ?? 'Rep',
        employeeName,
        hiringDate,
        salaryEgp: salaryEgp ?? 1,
        yearsOfExperience: expParsed ?? 0,
        createdAt,
        updatedAt,
        ...(archived ? { archived: true } : {}),
        ...(overrideAcceptedForMonth ? { overrideAcceptedForMonth } : {}),
      });
      if (!extraCheck.success) {
        for (const issue of extraCheck.error.issues) {
          if (!reasons.includes(issue.message)) {
            reasons.push(issue.message);
          }
        }
      }
      errorRows.push({
        rowNumber,
        positionUsername: rawPos || '(blank)',
        employeeName: employeeName || '(blank)',
        reasons,
      });
      continue;
    }

    const candidate = {
      positionUsername,
      level: normalizedLevel,
      employeeName,
      hiringDate,
      salaryEgp,
      yearsOfExperience: expParsed,
      createdAt,
      updatedAt,
      archived,
      ...(overrideAcceptedForMonth ? { overrideAcceptedForMonth } : {}),
    };

    const validated = HireRecordSchema.safeParse(candidate);
    if (!validated.success) {
      errorRows.push({
        rowNumber,
        positionUsername: rawPos,
        employeeName: employeeName || '(blank)',
        reasons: validated.error.issues.map((i) => i.message),
      });
      continue;
    }

    validRows.push({
      rowNumber,
      record: validated.data,
      action: existing ? 'update' : 'add',
      salaryPreservedFromLocal,
    });
  }

  let willRemoveCount = 0;
  if (mode === 'replace') {
    const incomingSet = new Set(validRows.map((v) => v.record.positionUsername));
    for (const existingKey of Object.keys(existingHiresByUsername)) {
      if (!incomingSet.has(existingKey)) {
        willRemoveCount++;
      }
    }
  }

  return {
    sheetName,
    salaryColumnPresent,
    totalDataRows,
    validRows,
    errorRows,
    willRemoveCount,
  };
}

function buildUnmatchedL4SheetRows(
  report: DataQualityReport,
): Array<Array<unknown>> {
  const rows: Array<Array<unknown>> = [
    [
      'Group (L4 / Fallback)',
      'Row Count',
      'Target Value',
      'Sales Value',
      'Last Year Value',
      '% of Unmatched Sales',
    ],
  ];
  let totalRows = 0;
  let totalTarget = 0;
  let totalSales = 0;
  let totalLy = 0;

  for (const item of report.unmatchedByL4) {
    totalRows += item.rowCount;
    totalTarget += item.targetValue;
    totalSales += item.salesValue;
    totalLy += item.lastYearValue;
    const pct =
      report.unmatchedSalesValue !== 0
        ? (item.salesValue / report.unmatchedSalesValue) * 100
        : 0;
    rows.push([
      item.groupName,
      item.rowCount,
      item.targetValue,
      item.salesValue,
      item.lastYearValue,
      Number(pct.toFixed(2)),
    ]);
  }

  rows.push([
    'TOTAL',
    totalRows,
    totalTarget,
    totalSales,
    totalLy,
    totalSales !== 0 ? 100 : 0,
  ]);
  return rows;
}

function buildUnmatchedRawSheetRows(
  report: DataQualityReport,
): Array<Array<unknown>> {
  const rows: Array<Array<unknown>> = [
    [
      'L1Name',
      'L1PosName',
      'L2Name',
      'L3Name',
      'L4Name',
      'L5Name',
      'EmployeeCode',
      'LineName',
      'BrandName',
      'ItemName',
      'TargetValue',
      'SalesValue',
      'LastYearValue',
      'Date',
    ],
  ];
  for (const r of report.unmatchedSalesRows) {
    rows.push([
      r.l1Name,
      r.l1PosName ?? '',
      r.l2Name,
      r.l3Name,
      r.l4Name,
      r.l5Name ?? '',
      r.employeeCode,
      r.lineName,
      r.brandName,
      r.itemName,
      r.targetValue,
      r.salesValue,
      r.lastYearValue,
      r.date,
    ]);
  }
  return rows;
}

export function buildUnmatchedSalesWorkbook(
  report: DataQualityReport,
): XLSX.WorkBook {
  const wb = XLSX.utils.book_new();

  const l4Rows = buildUnmatchedL4SheetRows(report);
  const l4Ws = XLSX.utils.aoa_to_sheet(l4Rows);
  autoFitColumns(l4Ws, l4Rows);
  XLSX.utils.book_append_sheet(wb, l4Ws, 'L4 Summary');

  const rawRows = buildUnmatchedRawSheetRows(report);
  const rawWs = XLSX.utils.aoa_to_sheet(rawRows);
  autoFitColumns(rawWs, rawRows);
  XLSX.utils.book_append_sheet(wb, rawWs, 'Unmatched Rows');

  return wb;
}

export function buildFullDataQualityWorkbook(
  report: DataQualityReport,
): XLSX.WorkBook {
  const wb = XLSX.utils.book_new();

  // Sheet 1: Overview
  const overviewRows: Array<Array<unknown>> = [
    ['Metric', 'Value'],
    ['Allocation Month', report.allocationMonth ?? '—'],
    ['Sales Month', report.salesMonth ?? '—'],
    ['Month Mismatch', report.monthMismatch ? 'Yes' : 'No'],
    ['Raw Allocation Rows', report.rawAllocationRowCount],
    ['Dropped Empty Emp5Name Rows', report.droppedEmptyEmp5Count],
    [
      'Dropped Excluded BUMs',
      Object.entries(report.droppedExcludedBumCounts)
        .map(([name, count]) => `${name}: ${count}`)
        .join('; ') || 'None',
    ],
    ['Kept Allocation Rows', report.keptAllocationRowCount],
    ['Zero-Share Allocation Rows', report.zeroShareRowsCount],
    ['Total Sales Rows', report.totalSalesRowCount],
    ['Matched by Position (L1PosName)', report.matchCounts.position],
    ['Added to Org Tree from Sales', report.matchCounts.salesAdded],
    ['Matched by Emp1Code', report.matchCounts.emp1Code],
    ['Matched by Emp1Username', report.matchCounts.emp1Username],
    ['Matched by Unique Non-Vacant Emp1Name', report.matchCounts.emp1Name],
    ['Unmatched Sales Rows', report.matchCounts.unmatched],
    ['Total Target Value', report.totalTargetValue],
    ['Matched Target Value', report.matchedTargetValue],
    ['Unmatched Target Value', report.unmatchedTargetValue],
    [
      'Matched Target %',
      report.matchedTargetPct !== null
        ? Number(report.matchedTargetPct.toFixed(2))
        : '—',
    ],
    ['Total Sales Value', report.totalSalesValue],
    ['Matched Sales Value', report.matchedSalesValue],
    ['Unmatched Sales Value', report.unmatchedSalesValue],
    [
      'Matched Sales %',
      report.matchedSalesPct !== null
        ? Number(report.matchedSalesPct.toFixed(2))
        : '—',
    ],
    ['Negative Sales (Returns) Rows', report.negativeSalesRowCount],
    ['Negative Sales (Returns) Total', report.negativeSalesTotal],
    ['Reps With No Sales Rows', report.repsWithNoSales.length],
    ['Shared Line-Brick Groups (>1 pos)', report.sharedLineBricks.length],
    [
      'Shared Line-Brick Groups != 100%',
      report.sharedLineBricks.filter((g) => !g.sumsTo100).length,
    ],
    [
      'Allocation-Only Lines',
      report.allocationOnlyLines.join(', ') || 'None',
    ],
    ['Sales-Only Lines', report.salesOnlyLines.join(', ') || 'None'],
    [],
    ['Unmatched by L4 Group'],
    ...buildUnmatchedL4SheetRows(report),
  ];
  const overviewWs = XLSX.utils.aoa_to_sheet(overviewRows);
  autoFitColumns(overviewWs, overviewRows);
  XLSX.utils.book_append_sheet(wb, overviewWs, 'Overview');

  // Sheet 2: Unmatched Sales
  const unmatchedRows = buildUnmatchedRawSheetRows(report);
  const unmatchedWs = XLSX.utils.aoa_to_sheet(unmatchedRows);
  autoFitColumns(unmatchedWs, unmatchedRows);
  XLSX.utils.book_append_sheet(wb, unmatchedWs, 'Unmatched Sales');

  // Sheet 3: Reps No Sales
  const repsRows: Array<Array<unknown>> = [
    ['Position Username', 'Display Name', 'Emp1Code', 'Lines', 'File Status'],
  ];
  for (const rep of report.repsWithNoSales) {
    repsRows.push([
      rep.positionUsername,
      rep.displayName,
      rep.emp1Code,
      rep.lines.join(', '),
      rep.isFileVacant ? 'Vacant' : 'Active',
    ]);
  }
  const repsWs = XLSX.utils.aoa_to_sheet(repsRows);
  autoFitColumns(repsWs, repsRows);
  XLSX.utils.book_append_sheet(wb, repsWs, 'Reps No Sales');

  // Sheet 4: Shared Bricks
  const sharedRows: Array<Array<unknown>> = [
    [
      'Line',
      'Brick ID',
      'Brick',
      'Position Count',
      'Share Sum %',
      'Sums to 100%',
      'Assigned Positions',
    ],
  ];
  for (const g of report.sharedLineBricks) {
    sharedRows.push([
      g.line,
      g.brickId,
      g.brick,
      g.positions.length,
      Number((g.shareSum * 100).toFixed(2)),
      g.sumsTo100 ? 'Yes' : 'No',
      g.positions
        .map(
          (p) =>
            `${p.displayName} (${p.positionUsername}: ${(p.share * 100).toFixed(1)}%)`,
        )
        .join('; '),
    ]);
  }
  const sharedWs = XLSX.utils.aoa_to_sheet(sharedRows);
  autoFitColumns(sharedWs, sharedRows);
  XLSX.utils.book_append_sheet(wb, sharedWs, 'Shared Bricks');

  return wb;
}

export function buildUtilizationSnapshotWorkbook(
  dataset: ParsedDataset,
  metrics: DashboardMetricsResult,
  selectedLines: string[],
  resolvedPair: ResolvedMonthPair,
): XLSX.WorkBook {
  const wb = XLSX.utils.book_new();

  const summaryRows: Array<Array<unknown>> = [
    ['Field', 'Value'],
    ['Structure Month', resolvedPair.activeStructureMonth ?? '—'],
    ['Sales Month', resolvedPair.activeSalesMonth ?? 'None'],
    [
      'Line Filter',
      selectedLines.length === 0 ? 'All lines' : selectedLines.join(', '),
    ],
    ['Exported At', new Date().toISOString()],
    [],
    [
      'Level',
      'Active',
      'Vacant',
      'Total',
      'Utilization %',
      'Vacancy %',
      'Status',
    ],
  ];

  for (const m of metrics.levelUtilization) {
    summaryRows.push([
      m.level,
      m.active,
      m.vacant,
      m.total,
      m.utilizationPct !== null ? Number(m.utilizationPct.toFixed(2)) : '—',
      m.vacancyPct !== null ? Number(m.vacancyPct.toFixed(2)) : '—',
      m.status ?? '—',
    ]);
  }
  const summaryWs = XLSX.utils.aoa_to_sheet(summaryRows);
  autoFitColumns(summaryWs, summaryRows);
  XLSX.utils.book_append_sheet(wb, summaryWs, 'Summary');

  const positionItems = Array.from(metrics.includedNodeIds)
    .map((id) => ({
      node: dataset.positionsById[id],
      m: metrics.nodeMetricsById[id],
    }))
    .filter(
      (
        item,
      ): item is {
        node: NonNullable<typeof item.node>;
        m: NonNullable<typeof item.m>;
      } => Boolean(item.node && item.m),
    )
    .sort((a, b) => {
      const diff = LEVEL_INDEX[a.node.level] - LEVEL_INDEX[b.node.level];
      if (diff !== 0) return diff;
      return a.m.displayName.localeCompare(b.m.displayName);
    });

  const posRows: Array<Array<unknown>> = [
    [
      'Level',
      'Position Username',
      'Display Name',
      'Status',
      'Lines',
      'Target Value',
      'Sales Value',
      'Achievement %',
      'Reps Below',
      'Vacant Reps Below',
    ],
  ];

  for (const { node, m } of positionItems) {
    posRows.push([
      node.level,
      node.username,
      m.displayName,
      m.isVacant ? 'Vacant' : m.isNewHire ? 'New hire' : 'Active',
      m.lines.join(', '),
      m.targetValue,
      m.salesValue,
      m.achievementPct !== null ? Number(m.achievementPct.toFixed(2)) : 'No target',
      m.totalRepsBelow,
      m.vacantRepsBelow,
    ]);
  }
  const posWs = XLSX.utils.aoa_to_sheet(posRows);
  autoFitColumns(posWs, posRows);
  XLSX.utils.book_append_sheet(wb, posWs, 'Positions');

  return wb;
}

export function downloadWorkbook(wb: XLSX.WorkBook, filename: string): void {
  XLSX.writeFile(wb, filename);
}

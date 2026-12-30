import * as XLSX from 'xlsx';
import { describe, expect, it } from 'vitest';
import { buildOrgDataset } from '../src/domain/buildOrgAndJoin.ts';
import { computeDashboardMetrics } from '../src/domain/calculateMetrics.ts';
import {
  buildFullDataQualityWorkbook,
  buildHiresExportWorkbook,
  buildUnmatchedSalesWorkbook,
  buildUtilizationSnapshotWorkbook,
  parseHiresImportBuffer,
} from '../src/domain/excelExportImport.ts';
import type {
  HireRecord,
  ParseFFResult,
  ParseSalesResult,
} from '../src/types/domain.ts';
import {
  loadUiPreferences,
  saveUiPreferences,
  UI_PREFS_KEY,
} from '../src/utils/preferences.ts';

function workbookToArrayBuffer(wb: XLSX.WorkBook): ArrayBuffer {
  const out = XLSX.write(wb, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer;
  const copy = new Uint8Array(out.byteLength);
  copy.set(new Uint8Array(out));
  return copy.buffer;
}

const SAMPLE_HIRES: HireRecord[] = [
  {
    positionUsername: 'rep_vac_1',
    level: 'Rep',
    employeeName: 'Ahmed Hassan',
    hiringDate: '2026-12-10',
    salaryEgp: 22500,
    yearsOfExperience: 3.5,
    createdAt: '2026-12-10T09:00:00.000Z',
    updatedAt: '2026-12-10T09:00:00.000Z',
    archived: false,
  },
  {
    positionUsername: 'dm_old_1',
    level: 'DM',
    employeeName: 'Mona Ali',
    hiringDate: '2026-11-01',
    salaryEgp: 42000,
    yearsOfExperience: 9,
    createdAt: '2026-11-01T08:00:00.000Z',
    updatedAt: '2026-12-01T08:00:00.000Z',
    archived: true,
    overrideAcceptedForMonth: '202612',
  },
];

function makeSampleDataset() {
  const ffResult: ParseFFResult = {
    allocationMonth: '202612',
    rawRowCount: 4,
    droppedEmptyEmp5Count: 1,
    droppedExcludedBumCounts: { BUM_others: 1 },
    rows: [
      {
        positionId: 'P1',
        brickId: 'B1',
        brick: 'Cairo East',
        line: 'LineA',
        share: 0.6,
        date: '202612',
        hiringDate: '',
        emp1Code: 'E1',
        emp1Name: 'Sara Active',
        emp1Username: 'rep_active_1',
        emp2Name: 'DM One',
        emp2Username: 'dm_1',
        emp3Name: 'AM One',
        emp3Username: 'am_1',
        emp4Name: 'LM One',
        emp4Username: 'lm_1',
        emp5Name: 'BUM One',
        emp5Username: 'bum_1',
      },
      {
        positionId: 'P2',
        brickId: 'B1',
        brick: 'Cairo East',
        line: 'LineA',
        share: 0.3,
        date: '202612',
        hiringDate: '',
        emp1Code: 'E2',
        emp1Name: 'Vacant Rep',
        emp1Username: 'rep_vac_1',
        emp2Name: 'DM One',
        emp2Username: 'dm_1',
        emp3Name: 'AM One',
        emp3Username: 'am_1',
        emp4Name: 'LM One',
        emp4Username: 'lm_1',
        emp5Name: 'BUM One',
        emp5Username: 'bum_1',
      },
      {
        positionId: 'P3',
        brickId: 'B2',
        brick: 'Alex West',
        line: 'LineB',
        share: 1,
        date: '202612',
        hiringDate: '',
        emp1Code: 'E3',
        emp1Name: 'Karim LineB',
        emp1Username: 'rep_b_1',
        emp2Name: 'DM One',
        emp2Username: 'dm_1',
        emp3Name: 'AM One',
        emp3Username: 'am_1',
        emp4Name: 'LM One',
        emp4Username: 'lm_1',
        emp5Name: 'BUM One',
        emp5Username: 'bum_1',
      },
    ],
  };

  const salesResult: ParseSalesResult = {
    salesMonth: '202611',
    rawRowCount: 3,
    rows: [
      {
        l1Name: 'Sara Active',
        l2Name: 'DM One',
        l3Name: 'AM One',
        l4Name: 'LM One',
        employeeCode: 'E1',
        lineName: 'LineA',
        brandName: 'BrandX',
        itemName: 'Item1',
        targetValue: 100000,
        salesValue: 120000,
        date: '202611',
      },
      {
        l1Name: 'Dummy 1',
        l2Name: 'Dummy 2',
        l3Name: 'Dummy 3',
        l4Name: 'LM_Dummy',
        employeeCode: 'DUM1',
        lineName: 'LineX',
        brandName: 'BrandZ',
        itemName: 'ItemZ',
        targetValue: 50000,
        salesValue: 40000,
        date: '202611',
      },
      {
        l1Name: 'Orphan Rep 1',
        l2Name: 'Orphan 2',
        l3Name: 'Orphan 3',
        l4Name: 'LM_Unmapped',
        employeeCode: 'ORP1',
        lineName: 'LineX',
        brandName: 'BrandW',
        itemName: 'ItemW',
        targetValue: 50000,
        salesValue: 40000,
        date: '202611',
      },
      {
        l1Name: 'Legacy Rep 1',
        l2Name: 'Legacy 2',
        l3Name: 'Legacy 3',
        l4Name: 'LM1_Legacy',
        employeeCode: 'LEG1',
        lineName: 'LineX',
        brandName: 'BrandY',
        itemName: 'ItemY',
        targetValue: 10000,
        salesValue: 15000,
        date: '202611',
      },
    ],
  };

  return buildOrgDataset(ffResult, salesResult, {
    allocationFileName: 'ff.xlsx',
    salesFileName: 'sales.xlsx',
  });
}

describe('Phase 5 Excel export & import', () => {
  it('round-trips hires losslessly when includeSalaries is true', () => {
    const wb = buildHiresExportWorkbook(SAMPLE_HIRES, {
      includeSalaries: true,
      includeArchived: true,
    });
    const sheet = wb.Sheets['Hires']!;
    const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet);
    expect(rows).toHaveLength(2);
    expect(Object.keys(rows[0]!)).toContain('salaryEgp');

    const buf = workbookToArrayBuffer(wb);
    const preview = parseHiresImportBuffer(buf, {}, 'merge');
    expect(preview.salaryColumnPresent).toBe(true);
    expect(preview.errorRows).toHaveLength(0);
    expect(preview.validRows).toHaveLength(2);
    expect(preview.willRemoveCount).toBe(0);

    const rep = preview.validRows.find(
      (r) => r.record.positionUsername === 'rep_vac_1',
    )!;
    expect(rep.action).toBe('add');
    expect(rep.record.salaryEgp).toBe(22500);
    expect(rep.record.yearsOfExperience).toBe(3.5);
    expect(rep.record.hiringDate).toBe('2026-12-10');
    expect(rep.record.archived).toBe(false);

    const dm = preview.validRows.find(
      (r) => r.record.positionUsername === 'dm_old_1',
    )!;
    expect(dm.record.archived).toBe(true);
    expect(dm.record.overrideAcceptedForMonth).toBe('202612');
  });

  it('omits salaryEgp completely when includeSalaries is false and archived when unchecked', () => {
    const wb = buildHiresExportWorkbook(SAMPLE_HIRES, {
      includeSalaries: false,
      includeArchived: false,
    });
    const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(
      wb.Sheets['Hires']!,
    );
    expect(rows).toHaveLength(1);
    expect(rows[0]!['positionUsername']).toBe('rep_vac_1');
    expect('salaryEgp' in rows[0]!).toBe(false);
  });

  it('preserves existing salary on redacted import and flags new hires missing salary', () => {
    const wb = buildHiresExportWorkbook(SAMPLE_HIRES, {
      includeSalaries: false,
      includeArchived: true,
    });
    const buf = workbookToArrayBuffer(wb);

    const existingMap: Record<string, HireRecord> = {
      rep_vac_1: SAMPLE_HIRES[0]!,
    };
    const preview = parseHiresImportBuffer(buf, existingMap, 'merge');
    expect(preview.salaryColumnPresent).toBe(false);
    expect(preview.validRows).toHaveLength(1);
    expect(preview.validRows[0]!.record.positionUsername).toBe('rep_vac_1');
    expect(preview.validRows[0]!.record.salaryEgp).toBe(22500);
    expect(preview.validRows[0]!.salaryPreservedFromLocal).toBe(true);
    expect(preview.validRows[0]!.action).toBe('update');

    expect(preview.errorRows).toHaveLength(1);
    expect(preview.errorRows[0]!.positionUsername).toBe('dm_old_1');
    expect(preview.errorRows[0]!.reasons[0]).toMatch(/Salary \(EGP\) is required/i);
  });

  it('detects duplicate positionUsername, invalid level/exp, and calculates replace willRemoveCount', () => {
    const aoa = [
      ['positionUsername', 'level', 'employeeName', 'hiringDate', 'salaryEgp', 'yearsOfExperience'],
      ['rep_1', 'rep', 'Valid One', '20261215', 18000, 2],
      ['REP_1', 'Rep', 'Duplicate One', '2026-12-16', 19000, 3],
      ['dm_bad', 'CEO', 'Bad Level', '2026-12-17', 50000, 60],
    ];
    const ws = XLSX.utils.aoa_to_sheet(aoa);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Hires');
    const buf = workbookToArrayBuffer(wb);

    const existing: Record<string, HireRecord> = {
      rep_old_a: SAMPLE_HIRES[0]!,
      rep_old_b: SAMPLE_HIRES[1]!,
    };
    const preview = parseHiresImportBuffer(buf, existing, 'replace');
    expect(preview.validRows).toHaveLength(1);
    expect(preview.validRows[0]!.record.level).toBe('Rep');
    expect(preview.validRows[0]!.record.hiringDate).toBe('2026-12-15');
    expect(preview.errorRows).toHaveLength(2);
    expect(preview.errorRows[0]!.reasons.join(' ')).toMatch(/Duplicate/i);
    expect(preview.errorRows[1]!.reasons.join(' ')).toMatch(/Invalid level/i);
    expect(preview.willRemoveCount).toBe(2);
  });

  it('builds 2-sheet Unmatched Sales workbook and 4-sheet Full DQ workbook', () => {
    const dataset = makeSampleDataset();

    const unmatchedWb = buildUnmatchedSalesWorkbook(dataset.dataQuality);
    expect(unmatchedWb.SheetNames).toEqual(['L4 Summary', 'Unmatched Rows']);
    const l4Rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(
      unmatchedWb.Sheets['L4 Summary']!,
    );
    expect(l4Rows.some((r) => r['Group (L4 / Fallback)'] === 'LM_Dummy')).toBe(false);
    expect(l4Rows.some((r) => r['Group (L4 / Fallback)'] === 'LM_Unmapped')).toBe(true);
    const totalRow = l4Rows.find((r) => r['Group (L4 / Fallback)'] === 'TOTAL')!;
    expect(totalRow['Row Count']).toBe(2);
    expect(totalRow['Sales Value']).toBe(55000);
    expect('Last Year Value' in totalRow).toBe(false);

    const unmatchedRows = XLSX.utils.sheet_to_json<Record<string, unknown>>(
      unmatchedWb.Sheets['Unmatched Rows']!,
    );
    expect(unmatchedRows).toHaveLength(2);
    expect('LastYearValue' in unmatchedRows[0]!).toBe(false);

    const fullWb = buildFullDataQualityWorkbook(dataset.dataQuality);
    expect(fullWb.SheetNames).toEqual([
      'Overview',
      'Unmatched Sales',
      'Reps No Sales',
      'Shared Bricks',
    ]);
    const sharedRows = XLSX.utils.sheet_to_json<Record<string, unknown>>(
      fullWb.Sheets['Shared Bricks']!,
    );
    expect(sharedRows).toHaveLength(1);
    expect(sharedRows[0]!['Share Sum %']).toBe(90);
    expect(sharedRows[0]!['Sums to 100%']).toBe('No');
  });

  it('builds Utilization Snapshot workbook respecting selectedLines filter', () => {
    const dataset = makeSampleDataset();
    const metrics = computeDashboardMetrics(dataset, ['LineA'], {});
    const wb = buildUtilizationSnapshotWorkbook(dataset, metrics, ['LineA'], {
      activeStructureMonth: '202612',
      activeSalesMonth: '202611',
      salesPairingMode: 'fallback',
      isLatestStructureMonth: true,
      monthMismatch: true,
    });
    expect(wb.SheetNames).toEqual(['Summary', 'Positions']);
    const posRows = XLSX.utils.sheet_to_json<Record<string, unknown>>(
      wb.Sheets['Positions']!,
    );
    const repRows = posRows.filter((r) => r['Level'] === 'Rep');
    expect(repRows).toHaveLength(2); // rep_active_1 + rep_vac_1 (LineB excluded)
    expect(repRows.some((r) => r['Position Username'] === 'rep_b_1')).toBe(false);
  });
});

describe('Phase 5 theme preference persistence', () => {
  it('defaults theme to light and persists dark mode cleanly', () => {
    const store = new Map<string, string>();
    const prevWindow = (globalThis as { window?: unknown }).window;
    (globalThis as { window?: unknown }).window = {
      localStorage: {
        getItem: (k: string) => store.get(k) ?? null,
        setItem: (k: string, v: string) => {
          store.set(k, v);
        },
        removeItem: (k: string) => {
          store.delete(k);
        },
      },
    };

    try {
      expect(loadUiPreferences().theme).toBe('light');
      saveUiPreferences({
        selectedLines: ['LineA'],
        vacanciesOnly: true,
        gaugesCollapsed: false,
        theme: 'dark',
      });
      const loaded = loadUiPreferences();
      expect(loaded.theme).toBe('dark');
      expect(loaded.selectedLines).toEqual(['LineA']);
      expect(store.get(UI_PREFS_KEY)).toContain('"theme":"dark"');
    } finally {
      (globalThis as { window?: unknown }).window = prevWindow;
    }
  });
});

import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { collectNodeBricks } from '../src/domain/bricksHelper.ts';
import { buildOrgDataset } from '../src/domain/buildOrgAndJoin.ts';
import {
  computeDashboardMetrics,
  detectHireConflicts,
} from '../src/domain/calculateMetrics.ts';
import { parseFFAllocationBuffer } from '../src/domain/parseExcel.ts';
import {
  HireFormSchema,
  HireRecordSchema,
  parseHireFormValues,
} from '../src/domain/schemas.ts';
import type {
  AllocationRow,
  HireRecord,
  ParseFFResult,
} from '../src/types/domain.ts';
import {
  formatDateDisplay,
  formatSharePercent,
  normalizeDateForInput,
} from '../src/utils/formatters.ts';
import {
  loadUiPreferences,
  saveUiPreferences,
} from '../src/utils/preferences.ts';

function readArrayBuffer(filePath: string): ArrayBuffer {
  const buf = fs.readFileSync(filePath);
  return buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
}

function makeAllocRow(overrides: Partial<AllocationRow>): AllocationRow {
  return {
    positionId: 'P1',
    brickId: 'B1',
    brick: 'Nasr City',
    line: 'Line A',
    share: 1,
    date: '202612',
    hiringDate: '',
    emp1Code: 'C1',
    emp1Name: 'Alice Rep',
    emp1Username: 'rep_1',
    emp2Name: 'Dan DM',
    emp2Username: 'dm_1',
    emp3Name: 'Amy AM',
    emp3Username: 'am_1',
    emp4Name: 'Leo LM',
    emp4Username: 'lm_1',
    emp5Name: 'Bob BUM',
    emp5Username: 'bum_1',
    ...overrides,
  };
}

function makeFF(rows: AllocationRow[]): ParseFFResult {
  return {
    rows,
    allocationMonth: '202612',
    rawRowCount: rows.length,
    droppedEmptyEmp5Count: 0,
    droppedExcludedBumCounts: {},
  };
}

const REAL_FF_PATH = path.resolve(
  process.cwd(),
  'Data',
  '12 Dec_FFAllocation.xlsx',
);
const hasRealFF = fs.existsSync(REAL_FF_PATH);

describe('Phase 4 Hire schemas and parsing', () => {
  it('validates and parses HireFormSchema including comma-formatted salaries', () => {
    const ok = HireFormSchema.safeParse({
      employeeName: '  Salma Nabil  ',
      hiringDate: '2026-12-20',
      salaryEgp: '18,500.5',
      yearsOfExperience: '4.5',
    });
    expect(ok.success).toBe(true);
    if (ok.success) {
      expect(parseHireFormValues(ok.data)).toEqual({
        employeeName: 'Salma Nabil',
        hiringDate: '2026-12-20',
        salaryEgp: 18500.5,
        yearsOfExperience: 4.5,
      });
    }

    expect(
      HireFormSchema.safeParse({
        employeeName: '   ',
        hiringDate: '2026-12-20',
        salaryEgp: '10000',
        yearsOfExperience: '2',
      }).success,
    ).toBe(false);

    expect(
      HireFormSchema.safeParse({
        employeeName: 'Salma Nabil',
        hiringDate: '20261220',
        salaryEgp: '10000',
        yearsOfExperience: '2',
      }).success,
    ).toBe(false);

    expect(
      HireFormSchema.safeParse({
        employeeName: 'Salma Nabil',
        hiringDate: '2026-12-20',
        salaryEgp: '0',
        yearsOfExperience: '2',
      }).success,
    ).toBe(false);

    expect(
      HireFormSchema.safeParse({
        employeeName: 'Salma Nabil',
        hiringDate: '2026-12-20',
        salaryEgp: 'abc',
        yearsOfExperience: '2',
      }).success,
    ).toBe(false);

    expect(
      HireFormSchema.safeParse({
        employeeName: 'Salma Nabil',
        hiringDate: '2026-12-20',
        salaryEgp: '12000',
        yearsOfExperience: '51',
      }).success,
    ).toBe(false);

    expect(
      HireFormSchema.safeParse({
        employeeName: 'Salma Nabil',
        hiringDate: '2026-12-20',
        salaryEgp: '12000',
        yearsOfExperience: '-0.5',
      }).success,
    ).toBe(false);
  });

  it('persists optional overrideAcceptedForMonth in HireRecordSchema', () => {
    const parsed = HireRecordSchema.safeParse({
      positionUsername: 'rep_1',
      level: 'Rep',
      employeeName: 'Salma Nabil',
      hiringDate: '2026-12-20',
      salaryEgp: 18500,
      yearsOfExperience: 3,
      createdAt: '2026-12-20T00:00:00Z',
      updatedAt: '2026-12-20T00:00:00Z',
      overrideAcceptedForMonth: '202612',
    });
    expect(parsed.success).toBe(true);
    if (parsed.success) {
      expect(parsed.data.overrideAcceptedForMonth).toBe('202612');
    }
  });
});

describe('Phase 4 conflict detection with per-month override tracking', () => {
  it('suppresses filled_in_file only for the accepted month and ignores archived hires', () => {
    const ff = makeFF([
      makeAllocRow({ emp1Username: 'rep_filled', emp1Name: 'CRM New Name' }),
      makeAllocRow({
        brickId: 'B2',
        emp1Username: 'rep_vac',
        emp1Name: 'Vacant Rep',
      }),
    ]);
    const dataset = buildOrgDataset(ff, null);

    const baseHire = {
      level: 'Rep' as const,
      employeeName: 'Local Hire',
      hiringDate: '2026-12-01',
      salaryEgp: 15000,
      yearsOfExperience: 2,
      createdAt: '2026-12-01T00:00:00Z',
      updatedAt: '2026-12-01T00:00:00Z',
    };

    const hires: HireRecord[] = [
      {
        ...baseHire,
        positionUsername: 'rep_filled',
        overrideAcceptedForMonth: '202612',
      },
      {
        ...baseHire,
        positionUsername: 'rep_missing_archived',
        archived: true,
      },
      {
        ...baseHire,
        positionUsername: 'rep_missing_active',
        overrideAcceptedForMonth: '202612',
      },
    ];

    // In 202612: accepted override is suppressed, archived is ignored, active missing is still flagged
    const decConflicts = detectHireConflicts(dataset, hires, '202612');
    expect(decConflicts).toHaveLength(1);
    expect(decConflicts[0]?.positionUsername).toBe('rep_missing_active');
    expect(decConflicts[0]?.kind).toBe('missing_from_file');

    // In 202701: accepted override from 202612 re-surfaces!
    const janConflicts = detectHireConflicts(dataset, hires, '202701');
    expect(janConflicts).toHaveLength(2);
    expect(janConflicts.map((c) => c.positionUsername).sort()).toEqual([
      'rep_filled',
      'rep_missing_active',
    ]);
  });
});

describe('Phase 4 collectNodeBricks helper', () => {
  it('collects Rep and Manager bricks scoped to selectedLines and reflects local hires', () => {
    const ff = makeFF([
      makeAllocRow({
        line: 'Line A',
        brickId: 'B1',
        brick: 'Maadi',
        share: 0.5,
        emp1Username: 'rep_1',
        emp1Name: 'Vacant Rep',
      }),
      makeAllocRow({
        line: 'Line B',
        brickId: 'B1',
        brick: 'Maadi',
        share: 0.5,
        emp1Username: 'rep_1',
        emp1Name: 'Vacant Rep',
      }),
      makeAllocRow({
        line: 'Line A',
        brickId: 'B2',
        brick: 'Heliopolis',
        share: 1,
        emp1Username: 'rep_2',
        emp1Name: 'Active Rep',
      }),
    ]);

    const dataset = buildOrgDataset(ff, null);
    const hire: HireRecord = {
      positionUsername: 'rep_1',
      level: 'Rep',
      employeeName: 'Omar Hired',
      hiringDate: '2026-12-10',
      salaryEgp: 17000,
      yearsOfExperience: 3,
      createdAt: '2026-12-10T00:00:00Z',
      updatedAt: '2026-12-10T00:00:00Z',
    };

    const metricsAll = computeDashboardMetrics(dataset, [], { rep_1: hire });
    const repBricksAll = collectNodeBricks(dataset, 'rep_1', metricsAll, []);
    expect(repBricksAll.rows).toHaveLength(2);
    expect(repBricksAll.uniqueBrickCount).toBe(2); // distinct line||brickId
    expect(repBricksAll.rows[0]?.repName).toBe('Omar Hired');
    expect(repBricksAll.rows[0]?.isNewHire).toBe(true);
    expect(repBricksAll.rows[0]?.isVacant).toBe(false);

    const metricsLineA = computeDashboardMetrics(dataset, ['Line A'], {});
    const dmBricksLineA = collectNodeBricks(
      dataset,
      'dm_1',
      metricsLineA,
      ['Line A'],
    );
    expect(dmBricksLineA.rows).toHaveLength(2);
    expect(dmBricksLineA.uniqueBrickCount).toBe(2);
    expect(dmBricksLineA.vacantRepRowCount).toBe(1);
    expect(dmBricksLineA.rows.every((r) => r.line === 'Line A')).toBe(true);
  });

  it.skipIf(!hasRealFF)(
    'rolls up all 10,129 brick rows across real BUMs and keeps Share values in 0..1 scale',
    () => {
      const ffResult = parseFFAllocationBuffer(readArrayBuffer(REAL_FF_PATH));
    const dataset = buildOrgDataset(ffResult, null);
    const metrics = computeDashboardMetrics(dataset, [], {});

    let totalRows = 0;
    let outOfRangeShares = 0;
    for (const bumId of dataset.rootIds) {
      const res = collectNodeBricks(dataset, bumId, metrics, []);
      totalRows += res.rows.length;
      for (const row of res.rows) {
        if (row.share < 0 || row.share > 1.001) {
          outOfRangeShares++;
        }
      }
    }

    expect(totalRows).toBe(10129);
    expect(outOfRangeShares).toBe(0);
  });
});

describe('Phase 4 formatters and preferences', () => {
  it('formats YYYYMMDD and YYYY-MM-DD dates without timezone shift and formats shares', () => {
    expect(formatDateDisplay('20261215')).toBe('15 Dec 2026');
    expect(formatDateDisplay('2026-01-05')).toBe('05 Jan 2026');
    expect(formatDateDisplay('')).toBe('—');
    expect(formatDateDisplay(undefined)).toBe('—');

    expect(normalizeDateForInput('20261215')).toBe('2026-12-15');
    expect(normalizeDateForInput('2026-01-05')).toBe('2026-01-05');
    expect(normalizeDateForInput('invalid')).toBe('');

    expect(formatSharePercent(1)).toBe('100%');
    expect(formatSharePercent(0.5)).toBe('50%');
    expect(formatSharePercent(0.3333)).toBe('33.3%');
    expect(formatSharePercent(0)).toBe('0%');
  });

  it('handles missing localStorage gracefully in Node environment and always defaults gaugesCollapsed to true', () => {
    expect(loadUiPreferences()).toEqual({
      selectedLines: [],
      vacanciesOnly: false,
      gaugesCollapsed: true,
      theme: 'light',
    });
    expect(() =>
      saveUiPreferences({
        selectedLines: ['Line A'],
        vacanciesOnly: true,
        gaugesCollapsed: false,
        theme: 'light',
      }),
    ).not.toThrow();
  });
});

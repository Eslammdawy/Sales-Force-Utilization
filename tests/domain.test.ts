import { describe, expect, it } from 'vitest';
import { buildOrgDataset } from '../src/domain/buildOrgAndJoin.ts';
import {
  computeDashboardMetrics,
  detectHireConflicts,
  getAchievementStatus,
  getUtilizationStatus,
} from '../src/domain/calculateMetrics.ts';
import { HireRecordSchema } from '../src/domain/schemas.ts';
import type {
  AllocationRow,
  HireRecord,
  ParseFFResult,
  ParseSalesResult,
  SalesRow,
} from '../src/types/domain.ts';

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

function makeSalesRow(overrides: Partial<SalesRow>): SalesRow {
  return {
    l1Name: '',
    l2Name: '',
    l3Name: '',
    l4Name: 'LM_X',
    employeeCode: '',
    lineName: 'Line A',
    brandName: 'Brand X',
    itemName: 'Item 1',
    targetValue: 100,
    salesValue: 90,
    lastYearValue: 80,
    date: '202612',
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

function makeSales(rows: SalesRow[]): ParseSalesResult {
  return {
    rows,
    salesMonth: '202612',
    rawRowCount: rows.length,
  };
}

describe('Sales join rules and safety guards', () => {
  it('matches Rule 1 (emp1Code), Rule 2 (emp1Username), and safe Rule 3 (unique non-vacant emp1Name)', () => {
    const ff = makeFF([
      makeAllocRow({
        emp1Code: 'C1',
        emp1Username: 'rep_1',
        emp1Name: 'Alice Unique',
      }),
      makeAllocRow({
        positionId: 'P2',
        brickId: 'B2',
        emp1Code: 'C2',
        emp1Username: 'rep_2',
        emp1Name: 'Vacant_MR_2',
      }),
      makeAllocRow({
        positionId: 'P3',
        brickId: 'B3',
        emp1Code: 'C3',
        emp1Username: 'rep_3',
        emp1Name: 'Sam Duplicate',
      }),
      makeAllocRow({
        positionId: 'P4',
        brickId: 'B4',
        emp1Code: 'C4',
        emp1Username: 'rep_4',
        emp1Name: 'Sam Duplicate',
      }),
    ]);

    const sales = makeSales([
      // Rule 1 match by emp1Code (case-insensitive trimmed)
      makeSalesRow({ employeeCode: ' c1 ', l1Name: 'Other Name', targetValue: 100, salesValue: 110 }),
      // Rule 2 match by emp1Username
      makeSalesRow({ employeeCode: 'REP_2', l1Name: 'Vacant', targetValue: 50, salesValue: 25 }),
      // Rule 3 match by unique non-vacant name
      makeSalesRow({ employeeCode: 'UNKNOWN', l1Name: ' alice unique ', targetValue: 100, salesValue: 80 }),
      // Rule 3 REJECTED: vacant name
      makeSalesRow({ employeeCode: '', l1Name: 'Vacant_MR_2', targetValue: 40, salesValue: 20 }),
      // Rule 3 REJECTED: duplicate/ambiguous name
      makeSalesRow({ employeeCode: '', l1Name: 'Sam Duplicate', targetValue: 60, salesValue: 30 }),
    ]);

    const dataset = buildOrgDataset(ff, sales);
    expect(dataset.dataQuality.matchCounts).toEqual({
      position: 0,
      salesAdded: 0,
      emp1Code: 1,
      emp1Username: 1,
      emp1Name: 1,
      unmatched: 2,
    });
    expect(dataset.dataQuality.matchedTargetValue).toBe(250);
    expect(dataset.dataQuality.unmatchedTargetValue).toBe(100);
    expect(dataset.dataQuality.matchedSalesValue).toBe(215);
    expect(dataset.dataQuality.unmatchedSalesValue).toBe(50);
  });

  it('ignores Non_Promoted line, Unknown/Others names, and unmatched LY-only/zero sales rows while keeping matched LY-only rows', () => {
    const ff = makeFF([
      makeAllocRow({
        emp1Code: 'C1',
        emp1Username: 'rep_1',
        emp1Name: 'Active Rep',
        line: 'Line A',
      }),
      // Excluded line (case-insensitive)
      makeAllocRow({
        positionId: 'P2',
        brickId: 'B2',
        emp1Code: 'C2',
        emp1Username: 'rep_np',
        emp1Name: 'NP Rep',
        line: 'Non_Promoted',
      }),
      // Ignored names at Rep and Manager levels
      makeAllocRow({
        positionId: 'P3',
        brickId: 'B3',
        emp1Code: 'C3',
        emp1Username: 'rep_unk',
        emp1Name: 'Unknown_MR_LineA',
        line: 'Line A',
      }),
      makeAllocRow({
        positionId: 'P4',
        brickId: 'B4',
        emp1Code: 'C4',
        emp1Username: 'rep_oth_mgr',
        emp1Name: 'Normal Rep Under Others',
        emp2Name: 'DM_others',
        line: 'Line A',
      }),
    ]);

    const sales = makeSales([
      // Matched rep with LY-only row -> KEPT on rep
      makeSalesRow({ employeeCode: 'C1', l1Name: 'Active Rep', targetValue: 0, salesValue: 0, lastYearValue: 500 }),
      // Excluded line in Sales -> DROPPED
      makeSalesRow({ employeeCode: 'C9', l1Name: 'Old NP Rep', lineName: 'non_promoted', targetValue: 1000, salesValue: 2000, lastYearValue: 100 }),
      // Unknown / Others names in Sales (L1..L4) -> DROPPED
      makeSalesRow({ employeeCode: 'C10', l1Name: 'LineA_unknown_MR', lineName: 'Line A', targetValue: 500, salesValue: 600, lastYearValue: 0 }),
      makeSalesRow({ employeeCode: 'C11', l1Name: 'Regular Name', l4Name: 'LM1_others', lineName: 'Line A', targetValue: 500, salesValue: 600, lastYearValue: 0 }),
      // Unmatched LY-only row -> DROPPED
      makeSalesRow({ employeeCode: 'C12', l1Name: 'Former Rep', lineName: 'Line A', targetValue: 0, salesValue: 0, lastYearValue: 900 }),
      // Unmatched all-zero row -> DROPPED
      makeSalesRow({ employeeCode: 'C13', l1Name: 'Zero Rep', lineName: 'Line A', targetValue: 0, salesValue: 0, lastYearValue: 0 }),
      // Unmatched row with non-zero sales (return) -> KEPT in unmatched
      makeSalesRow({ employeeCode: 'C14', l1Name: 'Return Rep', lineName: 'Line A', targetValue: 0, salesValue: -200, lastYearValue: 0 }),
      // Unmatched row with non-zero target -> KEPT in unmatched
      makeSalesRow({ employeeCode: 'C15', l1Name: 'Target Only Rep', lineName: 'Line A', targetValue: 300, salesValue: 0, lastYearValue: 0 }),
    ]);

    const dataset = buildOrgDataset(ff, sales);

    expect(dataset.availableLines).toEqual(['Line A']);
    expect(Object.keys(dataset.positionsById)).not.toContain('rep_np');
    expect(Object.keys(dataset.positionsById)).not.toContain('rep_unk');
    expect(Object.keys(dataset.positionsById)).not.toContain('rep_oth_mgr');

    // Matched LY-only row is kept for Active Rep
    expect(dataset.salesByRepId['rep_1']).toHaveLength(1);
    expect(dataset.salesByRepId['rep_1']?.[0]?.lastYearValue).toBe(500);

    // Only 3 Sales rows survive: 1 matched LY-only + 2 active unmatched
    expect(dataset.dataQuality.keptAllocationRowCount).toBe(1);
    expect(dataset.dataQuality.totalSalesRowCount).toBe(3);
    expect(dataset.dataQuality.matchCounts).toEqual({
      position: 0,
      salesAdded: 0,
      emp1Code: 1,
      emp1Username: 0,
      emp1Name: 0,
      unmatched: 2,
    });
    expect(dataset.dataQuality.unmatchedSalesRows.map((r) => r.l1Name).sort()).toEqual([
      'Return Rep',
      'Target Only Rep',
    ]);
    expect(dataset.dataQuality.salesOnlyLines).toEqual([]);
  });

  it('excludes dummy rows globally, matches by Position/L1PosName, overrides L1Name unless hire-protected, and adds Sales-only positions to the org tree', () => {
    const ff: ParseFFResult = {
      ...makeFF([
        makeAllocRow({
          position: 'POS_MR_1',
          emp1Code: 'C1',
          emp1Username: 'rep_1',
          emp1Name: 'Old Territory Name',
          emp2Name: 'DM One',
          emp2Username: 'dm_1',
          emp3Name: 'AM One',
          emp3Username: 'am_1',
          emp4Name: 'LM One',
          emp4Username: 'lm_1',
          emp5Name: 'BUM One',
          emp5Username: 'bum_1',
          line: 'Line A',
        }),
        makeAllocRow({
          positionId: 'P2',
          position: 'POS_MR_2',
          brickId: 'B2',
          emp1Code: 'C2',
          emp1Username: 'rep_2',
          emp1Name: 'Cairo_Active Hire_A',
          emp2Name: 'DM One',
          emp2Username: 'dm_1',
          emp3Name: 'AM One',
          emp3Username: 'am_1',
          emp4Name: 'LM One',
          emp4Username: 'lm_1',
          emp5Name: 'BUM One',
          emp5Username: 'bum_1',
          line: 'Line A',
        }),
        makeAllocRow({
          positionId: 'P3',
          position: 'POS_MR_3',
          brickId: 'B3',
          emp1Code: 'C3',
          emp1Username: 'rep_3',
          emp1Name: 'Active In FF',
          emp2Name: 'DM One',
          emp2Username: 'dm_1',
          emp3Name: 'AM One',
          emp3Username: 'am_1',
          emp4Name: 'LM One',
          emp4Username: 'lm_1',
          emp5Name: 'BUM One',
          emp5Username: 'bum_1',
          line: 'Line A',
        }),
        // Dummy rows in FFAllocation (name and position) -> dropped
        makeAllocRow({
          positionId: 'P4',
          position: 'POS_MR_DUMMY',
          brickId: 'B4',
          emp1Code: 'CD',
          emp1Username: 'rep_dum',
          emp1Name: 'Regular Name',
          line: 'Line A',
        }),
        makeAllocRow({
          positionId: 'P5',
          position: 'POS_MR_5',
          brickId: 'B5',
          emp1Code: 'C5',
          emp1Username: 'rep_dum_lm',
          emp1Name: 'Rep Under Dummy',
          emp4Name: 'LM_Dummy',
          line: 'Line A',
        }),
      ]),
      dmUsernameByPosition: { pos_dm_1: 'dm_1' },
    };

    const sales = makeSales([
      // Matched by Position with updated L1Name (sales-only row)
      makeSalesRow({
        l1Name: 'Updated Territory Name',
        l1PosName: 'pos_mr_1',
        l2PosName: 'POS_DM_1',
        l2Name: 'DM One',
        l3Name: 'AM One',
        l4Name: 'LM One',
        l5Name: 'BUM One',
        employeeCode: '',
        lineName: '',
        targetValue: 0,
        salesValue: 200,
        lastYearValue: 0,
      }),
      // Matched by Position with Vacant in Sales, BUT protected by current-month hire
      makeSalesRow({
        l1Name: 'Cairo_Vacant_A',
        l1PosName: 'POS_MR_2',
        l2PosName: 'POS_DM_1',
        l2Name: 'DM One',
        l3Name: 'AM One',
        l4Name: 'LM One',
        l5Name: 'BUM One',
        employeeCode: '',
        lineName: '',
        targetValue: 500,
        salesValue: 0,
        lastYearValue: 0,
      }),
      // Matched by Position with Vacant in Sales, NOT protected -> updates to Vacant
      makeSalesRow({
        l1Name: 'Giza_Vacant_A',
        l1PosName: 'POS_MR_3',
        l2PosName: 'POS_DM_1',
        l2Name: 'DM One',
        l3Name: 'AM One',
        l4Name: 'LM One',
        l5Name: 'BUM One',
        employeeCode: '',
        lineName: '',
        targetValue: 100,
        salesValue: 50,
        lastYearValue: 0,
      }),
      // Sales-only L1PosName NOT in FFAllocation -> added under existing DM (matched via L2PosName)
      makeSalesRow({
        l1Name: 'New Sales Rep',
        l1PosName: 'POS_MR_NEW',
        l2PosName: 'POS_DM_1',
        l2Name: 'DM One',
        l3Name: 'AM One',
        l4Name: 'LM One',
        l5Name: 'BUM One',
        employeeCode: '',
        lineName: '',
        targetValue: 300,
        salesValue: 0,
        lastYearValue: 0,
      }),
      // Sales-only row for same new position (sales-only, no target)
      makeSalesRow({
        l1Name: 'New Sales Rep',
        l1PosName: 'POS_MR_NEW',
        l2PosName: 'POS_DM_1',
        l2Name: 'DM One',
        l3Name: 'AM One',
        l4Name: 'LM One',
        l5Name: 'BUM One',
        employeeCode: '',
        lineName: '',
        targetValue: 0,
        salesValue: 400,
        lastYearValue: 0,
      }),
      // Dummy row in Sales -> excluded globally
      makeSalesRow({
        l1Name: 'Rep_Dummy',
        l1PosName: 'POS_MR_DUMMY',
        l2Name: 'DM_Dummy',
        l3Name: 'AM_Dummy',
        l4Name: 'LM_Dummy',
        l5Name: 'Dr.Dina',
        employeeCode: '',
        lineName: '',
        targetValue: 999,
        salesValue: 999,
        lastYearValue: 0,
      }),
    ]);

    const dataset = buildOrgDataset(ff, sales, {
      protectedHireUsernames: new Set(['rep_2']),
    });
    const metrics = computeDashboardMetrics(dataset, [], {});

    // Dummy nodes & rows excluded everywhere
    expect(dataset.positionsById['rep_dum']).toBeUndefined();
    expect(dataset.positionsById['rep_dum_lm']).toBeUndefined();
    expect(dataset.dataQuality.unmatchedSalesRows).toHaveLength(0);
    expect(dataset.dataQuality.matchCounts).toEqual({
      position: 3,
      salesAdded: 2,
      emp1Code: 0,
      emp1Username: 0,
      emp1Name: 0,
      unmatched: 0,
    });
    expect(dataset.dataQuality.allocationOnlyLines).toEqual([]);
    expect(dataset.dataQuality.salesOnlyLines).toEqual([]);

    // Sales L1Name override applied on rep_1 and rep_3, protected on rep_2
    expect(dataset.positionsById['rep_1']?.displayName).toBe('Updated Territory Name');
    expect(dataset.positionsById['rep_1']?.ffDisplayName).toBe('Old Territory Name');
    expect(dataset.positionsById['rep_2']?.displayName).toBe('Cairo_Active Hire_A');
    expect(dataset.positionsById['rep_2']?.isFileVacant).toBe(false);
    expect(dataset.positionsById['rep_2']?.salesDisplayName).toBe('Cairo_Vacant_A');
    expect(dataset.positionsById['rep_3']?.displayName).toBe('Giza_Vacant_A');
    expect(dataset.positionsById['rep_3']?.isFileVacant).toBe(true);

    // Sales-only position added under existing dm_1, inherits Line A, rolls up sales & target
    const added = dataset.positionsById['pos_mr_new'];
    expect(added).toBeDefined();
    expect(added?.source).toBe('sales');
    expect(added?.parentId).toBe('dm_1');
    expect(added?.lines).toEqual(['Line A']);
    expect(dataset.positionsById['dm_1']?.childIds).toContain('pos_mr_new');

    expect(metrics.nodeMetricsById['pos_mr_new']?.targetValue).toBe(300);
    expect(metrics.nodeMetricsById['pos_mr_new']?.salesValue).toBe(400);
    expect(metrics.nodeMetricsById['dm_1']?.targetValue).toBe(900);
    expect(metrics.nodeMetricsById['dm_1']?.salesValue).toBe(650);

    // Utilization gauges count the Sales-only Rep normally (4 total: 3 active, 1 vacant)
    expect(metrics.levelUtilization.find((l) => l.level === 'Rep')).toMatchObject({
      total: 4,
      active: 3,
      vacant: 1,
    });
  });
});

describe('Metric calculations and thresholds', () => {
  it('applies exact Utilization and Achievement gauge thresholds', () => {
    expect(getUtilizationStatus(79.9)).toBe('red');
    expect(getUtilizationStatus(80.0)).toBe('amber');
    expect(getUtilizationStatus(89.9)).toBe('amber');
    expect(getUtilizationStatus(90.0)).toBe('green');

    expect(getAchievementStatus(89.9)).toBe('red');
    expect(getAchievementStatus(90.0)).toBe('green');
  });

  it('handles zero target as null achievementPct, retains negative returns, and rolls up summed values (never averages %)', () => {
    const ff = makeFF([
      makeAllocRow({ emp1Code: 'C1', emp1Username: 'rep_1', emp1Name: 'Rep 1' }),
      makeAllocRow({ emp1Code: 'C2', emp1Username: 'rep_2', emp1Name: 'Rep 2', brickId: 'B2' }),
      makeAllocRow({ emp1Code: 'C3', emp1Username: 'rep_3', emp1Name: 'Rep 3', brickId: 'B3' }),
    ]);
    const sales = makeSales([
      // Rep 1: 100% (100/100)
      makeSalesRow({ employeeCode: 'C1', targetValue: 100, salesValue: 100 }),
      // Rep 2: 50% (500/1000) with a -100 return included -> 400/1000 = 40%
      makeSalesRow({ employeeCode: 'C2', targetValue: 1000, salesValue: 500 }),
      makeSalesRow({ employeeCode: 'C2', targetValue: 0, salesValue: -100 }),
      // Rep 3: zero target -> null achievementPct
      makeSalesRow({ employeeCode: 'C3', targetValue: 0, salesValue: 50 }),
    ]);

    const dataset = buildOrgDataset(ff, sales);
    const metrics = computeDashboardMetrics(dataset, [], {});

    expect(metrics.nodeMetricsById['rep_3']?.achievementPct).toBeNull();
    expect(metrics.nodeMetricsById['rep_2']?.salesValue).toBe(400);
    // Manager sum: (100 + 400 + 50) / (100 + 1000 + 0) = 550 / 1100 = 50% (NOT average of 100% and 40% = 70%)
    expect(metrics.nodeMetricsById['dm_1']?.achievementPct).toBeCloseTo(50, 5);
    expect(metrics.nodeMetricsById['dm_1']?.achievementStatus).toBe('red');
    expect(dataset.dataQuality.negativeSalesRowCount).toBe(1);
    expect(dataset.dataQuality.negativeSalesTotal).toBe(-100);
  });

  it('counts multi-line managers once when filtered to one line and rolls up only filtered reps', () => {
    const ff = makeFF([
      makeAllocRow({
        line: 'Line A',
        emp1Code: 'C1',
        emp1Username: 'rep_a',
        emp2Username: 'dm_a',
        emp3Username: 'am_a',
        emp4Username: 'lm_shared',
        emp5Username: 'bum_shared',
      }),
      makeAllocRow({
        line: 'Line B',
        brickId: 'B2',
        emp1Code: 'C2',
        emp1Username: 'rep_b',
        emp2Username: 'dm_b',
        emp3Username: 'am_b',
        emp4Username: 'lm_shared',
        emp5Username: 'bum_shared',
      }),
    ]);
    const sales = makeSales([
      makeSalesRow({ employeeCode: 'C1', lineName: 'Line A', targetValue: 200, salesValue: 180 }),
      makeSalesRow({ employeeCode: 'C2', lineName: 'Line B', targetValue: 1000, salesValue: 100 }),
    ]);

    const dataset = buildOrgDataset(ff, sales);
    const filtered = computeDashboardMetrics(dataset, ['Line A'], {});

    expect(filtered.nodeMetricsById['lm_shared']?.lines).toEqual(['Line A']);
    expect(filtered.nodeMetricsById['lm_shared']?.targetValue).toBe(200);
    expect(filtered.nodeMetricsById['lm_shared']?.salesValue).toBe(180);
    expect(filtered.nodeMetricsById['lm_shared']?.achievementPct).toBeCloseTo(90, 5);
    expect(filtered.nodeMetricsById['lm_shared']?.achievementStatus).toBe('green');
    expect(filtered.levelUtilization.find((l) => l.level === 'LM')?.total).toBe(1);
    expect(filtered.levelUtilization.find((l) => l.level === 'Rep')?.total).toBe(1);
  });
});

describe('Hires, conflict detection, and Zod validation', () => {
  it('updates utilization when hiring into vacant Rep or Manager and restores vacancy when removed', () => {
    const ff = makeFF([
      makeAllocRow({
        emp1Username: 'rep_vac',
        emp1Name: 'Vacant Rep',
        emp2Username: 'dm_vac',
        emp2Name: 'Vacant DM',
      }),
    ]);
    const dataset = buildOrgDataset(ff, makeSales([]));

    const before = computeDashboardMetrics(dataset, [], {});
    expect(before.levelUtilization.find((l) => l.level === 'Rep')?.vacant).toBe(1);
    expect(before.levelUtilization.find((l) => l.level === 'DM')?.vacant).toBe(1);

    const hires: Record<string, HireRecord> = {
      rep_vac: {
        positionUsername: 'rep_vac',
        level: 'Rep',
        employeeName: 'Mona Ali',
        hiringDate: '2026-12-15',
        salaryEgp: 18000,
        yearsOfExperience: 3,
        createdAt: '2026-12-15T10:00:00Z',
        updatedAt: '2026-12-15T10:00:00Z',
      },
      dm_vac: {
        positionUsername: 'dm_vac',
        level: 'DM',
        employeeName: 'Karim Hassan',
        hiringDate: '2026-12-16',
        salaryEgp: 35000,
        yearsOfExperience: 8,
        createdAt: '2026-12-16T10:00:00Z',
        updatedAt: '2026-12-16T10:00:00Z',
      },
    };

    const after = computeDashboardMetrics(dataset, [], hires);
    expect(after.levelUtilization.find((l) => l.level === 'Rep')).toMatchObject({
      active: 1,
      vacant: 0,
      status: 'green',
    });
    expect(after.levelUtilization.find((l) => l.level === 'DM')).toMatchObject({
      active: 1,
      vacant: 0,
      status: 'green',
    });
    expect(after.nodeMetricsById['rep_vac']?.isNewHire).toBe(true);
    expect(after.nodeMetricsById['rep_vac']?.displayName).toBe('Mona Ali');

    // Removing hires restores vacant state
    const reverted = computeDashboardMetrics(dataset, [], {});
    expect(reverted.levelUtilization.find((l) => l.level === 'Rep')?.vacant).toBe(1);
    expect(reverted.levelUtilization.find((l) => l.level === 'DM')?.vacant).toBe(1);
  });

  it('detects filled_in_file and missing_from_file hire conflicts', () => {
    const ff = makeFF([
      makeAllocRow({ emp1Username: 'rep_filled', emp1Name: 'CRM Filled Name' }),
      makeAllocRow({
        brickId: 'B2',
        emp1Username: 'rep_still_vac',
        emp1Name: 'Vacant_Rep',
      }),
    ]);
    const dataset = buildOrgDataset(ff, null);

    const baseHire = {
      level: 'Rep' as const,
      employeeName: 'New Hire',
      hiringDate: '2026-12-01',
      salaryEgp: 15000,
      yearsOfExperience: 2,
      createdAt: '2026-12-01T00:00:00Z',
      updatedAt: '2026-12-01T00:00:00Z',
    };

    const conflicts = detectHireConflicts(dataset, [
      { ...baseHire, positionUsername: 'rep_filled' },
      { ...baseHire, positionUsername: 'rep_gone' },
      { ...baseHire, positionUsername: 'rep_still_vac' },
    ]);

    expect(conflicts).toHaveLength(2);
    expect(conflicts.find((c) => c.positionUsername === 'rep_filled')).toMatchObject({
      kind: 'filled_in_file',
      fileEmployeeName: 'CRM Filled Name',
      fileLevel: 'Rep',
    });
    expect(conflicts.find((c) => c.positionUsername === 'rep_gone')).toMatchObject({
      kind: 'missing_from_file',
    });
  });

  it('validates HireRecordSchema edge cases', () => {
    const valid = HireRecordSchema.safeParse({
      positionUsername: 'rep_1',
      level: 'Rep',
      employeeName: 'Nadia Saleh',
      hiringDate: '2026-12-20',
      salaryEgp: 12000,
      yearsOfExperience: 0,
      createdAt: '2026-12-20T00:00:00Z',
      updatedAt: '2026-12-20T00:00:00Z',
    });
    expect(valid.success).toBe(true);

    expect(
      HireRecordSchema.safeParse({
        positionUsername: 'rep_1',
        level: 'Rep',
        employeeName: '   ',
        hiringDate: '2026-12-20',
        salaryEgp: 12000,
        yearsOfExperience: 2,
        createdAt: '2026-12-20T00:00:00Z',
        updatedAt: '2026-12-20T00:00:00Z',
      }).success,
    ).toBe(false);

    expect(
      HireRecordSchema.safeParse({
        positionUsername: 'rep_1',
        level: 'Rep',
        employeeName: 'Nadia Saleh',
        hiringDate: '2026-12-20',
        salaryEgp: 0,
        yearsOfExperience: 2,
        createdAt: '2026-12-20T00:00:00Z',
        updatedAt: '2026-12-20T00:00:00Z',
      }).success,
    ).toBe(false);

    expect(
      HireRecordSchema.safeParse({
        positionUsername: 'rep_1',
        level: 'Rep',
        employeeName: 'Nadia Saleh',
        hiringDate: '2026-12-20',
        salaryEgp: 10000,
        yearsOfExperience: 51,
        createdAt: '2026-12-20T00:00:00Z',
        updatedAt: '2026-12-20T00:00:00Z',
      }).success,
    ).toBe(false);

    expect(
      HireRecordSchema.safeParse({
        positionUsername: 'rep_1',
        level: 'Rep',
        employeeName: 'Nadia Saleh',
        hiringDate: '2026-12-20',
        salaryEgp: 10000,
        yearsOfExperience: -1,
        createdAt: '2026-12-20T00:00:00Z',
        updatedAt: '2026-12-20T00:00:00Z',
      }).success,
    ).toBe(false);
  });
});

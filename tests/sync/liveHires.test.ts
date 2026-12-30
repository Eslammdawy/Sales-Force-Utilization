import { describe, expect, it } from 'vitest';
import { buildOrgDataset } from '../../src/domain/buildOrgAndJoin.ts';
import {
  computeProtectedHireUsernames,
  detectLiveHireConflicts,
  isLiveHireActiveForCurrentMonth,
  patchLiveSnapshotForHire,
  patchLiveSnapshotForRemove,
  prefillHireName,
  validateClientSheetName,
} from '../../src/domain/liveHires.ts';
import type { RemoteHireRow } from '../../src/remote/sheetsApi.ts';
import type { ParseFFResult, ParseSalesResult } from '../../src/types/domain.ts';

function makeDataset() {
  const ff: ParseFFResult = {
    allocationMonth: '202611',
    rawRowCount: 4,
    droppedEmptyEmp5Count: 0,
    droppedExcludedBumCounts: {},
    rows: [
      {
        positionId: 'P1', brickId: 'B1', brick: 'B1', line: 'L1', share: 1, date: '202611', hiringDate: '20261001',
        emp1Code: 'E1', emp1Name: 'Cairo_Sara Ali_C1', emp1Username: 'rep_sync',
        emp2Name: 'DM_Omar_L1', emp2Username: 'dm_sync',
        emp3Name: 'AM', emp3Username: 'am_1', emp4Name: 'LM', emp4Username: 'lm_1', emp5Name: 'BUM', emp5Username: 'bum_1',
      },
      {
        positionId: 'P2', brickId: 'B2', brick: 'B2', line: 'L1', share: 1, date: '202611', hiringDate: '',
        emp1Code: 'E2', emp1Name: 'Alex_Vacant_C2', emp1Username: 'rep_vac',
        emp2Name: 'DM_Omar_L1', emp2Username: 'dm_sync',
        emp3Name: 'AM', emp3Username: 'am_1', emp4Name: 'LM', emp4Username: 'lm_1', emp5Name: 'BUM', emp5Username: 'bum_1',
      },
      {
        positionId: 'P3', brickId: 'B3', brick: 'B3', line: 'L1', share: 1, date: '202611', hiringDate: '20261001',
        emp1Code: 'E3', emp1Name: 'Giza_Other Person_C3', emp1Username: 'rep_diff',
        emp2Name: 'DM_Other_L1', emp2Username: 'dm_other',
        emp3Name: 'AM', emp3Username: 'am_1', emp4Name: 'LM', emp4Username: 'lm_1', emp5Name: 'BUM', emp5Username: 'bum_1',
      },
    ],
  };
  return buildOrgDataset(ff, null);
}

function makeHire(overrides: Partial<RemoteHireRow>): RemoteHireRow {
  return {
    hireId: 'h1',
    positionUsername: 'rep_sync',
    level: 'Rep',
    employeeName: 'Sara Ali',
    sheetName: 'Cairo_Sara Ali_C1',
    hiringDate: '2026-10-01',
    yearsOfExperience: 3,
    status: 'active',
    createdAt: '2026-10-01T10:00:00Z',
    updatedAt: '2026-10-01T10:00:00Z',
    salaryEGP: 18000,
    ...overrides,
  };
}

describe('liveHires domain logic', () => {
  it('prefills CRM sheet name by replacing only the vacant word', () => {
    expect(prefillHireName('Cairo east B_Vacant_C2', 'Ahmed Ali')).toBe('Cairo east B_Ahmed Ali_C2');
    expect(prefillHireName('Cairo east B_VAC_C2', '  Ahmed   Ali  ')).toBe('Cairo east B_Ahmed Ali_C2');
    expect(prefillHireName('Cairo east B_Vacant_C2', '')).toBe('Cairo east B_Vacant_C2');
  });

  it('validates client sheet names identically to server', () => {
    expect(validateClientSheetName('Cairo_Ahmed Ali_C2')).toBeNull();
    expect(validateClientSheetName('')).not.toBeNull();
    expect(validateClientSheetName('Still Vacant')).not.toBeNull();
    expect(validateClientSheetName('=FORMULA')).not.toBeNull();
    expect(validateClientSheetName('X'.repeat(121))).not.toBeNull();
  });

  it('classifies in-sync, vacant_again, different_name, missing, and dm_mismatch', () => {
    const dataset = makeDataset();
    const dmOwn = {
      dm_sync: { names: ['DM_Own_Mismatch_L1'], hiringDates: ['20261001'] },
    };
    const hires: RemoteHireRow[] = [
      makeHire({ hireId: 'h_ok', positionUsername: 'rep_sync', sheetName: '  cairo_sara   ali_c1 ', structureMonth: '202611' }),
      makeHire({ hireId: 'h_vac', positionUsername: 'rep_vac', sheetName: 'Alex_Old Hire_C2', structureMonth: '202611' }),
      makeHire({ hireId: 'h_diff', positionUsername: 'rep_diff', sheetName: 'Giza_Expected_C3', structureMonth: '202611' }),
      makeHire({ hireId: 'h_miss', positionUsername: 'rep_gone', sheetName: 'Gone', structureMonth: '202611' }),
      makeHire({ hireId: 'h_dm', positionUsername: 'dm_sync', level: 'DM', sheetName: 'DM_Omar_L1', structureMonth: '202611' }),
      makeHire({ hireId: 'h_closed', positionUsername: 'rep_vac', status: 'closed', structureMonth: '202611' }),
    ];

    const res = detectLiveHireConflicts(dataset, dmOwn, hires);
    expect(Object.keys(res.inSyncByUsername)).toEqual(['rep_sync']);

    const byId = new Map(res.conflicts.map((c) => [c.hire.hireId, c.kind]));
    expect(byId.get('h_vac')).toBe('vacant_again');
    expect(byId.get('h_diff')).toBe('different_name');
    expect(byId.get('h_miss')).toBe('missing');
    expect(byId.get('h_dm')).toBe('dm_mismatch');
    expect(byId.has('h_closed')).toBe(false);
    expect(byId.has('h_ok')).toBe(false);
  });

  it('patches Rep and DM snapshots in memory on save and remove without conflicts', () => {
    const baseFf: ParseFFResult = {
      allocationMonth: '202611',
      rawRowCount: 3,
      droppedEmptyEmp5Count: 0,
      droppedExcludedBumCounts: {},
      rows: [
        {
          positionId: 'P1', brickId: 'B1', brick: 'B1', line: 'L1', share: 1, date: '202611', hiringDate: '',
          emp1Code: 'E1', emp1Name: 'Alex_Vacant_C1', emp1Username: 'rep_vac',
          emp2Name: 'DM_Vacant_L1', emp2Username: 'dm_vac',
          emp3Name: 'AM', emp3Username: 'am_1', emp4Name: 'LM', emp4Username: 'lm_1', emp5Name: 'BUM', emp5Username: 'bum_1',
        },
        {
          positionId: 'P2', brickId: 'B2', brick: 'B2', line: 'L1', share: 1, date: '202611', hiringDate: '20240101',
          emp1Code: 'E2', emp1Name: 'Cairo_Sara_C2', emp1Username: 'rep_other',
          emp2Name: 'DM_Vacant_L1', emp2Username: 'dm_vac',
          emp3Name: 'AM', emp3Username: 'am_1', emp4Name: 'LM', emp4Username: 'lm_1', emp5Name: 'BUM', emp5Username: 'bum_1',
        },
      ],
    };
    const baseDmOwn = {
      dm_vac: { names: ['DM_Own_Vacant_L1'], hiringDates: ['20230501'] },
    };

    // Patch Rep hire
    const repHire = makeHire({
      hireId: 'h_rep',
      positionUsername: 'rep_vac',
      level: 'Rep',
      employeeName: 'Ahmed Ali',
      sheetName: 'Alex_Ahmed Ali_C1',
      hiringDate: '2026-10-15',
    });
    const afterRepSave = patchLiveSnapshotForHire(baseFf, baseDmOwn, repHire, '20261015');
    expect(afterRepSave.ffResult.rows[0]!.emp1Name).toBe('Alex_Ahmed Ali_C1');
    expect(afterRepSave.ffResult.rows[0]!.hiringDate).toBe('20261015');
    expect(afterRepSave.ffResult.rows[1]!.emp1Name).toBe('Cairo_Sara_C2');
    expect(afterRepSave.dmOwn).toEqual(baseDmOwn);

    const repConflictCheck = detectLiveHireConflicts(
      buildOrgDataset(afterRepSave.ffResult, null),
      afterRepSave.dmOwn,
      [repHire],
    );
    expect(repConflictCheck.conflicts).toHaveLength(0);
    expect(repConflictCheck.inSyncByUsername['rep_vac']?.employeeName).toBe('Ahmed Ali');

    // Patch DM hire
    const dmHire = makeHire({
      hireId: 'h_dm',
      positionUsername: 'dm_vac',
      level: 'DM',
      employeeName: 'Omar Hassan',
      sheetName: 'DM_Omar Hassan_L1',
      hiringDate: '2026-10-20',
    });
    const afterDmSave = patchLiveSnapshotForHire(
      afterRepSave.ffResult,
      afterRepSave.dmOwn,
      dmHire,
      '20261020',
    );
    expect(afterDmSave.ffResult.rows[0]!.emp2Name).toBe('DM_Omar Hassan_L1');
    expect(afterDmSave.ffResult.rows[1]!.emp2Name).toBe('DM_Omar Hassan_L1');
    expect(afterDmSave.dmOwn['dm_vac']).toEqual({
      names: ['DM_Omar Hassan_L1'],
      hiringDates: ['20261020'],
    });

    const dmConflictCheck = detectLiveHireConflicts(
      buildOrgDataset(afterDmSave.ffResult, null),
      afterDmSave.dmOwn,
      [repHire, dmHire],
    );
    expect(dmConflictCheck.conflicts).toHaveLength(0);
    expect(Object.keys(dmConflictCheck.inSyncByUsername).sort()).toEqual(['dm_vac', 'rep_vac']);

    // Patch Rep remove
    const afterRepRemove = patchLiveSnapshotForRemove(
      afterDmSave.ffResult,
      afterDmSave.dmOwn,
      { ...repHire, status: 'removed' },
      {
        nameText: 'Alex_Vacant_C1',
        hiringDateText: '',
        ownNameText: '',
        ownHiringDateText: '',
      },
    );
    expect(afterRepRemove.ffResult.rows[0]!.emp1Name).toBe('Alex_Vacant_C1');
    expect(afterRepRemove.ffResult.rows[0]!.hiringDate).toBe('');

    // Patch DM remove
    const afterDmRemove = patchLiveSnapshotForRemove(
      afterRepRemove.ffResult,
      afterRepRemove.dmOwn,
      { ...dmHire, status: 'removed' },
      {
        nameText: 'DM_Vacant_L1',
        hiringDateText: '',
        ownNameText: 'DM_Own_Vacant_L1',
        ownHiringDateText: '20230501',
      },
    );
    expect(afterDmRemove.ffResult.rows[0]!.emp2Name).toBe('DM_Vacant_L1');
    expect(afterDmRemove.ffResult.rows[1]!.emp2Name).toBe('DM_Vacant_L1');
    expect(afterDmRemove.dmOwn['dm_vac']).toEqual({
      names: ['DM_Own_Vacant_L1'],
      hiringDates: ['20230501'],
    });
  });

  it('respects month-aware hire precedence for structureMonth and legacy hires', () => {
    const hire202611 = makeHire({
      hireId: 'h_nov',
      positionUsername: 'rep_sync',
      sheetName: 'Cairo_Sara Ali_C1',
      structureMonth: '202611',
    });
    const legacyHire = makeHire({
      hireId: 'h_legacy',
      positionUsername: 'rep_sync',
      sheetName: 'Cairo_Sara Ali_C1',
    });

    // Same month: active & protected
    expect(isLiveHireActiveForCurrentMonth(hire202611, '202611', '202611', 'Cairo_Sara Ali_C1')).toBe(true);
    // Month rolled forward (FF or Sales newer): ignored
    expect(isLiveHireActiveForCurrentMonth(hire202611, '202612', '202611', 'Cairo_Sara Ali_C1')).toBe(false);
    expect(isLiveHireActiveForCurrentMonth(hire202611, '202611', '202612', 'Cairo_Sara Ali_C1')).toBe(false);

    // Legacy hire without structureMonth
    expect(isLiveHireActiveForCurrentMonth(legacyHire, '202611', '202611', 'Cairo_Sara Ali_C1')).toBe(true);
    expect(isLiveHireActiveForCurrentMonth(legacyHire, '202611', '202612', 'Cairo_Sara Ali_C1')).toBe(false);
    expect(isLiveHireActiveForCurrentMonth(legacyHire, '202611', '202611', 'Cairo_New Name_C1')).toBe(false);

    // Same-month Sales saying Vacant does NOT overwrite or conflict with active hire
    const ffNov: ParseFFResult = {
      allocationMonth: '202611',
      rawRowCount: 1,
      droppedEmptyEmp5Count: 0,
      droppedExcludedBumCounts: {},
      rows: [
        {
          positionId: 'P1', position: 'POS_1', brickId: 'B1', brick: 'B1', line: 'L1', share: 1, date: '202611', hiringDate: '20261101',
          emp1Code: 'E1', emp1Name: 'Cairo_Sara Ali_C1', emp1Username: 'rep_sync',
          emp2Name: 'DM_Omar_L1', emp2Username: 'dm_sync',
          emp3Name: 'AM', emp3Username: 'am_1', emp4Name: 'LM', emp4Username: 'lm_1', emp5Name: 'BUM', emp5Username: 'bum_1',
        },
      ],
    };
    const salesNov: ParseSalesResult = {
      salesMonth: '202611',
      rawRowCount: 1,
      rows: [
        {
          l1Name: 'Cairo_Vacant_C1', l1PosName: 'POS_1', l2Name: 'DM_Omar_L1', l3Name: 'AM', l4Name: 'LM', l5Name: 'BUM',
          employeeCode: '', lineName: '', brandName: 'B', itemName: 'I', targetValue: 100, salesValue: 50, lastYearValue: 0, date: '202611',
        },
      ],
    };
    const protectedSameMonth = computeProtectedHireUsernames(ffNov, salesNov, [hire202611]);
    expect(protectedSameMonth.has('rep_sync')).toBe(true);
    const dsSameMonth = buildOrgDataset(ffNov, salesNov, { protectedHireUsernames: protectedSameMonth });
    expect(dsSameMonth.positionsById['rep_sync']?.displayName).toBe('Cairo_Sara Ali_C1');
    expect(detectLiveHireConflicts(dsSameMonth, {}, [hire202611]).conflicts).toHaveLength(0);

    // Next-month Sales (202612) ignores old 202611 hire with 0 conflicts and enforces Sales name/vacancy
    const salesDec: ParseSalesResult = { ...salesNov, salesMonth: '202612' };
    const protectedNextMonth = computeProtectedHireUsernames(ffNov, salesDec, [hire202611]);
    expect(protectedNextMonth.has('rep_sync')).toBe(false);
    const dsNextMonth = buildOrgDataset(ffNov, salesDec, { protectedHireUsernames: protectedNextMonth });
    expect(dsNextMonth.positionsById['rep_sync']?.displayName).toBe('Cairo_Vacant_C1');
    expect(dsNextMonth.positionsById['rep_sync']?.isFileVacant).toBe(true);
    const conflictNextMonth = detectLiveHireConflicts(dsNextMonth, {}, [hire202611]);
    expect(conflictNextMonth.conflicts).toHaveLength(0);
    expect(Object.keys(conflictNextMonth.inSyncByUsername)).toHaveLength(0);
  });
});

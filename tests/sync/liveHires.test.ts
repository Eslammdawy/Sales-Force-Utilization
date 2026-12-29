import { describe, expect, it } from 'vitest';
import { buildOrgDataset } from '../../src/domain/buildOrgAndJoin.ts';
import {
  detectLiveHireConflicts,
  prefillHireName,
  validateClientSheetName,
} from '../../src/domain/liveHires.ts';
import type { RemoteHireRow } from '../../src/remote/sheetsApi.ts';
import type { ParseFFResult } from '../../src/types/domain.ts';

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
      makeHire({ hireId: 'h_ok', positionUsername: 'rep_sync', sheetName: '  cairo_sara   ali_c1 ' }),
      makeHire({ hireId: 'h_vac', positionUsername: 'rep_vac', sheetName: 'Alex_Old Hire_C2' }),
      makeHire({ hireId: 'h_diff', positionUsername: 'rep_diff', sheetName: 'Giza_Expected_C3' }),
      makeHire({ hireId: 'h_miss', positionUsername: 'rep_gone', sheetName: 'Gone' }),
      makeHire({ hireId: 'h_dm', positionUsername: 'dm_sync', level: 'DM', sheetName: 'DM_Omar_L1' }),
      makeHire({ hireId: 'h_closed', positionUsername: 'rep_vac', status: 'closed' }),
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
});

import { describe, expect, it } from 'vitest';
import { createGasEnv, FakeSheet } from './gasMock.ts';

const FF_HEADERS = [
  'PositionID',
  'BrickID',
  'Brick',
  'Line',
  'Share',
  'Date',
  'HiringDate',
  'Emp1Code',
  'Emp1Name',
  'Emp1Username',
  'Emp2Name',
  'Emp2Username',
  'Emp3Name',
  'Emp3Username',
  'Emp4Name',
  'Emp4Username',
  'Emp5Name',
  'Emp5Username',
];

const SALES_HEADERS = [
  'L1Name',
  'L2Name',
  'L3Name',
  'L4Name',
  'EmployeeCode',
  'LineName',
  'BrandName',
  'ItemName',
  'TargetValue',
  'SalesValue',
  'Date',
];

function makeSampleSheets() {
  const ff = new FakeSheet('FFAllocation', [
    FF_HEADERS,
    // Active Rep under vacant DM
    ['P1', 'B1', 'Brick 1', 'LineA', 0.6, 202611, 20240115, 'E001', 'Alpha Active', 'rep_alpha', 'North_Vacant_DM', 'dm_north', 'AM One', 'am_one', 'LM One', 'lm_one', 'BUM Alpha', 'bum_alpha'],
    // Vacant Rep (2 rows, empty HiringDate) under vacant DM
    ['P2', 'B1', 'Brick 1', 'LineA', 0.4, 202611, '', 'E002', 'Cairo east B_Vacant_C2', 'rep_vac', 'North_Vacant_DM', 'dm_north', 'AM One', 'am_one', 'LM One', 'lm_one', 'BUM Alpha', 'bum_alpha'],
    ['P2', 'B2', 'Brick 2', 'LineA', 1.0, 202611, '', 'E002', 'Cairo east B_Vacant_C2', 'rep_vac', 'North_Vacant_DM', 'dm_north', 'AM One', 'am_one', 'LM One', 'lm_one', 'BUM Alpha', 'bum_alpha'],
    // DM's own row (empty Emp5Name — dropped from snapshot rows, MUST be updated on DM hire!)
    ['P_DM', 'B9', 'Brick 9', 'LineA', 1.0, 202611, 20230501, 'E099', 'North Own Vacant_DM', 'dm_north', '', '', '', '', '', '', '', ''],
    // Excluded BUM row
    ['P_EX', 'B8', 'Brick 8', 'LineA', 1.0, 202611, '', 'E999', 'Excluded Rep', 'rep_ex', 'DM Ex', 'dm_ex', 'AM Ex', 'am_ex', 'LM Ex', 'lm_ex', 'BUM_others', 'bum_ex'],
  ]);

  const sales = new FakeSheet('Sales', [
    SALES_HEADERS,
    ['Alpha Active', 'L2', 'L3', 'L4A', 'E001', 'LineA', 'BrandX', 'Item 1', 1000, 1200, 202611],
    ['Alpha Active', 'L2', 'L3', 'L4A', 'E001', 'LineA', 'BrandX', 'Item 2', 500, -100, 202611],
  ]);

  return { ff, sales };
}

describe('Apps Script backend (in-memory GAS runtime)', () => {
  it('serves keyless version without reading data tabs and returns full hire fields including salary and undo metadata', () => {
    const { ff, sales } = makeSampleSheets();
    const env = createGasEnv([ff, sales]);

    const ok = env.post({ action: 'version' });
    expect(ok.ok).toBe(true);
    expect(ok.data.role).toBeUndefined();
    expect(typeof ok.data.version).toBe('string');
    // version must NEVER read FFAllocation or Sales
    expect(ff.readCount).toBe(0);
    expect(sales.readCount).toBe(0);

    // Keyless saveHire works and returns salary
    const saveRes = env.post({
      action: 'saveHire',
      positionUsername: 'rep_vac',
      level: 'Rep',
      expectedCurrentName: 'Cairo east B_Vacant_C2',
      newName: 'Cairo east B_Test Person_C2',
      hiringDate: '2026-11-01',
      salary: 22000,
      yearsOfExperience: 4,
    });
    expect(saveRes.ok).toBe(true);
    expect(saveRes.data.hire.salaryEGP).toBe(22000);

    // Keyless hires returns full owner data including salary and undo metadata
    const hiresRes = env.post({ action: 'hires' });
    expect(hiresRes.ok).toBe(true);
    expect(hiresRes.data.hires).toHaveLength(1);
    const h = hiresRes.data.hires[0];
    expect(h.salaryEGP).toBe(22000);
    expect(h.previousName).toBe('Cairo east B_Vacant_C2');
    expect(h.previousHiringDate).toBe('');
    expect(h.writtenHiringDate).toBeDefined();
    expect(h.yearsOfExperience).toBe(4);
  });

  it('hires a Rep and undoes EXACTLY (only target cells changed, empty cells restored truly empty)', () => {
    const { ff, sales } = makeSampleSheets();
    const env = createGasEnv([ff, sales]);

    const before = ff.snapshotExact();
    const saved = env.post({
      action: 'saveHire',
      positionUsername: 'REP_VAC', // case-insensitive
      level: 'Rep',
      expectedCurrentName: '  cairo east b_vacant_c2 ',
      newName: '  Cairo east B_\tNew\x07  Hire_C2 ',
      hiringDate: '2026-10-20',
      salary: 18500,
      yearsOfExperience: 3,
    });
    expect(saved.ok).toBe(true);
    expect(saved.data.hire.sheetName).toBe('Cairo east B_New Hire_C2');
    expect(saved.data.rowsWritten).toBe(2);

    const afterSave = ff.snapshotExact();
    const diffSave: string[] = [];
    for (let r = 0; r < before.length; r++) {
      for (let c = 0; c < before[r]!.length; c++) {
        if (before[r]![c] !== afterSave[r]![c]) {
          diffSave.push(`r${r + 1}:${FF_HEADERS[c]}`);
        }
      }
    }
    expect(diffSave.sort()).toEqual([
      'r3:Emp1Name',
      'r3:HiringDate',
      'r4:Emp1Name',
      'r4:HiringDate',
    ]);

    // Second active hire on same position -> CONFLICT
    const dup = env.post({
      action: 'saveHire',
      positionUsername: 'rep_vac',
      level: 'Rep',
      expectedCurrentName: 'Cairo east B_New Hire_C2',
      newName: 'Another Name',
      hiringDate: '2026-10-21',
      salary: 19000,
      yearsOfExperience: 2,
    });
    expect(dup.ok).toBe(false);
    expect(dup.error?.code).toBe('CONFLICT');

    // Undo restores EVERY cell byte-for-byte including empty HiringDate
    const undone = env.post({
      action: 'removeHire',
      hireId: saved.data.hire.hireId,
    });
    expect(undone.ok).toBe(true);
    expect(undone.data.hire.status).toBe('removed');
    expect(ff.snapshotExact()).toEqual(before);

    // Hiring again after removal appends a new row and succeeds
    const rehire = env.post({
      action: 'saveHire',
      positionUsername: 'rep_vac',
      level: 'Rep',
      expectedCurrentName: 'Cairo east B_Vacant_C2',
      newName: 'Cairo east B_Second Hire_C2',
      hiringDate: '2026-11-02',
      salary: 20000,
      yearsOfExperience: 5,
    });
    expect(rehire.ok).toBe(true);
    expect(env.post({ action: 'hires' }).data.hires).toHaveLength(2);
  });

  it('hires a DM (subordinate rows + own dropped row) and undoes EXACTLY including different previousOwnName', () => {
    const { ff, sales } = makeSampleSheets();
    const env = createGasEnv([ff, sales]);

    const before = ff.snapshotExact();
    const saved = env.post({
      action: 'saveHire',
      positionUsername: 'dm_north',
      level: 'DM',
      expectedCurrentName: 'North_Vacant_DM',
      newName: 'North_Omar DM_LineA',
      hiringDate: '2026-10-15',
      salary: 45000,
      yearsOfExperience: 10,
    });
    expect(saved.ok).toBe(true);
    expect(saved.data.rowsWritten).toBe(4); // 3 sub rows + 1 own row

    const afterSave = ff.snapshotExact();
    const diffSave: string[] = [];
    for (let r = 0; r < before.length; r++) {
      for (let c = 0; c < before[r]!.length; c++) {
        if (before[r]![c] !== afterSave[r]![c]) {
          diffSave.push(`r${r + 1}:${FF_HEADERS[c]}`);
        }
      }
    }
    expect(diffSave.sort()).toEqual([
      'r2:Emp2Name',
      'r3:Emp2Name',
      'r4:Emp2Name',
      'r5:Emp1Name',
      'r5:HiringDate',
    ]);

    const undone = env.post({
      action: 'removeHire',
      hireId: saved.data.hire.hireId,
    });
    expect(undone.ok).toBe(true);
    expect(ff.snapshotExact()).toEqual(before);
  });

  it('enforces server-side level detection, input validation, and mixed-row CONFLICT', () => {
    const { ff, sales } = makeSampleSheets();
    const env = createGasEnv([ff, sales]);

    // Wrong level sent by client (rep_vac is Rep, not DM)
    const wrongLvl = env.post({
      action: 'saveHire',
      positionUsername: 'rep_vac',
      level: 'DM',
      expectedCurrentName: 'Cairo east B_Vacant_C2',
      newName: 'Test Person',
      hiringDate: '2026-10-01',
      salary: 10000,
      yearsOfExperience: 1,
    });
    expect(wrongLvl.error?.code).toBe('VALIDATION_ERROR');
    expect(wrongLvl.error?.field).toBe('level');

    // Formula injection / vacant name / bad date / bad salary / bad years
    for (const [patch, field] of [
      [{ newName: '=SUM(1,2)' }, 'newName'],
      [{ newName: '+bad' }, 'newName'],
      [{ newName: 'Still Vacant' }, 'newName'],
      [{ newName: 'A'.repeat(121) }, 'newName'],
      [{ hiringDate: '2026-02-30' }, 'hiringDate'],
      [{ hiringDate: '2099-01-01' }, 'hiringDate'],
      [{ salary: 0 }, 'salary'],
      [{ yearsOfExperience: 51 }, 'yearsOfExperience'],
      [{ expectedCurrentName: '' }, 'expectedCurrentName'],
    ] as Array<[Record<string, unknown>, string]>) {
      const r = env.post({
        action: 'saveHire',
        positionUsername: 'rep_vac',
        level: 'Rep',
        expectedCurrentName: 'Cairo east B_Vacant_C2',
        newName: 'Good Name',
        hiringDate: '2026-10-01',
        salary: 10000,
        yearsOfExperience: 2,
        ...patch,
      });
      expect(r.ok).toBe(false);
      expect(r.error?.code).toBe('VALIDATION_ERROR');
      expect(r.error?.field).toBe(field);
    }

    // AM/LM/BUM rejected
    const amRes = env.post({
      action: 'saveHire',
      positionUsername: 'am_one',
      level: 'DM',
      expectedCurrentName: 'AM One',
      newName: 'Good Name',
      hiringDate: '2026-10-01',
      salary: 10000,
      yearsOfExperience: 2,
    });
    expect(amRes.error?.code).toBe('VALIDATION_ERROR');

    // Mixed target rows -> CONFLICT and nothing written
    ff.data[3]![8] = 'Different Vacant Name';
    const mixed = env.post({
      action: 'saveHire',
      positionUsername: 'rep_vac',
      level: 'Rep',
      expectedCurrentName: 'Cairo east B_Vacant_C2',
      newName: 'Good Name',
      hiringDate: '2026-10-01',
      salary: 10000,
      yearsOfExperience: 2,
    });
    expect(mixed.ok).toBe(false);
    expect(mixed.error?.code).toBe('CONFLICT');
    expect(ff.data[2]![8]).toBe('Cairo east B_Vacant_C2');
  });

  it('rejects removeHire on manual edit, supports closeHire, and handles L1/L2 cache + version race', () => {
    const { ff, sales } = makeSampleSheets();
    const env = createGasEnv([ff, sales]);

    // 1. Build -> L1 cache -> L2 drive (after L1 chunk loss) -> notModified
    const s1 = env.post({ action: 'snapshot' });
    expect(s1.ok).toBe(true);
    expect(s1.data.source).toBe('build');

    const s2 = env.post({ action: 'snapshot' });
    expect(s2.data.source).toBe('cache');

    const notMod = env.post({ action: 'snapshot', knownVersion: s1.data.version });
    expect(notMod.data.notModified).toBe(true);

    // Evict one chunk from L1 -> must fall back to L2 drive and refill L1
    env.cache.delete(`sfu_snap_v2_${s1.data.version}_0`);
    const s3 = env.post({ action: 'snapshot' });
    expect(s3.data.source).toBe('drive');
    expect(env.cache.has(`sfu_snap_v2_${s1.data.version}_0`)).toBe(true);

    // 2. Version race: bump DATA_VERSION during build -> must NOT cache stale build
    const bump = env.context.bumpDataVersion_ as () => string;
    const staleVersion = bump();
    env.onBeforeBuildSnapshot = () => {
      env.props.set('DATA_VERSION', String(Number(staleVersion) + 10));
    };
    const raced = env.post({ action: 'snapshot' });
    expect(raced.ok).toBe(true);
    expect(raced.data.source).toBe('build');
    expect(env.cache.has(`sfu_snap_v2_${staleVersion}_meta`)).toBe(false);
    env.onBeforeBuildSnapshot = undefined;

    // 3. Cache rebuild failure after saveHire does NOT fail the save
    env.failDriveWrites = true;
    const saved = env.post({
      action: 'saveHire',
      positionUsername: 'rep_vac',
      level: 'Rep',
      expectedCurrentName: 'Cairo east B_Vacant_C2',
      newName: 'Cairo east B_Real Person_C2',
      hiringDate: '2026-10-12',
      salary: 15000,
      yearsOfExperience: 2,
    });
    expect(saved.ok).toBe(true);
    expect(saved.data.cacheRebuilt).toBe(false);
    env.failDriveWrites = false;

    // 4. Manual edit breaks removeHire -> CONFLICT
    ff.data[2]![8] = 'Manually Edited Name';
    const undoFail = env.post({ action: 'removeHire', hireId: saved.data.hire.hireId });
    expect(undoFail.ok).toBe(false);
    expect(undoFail.error?.code).toBe('CONFLICT');

    // 5. closeHire succeeds without touching FFAllocation
    const closed = env.post({ action: 'closeHire', hireId: saved.data.hire.hireId });
    expect(closed.ok).toBe(true);
    expect(closed.data.hire.status).toBe('closed');
    expect(ff.data[2]![8]).toBe('Manually Edited Name');
  });

  it('skips full snapshot rebuild on saveHire and removeHire and returns patch metadata', () => {
    const { ff, sales } = makeSampleSheets();
    const env = createGasEnv([ff, sales]);

    // Seed initial snapshot
    const initialSnap = env.post({ action: 'snapshot' });
    expect(initialSnap.ok).toBe(true);
    const salesReadsBeforeSave = sales.readCount;

    // saveHire must NOT read Sales sheet and must return previousVersion + writtenHiringDateText
    const saved = env.post({
      action: 'saveHire',
      positionUsername: 'dm_north',
      level: 'DM',
      expectedCurrentName: 'North_Vacant_DM',
      newName: 'North_Omar DM_LineA',
      hiringDate: '2026-10-15',
      salary: 45000,
      yearsOfExperience: 10,
    });
    expect(saved.ok).toBe(true);
    expect(sales.readCount).toBe(salesReadsBeforeSave);
    expect(saved.data.cacheRebuilt).toBe(false);
    expect(saved.data.previousVersion).toBe(initialSnap.data.version);
    expect(saved.data.version).not.toBe(saved.data.previousVersion);
    expect(saved.data.writtenHiringDateText).toBe('20261015');

    // removeHire must NOT read Sales sheet and must return previousVersion + restored text fields
    const removed = env.post({
      action: 'removeHire',
      hireId: saved.data.hire.hireId,
    });
    expect(removed.ok).toBe(true);
    expect(sales.readCount).toBe(salesReadsBeforeSave);
    expect(removed.data.cacheRebuilt).toBe(false);
    expect(removed.data.previousVersion).toBe(saved.data.version);
    expect(removed.data.version).not.toBe(removed.data.previousVersion);
    expect(removed.data.restoredNameText).toBe('North_Vacant_DM');
    expect(removed.data.restoredHiringDateText).toBe('');
    expect(removed.data.restoredOwnNameText).toBe('North Own Vacant_DM');
    expect(removed.data.restoredOwnHiringDateText).toBe('20230501');

    // Subsequent snapshot call rebuilds lazily with the latest bumped version
    const rebuiltSnap = env.post({ action: 'snapshot' });
    expect(rebuiltSnap.ok).toBe(true);
    expect(rebuiltSnap.data.source).toBe('build');
    expect(rebuiltSnap.data.version).toBe(removed.data.version);
  });

  it('supports new Sales schema (L1PosName/L2PosName/L5Name), Position + dmPosMap, dummy filtering, cacheSchema invalidation, and structureMonth on legacy 16-col Hires sheet', () => {
    const ff = new FakeSheet('FFAllocation', [
      [
        'PositionID', 'Position', 'BrickID', 'Brick', 'Line', 'Share', 'Date', 'HiringDate',
        'Emp1Code', 'Emp1Name', 'Emp1Username', 'Emp2Name', 'Emp2Username',
        'Emp3Name', 'Emp3Username', 'Emp4Name', 'Emp4Username', 'Emp5Name', 'Emp5Username',
      ],
      [
        'P1', 'POS_MR_1', 'B1', 'Cairo', 'LineA', 1, 202611, '',
        'E1', 'Cairo_Vacant_A', 'rep_vac', 'DM One', 'dm_1', 'AM One', 'am_1', 'LM One', 'lm_1', 'BUM One', 'bum_1',
      ],
      [
        'PDM', 'POS_DM_1', 'B1', 'Cairo', 'LineA', 0, 202611, '',
        'dm_1', 'DM One', 'dm_1', '', '', '', '', '', '', '', '',
      ],
    ]);
    // New Sales schema without EmployeeCode / LineName
    const sales = new FakeSheet('Sales', [
      ['Date', 'L1Name', 'L2Name', 'L3Name', 'L4Name', 'L5Name', 'L1PosName', 'L2PosName', 'BrandName', 'ItemName', 'TargetValue', 'SalesValue'],
      [202611, 'Cairo_Updated_A', 'DM One', 'AM One', 'LM One', 'BUM One', 'POS_MR_1', 'POS_DM_1', 'BrandA', 'Item1', 100, 120],
      [202611, 'Rep_Dummy', 'DM_Dummy', 'AM_Dummy', 'LM_Dummy', 'Dr.Dina', 'POS_MR_DUMMY', 'POS_DM_DUMMY', 'BrandX', 'ItemX', 500, 500],
    ]);
    // Existing 16-column Hires sheet lacking structureMonth
    const hires = new FakeSheet('Hires', [
      [
        'hireId', 'positionUsername', 'level', 'employeeName', 'sheetName',
        'previousName', 'previousHiringDate', 'previousOwnName', 'previousOwnHiringDate',
        'writtenHiringDate', 'hiringDate', 'salaryEGP', 'yearsOfExperience',
        'status', 'createdAt', 'updatedAt',
      ],
    ]);

    const env = createGasEnv([ff, sales, hires]);

    // Seed an old v1 Drive cache entry to verify cacheSchema invalidation forces rebuild
    env.props.set('DATA_VERSION', '42');
    const driveApp = env.context.DriveApp as {
      createFile: (name: string, content: string, mimeType: string) => { getId: () => string };
    };
    const oldFile = driveApp.createFile('sfu-snapshot-cache.txt', '{"version":"42"}\nstale', 'text/plain');
    env.props.set('SNAPSHOT_FILE_ID', oldFile.getId());

    const snap = env.post({ action: 'snapshot' });
    expect(snap.ok).toBe(true);
    expect(snap.data.source).toBe('build');

    const saved = env.post({
      action: 'saveHire',
      positionUsername: 'rep_vac',
      level: 'Rep',
      expectedCurrentName: 'Cairo_Vacant_A',
      newName: 'Cairo_New Hire_A',
      hiringDate: '2026-11-10',
      salary: 15000,
      yearsOfExperience: 2,
    });
    expect(saved.ok).toBe(true);
    expect(saved.data.hire.structureMonth).toBe('202611');
    expect(hires.data[0]![16]).toBe('structureMonth');
    expect(hires.data[1]![16]).toBe('202611');

    const listed = env.post({ action: 'hires' });
    expect(listed.ok).toBe(true);
    expect(listed.data.hires[0].structureMonth).toBe('202611');
  });
});

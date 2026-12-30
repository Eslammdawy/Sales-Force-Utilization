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
  'LastYearValue',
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
    ['Alpha Active', 'L2', 'L3', 'L4A', 'E001', 'LineA', 'BrandX', 'Item 1', 1000, 1200, 900, 202611],
    ['Alpha Active', 'L2', 'L3', 'L4A', 'E001', 'LineA', 'BrandX', 'Item 2', 500, -100, 400, 202611],
  ]);

  return { ff, sales };
}

function setupAuth(env: ReturnType<typeof createGasEnv>) {
  const rotateKey = env.context.rotateKey_ as (role: string) => string;
  const ownerKey = rotateKey('owner');
  const viewerKey = rotateKey('viewer');
  return { ownerKey, viewerKey };
}

describe('Apps Script backend (in-memory GAS runtime)', () => {
  it('denies everyone when hashes are missing and rejects invalid keys', () => {
    const { ff, sales } = makeSampleSheets();
    const env = createGasEnv([ff, sales]);

    const res1 = env.post({ action: 'version', key: 'sfuo_' + 'a'.repeat(64) });
    expect(res1.ok).toBe(false);
    expect(res1.error?.code).toBe('UNAUTHORIZED');
    expect(res1.data).toBeUndefined();

    const { ownerKey } = setupAuth(env);
    const bad = env.post({ action: 'hires', key: 'wrong_' + 'b'.repeat(64) });
    expect(bad.ok).toBe(false);
    expect(bad.error?.code).toBe('UNAUTHORIZED');

    const ok = env.post({ action: 'version', key: ownerKey });
    expect(ok.ok).toBe(true);
    expect(ok.data.role).toBe('owner');
    // version must NEVER read FFAllocation or Sales
    expect(ff.readCount).toBe(0);
    expect(sales.readCount).toBe(0);
  });

  it('enforces viewer read-only role, strips salary & undo fields, and supports rotation/revocation', () => {
    const { ff, sales } = makeSampleSheets();
    const env = createGasEnv([ff, sales]);
    const { ownerKey, viewerKey } = setupAuth(env);

    // Owner hires a Rep
    const saveRes = env.post({
      action: 'saveHire',
      key: ownerKey,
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

    // Viewer can read hires, but NO salary or undo columns leak
    const viewerHires = env.post({ action: 'hires', key: viewerKey });
    expect(viewerHires.ok).toBe(true);
    expect(viewerHires.data.hires).toHaveLength(1);
    const vh = viewerHires.data.hires[0];
    expect(vh.salaryEGP).toBeUndefined();
    expect(vh.previousName).toBeUndefined();
    expect(vh.previousHiringDate).toBeUndefined();
    expect(vh.writtenHiringDate).toBeUndefined();
    expect(vh.yearsOfExperience).toBe(4);
    expect(JSON.stringify(viewerHires)).not.toContain('22000');

    // Viewer is FORBIDDEN from writes
    for (const action of ['saveHire', 'removeHire', 'closeHire']) {
      const r = env.post({ action, key: viewerKey, hireId: saveRes.data.hire.hireId });
      expect(r.ok).toBe(false);
      expect(r.error?.code).toBe('FORBIDDEN');
    }

    // Rotating viewer key immediately invalidates old viewer key
    const rotateKey = env.context.rotateKey_ as (role: string) => string;
    const newViewerKey = rotateKey('viewer');
    expect(env.post({ action: 'version', key: viewerKey }).error?.code).toBe('UNAUTHORIZED');
    expect(env.post({ action: 'version', key: newViewerKey }).data.role).toBe('viewer');

    // Revoking viewer access immediately denies new viewer key too
    (env.context.revokeViewer_ as () => void)();
    expect(env.post({ action: 'version', key: newViewerKey }).error?.code).toBe('UNAUTHORIZED');
    expect(env.post({ action: 'version', key: ownerKey }).data.role).toBe('owner');
  });

  it('hires a Rep and undoes EXACTLY (only target cells changed, empty cells restored truly empty)', () => {
    const { ff, sales } = makeSampleSheets();
    const env = createGasEnv([ff, sales]);
    const { ownerKey } = setupAuth(env);

    const before = ff.snapshotExact();
    const saved = env.post({
      action: 'saveHire',
      key: ownerKey,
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
      key: ownerKey,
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
      key: ownerKey,
      hireId: saved.data.hire.hireId,
    });
    expect(undone.ok).toBe(true);
    expect(undone.data.hire.status).toBe('removed');
    expect(ff.snapshotExact()).toEqual(before);

    // Hiring again after removal appends a new row and succeeds
    const rehire = env.post({
      action: 'saveHire',
      key: ownerKey,
      positionUsername: 'rep_vac',
      level: 'Rep',
      expectedCurrentName: 'Cairo east B_Vacant_C2',
      newName: 'Cairo east B_Second Hire_C2',
      hiringDate: '2026-11-02',
      salary: 20000,
      yearsOfExperience: 5,
    });
    expect(rehire.ok).toBe(true);
    expect(env.post({ action: 'hires', key: ownerKey }).data.hires).toHaveLength(2);
  });

  it('hires a DM (subordinate rows + own dropped row) and undoes EXACTLY including different previousOwnName', () => {
    const { ff, sales } = makeSampleSheets();
    const env = createGasEnv([ff, sales]);
    const { ownerKey } = setupAuth(env);

    const before = ff.snapshotExact();
    const saved = env.post({
      action: 'saveHire',
      key: ownerKey,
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
      key: ownerKey,
      hireId: saved.data.hire.hireId,
    });
    expect(undone.ok).toBe(true);
    expect(ff.snapshotExact()).toEqual(before);
  });

  it('enforces server-side level detection, input validation, and mixed-row CONFLICT', () => {
    const { ff, sales } = makeSampleSheets();
    const env = createGasEnv([ff, sales]);
    const { ownerKey } = setupAuth(env);

    // Wrong level sent by client (rep_vac is Rep, not DM)
    const wrongLvl = env.post({
      action: 'saveHire',
      key: ownerKey,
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
        key: ownerKey,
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
      key: ownerKey,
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
      key: ownerKey,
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
    const { ownerKey } = setupAuth(env);

    // 1. Build -> L1 cache -> L2 drive (after L1 chunk loss) -> notModified
    const s1 = env.post({ action: 'snapshot', key: ownerKey });
    expect(s1.ok).toBe(true);
    expect(s1.data.source).toBe('build');

    const s2 = env.post({ action: 'snapshot', key: ownerKey });
    expect(s2.data.source).toBe('cache');

    const notMod = env.post({ action: 'snapshot', key: ownerKey, knownVersion: s1.data.version });
    expect(notMod.data.notModified).toBe(true);

    // Evict one chunk from L1 -> must fall back to L2 drive and refill L1
    env.cache.delete(`sfu_snap_v2_${s1.data.version}_0`);
    const s3 = env.post({ action: 'snapshot', key: ownerKey });
    expect(s3.data.source).toBe('drive');
    expect(env.cache.has(`sfu_snap_v2_${s1.data.version}_0`)).toBe(true);

    // 2. Version race: bump DATA_VERSION during build -> must NOT cache stale build
    const bump = env.context.bumpDataVersion_ as () => string;
    const staleVersion = bump();
    env.onBeforeBuildSnapshot = () => {
      env.props.set('DATA_VERSION', String(Number(staleVersion) + 10));
    };
    const raced = env.post({ action: 'snapshot', key: ownerKey });
    expect(raced.ok).toBe(true);
    expect(raced.data.source).toBe('build');
    expect(env.cache.has(`sfu_snap_v2_${staleVersion}_meta`)).toBe(false);
    env.onBeforeBuildSnapshot = undefined;

    // 3. Cache rebuild failure after saveHire does NOT fail the save
    env.failDriveWrites = true;
    const saved = env.post({
      action: 'saveHire',
      key: ownerKey,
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
    const undoFail = env.post({ action: 'removeHire', key: ownerKey, hireId: saved.data.hire.hireId });
    expect(undoFail.ok).toBe(false);
    expect(undoFail.error?.code).toBe('CONFLICT');

    // 5. closeHire succeeds without touching FFAllocation
    const closed = env.post({ action: 'closeHire', key: ownerKey, hireId: saved.data.hire.hireId });
    expect(closed.ok).toBe(true);
    expect(closed.data.hire.status).toBe('closed');
    expect(ff.data[2]![8]).toBe('Manually Edited Name');
  });

  it('skips full snapshot rebuild on saveHire and removeHire and returns patch metadata', () => {
    const { ff, sales } = makeSampleSheets();
    const env = createGasEnv([ff, sales]);
    const { ownerKey } = setupAuth(env);

    // Seed initial snapshot
    const initialSnap = env.post({ action: 'snapshot', key: ownerKey });
    expect(initialSnap.ok).toBe(true);
    const salesReadsBeforeSave = sales.readCount;

    // saveHire must NOT read Sales sheet and must return previousVersion + writtenHiringDateText
    const saved = env.post({
      action: 'saveHire',
      key: ownerKey,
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
      key: ownerKey,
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
    const rebuiltSnap = env.post({ action: 'snapshot', key: ownerKey });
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
    // New Sales schema without EmployeeCode / LineName / LastYearValue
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
    const { ownerKey } = setupAuth(env);

    // Seed an old v1 Drive cache entry to verify cacheSchema invalidation forces rebuild
    env.props.set('DATA_VERSION', '42');
    const driveApp = env.context.DriveApp as {
      createFile: (name: string, content: string, mimeType: string) => { getId: () => string };
    };
    const oldFile = driveApp.createFile('sfu-snapshot-cache.txt', '{"version":"42"}\nstale', 'text/plain');
    env.props.set('SNAPSHOT_FILE_ID', oldFile.getId());

    const snap = env.post({ action: 'snapshot', key: ownerKey });
    expect(snap.ok).toBe(true);
    expect(snap.data.source).toBe('build');

    const saved = env.post({
      action: 'saveHire',
      key: ownerKey,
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

    const listed = env.post({ action: 'hires', key: ownerKey });
    expect(listed.ok).toBe(true);
    expect(listed.data.hires[0].structureMonth).toBe('202611');
  });
});

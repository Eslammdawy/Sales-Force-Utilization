import { describe, expect, it } from 'vitest';
import { buildOrgDataset } from '../../src/domain/buildOrgAndJoin.ts';
import { computeDashboardMetrics } from '../../src/domain/calculateMetrics.ts';
import { decodeSnapshotPayload } from '../../src/remote/snapshotCodec.ts';
import { createGasEnv, FakeSheet } from '../appsScript/gasMock.ts';

describe('snapshotCodec round-trip', () => {
  it('decodes gzipped dictionary-encoded snapshot from Apps Script exactly', async () => {
    const ff = new FakeSheet('FFAllocation', [
      [
        'PositionID', 'BrickID', 'Brick', 'Line', 'Share', 'Date', 'HiringDate',
        'Emp1Code', 'Emp1Name', 'Emp1Username', 'Emp2Name', 'Emp2Username',
        'Emp3Name', 'Emp3Username', 'Emp4Name', 'Emp4Username', 'Emp5Name', 'Emp5Username',
      ],
      [
        'P1', 'B1', 'Cairo 1', 'LineA', 0.3333333333, 202611, 20240201,
        'E001', 'Alpha One', 'rep_1', 'DM One', 'dm_1', 'AM One', 'am_1', 'LM One', 'lm_1', 'BUM One', 'bum_1',
      ],
      [
        'P2', 'B2', 'Cairo 2', 'LineA', 1, 202611, '',
        'E002', 'Vacant Rep', 'rep_2', 'DM One', 'dm_1', 'AM One', 'am_1', 'LM One', 'lm_1', 'BUM One', 'bum_1',
      ],
      // DM own row (dropped from FF rows, preserved in dmOwn)
      [
        'PDM', 'B9', 'HQ', 'LineA', 1, 202611, 20230101,
        'E099', 'DM Own Name', 'dm_1', '', '', '', '', '', '', '', '',
      ],
    ]);

    const sales = new FakeSheet('Raw Data', [
      ['L1Name', 'L2Name', 'L3Name', 'L4Name', 'EmployeeCode', 'LineName', 'BrandName', 'ItemName', 'TargetValue', 'SalesValue', 'LastYearValue', 'Date'],
      ['Alpha One', 'DM One', 'AM One', 'LM One', 'E001', 'LineA', 'BrandA', 'Item Alpha', 1000, 1250.5, 900, 202611],
      ['Unmatched', 'DM X', 'AM X', 'LM_Unmapped', 'E999', 'LineA', 'BrandB', 'Item Special', 200, -50, 100, 202611],
      ['Dummy Rep', 'DM_Dummy', 'AM_Dummy', 'LM_Dummy', 'DUM1', 'LineA', 'BrandC', 'Item Dummy', 300, 400, 0, 202611],
    ]);

    const env = createGasEnv([ff, sales]);
    const ownerKey = (env.context.rotateKey_ as (r: string) => string)('owner');
    const snapRes = env.post({ action: 'snapshot', key: ownerKey });
    expect(snapRes.ok).toBe(true);

    const decoded = await decodeSnapshotPayload(snapRes.data.payload);
    expect(decoded.ffResult.rows).toHaveLength(2);
    expect(decoded.ffResult.rawRowCount).toBe(3);
    expect(decoded.ffResult.droppedEmptyEmp5Count).toBe(1);
    expect(decoded.ffResult.rows[0]?.share).toBeCloseTo(0.3333333333, 10);
    expect(decoded.dmOwn['dm_1']).toEqual({
      names: ['DM Own Name'],
      hiringDates: ['20230101'],
    });
    expect(decoded.salesResult?.rows).toHaveLength(3);
    expect(decoded.salesResult?.rows[1]?.itemName).toBe('Item Special');

    const dataset = buildOrgDataset(decoded.ffResult, decoded.salesResult);
    const metrics = computeDashboardMetrics(dataset, [], {}, { mode: 'sheet' });
    expect(dataset.dataQuality.unmatchedSalesRows).toHaveLength(1);
    expect(dataset.dataQuality.unmatchedSalesRows[0]?.l4Name).toBe('LM_Unmapped');
    expect(dataset.dataQuality.negativeSalesRowCount).toBe(1);
    expect(metrics.levelUtilization.find((l) => l.level === 'Rep')?.vacant).toBe(1);
  });
});

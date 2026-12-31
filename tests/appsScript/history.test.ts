import { describe, expect, it } from 'vitest';
import { createGasEnv, FakeSheet, FakeSpreadsheet } from './gasMock.ts';

const HIST_ID = 'fake_history_sheet_id_for_tests';

const STAGING_HEADERS = [
  'CountryName',
  'BrickName',
  'BrandName',
  'ItemName',
  'Date',
  'SalesValue',
  'SalesQuantity',
  'TargetValue',
  'TargetQuantity',
  'LastYearValue',
  'LastYearQuantity',
  'IsTender',
];

const FF_HEADERS = [
  'PositionID',
  'Position',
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

function setupEnv(stagingRows: unknown[][], ffRows?: unknown[][]) {
  const ff = new FakeSheet('FFAllocation', [
    FF_HEADERS,
    ...(ffRows ?? [
      ['P1', 'POS1', 'B1', 'Nasr City', 'Capital 1', 0.5, 202611, '', 'E1', 'Rep A', 'rep_a', 'DM A', 'dm_a', 'AM A', 'am_a', 'LM A', 'lm_a', 'BUM A', 'bum_a'],
      ['P2', 'POS2', 'B2', 'Zero Brick', 'Capital 1', 1, 202611, '', 'E2', 'Rep B', 'rep_b', 'DM A', 'dm_a', 'AM A', 'am_a', 'LM A', 'lm_a', 'BUM A', 'bum_a'],
      ['P3', 'POS3', 'B3', 'Missing Brick', 'Capital 1', 1, 202611, '', 'E3', 'Rep C', 'rep_c', 'DM A', 'dm_a', 'AM A', 'am_a', 'LM A', 'lm_a', 'BUM A', 'bum_a'],
      // Excluded BUM row — must not appear in unmatched report
      ['P4', 'POS4', 'B4', 'Excluded Bum Brick', 'Capital 1', 1, 202611, '', 'E4', 'Rep D', 'rep_d', 'DM D', 'dm_d', 'AM D', 'am_d', 'LM D', 'lm_d', 'BUM_others', 'bum_x'],
      // Excluded line row — must not appear in unmatched report
      ['P5', 'POS5', 'B5', 'Excluded Line Brick', 'Non_Promoted', 1, 202611, '', 'E5', 'Rep E', 'rep_e', 'DM A', 'dm_a', 'AM A', 'am_a', 'LM A', 'lm_a', 'BUM A', 'bum_a'],
    ]),
  ]);

  const staging = new FakeSheet('Sheet1', [STAGING_HEADERS, ...stagingRows]);
  const histSs = new FakeSpreadsheet([staging], 'Africa/Cairo');
  const env = createGasEnv([ff], 'Africa/Cairo', { [HIST_ID]: histSs });
  env.props.set('HISTORY_SHEET_ID', HIST_ID);
  return { env, histSs, staging, ff };
}

describe('Apps Script History backend', () => {
  it('aggregates items and tender/non-tender into (Brick, Brand), prunes zero rows while keeping zero-sales bricks in Index, and leaves Sheet1 untouched', () => {
    const initialStaging = [
      ['Egypt', '  Nasr City ', 'BrandA', 'Item 1', 202601, 100, 2, 0, 0, 0, 0, false],
      ['Egypt', 'nasr city', 'branda', 'Item 2', 202601, 50, 1.5, 0, 0, 0, 0, true], // tender included
      ['Egypt', 'Nasr City', 'BrandB', 'Item 3', 202601, 0, 0, 500, 5, 0, 0, false], // all-zero brand row dropped
      ['Egypt', 'Zero Brick', 'BrandA', 'Item 4', 202601, 0, 0, 200, 2, 0, 0, false], // brick has ONLY zeros
      ['Egypt', 'Maadi', 'BrandA', 'Item 5', 202601, 400, 4, 0, 0, 0, 0, false],
    ];
    const { env, histSs, staging } = setupEnv(initialStaging);
    const stagingBefore = staging.snapshotExact();

    const importFn = env.context.importHistoryMonth_ as () => any;
    const summary = importFn();

    expect(summary.importedMonths).toEqual(['202601']);
    expect(summary.keptMonths).toEqual(['202601']);
    expect(summary.stagingRowsRead).toBe(5);
    expect(summary.historyRowCount).toBe(2); // Maadi/BrandA and Nasr City/BrandA
    expect(summary.indexedBrickCount).toBe(3); // Maadi, Nasr City, Zero Brick

    // Sheet1 must remain untouched
    expect(staging.snapshotExact()).toEqual(stagingBefore);

    // Check History sorted by BrickKey: maadi before nasr city
    const historySheet = histSs.getSheetByName('History')!;
    expect(historySheet.data[0]).toEqual(['BrickKey', 'BrickName', 'BrandKey', 'BrandName', '202601_Val', '202601_Units']);
    expect(historySheet.data[1]).toEqual(['maadi', 'Maadi', 'branda', 'BrandA', 400, 4]);
    expect(historySheet.data[2]).toEqual(['nasr city', 'Nasr City', 'branda', 'BrandA', 150, 3.5]);

    // Check Index keeps Zero Brick with StartRow = 0, RowCount = 0
    const indexSheet = histSs.getSheetByName('Index')!;
    expect(indexSheet.data[1]).toEqual(['maadi', 'Maadi', 2, 1, '202601']);
    expect(indexSheet.data[2]).toEqual(['nasr city', 'Nasr City', 3, 1, '202601']);
    expect(indexSheet.data[3]).toEqual(['zero brick', 'Zero Brick', 0, 0, '202601']);
  });

  it('replaces an existing month on re-import (never adds) and prunes to latest 12 months', () => {
    const { env, histSs, staging } = setupEnv([
      ['Egypt', 'Nasr City', 'BrandA', 'Item 1', 202601, 100, 1, 0, 0, 0, 0, false],
    ]);
    const importFn = env.context.importHistoryMonth_ as () => any;
    importFn();

    // Re-import 202601 with updated sales value -> must replace, NOT sum to 300
    staging.data = [
      STAGING_HEADERS,
      ['Egypt', 'Nasr City', 'BrandA', 'Item 1', 202601, 200, 2, 0, 0, 0, 0, false],
    ];
    importFn();
    const historyAfterReplace = histSs.getSheetByName('History')!;
    expect(historyAfterReplace.data[1]![4]).toBe(200);
    expect(historyAfterReplace.data[1]![5]).toBe(2);

    // Import 13 months total (202602..202701) -> oldest month 202601 must be dropped
    const manyRows: unknown[][] = [];
    for (let i = 2; i <= 12; i++) {
      const m = `2026${String(i).padStart(2, '0')}`;
      manyRows.push(['Egypt', 'Nasr City', 'BrandA', 'Item 1', Number(m), i * 10, i, 0, 0, 0, 0, false]);
    }
    manyRows.push(['Egypt', 'Nasr City', 'BrandA', 'Item 1', 202701, 999, 9, 0, 0, 0, 0, false]);
    staging.data = [STAGING_HEADERS, ...manyRows];

    const res = importFn();
    expect(res.keptMonths).toHaveLength(12);
    expect(res.keptMonths[0]).toBe('202602');
    expect(res.keptMonths[11]).toBe('202701');
  });

  it('serves brickHistory from row slice only, caches results, distinguishes missing vs zero-sales bricks, and invalidates cache on import', () => {
    const { env, histSs, staging } = setupEnv([
      ['Egypt', 'Maadi', 'BrandA', 'Item 1', 202601, 400, 4, 0, 0, 0, 0, false],
      ['Egypt', 'Nasr City', 'BrandA', 'Item 1', 202601, 150, 3.5, 0, 0, 0, 0, false],
      ['Egypt', 'Zero Brick', 'BrandA', 'Item 1', 202601, 0, 0, 100, 1, 0, 0, false],
    ]);
    const importFn = env.context.importHistoryMonth_ as () => any;
    importFn();

    // Case-insensitive trimmed lookup for Nasr City (only reads its row slice)
    const historySheet = histSs.getSheetByName('History')!;
    const readsBefore = historySheet.readCount;
    const first = env.post({
      action: 'brickHistory',
      brickName: '  NASR CITY ',
      brands: ['branda', 'MissingBrand'],
    });
    expect(first.ok).toBe(true);
    expect(first.data.found).toBe(true);
    expect(first.data.cached).toBe(false);
    expect(first.data.matchedBrickName).toBe('Nasr City');
    expect(first.data.months).toEqual(['202601']);
    expect(first.data.brands.branda).toEqual({ value: [150], units: [3.5] });
    expect(first.data.brands.MissingBrand).toEqual({ value: [0], units: [0] });
    const readsAfter = historySheet.readCount;
    expect(readsAfter - readsBefore).toBe(2); // 1 header read (for meta cache) + 1 brick slice read

    // Repeat call hits CacheService with 0 additional History reads
    const second = env.post({
      action: 'brickHistory',
      brickName: '  NASR CITY ',
      brands: ['branda', 'MissingBrand'],
    });
    expect(second.ok).toBe(true);
    expect(second.data.cached).toBe(true);
    expect(historySheet.readCount).toBe(readsAfter);

    // Zero Brick returns found: true with zeros (never misreported as not found)
    const zeroRes = env.post({
      action: 'brickHistory',
      brickName: 'Zero Brick',
      brands: ['BrandA'],
    });
    expect(zeroRes.ok).toBe(true);
    expect(zeroRes.data.found).toBe(true);
    expect(zeroRes.data.brands.BrandA).toEqual({ value: [0], units: [0] });

    // Unknown brick returns found: false (never shown as zeros)
    const missingRes = env.post({
      action: 'brickHistory',
      brickName: 'Totally Unknown Brick',
      brands: ['BrandA'],
    });
    expect(missingRes.ok).toBe(true);
    expect(missingRes.data.found).toBe(false);
    expect(missingRes.data.brands).toEqual({});

    // Re-import updates 202601 -> cache is invalidated via HISTORY_VERSION bump
    staging.data = [
      STAGING_HEADERS,
      ['Egypt', 'Nasr City', 'BrandA', 'Item 1', 202601, 555, 5, 0, 0, 0, 0, false],
    ];
    importFn();
    const afterImport = env.post({
      action: 'brickHistory',
      brickName: 'Nasr City',
      brands: ['branda', 'MissingBrand'],
    });
    expect(afterImport.ok).toBe(true);
    expect(afterImport.data.cached).toBe(false);
    expect(afterImport.data.brands.branda).toEqual({ value: [555], units: [5] });
  });

  it('reports unmatched master bricks while respecting EXCLUDED_BUM_NAMES and EXCLUDED_LINES', () => {
    const { env } = setupEnv([
      ['Egypt', 'Nasr City', 'BrandA', 'Item 1', 202601, 100, 1, 0, 0, 0, 0, false],
      ['Egypt', 'Zero Brick', 'BrandA', 'Item 2', 202601, 0, 0, 0, 0, 0, 0, false],
    ]);
    (env.context.importHistoryMonth_ as () => any)();

    const checkFn = env.context.checkUnmatchedHistoryBricks_ as (ss: unknown) => any;
    const report = checkFn(env.ss);
    expect(report.totalMasterBricks).toBe(3); // Nasr City, Zero Brick, Missing Brick
    expect(report.matchedCount).toBe(2); // Nasr City + Zero Brick
    expect(report.unmatchedCount).toBe(1);
    expect(report.unmatchedBricks).toEqual(['Missing Brick']);
  });
});

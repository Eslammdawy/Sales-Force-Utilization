import fs from 'node:fs';
import path from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import { buildOrgDataset } from '../src/domain/buildOrgAndJoin.ts';
import { computeDashboardMetrics } from '../src/domain/calculateMetrics.ts';
import {
  parseFFAllocationBuffer,
  parseSalesBuffer,
} from '../src/domain/parseExcel.ts';

function readArrayBuffer(filePath: string): ArrayBuffer {
  const buf = fs.readFileSync(filePath);
  return buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
}

const DATA_DIR = path.resolve(process.cwd(), 'Data');
const FF_PATH = path.join(DATA_DIR, '12 Dec_FFAllocation.xlsx');
const SALES_PATH = path.join(
  DATA_DIR,
  'nov26 Sales_Achievement - Team Sales Achievements Per Item639340706767822473.xlsx',
);

const hasRealData = fs.existsSync(FF_PATH) && fs.existsSync(SALES_PATH);

describe.skipIf(!hasRealData)('SFU acceptance checks against real Data/ workbooks', () => {
  let dataset: ReturnType<typeof buildOrgDataset>;
  let metrics: ReturnType<typeof computeDashboardMetrics>;

  beforeAll(() => {
    const ffResult = parseFFAllocationBuffer(readArrayBuffer(FF_PATH));
    const salesResult = parseSalesBuffer(readArrayBuffer(SALES_PATH));
    dataset = buildOrgDataset(ffResult, salesResult, {
      allocationFileName: path.basename(FF_PATH),
      salesFileName: path.basename(SALES_PATH),
    });
    metrics = computeDashboardMetrics(dataset, [], {});
  });

  it('keeps exactly 10,129 FFAllocation rows after filtering', () => {
    expect(dataset.dataQuality.keptAllocationRowCount).toBe(10129);
    expect(dataset.dataQuality.rawAllocationRowCount).toBe(61533);
    expect(dataset.dataQuality.droppedEmptyEmp5Count).toBe(44502);
  });

  it('matches exact position, vacant, active, and utilization status counts at every level', () => {
    const byLevel = new Map(metrics.levelUtilization.map((m) => [m.level, m]));

    expect(byLevel.get('Rep')).toMatchObject({
      total: 583,
      vacant: 189,
      active: 394,
      status: 'red',
    });
    expect(byLevel.get('DM')).toMatchObject({
      total: 104,
      vacant: 20,
      active: 84,
      status: 'amber',
    });
    expect(byLevel.get('AM')).toMatchObject({
      total: 30,
      vacant: 22,
      active: 8,
      status: 'red',
    });
    expect(byLevel.get('LM')).toMatchObject({
      total: 13,
      vacant: 9,
      active: 4,
      status: 'red',
    });
    expect(byLevel.get('BUM')).toMatchObject({
      total: 9,
      vacant: 0,
      active: 9,
      status: 'green',
    });

    expect(byLevel.get('Rep')?.utilizationPct).toBeCloseTo(67.58, 1);
    expect(byLevel.get('DM')?.utilizationPct).toBeCloseTo(80.77, 1);
    expect(byLevel.get('AM')?.utilizationPct).toBeCloseTo(26.67, 1);
    expect(byLevel.get('LM')?.utilizationPct).toBeCloseTo(30.77, 1);
    expect(byLevel.get('BUM')?.utilizationPct).toBeCloseTo(100.0, 1);
  });

  it('matches target and sales totals, match percentages, and excludes Non_Promoted, Unknown/Others, and zero-value unmatched rows', () => {
    const dq = dataset.dataQuality;

    expect(Math.abs(dq.totalTargetValue - 109_898_000)).toBeLessThanOrEqual(5000);
    expect(dq.matchedTargetPct).not.toBeNull();
    expect(Math.abs((dq.matchedTargetPct ?? 0) - 87.79)).toBeLessThanOrEqual(0.1);

    expect(Math.abs(dq.totalSalesValue - 77_189_000)).toBeLessThanOrEqual(5000);
    expect(dq.matchedSalesPct).not.toBeNull();
    expect(Math.abs((dq.matchedSalesPct ?? 0) - 91.70)).toBeLessThanOrEqual(0.1);

    // Non_Promoted excluded everywhere
    expect(dataset.availableLines.some((l) => /non_promoted/i.test(l))).toBe(false);
    expect(dq.salesOnlyLines.some((l) => /non_promoted/i.test(l))).toBe(false);

    // No Unknown, Others, or Dummy employees anywhere on the tree
    for (const pos of Object.values(dataset.positionsById)) {
      expect(/unknown|others|dummy/i.test(pos.displayName)).toBe(false);
    }

    // No excluded lines, Unknown/Others/Dummy names, or zero-value rows in unmatchedSalesRows
    for (const row of dq.unmatchedSalesRows) {
      expect(/non_promoted/i.test(row.lineName)).toBe(false);
      expect(/unknown|others|dummy/i.test(row.l1Name)).toBe(false);
      expect(/unknown|others|dummy/i.test(row.l4Name)).toBe(false);
      expect(row.targetValue === 0 && row.salesValue === 0).toBe(false);
    }
  });

  it('conserves target and sales totals without double counting', () => {
    const dq = dataset.dataQuality;
    expect(
      Math.abs(dq.matchedTargetValue + dq.unmatchedTargetValue - dq.totalTargetValue),
    ).toBeLessThan(1e-2);
    expect(
      Math.abs(dq.matchedSalesValue + dq.unmatchedSalesValue - dq.totalSalesValue),
    ).toBeLessThan(1e-2);
    expect(
      dq.matchCounts.position +
        dq.matchCounts.salesAdded +
        dq.matchCounts.emp1Code +
        dq.matchCounts.emp1Username +
        dq.matchCounts.emp1Name +
        dq.matchCounts.unmatched,
    ).toBe(dq.totalSalesRowCount);
  });

  it('flags month mismatch (202612 vs 202611) and validates all 77 shared line-brick groups sum to 100%', () => {
    const dq = dataset.dataQuality;
    expect(dq.allocationMonth).toBe('202612');
    expect(dq.salesMonth).toBe('202611');
    expect(dq.monthMismatch).toBe(true);

    expect(dq.sharedLineBricks.length).toBe(77);
    expect(dq.sharedLineBricks.every((g) => g.sumsTo100)).toBe(true);
  });
});

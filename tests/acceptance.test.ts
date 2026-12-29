import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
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

describe('SFU acceptance checks against real Data/ workbooks', () => {
  const ffResult = parseFFAllocationBuffer(readArrayBuffer(FF_PATH));
  const salesResult = parseSalesBuffer(readArrayBuffer(SALES_PATH));
  const dataset = buildOrgDataset(ffResult, salesResult, {
    allocationFileName: path.basename(FF_PATH),
    salesFileName: path.basename(SALES_PATH),
  });
  const metrics = computeDashboardMetrics(dataset, [], {});

  it('keeps exactly 10,542 FFAllocation rows after filtering', () => {
    expect(dataset.dataQuality.keptAllocationRowCount).toBe(10542);
    expect(dataset.dataQuality.rawAllocationRowCount).toBe(61533);
    expect(dataset.dataQuality.droppedEmptyEmp5Count).toBe(44502);
  });

  it('matches exact position, vacant, active, and utilization status counts at every level', () => {
    const byLevel = new Map(metrics.levelUtilization.map((m) => [m.level, m]));

    expect(byLevel.get('Rep')).toMatchObject({
      total: 596,
      vacant: 191,
      active: 405,
      status: 'red',
    });
    expect(byLevel.get('DM')).toMatchObject({
      total: 115,
      vacant: 20,
      active: 95,
      status: 'amber',
    });
    expect(byLevel.get('AM')).toMatchObject({
      total: 38,
      vacant: 22,
      active: 16,
      status: 'red',
    });
    expect(byLevel.get('LM')).toMatchObject({
      total: 21,
      vacant: 9,
      active: 12,
      status: 'red',
    });
    expect(byLevel.get('BUM')).toMatchObject({
      total: 9,
      vacant: 0,
      active: 9,
      status: 'green',
    });

    expect(byLevel.get('Rep')?.utilizationPct).toBeCloseTo(67.95, 1);
    expect(byLevel.get('DM')?.utilizationPct).toBeCloseTo(82.61, 1);
    expect(byLevel.get('AM')?.utilizationPct).toBeCloseTo(42.11, 1);
    expect(byLevel.get('LM')?.utilizationPct).toBeCloseTo(57.14, 1);
    expect(byLevel.get('BUM')?.utilizationPct).toBeCloseTo(100.0, 1);
  });

  it('matches target and sales totals, match percentages, and top unmatched groups', () => {
    const dq = dataset.dataQuality;

    expect(Math.abs(dq.totalTargetValue - 109_975_000)).toBeLessThanOrEqual(5000);
    expect(dq.matchedTargetPct).not.toBeNull();
    expect(Math.abs((dq.matchedTargetPct ?? 0) - 87.8)).toBeLessThanOrEqual(0.1);

    expect(Math.abs(dq.totalSalesValue - 130_080_000)).toBeLessThanOrEqual(5000);
    expect(dq.matchedSalesPct).not.toBeNull();
    expect(Math.abs((dq.matchedSalesPct ?? 0) - 54.75)).toBeLessThanOrEqual(0.1);

    const dummy = dq.unmatchedByL4.find((g) => g.groupName === 'LM_Dummy');
    const others = dq.unmatchedByL4.find((g) => g.groupName === 'LM1_others');
    expect(dummy).toBeDefined();
    expect(others).toBeDefined();
    expect(Math.abs((dummy?.salesValue ?? 0) - 42_200_000)).toBeLessThanOrEqual(100_000);
    expect(Math.abs((others?.salesValue ?? 0) - 10_200_000)).toBeLessThanOrEqual(100_000);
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

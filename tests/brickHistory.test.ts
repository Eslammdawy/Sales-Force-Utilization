import { describe, expect, it } from 'vitest';
import {
  buildBrickHistoryMatrix,
  formatHistoryUnits,
  formatHistoryValue,
  getBrandsForLine,
  getLineBrandsMap,
  type BrickHistoryResponse,
} from '../src/domain/brickHistory.ts';
import type { ParsedDataset, SalesRow } from '../src/types/domain.ts';

function makeSalesRow(overrides: Partial<SalesRow>): SalesRow {
  return {
    l1Name: 'Rep One',
    l2Name: 'DM One',
    l3Name: 'AM One',
    l4Name: 'LM One',
    employeeCode: 'E1',
    lineName: '',
    brandName: '',
    itemName: 'Item',
    targetValue: 0,
    salesValue: 0,
    date: '202611',
    ...overrides,
  };
}

function makeDataset(): ParsedDataset {
  return {
    id: 'test',
    allocationFileName: 'ff.xlsx',
    salesFileName: 'sales.xlsx',
    loadedAt: '2026-12-01T00:00:00.000Z',
    rootIds: ['bum1'],
    availableLines: ['Capital 1', 'Commercial', 'Diagnostic'],
    positionsById: {
      rep1: {
        id: 'rep1',
        username: 'rep1',
        level: 'Rep',
        displayName: 'Rep One',
        isFileVacant: false,
        parentId: 'dm1',
        childIds: [],
        lines: ['Capital 1'],
        bricks: [],
      },
      rep2: {
        id: 'rep2',
        username: 'rep2',
        level: 'Rep',
        displayName: 'Rep Two',
        isFileVacant: false,
        parentId: 'dm1',
        childIds: [],
        lines: ['Commercial'],
        bricks: [],
      },
    },
    salesByRepId: {
      rep1: [
        makeSalesRow({ brandName: 'ZebraBrand', lineName: '' }),
        makeSalesRow({ brandName: 'alphaBrand', lineName: '' }),
        makeSalesRow({ brandName: 'ALPHABRAND', lineName: '' }), // duplicate case-insensitive
        makeSalesRow({ brandName: 'ExplicitBrand', lineName: 'SpecialLine' }),
      ],
      rep2: [
        makeSalesRow({ brandName: 'CommB', lineName: '' }),
        makeSalesRow({ brandName: 'CommA', lineName: '' }),
      ],
    },
    dataQuality: {
      allocationMonth: '202611',
      salesMonth: '202611',
      monthMismatch: false,
      rawAllocationRowCount: 0,
      droppedEmptyEmp5Count: 0,
      droppedExcludedBumCounts: {},
      keptAllocationRowCount: 0,
      totalSalesRowCount: 0,
      matchCounts: { position: 0, salesAdded: 0, emp1Code: 0, emp1Username: 0, emp1Name: 0, unmatched: 0 },
      totalTargetValue: 0,
      matchedTargetValue: 0,
      unmatchedTargetValue: 0,
      matchedTargetPct: null,
      totalSalesValue: 0,
      matchedSalesValue: 0,
      unmatchedSalesValue: 0,
      matchedSalesPct: null,
      negativeSalesRowCount: 0,
      negativeSalesTotal: 0,
      unmatchedSalesRows: [
        makeSalesRow({ brandName: 'UnmatchedExplicit', lineName: 'Commercial' }),
      ],
      unmatchedByL4: [],
      repsWithNoSales: [],
      sharedLineBricks: [],
      zeroShareRowsCount: 0,
      allocationOnlyLines: [],
      salesOnlyLines: [],
    },
  };
}

describe('brickHistory domain helpers', () => {
  it('derives distinct sorted brands per line preferring explicit LineName and falling back to matched rep lines', () => {
    const ds = makeDataset();
    const map = getLineBrandsMap(ds);

    // Capital 1 inferred from rep1 (deduped case-insensitively, sorted)
    expect(map['capital 1']).toEqual(['alphaBrand', 'ZebraBrand']);
    expect(getBrandsForLine(ds, '  CAPITAL 1 ')).toEqual(['alphaBrand', 'ZebraBrand']);

    // Explicit LineName takes precedence over rep's FFAllocation line
    expect(map['specialline']).toEqual(['ExplicitBrand']);

    // Unmatched rows with explicit LineName are also included
    expect(map['commercial']).toEqual(['CommA', 'CommB', 'UnmatchedExplicit']);

    // Lines with no matched sales return empty array
    expect(getBrandsForLine(ds, 'Diagnostic')).toEqual([]);
  });

  it('builds chronological matrix with exact share multiplication and <12 month averages', () => {
    const response: BrickHistoryResponse = {
      found: true,
      matchedBrickName: 'Nasr City',
      months: ['202603', '202601', '202602'], // deliberately unsorted
      brands: {
        BrandA: {
          value: [300, 100, 0],
          units: [3, 1.5, 0],
        },
        // BrandB missing from response -> counts as 0
      },
      historyVersion: '1',
    };

    const shareMatrix = buildBrickHistoryMatrix(
      response,
      ['BrandA', 'BrandB'],
      0.25,
      'value',
      'share',
    );
    expect(shareMatrix.rows.map((r) => r.month)).toEqual(['202601', '202602', '202603']);
    expect(shareMatrix.loadedMonthCount).toBe(3);
    expect(shareMatrix.periodLabel).toBe('Jan 2026 – Mar 2026');
    expect(shareMatrix.rows[0]!.brandAmounts).toEqual([25, 0]); // 100 * 0.25
    expect(shareMatrix.rows[1]!.brandAmounts).toEqual([0, 0]);
    expect(shareMatrix.rows[2]!.brandAmounts).toEqual([75, 0]); // 300 * 0.25
    expect(shareMatrix.rows[2]!.total).toBe(75);
    // Average across 3 loaded months: (25 + 0 + 75) / 3 = 33.333...
    expect(shareMatrix.averageByBrand[0]).toBeCloseTo(100 / 3, 6);
    expect(shareMatrix.averageByBrand[1]).toBe(0);
    expect(shareMatrix.averageTotal).toBeCloseTo(100 / 3, 6);

    const fullUnits = buildBrickHistoryMatrix(
      response,
      ['BrandA', 'BrandB'],
      0.25,
      'units',
      'full',
    );
    expect(fullUnits.rows[0]!.brandAmounts).toEqual([1.5, 0]);
    expect(fullUnits.rows[2]!.brandAmounts).toEqual([3, 0]);
    expect(fullUnits.averageByBrand[0]).toBeCloseTo(1.5, 6);
    expect(fullUnits.averageTotal).toBeCloseTo(1.5, 6);

    // Zero share produces zero across all rows
    const zeroShare = buildBrickHistoryMatrix(response, ['BrandA'], 0, 'value', 'share');
    expect(zeroShare.rows.every((r) => r.total === 0)).toBe(true);
    expect(zeroShare.averageTotal).toBe(0);
  });

  it('computes 12-month averages dividing by 12 when 12 months are loaded', () => {
    const months = Array.from({ length: 12 }, (_, i) => `2026${String(i + 1).padStart(2, '0')}`);
    const values = Array.from({ length: 12 }, (_, i) => (i === 0 ? 1200 : 0));
    const response: BrickHistoryResponse = {
      found: true,
      matchedBrickName: 'Maadi',
      months,
      brands: {
        BrandX: { value: values, units: values.map((v) => v / 100) },
      },
      historyVersion: '2',
    };

    const matrix = buildBrickHistoryMatrix(response, ['BrandX'], 1, 'value', 'full');
    expect(matrix.loadedMonthCount).toBe(12);
    expect(matrix.averageByBrand[0]).toBeCloseTo(100, 6);
    expect(matrix.averageTotal).toBeCloseTo(100, 6);
    expect(matrix.periodLabel).toBe('Jan 2026 – Dec 2026');
  });

  it('formats Value as rounded whole numbers with commas and Units with up to 1 decimal', () => {
    expect(formatHistoryValue(1234.6)).toBe('1,235');
    expect(formatHistoryValue(-0.1)).toBe('0');
    expect(formatHistoryValue(0)).toBe('0');
    expect(formatHistoryValue(Number.NaN)).toBe('0');

    expect(formatHistoryUnits(6.47)).toBe('6.5');
    expect(formatHistoryUnits(6.02)).toBe('6');
    expect(formatHistoryUnits(1000.25)).toBe('1,000.3');
    expect(formatHistoryUnits(-0.01)).toBe('0');
    expect(formatHistoryUnits(0)).toBe('0');
  });
});

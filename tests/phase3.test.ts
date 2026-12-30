import fs from 'node:fs';
import path from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import { buildOrgDataset } from '../src/domain/buildOrgAndJoin.ts';
import { computeDashboardMetrics } from '../src/domain/calculateMetrics.ts';
import {
  formatMonthLabel,
  isValidMonthKey,
  NO_SALES_OVERRIDE,
  resolveActiveMonthPair,
  sortMonthsDesc,
} from '../src/domain/monthArchive.ts';
import {
  parseFFAllocationBuffer,
  parseSalesBuffer,
} from '../src/domain/parseExcel.ts';
import {
  buildHybridTreeLayout,
  computeVacantBranchNodeIds,
  getAllExpandableIds,
  getAncestorIds,
  getExpandedIdsForLevel,
  type LayoutNodeItem,
} from '../src/domain/treeLayout.ts';
import type {
  AllocationRow,
  HireRecord,
  ParseFFResult,
} from '../src/types/domain.ts';

function readArrayBuffer(filePath: string): ArrayBuffer {
  const buf = fs.readFileSync(filePath);
  return buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
}

function boxesOverlap(a: LayoutNodeItem, b: LayoutNodeItem): boolean {
  return (
    a.position.x < b.position.x + b.width &&
    a.position.x + a.width > b.position.x &&
    a.position.y < b.position.y + b.height &&
    a.position.y + a.height > b.position.y
  );
}

describe('monthArchive utilities', () => {
  it('validates YYYYMM keys, formats labels, and sorts descending', () => {
    expect(isValidMonthKey('202612')).toBe(true);
    expect(isValidMonthKey('202601')).toBe(true);
    expect(isValidMonthKey('202600')).toBe(false);
    expect(isValidMonthKey('202613')).toBe(false);
    expect(isValidMonthKey('2026-12')).toBe(false);
    expect(isValidMonthKey('')).toBe(false);

    expect(formatMonthLabel('202612')).toBe('Dec 2026');
    expect(formatMonthLabel('202601')).toBe('Jan 2026');
    expect(formatMonthLabel('bad')).toBe('bad');

    expect(sortMonthsDesc(['202609', '202612', '202611', '202612'])).toEqual([
      '202612',
      '202611',
      '202609',
    ]);
  });

  it('resolves exact, fallback, override, and none pairing modes accurately', () => {
    // Fallback: Dec 2026 structure + only Nov 2026 sales
    expect(
      resolveActiveMonthPair(['202612'], ['202611'], null, null),
    ).toEqual({
      activeStructureMonth: '202612',
      activeSalesMonth: '202611',
      salesPairingMode: 'fallback',
      isLatestStructureMonth: true,
      monthMismatch: true,
    });

    // Exact match on historical month (isLatestStructureMonth = false)
    expect(
      resolveActiveMonthPair(
        ['202612', '202611'],
        ['202611', '202610'],
        '202611',
        null,
      ),
    ).toEqual({
      activeStructureMonth: '202611',
      activeSalesMonth: '202611',
      salesPairingMode: 'exact',
      isLatestStructureMonth: false,
      monthMismatch: false,
    });

    // Manual sales override
    expect(
      resolveActiveMonthPair(
        ['202612', '202611'],
        ['202612', '202611', '202610'],
        '202612',
        '202610',
      ),
    ).toEqual({
      activeStructureMonth: '202612',
      activeSalesMonth: '202610',
      salesPairingMode: 'override',
      isLatestStructureMonth: true,
      monthMismatch: true,
    });

    // Explicit no-sales override
    expect(
      resolveActiveMonthPair(
        ['202612'],
        ['202612'],
        '202612',
        NO_SALES_OVERRIDE,
      ),
    ).toEqual({
      activeStructureMonth: '202612',
      activeSalesMonth: null,
      salesPairingMode: 'none',
      isLatestStructureMonth: true,
      monthMismatch: false,
    });

    // Empty archive
    expect(resolveActiveMonthPair([], [], null, null)).toEqual({
      activeStructureMonth: null,
      activeSalesMonth: null,
      salesPairingMode: 'none',
      isLatestStructureMonth: false,
      monthMismatch: false,
    });
  });
});

describe('Hybrid TB tree layout and vacancy filtering', () => {
  const DATA_DIR = path.resolve(process.cwd(), 'Data');
  const FF_PATH = path.join(DATA_DIR, '12 Dec_FFAllocation.xlsx');
  const SALES_PATH = path.join(
    DATA_DIR,
    'nov26 Sales_Achievement - Team Sales Achievements Per Item639340706767822473.xlsx',
  );
  const hasRealData = fs.existsSync(FF_PATH) && fs.existsSync(SALES_PATH);

  describe.skipIf(!hasRealData)('against real Data/ workbooks', () => {
    let dataset: ReturnType<typeof buildOrgDataset>;
    let metrics: ReturnType<typeof computeDashboardMetrics>;

    beforeAll(() => {
      const ffResult = parseFFAllocationBuffer(readArrayBuffer(FF_PATH));
      const salesResult = parseSalesBuffer(readArrayBuffer(SALES_PATH));
      dataset = buildOrgDataset(ffResult, salesResult);
      metrics = computeDashboardMetrics(dataset, [], {});
    });

    it('starts collapsed with 9 BUMs in a multi-row grid and 0 edges', () => {
      const layout = buildHybridTreeLayout({
        dataset,
        nodeMetricsById: metrics.nodeMetricsById,
        includedNodeIds: metrics.includedNodeIds,
        expandedIds: new Set(),
        vacanciesOnly: false,
        rootGridColumns: 4,
      });

      expect(layout.nodes).toHaveLength(9);
      expect(layout.edges).toHaveLength(0);
      expect(layout.isRootGrid).toBe(true);
      expect(layout.nodes.every((n) => !n.isRep)).toBe(true);

      // Multi-row grid (9 nodes across 4 columns => 3 rows) with zero overlaps
      const distinctRows = new Set(layout.nodes.map((n) => n.position.y));
      expect(distinctRows.size).toBe(3);
      for (let i = 0; i < layout.nodes.length; i++) {
        for (let j = i + 1; j < layout.nodes.length; j++) {
          expect(boxesOverlap(layout.nodes[i]!, layout.nodes[j]!)).toBe(false);
        }
      }
    });

    it('expands accurately to each requested OrgLevel', () => {
      const dmExpanded = new Set(
        getExpandedIdsForLevel(dataset, metrics.includedNodeIds, 'DM'),
      );
      const dmLayout = buildHybridTreeLayout({
        dataset,
        nodeMetricsById: metrics.nodeMetricsById,
        includedNodeIds: metrics.includedNodeIds,
        expandedIds: dmExpanded,
        vacanciesOnly: false,
      });
      // 9 BUM + 13 LM + 30 AM + 104 DM = 156 manager positions
      expect(dmLayout.isRootGrid).toBe(false);
      expect(dmLayout.nodes).toHaveLength(156);
      expect(dmLayout.nodes.every((n) => !n.isRep)).toBe(true);

      const repExpanded = new Set(
        getExpandedIdsForLevel(dataset, metrics.includedNodeIds, 'Rep'),
      );
      const repLayout = buildHybridTreeLayout({
        dataset,
        nodeMetricsById: metrics.nodeMetricsById,
        includedNodeIds: metrics.includedNodeIds,
        expandedIds: repExpanded,
        vacanciesOnly: false,
      });
      // 156 managers + 583 reps = 739 total positions
      expect(repLayout.nodes).toHaveLength(739);
    });

    it('stacks Reps vertically beneath their DM with zero overlap across all 739 nodes', () => {
      const allExpanded = new Set(
        getAllExpandableIds(dataset, metrics.includedNodeIds, null),
      );
      const layout = buildHybridTreeLayout({
        dataset,
        nodeMetricsById: metrics.nodeMetricsById,
        includedNodeIds: metrics.includedNodeIds,
        expandedIds: allExpanded,
        vacanciesOnly: false,
      });

      expect(layout.nodes).toHaveLength(739);

      // Check zero pairwise bounding-box overlap across all 739 nodes
      for (let i = 0; i < layout.nodes.length; i++) {
        const a = layout.nodes[i]!;
        for (let j = i + 1; j < layout.nodes.length; j++) {
          const b = layout.nodes[j]!;
          expect(
            boxesOverlap(a, b),
            `Overlap detected between ${a.id} and ${b.id}`,
          ).toBe(false);
        }
      }

      // Check every Rep is positioned strictly below its DM with consistent vertical stacking
      const byId = new Map(layout.nodes.map((n) => [n.id, n]));
      for (const node of layout.nodes) {
        if (!node.isRep) continue;
        const parentId = dataset.positionsById[node.id]?.parentId;
        expect(parentId).toBeTruthy();
        const dm = parentId ? byId.get(parentId) : undefined;
        expect(dm).toBeDefined();
        expect(node.position.x).toBeGreaterThanOrEqual(dm!.position.x);
        expect(node.position.y).toBeGreaterThan(dm!.position.y + dm!.height);
      }
    });
  });

  it('filters out all-active branches in vacanciesOnly mode without altering utilization gauges', () => {
    const baseRow: AllocationRow = {
      positionId: 'P1',
      brickId: 'B1',
      brick: 'Maadi',
      line: 'Line A',
      share: 1,
      date: '202612',
      hiringDate: '',
      emp1Code: 'C1',
      emp1Name: 'Active Rep',
      emp1Username: 'rep_active',
      emp2Name: 'Active DM',
      emp2Username: 'dm_active',
      emp3Name: 'Active AM',
      emp3Username: 'am_active',
      emp4Name: 'Active LM',
      emp4Username: 'lm_active',
      emp5Name: 'Active BUM',
      emp5Username: 'bum_active',
    };
    const ff: ParseFFResult = {
      rows: [
        baseRow,
        {
          ...baseRow,
          positionId: 'P2',
          brickId: 'B2',
          emp1Code: 'C2',
          emp1Name: 'Vacant Rep',
          emp1Username: 'rep_vac',
          emp2Name: 'DM Two',
          emp2Username: 'dm_vac_branch',
          emp3Name: 'AM Two',
          emp3Username: 'am_vac_branch',
          emp4Name: 'LM Two',
          emp4Username: 'lm_vac_branch',
          emp5Name: 'BUM Two',
          emp5Username: 'bum_vac_branch',
        },
      ],
      allocationMonth: '202612',
      rawRowCount: 2,
      droppedEmptyEmp5Count: 0,
      droppedExcludedBumCounts: {},
    };

    const synthetic = buildOrgDataset(ff, null);
    const synMetrics = computeDashboardMetrics(synthetic, [], {});
    const vacantBranches = computeVacantBranchNodeIds(
      synthetic,
      synMetrics.nodeMetricsById,
      synMetrics.includedNodeIds,
    );

    expect(vacantBranches.has('bum_active')).toBe(false);
    expect(vacantBranches.has('bum_vac_branch')).toBe(true);
    expect(vacantBranches.has('rep_vac')).toBe(true);

    const expandedAll = new Set(
      getAllExpandableIds(synthetic, synMetrics.includedNodeIds, vacantBranches),
    );
    const layout = buildHybridTreeLayout({
      dataset: synthetic,
      nodeMetricsById: synMetrics.nodeMetricsById,
      includedNodeIds: synMetrics.includedNodeIds,
      expandedIds: expandedAll,
      vacanciesOnly: true,
    });

    expect(layout.nodes.map((n) => n.id)).toEqual([
      'bum_vac_branch',
      'lm_vac_branch',
      'am_vac_branch',
      'dm_vac_branch',
      'rep_vac',
    ]);
    expect(layout.visibleVacantCount).toBe(1);

    // Top-row utilization still counts both reps (1 active / 1 vacant / 2 total)
    expect(synMetrics.levelUtilization.find((l) => l.level === 'Rep')).toMatchObject({
      active: 1,
      vacant: 1,
      total: 2,
    });

    // Ancestor chain helper
    expect(getAncestorIds(synthetic, 'rep_vac')).toEqual([
      'dm_vac_branch',
      'am_vac_branch',
      'lm_vac_branch',
      'bum_vac_branch',
    ]);

    // Historical month hire isolation: applying hires changes latest month, not empty historical view
    const hire: HireRecord = {
      positionUsername: 'rep_vac',
      level: 'Rep',
      employeeName: 'Hired Rep',
      hiringDate: '2026-12-20',
      salaryEgp: 15000,
      yearsOfExperience: 2,
      createdAt: '2026-12-20T00:00:00Z',
      updatedAt: '2026-12-20T00:00:00Z',
    };
    const latestWithHire = computeDashboardMetrics(synthetic, [], {
      rep_vac: hire,
    });
    const historicalWithoutHire = computeDashboardMetrics(synthetic, [], {});
    expect(latestWithHire.levelUtilization.find((l) => l.level === 'Rep')?.vacant).toBe(0);
    expect(historicalWithoutHire.levelUtilization.find((l) => l.level === 'Rep')?.vacant).toBe(1);
  });
});

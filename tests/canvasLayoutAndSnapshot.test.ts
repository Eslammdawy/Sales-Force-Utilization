import { beforeEach, describe, expect, it } from 'vitest';
import { buildOrgDataset } from '../src/domain/buildOrgAndJoin.ts';
import { computeDashboardMetrics } from '../src/domain/calculateMetrics.ts';
import {
  buildHybridTreeLayout,
  computeRepGridColumns,
  getDescendantIds,
  getSiblingIds,
  MANAGER_NODE_HEIGHT,
  MANAGER_NODE_WIDTH,
  REP_NODE_HEIGHT,
  REP_NODE_WIDTH,
  type LayoutNodeItem,
} from '../src/domain/treeLayout.ts';
import { useSfuStore } from '../src/store/sfuStore.ts';
import type { AllocationRow, ParseFFResult } from '../src/types/domain.ts';
import {
  buildSnapshotFilename,
  computeTopAlignedFitViewport,
  computeWholeBranchSnapshotPlan,
  SNAPSHOT_MAX_DIMENSION_PX,
  SNAPSHOT_MIN_READABLE_SCALE,
  SNAPSHOT_TITLE_BAR_HEIGHT,
} from '../src/utils/canvasSnapshot.ts';

function boxesOverlap(a: LayoutNodeItem, b: LayoutNodeItem): boolean {
  return (
    a.position.x < b.position.x + b.width &&
    a.position.x + a.width > b.position.x &&
    a.position.y < b.position.y + b.height &&
    a.position.y + a.height > b.position.y
  );
}

function segmentIntersectsRect(
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  rect: { x: number; y: number; width: number; height: number },
): boolean {
  const minX = Math.min(x1, x2);
  const maxX = Math.max(x1, x2);
  const minY = Math.min(y1, y2);
  const maxY = Math.max(y1, y2);
  const eps = 0.01;
  // Strictly inside interior (touching boundary handle is allowed)
  return (
    maxX > rect.x + eps &&
    minX < rect.x + rect.width - eps &&
    maxY > rect.y + eps &&
    minY < rect.y + rect.height - eps
  );
}

function makeSyntheticDataset(repCountPerDm = 2) {
  const rows: AllocationRow[] = [];
  const addDmTeam = (
    bum: string,
    lm: string,
    am: string,
    dm: string,
    reps: number,
  ) => {
    for (let i = 1; i <= reps; i++) {
      rows.push({
        positionId: `${dm}_P${i}`,
        brickId: `B_${dm}_${i}`,
        brick: `Brick ${i}`,
        line: 'Line A',
        share: 1,
        date: '202612',
        hiringDate: '',
        emp1Code: `C_${dm}_${i}`,
        emp1Name: i === 1 ? `Vacant Rep ${dm}-${i}` : `Rep ${dm}-${i}`,
        emp1Username: `${dm}_rep_${i}`,
        emp2Name: `DM ${dm}`,
        emp2Username: dm,
        emp3Name: `AM ${am}`,
        emp3Username: am,
        emp4Name: `LM ${lm}`,
        emp4Username: lm,
        emp5Name: `BUM ${bum}`,
        emp5Username: bum,
      });
    }
  };

  addDmTeam('bum_1', 'lm_1', 'am_1', 'dm_1', repCountPerDm);
  addDmTeam('bum_1', 'lm_1', 'am_1', 'dm_2', repCountPerDm);
  addDmTeam('bum_1', 'lm_1', 'am_2', 'dm_3', repCountPerDm);
  addDmTeam('bum_2', 'lm_2', 'am_3', 'dm_4', 2);

  const ff: ParseFFResult = {
    rows,
    allocationMonth: '202612',
    rawRowCount: rows.length,
    droppedEmptyEmp5Count: 0,
    droppedExcludedBumCounts: {},
  };
  const dataset = buildOrgDataset(ff, null);
  const metrics = computeDashboardMetrics(dataset, [], {});
  return { dataset, metrics };
}

describe('computeTopAlignedFitViewport', () => {
  it('returns null for empty nodes or invalid container dimensions', () => {
    expect(
      computeTopAlignedFitViewport({
        nodes: [],
        containerWidth: 1000,
        containerHeight: 800,
      }),
    ).toBeNull();
    expect(
      computeTopAlignedFitViewport({
        nodes: [{ position: { x: 0, y: 0 }, width: 200, height: 100 }],
        containerWidth: 0,
        containerHeight: 800,
      }),
    ).toBeNull();
  });

  it('keeps laptop minZoom 0.8 and top-centers the anchor manager when team overflows', () => {
    const anchor = { position: { x: 400, y: 100 }, width: MANAGER_NODE_WIDTH, height: MANAGER_NODE_HEIGHT };
    const nodes = [
      anchor,
      { position: { x: 0, y: 310 }, width: REP_NODE_WIDTH, height: REP_NODE_HEIGHT },
      { position: { x: 1600, y: 900 }, width: REP_NODE_WIDTH, height: REP_NODE_HEIGHT },
    ];
    const vp = computeTopAlignedFitViewport({
      nodes,
      containerWidth: 1200,
      containerHeight: 540,
      anchorNode: anchor,
      padding: 0.1,
      minZoom: 0.8,
      maxZoom: 1.15,
      topPadding: 28,
    });
    expect(vp).not.toBeNull();
    expect(vp!.zoom).toBe(0.8);
    // Anchor center horizontally centered at containerWidth / 2
    const anchorVisualCenterX = vp!.x + (anchor.position.x + anchor.width / 2) * vp!.zoom;
    expect(anchorVisualCenterX).toBeCloseTo(600, 3);
    // Anchor top sits at topPadding
    const anchorVisualTopY = vp!.y + anchor.position.y * vp!.zoom;
    expect(anchorVisualTopY).toBeCloseTo(28, 3);
  });

  it('respects TV mode minZoom 1.0 and maxZoom 1.6', () => {
    const small = computeTopAlignedFitViewport({
      nodes: [{ position: { x: 0, y: 0 }, width: 292, height: 176 }],
      containerWidth: 1920,
      containerHeight: 1080,
      minZoom: 1.0,
      maxZoom: 1.6,
    });
    expect(small!.zoom).toBe(1.6);

    const wide = computeTopAlignedFitViewport({
      nodes: [
        { position: { x: 0, y: 0 }, width: 292, height: 176 },
        { position: { x: 3000, y: 0 }, width: 292, height: 176 },
      ],
      containerWidth: 1920,
      containerHeight: 1080,
      minZoom: 1.0,
      maxZoom: 1.6,
    });
    expect(wide!.zoom).toBe(1.0);
  });

  it('allows manual fit to zoom out below 0.7', () => {
    const huge = computeTopAlignedFitViewport({
      nodes: [
        { position: { x: 0, y: 0 }, width: 292, height: 176 },
        { position: { x: 5000, y: 0 }, width: 292, height: 176 },
      ],
      containerWidth: 1200,
      containerHeight: 600,
      minZoom: 0.08,
      maxZoom: 1.15,
    });
    expect(huge!.zoom).toBeLessThan(0.7);
  });
});

describe('computeWholeBranchSnapshotPlan', () => {
  it('returns null for empty nodes', () => {
    expect(computeWholeBranchSnapshotPlan({ nodes: [] })).toBeNull();
  });

  it('renders crisp 2x PNG including title strip when within 4096 px cap', () => {
    const plan = computeWholeBranchSnapshotPlan({
      nodes: [
        { position: { x: 0, y: 0 }, width: MANAGER_NODE_WIDTH, height: MANAGER_NODE_HEIGHT },
        { position: { x: 320, y: 220 }, width: REP_NODE_WIDTH, height: REP_NODE_HEIGHT },
      ],
    });
    expect(plan).not.toBeNull();
    expect(plan!.scale).toBe(2);
    expect(plan!.outputWidthPx).toBeLessThanOrEqual(SNAPSHOT_MAX_DIMENSION_PX);
    expect(plan!.outputHeightPx).toBeLessThanOrEqual(SNAPSHOT_MAX_DIMENSION_PX);
    expect(plan!.titleBarHeight).toBe(SNAPSHOT_TITLE_BAR_HEIGHT);
    expect(plan!.isTooLargeToStayReadable).toBe(false);
  });

  it('caps output at 4096 px and flags huge trees as too large to stay readable', () => {
    const plan = computeWholeBranchSnapshotPlan({
      nodes: [
        { position: { x: 0, y: 0 }, width: 292, height: 176 },
        { position: { x: 10000, y: 2000 }, width: 292, height: 176 },
      ],
    });
    expect(plan).not.toBeNull();
    expect(plan!.outputWidthPx).toBe(SNAPSHOT_MAX_DIMENSION_PX);
    expect(plan!.outputHeightPx).toBeLessThanOrEqual(SNAPSHOT_MAX_DIMENSION_PX);
    expect(plan!.scale).toBeLessThan(SNAPSHOT_MIN_READABLE_SCALE);
    expect(plan!.isTooLargeToStayReadable).toBe(true);
  });
});

describe('rep multi-column grid and orthogonal gutter connectors', () => {
  it('computes rep grid columns per 1-3 -> 1, 4-8 -> 2, 9+ -> 3 with narrow clamp', () => {
    expect(computeRepGridColumns(0)).toBe(0);
    expect(computeRepGridColumns(1)).toBe(1);
    expect(computeRepGridColumns(3)).toBe(1);
    expect(computeRepGridColumns(4)).toBe(2);
    expect(computeRepGridColumns(8)).toBe(2);
    expect(computeRepGridColumns(9)).toBe(3);
    expect(computeRepGridColumns(15)).toBe(3);
    expect(computeRepGridColumns(12, 2)).toBe(2);
    expect(computeRepGridColumns(12, 1)).toBe(1);
  });

  it('centers rep grid under sibling DMs with 10 reps each, zero card overlap, and clean gutter edges', () => {
    const { dataset, metrics } = makeSyntheticDataset(10);
    const expanded = new Set(['bum_1', 'lm_1', 'am_1', 'dm_1', 'dm_2']);
    const layout = buildHybridTreeLayout({
      dataset,
      nodeMetricsById: metrics.nodeMetricsById,
      includedNodeIds: metrics.includedNodeIds,
      expandedIds: expanded,
      vacanciesOnly: false,
      maxRepGridColumns: 3,
    });

    // Zero pairwise overlap across all nodes
    for (let i = 0; i < layout.nodes.length; i++) {
      for (let j = i + 1; j < layout.nodes.length; j++) {
        expect(
          boxesOverlap(layout.nodes[i]!, layout.nodes[j]!),
          `Overlap between ${layout.nodes[i]!.id} and ${layout.nodes[j]!.id}`,
        ).toBe(false);
      }
    }

    // dm_1 reps occupy 3 columns and are horizontally centered under dm_1
    const byId = new Map(layout.nodes.map((n) => [n.id, n]));
    const dm1 = byId.get('dm_1')!;
    const dm1Reps = layout.nodes.filter(
      (n) => n.isRep && dataset.positionsById[n.id]?.parentId === 'dm_1',
    );
    expect(dm1Reps).toHaveLength(10);
    const distinctX = new Set(dm1Reps.map((r) => Math.round(r.position.x)));
    expect(distinctX.size).toBe(3);

    const minRepX = Math.min(...dm1Reps.map((r) => r.position.x));
    const maxRepRight = Math.max(...dm1Reps.map((r) => r.position.x + r.width));
    const gridCenterX = (minRepX + maxRepRight) / 2;
    const dmCenterX = dm1.position.x + dm1.width / 2;
    expect(gridCenterX).toBeCloseTo(dmCenterX, 1);

    // Every orthogonal rep edge segment avoids crossing any card interior
    for (const edge of layout.edges) {
      if (!edge.isRepEdge) continue;
      const src = byId.get(edge.source)!;
      const tgt = byId.get(edge.target)!;
      const sx = src.position.x + src.width / 2;
      const sy = src.position.y + src.height;
      const tx = tgt.position.x;
      const ty = tgt.position.y + tgt.height / 2;
      const busY = edge.busY!;
      const railX = edge.railX!;

      const segments: Array<[number, number, number, number]> = [
        [sx, sy, sx, busY],
        [sx, busY, railX, busY],
        [railX, busY, railX, ty],
        [railX, ty, tx, ty],
      ];

      for (const node of layout.nodes) {
        const rect = {
          x: node.position.x,
          y: node.position.y,
          width: node.width,
          height: node.height,
        };
        for (const [x1, y1, x2, y2] of segments) {
          expect(
            segmentIntersectsRect(x1, y1, x2, y2, rect),
            `Edge ${edge.id} segment intersects card ${node.id}`,
          ).toBe(false);
        }
      }
    }
  });
});

describe('sfuStore single-branch accordion, Shift+Click, breadcrumb, and search jump', () => {
  beforeEach(() => {
    const { dataset, metrics } = makeSyntheticDataset(2);
    useSfuStore.setState({
      dataset,
      metrics,
      expandedIds: [],
      activeBranchNodeId: null,
      focusedLevel: null,
      highlightedNodeId: null,
      focusNodeRequest: null,
      fitViewNonce: 0,
      vacanciesOnly: false,
    });
  });

  it('auto-focuses on every expand and closes sibling branches on normal click', () => {
    const store = useSfuStore.getState();

    // 1st expand: bum_1
    store.toggleExpandNode('bum_1');
    let state = useSfuStore.getState();
    expect(state.expandedIds).toEqual(['bum_1']);
    expect(state.activeBranchNodeId).toBe('bum_1');
    expect(state.focusNodeRequest).toMatchObject({
      nodeId: 'bum_1',
      includeChildren: true,
    });
    const nonce1 = state.focusNodeRequest!.nonce;

    // 2nd expand: lm_1
    store.toggleExpandNode('lm_1');
    state = useSfuStore.getState();
    expect(state.expandedIds).toEqual(['bum_1', 'lm_1']);
    expect(state.activeBranchNodeId).toBe('lm_1');
    expect(state.focusNodeRequest!.nodeId).toBe('lm_1');
    expect(state.focusNodeRequest!.nonce).toBeGreaterThan(nonce1);

    // 3rd expand: am_1 -> dm_1
    store.toggleExpandNode('am_1');
    store.toggleExpandNode('dm_1');
    state = useSfuStore.getState();
    expect(state.expandedIds).toEqual(['bum_1', 'lm_1', 'am_1', 'dm_1']);
    expect(state.activeBranchNodeId).toBe('dm_1');

    // Normal click on sibling dm_2 closes dm_1 and keeps ancestors open
    store.toggleExpandNode('dm_2');
    state = useSfuStore.getState();
    expect(state.expandedIds).toEqual(['bum_1', 'lm_1', 'am_1', 'dm_2']);
    expect(state.activeBranchNodeId).toBe('dm_2');

    // Normal click on sibling bum_2 closes bum_1 and all its descendants
    store.toggleExpandNode('bum_2');
    state = useSfuStore.getState();
    expect(state.expandedIds).toEqual(['bum_2']);
    expect(state.activeBranchNodeId).toBe('bum_2');
  });

  it('keeps sibling branches open on Shift+Click and follows last clicked branch', () => {
    const store = useSfuStore.getState();
    store.toggleExpandNode('bum_1');
    store.toggleExpandNode('bum_2', { keepSiblings: true });

    const state = useSfuStore.getState();
    expect(state.expandedIds).toContain('bum_1');
    expect(state.expandedIds).toContain('bum_2');
    expect(state.activeBranchNodeId).toBe('bum_2');

    // Collapsing top-level bum_2 while bum_1 remains open emits fitTopLevel
    store.toggleExpandNode('bum_2');
    const afterCollapse = useSfuStore.getState();
    expect(afterCollapse.expandedIds).toEqual(['bum_1']);
    expect(afterCollapse.activeBranchNodeId).toBeNull();
    expect(afterCollapse.focusNodeRequest?.fitTopLevel).toBe(true);
  });

  it('collapsing a child focuses its parent and collapsing a breadcrumb step closes descendants', () => {
    const store = useSfuStore.getState();
    store.toggleExpandNode('bum_1');
    store.toggleExpandNode('lm_1');
    store.toggleExpandNode('am_1');
    store.toggleExpandNode('dm_1');

    // Collapse dm_1 -> focuses parent am_1
    store.toggleExpandNode('dm_1');
    let state = useSfuStore.getState();
    expect(state.expandedIds).toEqual(['bum_1', 'lm_1', 'am_1']);
    expect(state.activeBranchNodeId).toBe('am_1');
    expect(state.focusNodeRequest).toMatchObject({
      nodeId: 'am_1',
      includeChildren: true,
    });

    // Click breadcrumb crumb lm_1 -> closes am_1
    store.collapseToBreadcrumbNode('lm_1');
    state = useSfuStore.getState();
    expect(state.expandedIds).toEqual(['bum_1', 'lm_1']);
    expect(state.activeBranchNodeId).toBe('lm_1');

    // Click "All BUMs" (null) -> collapses everything
    store.collapseToBreadcrumbNode(null);
    state = useSfuStore.getState();
    expect(state.expandedIds).toEqual([]);
    expect(state.activeBranchNodeId).toBeNull();
  });

  it('jumpToNode opens only the path to the searched node', () => {
    const store = useSfuStore.getState();
    store.expandAll();
    expect(useSfuStore.getState().expandedIds.length).toBeGreaterThan(5);

    store.jumpToNode('dm_4_rep_1');
    const state = useSfuStore.getState();
    expect(state.expandedIds).toEqual(['bum_2', 'lm_2', 'am_3', 'dm_4']);
    expect(state.activeBranchNodeId).toBe('dm_4_rep_1');
    expect(state.highlightedNodeId).toBe('dm_4_rep_1');
  });

  it('tree helper utilities return accurate descendants and siblings', () => {
    const { dataset } = makeSyntheticDataset(2);
    const descendants = getDescendantIds(dataset, 'am_1');
    expect(descendants.has('am_1')).toBe(true);
    expect(descendants.has('dm_1')).toBe(true);
    expect(descendants.has('dm_2_rep_1')).toBe(true);
    expect(descendants.has('dm_3')).toBe(false);

    expect(getSiblingIds(dataset, 'bum_1')).toEqual(['bum_2']);
    expect(getSiblingIds(dataset, 'dm_1')).toEqual(['dm_2']);
  });
});

describe('buildSnapshotFilename', () => {
  it('formats a timestamped PNG filename', () => {
    const date = new Date(2026, 11, 30, 16, 5, 9);
    expect(buildSnapshotFilename(date)).toBe(
      'sfu-org-snapshot-2026-12-30-160509.png',
    );
    expect(buildSnapshotFilename()).toMatch(
      /^sfu-org-snapshot-\d{4}-\d{2}-\d{2}-\d{6}\.png$/,
    );
  });
});

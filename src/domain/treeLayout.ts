import dagre from '@dagrejs/dagre';
import { LEVEL_ORDER } from '../config/sfuConfig.ts';
import type {
  ComputedNodeMetrics,
  OrgLevel,
  ParsedDataset,
} from '../types/domain.ts';

export const MANAGER_NODE_WIDTH = 292;
export const MANAGER_NODE_HEIGHT = 176;
export const REP_NODE_WIDTH = 268;
export const REP_NODE_HEIGHT = 136;
export const REP_COL_GAP = 28;
export const REP_COL_GUTTER = 22;
export const REP_RAIL_OFFSET = 14;
export const REP_TOP_GAP = 32;
export const REP_ROW_GAP = 16;
export const MAX_REP_GRID_COLUMNS = 3;
export const ROOT_GRID_GAP_X = 24;
export const ROOT_GRID_GAP_Y = 24;
export const ROOT_GRID_MARGIN = 24;
export const DEFAULT_ROOT_GRID_COLUMNS = 4;
export const MAX_ROOT_GRID_COLUMNS = 5;

export interface LayoutNodeItem {
  id: string;
  position: { x: number; y: number };
  width: number;
  height: number;
  visibleChildCount: number;
  isExpanded: boolean;
  isRep: boolean;
}

export interface LayoutEdgeItem {
  id: string;
  source: string;
  target: string;
  sourceHandle: string;
  targetHandle: string;
  isRepEdge: boolean;
  busY?: number;
  railX?: number;
}

export interface HybridTreeLayoutInput {
  dataset: ParsedDataset;
  nodeMetricsById: Record<string, ComputedNodeMetrics>;
  includedNodeIds: Set<string>;
  expandedIds: Set<string>;
  vacanciesOnly: boolean;
  rootGridColumns?: number;
  maxRepGridColumns?: number;
}

export interface HybridTreeLayoutResult {
  nodes: LayoutNodeItem[];
  edges: LayoutEdgeItem[];
  totalVisibleCount: number;
  visibleVacantCount: number;
  isRootGrid: boolean;
}

export function computeRepGridColumns(
  repCount: number,
  maxRepGridColumns = MAX_REP_GRID_COLUMNS,
): number {
  if (repCount <= 0) return 0;
  const desired = repCount <= 3 ? 1 : repCount <= 8 ? 2 : 3;
  const cap = Math.max(1, Math.min(MAX_REP_GRID_COLUMNS, maxRepGridColumns));
  return Math.max(1, Math.min(repCount, desired, cap));
}

export function getDescendantIds(
  dataset: ParsedDataset,
  nodeId: string,
): Set<string> {
  const result = new Set<string>();
  const stack: string[] = [nodeId];
  while (stack.length > 0) {
    const currentId = stack.pop()!;
    if (result.has(currentId)) continue;
    result.add(currentId);
    const node = dataset.positionsById[currentId];
    if (!node) continue;
    for (const childId of node.childIds) {
      if (!result.has(childId)) {
        stack.push(childId);
      }
    }
  }
  return result;
}

export function getSiblingIds(
  dataset: ParsedDataset,
  nodeId: string,
): string[] {
  const node = dataset.positionsById[nodeId];
  if (!node) return [];
  if (node.parentId === null) {
    return dataset.rootIds.filter((id) => id !== nodeId);
  }
  const parent = dataset.positionsById[node.parentId];
  if (!parent) return [];
  return parent.childIds.filter((id) => id !== nodeId);
}

export function getAncestorIds(dataset: ParsedDataset, nodeId: string): string[] {
  const ancestors: string[] = [];
  const visited = new Set<string>([nodeId]);
  let current = dataset.positionsById[nodeId]?.parentId ?? null;

  while (current && !visited.has(current)) {
    visited.add(current);
    ancestors.push(current);
    current = dataset.positionsById[current]?.parentId ?? null;
  }

  return ancestors;
}

export function computeVacantBranchNodeIds(
  dataset: ParsedDataset,
  nodeMetricsById: Record<string, ComputedNodeMetrics>,
  includedNodeIds: Set<string>,
): Set<string> {
  const result = new Set<string>();
  for (const id of includedNodeIds) {
    const metrics = nodeMetricsById[id];
    const node = dataset.positionsById[id];
    if (!metrics || !node) continue;
    if (metrics.isVacant || metrics.vacantPositionsBelow > 0) {
      result.add(id);
    }
  }
  return result;
}

export function getExpandedIdsForLevel(
  dataset: ParsedDataset,
  includedNodeIds: Set<string>,
  targetLevel: OrgLevel,
): string[] {
  const targetIndex = LEVEL_ORDER.indexOf(targetLevel);
  if (targetIndex <= 0) return [];

  const result: string[] = [];
  for (const id of includedNodeIds) {
    const node = dataset.positionsById[id];
    if (!node) continue;
    const nodeIndex = LEVEL_ORDER.indexOf(node.level);
    if (nodeIndex >= 0 && nodeIndex < targetIndex && node.childIds.length > 0) {
      result.push(id);
    }
  }
  return result;
}

export function getAllExpandableIds(
  dataset: ParsedDataset,
  includedNodeIds: Set<string>,
  vacantBranchIds: Set<string> | null,
): string[] {
  const isAllowed = (id: string) =>
    includedNodeIds.has(id) && (vacantBranchIds === null || vacantBranchIds.has(id));

  const result: string[] = [];
  for (const id of includedNodeIds) {
    if (!isAllowed(id)) continue;
    const node = dataset.positionsById[id];
    if (!node || node.level === 'Rep') continue;
    const hasVisibleChild = node.childIds.some(isAllowed);
    if (hasVisibleChild) {
      result.push(id);
    }
  }
  return result;
}

export function buildHybridTreeLayout(
  input: HybridTreeLayoutInput,
): HybridTreeLayoutResult {
  const { dataset, nodeMetricsById, includedNodeIds, expandedIds, vacanciesOnly } =
    input;

  const vacantBranchIds = vacanciesOnly
    ? computeVacantBranchNodeIds(dataset, nodeMetricsById, includedNodeIds)
    : null;

  const isAllowed = (id: string) =>
    includedNodeIds.has(id) && (vacantBranchIds === null || vacantBranchIds.has(id));

  const sortByDisplayName = (aId: string, bId: string): number => {
    const aName =
      nodeMetricsById[aId]?.displayName ??
      dataset.positionsById[aId]?.displayName ??
      aId;
    const bName =
      nodeMetricsById[bId]?.displayName ??
      dataset.positionsById[bId]?.displayName ??
      bId;
    return aName.localeCompare(bName);
  };

  // Traverse visible nodes from roots
  const visibleManagers = new Map<
    string,
    { id: string; visibleChildIds: string[]; isExpanded: boolean }
  >();
  const managerEdges: Array<{ source: string; target: string }> = [];
  const expandedDmRepChildren = new Map<string, string[]>();
  const visited = new Set<string>();

  const visit = (nodeId: string) => {
    if (visited.has(nodeId) || !isAllowed(nodeId)) return;
    const node = dataset.positionsById[nodeId];
    if (!node || node.level === 'Rep') return;

    visited.add(nodeId);
    const visibleChildIds = node.childIds.filter(isAllowed).sort(sortByDisplayName);
    const isExpanded = expandedIds.has(nodeId) && visibleChildIds.length > 0;

    visibleManagers.set(nodeId, {
      id: nodeId,
      visibleChildIds,
      isExpanded,
    });

    if (!isExpanded) return;

    if (node.level === 'DM') {
      const repChildren = visibleChildIds.filter(
        (cid) => dataset.positionsById[cid]?.level === 'Rep',
      );
      if (repChildren.length > 0) {
        expandedDmRepChildren.set(nodeId, repChildren);
      }
      // Handle rare case where a non-Rep sits under a DM
      const nonRepChildren = visibleChildIds.filter(
        (cid) => dataset.positionsById[cid]?.level !== 'Rep',
      );
      for (const childId of nonRepChildren) {
        managerEdges.push({ source: nodeId, target: childId });
        visit(childId);
      }
    } else {
      for (const childId of visibleChildIds) {
        const child = dataset.positionsById[childId];
        if (!child) continue;
        if (child.level === 'Rep') {
          const list = expandedDmRepChildren.get(nodeId) ?? [];
          list.push(childId);
          expandedDmRepChildren.set(nodeId, list);
        } else {
          managerEdges.push({ source: nodeId, target: childId });
          visit(childId);
        }
      }
    }
  };

  const visibleRoots = dataset.rootIds.filter(isAllowed).sort(sortByDisplayName);
  for (const rootId of visibleRoots) {
    visit(rootId);
  }

  if (visibleManagers.size === 0) {
    return {
      nodes: [],
      edges: [],
      totalVisibleCount: 0,
      visibleVacantCount: 0,
      isRootGrid: false,
    };
  }

  const isRootGrid =
    managerEdges.length === 0 && expandedDmRepChildren.size === 0;

  if (isRootGrid) {
    const cols = Math.max(
      1,
      Math.min(
        visibleRoots.length,
        input.rootGridColumns ?? DEFAULT_ROOT_GRID_COLUMNS,
      ),
    );
    const nodes: LayoutNodeItem[] = [];
    let visibleVacantCount = 0;

    for (let i = 0; i < visibleRoots.length; i++) {
      const id = visibleRoots[i]!;
      const info = visibleManagers.get(id);
      if (!info) continue;

      if (nodeMetricsById[id]?.isVacant) {
        visibleVacantCount++;
      }

      const col = i % cols;
      const row = Math.floor(i / cols);
      const x = ROOT_GRID_MARGIN + col * (MANAGER_NODE_WIDTH + ROOT_GRID_GAP_X);
      const y =
        ROOT_GRID_MARGIN + row * (MANAGER_NODE_HEIGHT + ROOT_GRID_GAP_Y);

      nodes.push({
        id,
        position: { x, y },
        width: MANAGER_NODE_WIDTH,
        height: MANAGER_NODE_HEIGHT,
        visibleChildCount: info.visibleChildIds.length,
        isExpanded: info.isExpanded,
        isRep: false,
      });
    }

    return {
      nodes,
      edges: [],
      totalVisibleCount: nodes.length,
      visibleVacantCount,
      isRootGrid: true,
    };
  }

  // Precompute rep grid reservations so Dagre gives each DM team its true width
  const managersWithManagerChildren = new Set<string>();
  for (const edge of managerEdges) {
    managersWithManagerChildren.add(edge.source);
  }

  interface RepGridSpec {
    repIds: string[];
    cols: number;
    rows: number;
    contentWidth: number;
    gridHeight: number;
    reservedWidth: number;
    reservedHeight: number;
  }

  const repGridByManager = new Map<string, RepGridSpec>();
  for (const [managerId, repIds] of expandedDmRepChildren.entries()) {
    const cols = computeRepGridColumns(repIds.length, input.maxRepGridColumns);
    const rows = Math.ceil(repIds.length / cols);
    const contentWidth = cols * REP_NODE_WIDTH + (cols - 1) * REP_COL_GAP;
    const gridHeight =
      REP_TOP_GAP + rows * REP_NODE_HEIGHT + (rows - 1) * REP_ROW_GAP;
    const reservedWidth = Math.max(
      MANAGER_NODE_WIDTH,
      contentWidth + REP_COL_GUTTER * 2,
    );
    // Keep height at MANAGER_NODE_HEIGHT when no non-rep manager children sit below
    // so sibling DMs in the same rank remain horizontally top-aligned.
    const reservedHeight = managersWithManagerChildren.has(managerId)
      ? MANAGER_NODE_HEIGHT + gridHeight
      : MANAGER_NODE_HEIGHT;

    repGridByManager.set(managerId, {
      repIds,
      cols,
      rows,
      contentWidth,
      gridHeight,
      reservedWidth,
      reservedHeight,
    });
  }

  // Step 1: Dagre TB layout for visible managers only (BUM -> LM -> AM -> DM)
  const g = new dagre.graphlib.Graph();
  g.setDefaultEdgeLabel(() => ({}));
  g.setGraph({
    rankdir: 'TB',
    nodesep: 32,
    ranksep: 72,
    marginx: 24,
    marginy: 24,
  });

  for (const id of visibleManagers.keys()) {
    const spec = repGridByManager.get(id);
    g.setNode(id, {
      width: spec ? spec.reservedWidth : MANAGER_NODE_WIDTH,
      height: spec ? spec.reservedHeight : MANAGER_NODE_HEIGHT,
    });
  }

  for (const edge of managerEdges) {
    g.setEdge(edge.source, edge.target);
  }

  dagre.layout(g);

  const nodes: LayoutNodeItem[] = [];
  const edges: LayoutEdgeItem[] = [];
  let visibleVacantCount = 0;

  for (const [id, info] of visibleManagers.entries()) {
    const pos = g.node(id);
    if (!pos) continue;
    const spec = repGridByManager.get(id);
    const reservedHeight = spec ? spec.reservedHeight : MANAGER_NODE_HEIGHT;
    const topLeftX = pos.x - MANAGER_NODE_WIDTH / 2;
    // Anchor manager card at the top of its reserved Dagre box
    const topLeftY = pos.y - reservedHeight / 2;

    if (nodeMetricsById[id]?.isVacant) {
      visibleVacantCount++;
    }

    nodes.push({
      id,
      position: { x: topLeftX, y: topLeftY },
      width: MANAGER_NODE_WIDTH,
      height: MANAGER_NODE_HEIGHT,
      visibleChildCount: info.visibleChildIds.length,
      isExpanded: info.isExpanded,
      isRep: false,
    });

    // Step 2: Place Reps in a horizontally centered multi-column grid beneath their DM
    if (spec && spec.repIds.length > 0) {
      const dmCenterX = topLeftX + MANAGER_NODE_WIDTH / 2;
      const gridStartX = dmCenterX - spec.contentWidth / 2;
      const busY = topLeftY + MANAGER_NODE_HEIGHT + REP_TOP_GAP / 2;

      for (let i = 0; i < spec.repIds.length; i++) {
        const repId = spec.repIds[i];
        if (!repId) continue;

        if (nodeMetricsById[repId]?.isVacant) {
          visibleVacantCount++;
        }

        const col = i % spec.cols;
        const row = Math.floor(i / spec.cols);
        const repX = gridStartX + col * (REP_NODE_WIDTH + REP_COL_GAP);
        const repY =
          topLeftY +
          MANAGER_NODE_HEIGHT +
          REP_TOP_GAP +
          row * (REP_NODE_HEIGHT + REP_ROW_GAP);

        nodes.push({
          id: repId,
          position: { x: repX, y: repY },
          width: REP_NODE_WIDTH,
          height: REP_NODE_HEIGHT,
          visibleChildCount: 0,
          isExpanded: false,
          isRep: true,
        });

        edges.push({
          id: `${id}->${repId}`,
          source: id,
          target: repId,
          sourceHandle: 'bottom',
          targetHandle: 'left',
          isRepEdge: true,
          busY,
          railX: repX - REP_RAIL_OFFSET,
        });
      }
    }
  }

  for (const edge of managerEdges) {
    edges.push({
      id: `${edge.source}->${edge.target}`,
      source: edge.source,
      target: edge.target,
      sourceHandle: 'bottom',
      targetHandle: 'top',
      isRepEdge: false,
    });
  }

  return {
    nodes,
    edges,
    totalVisibleCount: nodes.length,
    visibleVacantCount,
    isRootGrid: false,
  };
}

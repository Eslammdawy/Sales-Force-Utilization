import {
  ACHIEVEMENT_THRESHOLDS,
  LEVEL_ORDER,
  UTILIZATION_THRESHOLDS,
} from '../config/sfuConfig.ts';
import type {
  BrandAchievement,
  ComputedNodeMetrics,
  GaugeStatus,
  HireConflict,
  HireRecord,
  LevelUtilizationMetric,
  OrgLevel,
  ParsedDataset,
} from '../types/domain.ts';
import { normalizeKey } from './buildOrgAndJoin.ts';

export function getUtilizationStatus(pct: number): GaugeStatus {
  if (pct < UTILIZATION_THRESHOLDS.redBelow) return 'red';
  if (pct < UTILIZATION_THRESHOLDS.amberBelow) return 'amber';
  return 'green';
}

export function getAchievementStatus(pct: number): 'red' | 'green' {
  return pct < ACHIEVEMENT_THRESHOLDS.redBelow ? 'red' : 'green';
}

export interface DashboardMetricsResult {
  nodeMetricsById: Record<string, ComputedNodeMetrics>;
  levelUtilization: LevelUtilizationMetric[];
  includedNodeIds: Set<string>;
}

interface BrandAccum {
  targetValue: number;
  salesValue: number;
  lastYearValue: number;
}

function finalizeBrands(map: Map<string, BrandAccum>): BrandAchievement[] {
  const result: BrandAchievement[] = [];
  for (const [brandName, acc] of map.entries()) {
    result.push({
      brandName,
      targetValue: acc.targetValue,
      salesValue: acc.salesValue,
      lastYearValue: acc.lastYearValue,
      achievementPct:
        acc.targetValue > 0 ? (acc.salesValue / acc.targetValue) * 100 : null,
    });
  }
  return result.sort((a, b) => b.salesValue - a.salesValue);
}

export function computeDashboardMetrics(
  dataset: ParsedDataset,
  selectedLines: string[],
  hiresByUsername: Record<string, HireRecord>,
  options?: { mode?: 'overlay' | 'sheet' },
): DashboardMetricsResult {
  const sheetMode = options?.mode === 'sheet';
  const hasLineFilter = selectedLines.length > 0;
  const lineFilterSet = new Set(selectedLines);

  // Normalize hire map keys for safe lookup, excluding archived hires
  const activeHires = new Map<string, HireRecord>();
  for (const [key, hire] of Object.entries(hiresByUsername)) {
    if (!hire.archived) {
      activeHires.set(normalizeKey(key || hire.positionUsername), hire);
    }
  }

  const includedNodeIds = new Set<string>();
  const filteredLinesById = new Map<string, string[]>();

  for (const node of Object.values(dataset.positionsById)) {
    if (!hasLineFilter) {
      includedNodeIds.add(node.id);
      filteredLinesById.set(node.id, node.lines);
    } else {
      const matchingLines = node.lines.filter((l) => lineFilterSet.has(l));
      if (matchingLines.length > 0) {
        includedNodeIds.add(node.id);
        filteredLinesById.set(node.id, matchingLines);
      }
    }
  }

  const nodeMetricsById: Record<string, ComputedNodeMetrics> = {};
  const levelCounts: Record<OrgLevel, { total: number; active: number; vacant: number }> = {
    BUM: { total: 0, active: 0, vacant: 0 },
    LM: { total: 0, active: 0, vacant: 0 },
    AM: { total: 0, active: 0, vacant: 0 },
    DM: { total: 0, active: 0, vacant: 0 },
    Rep: { total: 0, active: 0, vacant: 0 },
  };

  // Recursive bottom-up rollup with memoization
  const brandMapsById = new Map<string, Map<string, BrandAccum>>();

  const computeNode = (nodeId: string): ComputedNodeMetrics | null => {
    const existing = nodeMetricsById[nodeId];
    if (existing) return existing;

    const node = dataset.positionsById[nodeId];
    if (!node || !includedNodeIds.has(nodeId)) return null;

    const hire = activeHires.get(node.id);
    const isNewHire = Boolean(hire);
    const isVacant = sheetMode ? node.isFileVacant : isNewHire ? false : node.isFileVacant;
    const displayName = sheetMode ? node.displayName : hire ? hire.employeeName : node.displayName;
    const lines = filteredLinesById.get(node.id) ?? node.lines;

    const lvlBucket = levelCounts[node.level];
    lvlBucket.total++;
    if (isVacant) {
      lvlBucket.vacant++;
    } else {
      lvlBucket.active++;
    }

    let targetValue = 0;
    let salesValue = 0;
    let lastYearValue = 0;
    let totalRepsBelow = 0;
    let vacantRepsBelow = 0;
    let totalPositionsBelow = 0;
    let vacantPositionsBelow = 0;
    const brandMap = new Map<string, BrandAccum>();

    if (node.level === 'Rep') {
      const salesRows = dataset.salesByRepId[node.id] ?? [];
      for (const row of salesRows) {
        targetValue += row.targetValue;
        salesValue += row.salesValue;
        lastYearValue += row.lastYearValue;

        const brandKey = row.brandName || '(Unspecified)';
        let acc = brandMap.get(brandKey);
        if (!acc) {
          acc = { targetValue: 0, salesValue: 0, lastYearValue: 0 };
          brandMap.set(brandKey, acc);
        }
        acc.targetValue += row.targetValue;
        acc.salesValue += row.salesValue;
        acc.lastYearValue += row.lastYearValue;
      }
    } else {
      for (const childId of node.childIds) {
        if (!includedNodeIds.has(childId)) continue;
        const childMetrics = computeNode(childId);
        if (!childMetrics) continue;

        targetValue += childMetrics.targetValue;
        salesValue += childMetrics.salesValue;
        lastYearValue += childMetrics.lastYearValue;

        totalPositionsBelow += 1 + childMetrics.totalPositionsBelow;
        vacantPositionsBelow +=
          (childMetrics.isVacant ? 1 : 0) + childMetrics.vacantPositionsBelow;

        if (childMetrics.level === 'Rep') {
          totalRepsBelow += 1;
          if (childMetrics.isVacant) vacantRepsBelow += 1;
        } else {
          totalRepsBelow += childMetrics.totalRepsBelow;
          vacantRepsBelow += childMetrics.vacantRepsBelow;
        }

        const childBrands = brandMapsById.get(childId);
        if (childBrands) {
          for (const [brandKey, childAcc] of childBrands.entries()) {
            let acc = brandMap.get(brandKey);
            if (!acc) {
              acc = { targetValue: 0, salesValue: 0, lastYearValue: 0 };
              brandMap.set(brandKey, acc);
            }
            acc.targetValue += childAcc.targetValue;
            acc.salesValue += childAcc.salesValue;
            acc.lastYearValue += childAcc.lastYearValue;
          }
        }
      }
    }

    brandMapsById.set(node.id, brandMap);

    const achievementPct = targetValue > 0 ? (salesValue / targetValue) * 100 : null;
    const metrics: ComputedNodeMetrics = {
      id: node.id,
      level: node.level,
      displayName,
      originalName: node.displayName,
      isVacant,
      isNewHire,
      hire,
      lines,
      targetValue,
      salesValue,
      lastYearValue,
      achievementPct,
      achievementStatus:
        achievementPct !== null ? getAchievementStatus(achievementPct) : null,
      totalRepsBelow,
      vacantRepsBelow,
      totalPositionsBelow,
      vacantPositionsBelow,
      brandAchievements: finalizeBrands(brandMap),
    };

    nodeMetricsById[node.id] = metrics;
    return metrics;
  };

  for (const rootId of dataset.rootIds) {
    if (includedNodeIds.has(rootId)) {
      computeNode(rootId);
    }
  }

  // Ensure any orphaned included node (if ever present) is computed
  for (const id of includedNodeIds) {
    if (!nodeMetricsById[id]) {
      computeNode(id);
    }
  }

  const levelUtilization: LevelUtilizationMetric[] = LEVEL_ORDER.map((level) => {
    const c = levelCounts[level];
    const utilizationPct = c.total > 0 ? (c.active / c.total) * 100 : null;
    const vacancyPct = c.total > 0 ? (c.vacant / c.total) * 100 : null;
    return {
      level,
      total: c.total,
      active: c.active,
      vacant: c.vacant,
      utilizationPct,
      vacancyPct,
      status: utilizationPct !== null ? getUtilizationStatus(utilizationPct) : null,
    };
  });

  return {
    nodeMetricsById,
    levelUtilization,
    includedNodeIds,
  };
}

export function detectHireConflicts(
  dataset: ParsedDataset,
  hires: HireRecord[],
  activeStructureMonth?: string | null,
): HireConflict[] {
  const conflicts: HireConflict[] = [];

  for (const hire of hires) {
    if (hire.archived) continue;
    const key = normalizeKey(hire.positionUsername);
    const position = dataset.positionsById[key];

    if (!position) {
      conflicts.push({
        positionUsername: key,
        kind: 'missing_from_file',
        hire,
      });
    } else if (!position.isFileVacant) {
      if (
        activeStructureMonth &&
        hire.overrideAcceptedForMonth === activeStructureMonth
      ) {
        continue;
      }
      conflicts.push({
        positionUsername: key,
        kind: 'filled_in_file',
        hire,
        fileEmployeeName: position.displayName,
        fileLevel: position.level,
      });
    }
  }

  return conflicts;
}

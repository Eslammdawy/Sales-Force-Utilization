import type { ParsedDataset } from '../types/domain.ts';
import type { DashboardMetricsResult } from './calculateMetrics.ts';
import { normalizeKey } from './buildOrgAndJoin.ts';

export interface AllocatedBrickRow {
  key: string;
  brickId: string;
  brick: string;
  line: string;
  share: number;
  repId: string;
  repUsername: string;
  repName: string;
  isVacant: boolean;
  isNewHire: boolean;
}

export interface NodeBricksResult {
  rows: AllocatedBrickRow[];
  uniqueBrickCount: number;
  vacantRepRowCount: number;
}

export function collectNodeBricks(
  dataset: ParsedDataset,
  nodeId: string,
  metrics: DashboardMetricsResult,
  selectedLines: string[],
): NodeBricksResult {
  const startNode = dataset.positionsById[nodeId];
  if (!startNode) {
    return { rows: [], uniqueBrickCount: 0, vacantRepRowCount: 0 };
  }

  const lineSet = selectedLines.length > 0 ? new Set(selectedLines) : null;
  const rows: AllocatedBrickRow[] = [];
  const uniqueBricks = new Set<string>();
  const visited = new Set<string>();
  let vacantRepRowCount = 0;

  const pushRepBricks = (repId: string) => {
    const rep = dataset.positionsById[repId];
    if (!rep) return;
    const repMetric = metrics.nodeMetricsById[repId];
    const repName = repMetric?.displayName ?? rep.displayName;
    const isVacant = repMetric?.isVacant ?? rep.isFileVacant;
    const isNewHire = repMetric?.isNewHire ?? false;

    for (let i = 0; i < rep.bricks.length; i++) {
      const b = rep.bricks[i]!;
      if (lineSet && !lineSet.has(b.line)) continue;

      uniqueBricks.add(`${normalizeKey(b.line)}||${normalizeKey(b.brickId)}`);
      if (isVacant) vacantRepRowCount++;

      rows.push({
        key: `${rep.id}||${b.line}||${b.brickId}||${i}`,
        brickId: b.brickId,
        brick: b.brick,
        line: b.line,
        share: b.share,
        repId: rep.id,
        repUsername: rep.username,
        repName,
        isVacant,
        isNewHire,
      });
    }
  };

  if (startNode.level === 'Rep') {
    pushRepBricks(startNode.id);
  } else {
    const stack: string[] = [startNode.id];
    while (stack.length > 0) {
      const currentId = stack.pop()!;
      if (visited.has(currentId)) continue;
      visited.add(currentId);

      const current = dataset.positionsById[currentId];
      if (!current || !metrics.includedNodeIds.has(currentId)) continue;

      if (current.level === 'Rep') {
        pushRepBricks(currentId);
      } else {
        for (const childId of current.childIds) {
          if (metrics.includedNodeIds.has(childId) && !visited.has(childId)) {
            stack.push(childId);
          }
        }
      }
    }
  }

  rows.sort((a, b) => {
    const lineCmp = a.line.localeCompare(b.line);
    if (lineCmp !== 0) return lineCmp;
    const brickCmp = a.brick.localeCompare(b.brick);
    if (brickCmp !== 0) return brickCmp;
    return a.repName.localeCompare(b.repName);
  });

  return {
    rows,
    uniqueBrickCount: uniqueBricks.size,
    vacantRepRowCount,
  };
}

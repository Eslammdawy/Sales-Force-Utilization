import { memo } from 'react';
import { BaseEdge, type Edge, type EdgeProps } from '@xyflow/react';

export interface RepGutterEdgeData extends Record<string, unknown> {
  busY?: number;
  railX?: number;
}

export type RepGutterFlowEdge = Edge<RepGutterEdgeData, 'repGutter'>;

function buildRoundedOrthogonalPath(
  points: ReadonlyArray<{ x: number; y: number }>,
  radius = 4,
): string {
  if (points.length === 0) return '';
  if (points.length === 1) return `M ${points[0]!.x} ${points[0]!.y}`;

  // Deduplicate consecutive identical points
  const pts: Array<{ x: number; y: number }> = [points[0]!];
  for (let i = 1; i < points.length; i++) {
    const prev = pts[pts.length - 1]!;
    const curr = points[i]!;
    if (Math.abs(curr.x - prev.x) > 0.01 || Math.abs(curr.y - prev.y) > 0.01) {
      pts.push(curr);
    }
  }

  if (pts.length === 1) return `M ${pts[0]!.x} ${pts[0]!.y}`;

  let d = `M ${pts[0]!.x} ${pts[0]!.y}`;
  for (let i = 1; i < pts.length - 1; i++) {
    const prev = pts[i - 1]!;
    const curr = pts[i]!;
    const next = pts[i + 1]!;

    const dx1 = curr.x - prev.x;
    const dy1 = curr.y - prev.y;
    const len1 = Math.hypot(dx1, dy1);

    const dx2 = next.x - curr.x;
    const dy2 = next.y - curr.y;
    const len2 = Math.hypot(dx2, dy2);

    const r = Math.min(radius, len1 / 2, len2 / 2);
    if (r < 0.5) {
      d += ` L ${curr.x} ${curr.y}`;
      continue;
    }

    const p1x = curr.x - (dx1 / len1) * r;
    const p1y = curr.y - (dy1 / len1) * r;
    const p2x = curr.x + (dx2 / len2) * r;
    const p2y = curr.y + (dy2 / len2) * r;

    d += ` L ${p1x} ${p1y} Q ${curr.x} ${curr.y} ${p2x} ${p2y}`;
  }

  const last = pts[pts.length - 1]!;
  d += ` L ${last.x} ${last.y}`;
  return d;
}

export const RepGutterEdge = memo(function RepGutterEdge({
  id,
  sourceX,
  sourceY,
  targetX,
  targetY,
  data,
  style,
}: EdgeProps<RepGutterFlowEdge>) {
  const busY = data?.busY ?? sourceY + 16;
  const railX = data?.railX ?? targetX - 14;

  const path = buildRoundedOrthogonalPath([
    { x: sourceX, y: sourceY },
    { x: sourceX, y: busY },
    { x: railX, y: busY },
    { x: railX, y: targetY },
    { x: targetX, y: targetY },
  ]);

  return <BaseEdge id={id} path={path} style={style} />;
});

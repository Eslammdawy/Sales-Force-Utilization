import { memo, useContext } from 'react';
import {
  Handle,
  Position,
  useViewportStore,
  type Node,
  type NodeProps,
} from '@xyflow/react';
import { ChevronDown, ChevronRight, UserCheck, UserX } from 'lucide-react';
import type { OrgLevel } from '../types/domain.ts';
import { cn, formatCompactNumber, formatExactEgp } from '../utils/formatters.ts';
import { AchievementMiniGauge } from './AchievementMiniGauge.tsx';
import { ForceDetailedCardsContext } from './CanvasSnapshotContext.tsx';

export const SIMPLIFIED_CARD_ZOOM_THRESHOLD = 0.7;

export interface OrgNodeCardData extends Record<string, unknown> {
  id: string;
  level: OrgLevel;
  displayName: string;
  lines: string[];
  isVacant: boolean;
  isNewHire: boolean;
  isFromSales?: boolean;
  targetValue: number;
  salesValue: number;
  achievementPct: number | null;
  achievementStatus: 'red' | 'green' | null;
  totalRepsBelow: number;
  vacantRepsBelow: number;
  visibleChildCount: number;
  isExpanded: boolean;
  isFocusedLevel: boolean;
  isHighlighted: boolean;
  isSelected: boolean;
  width: number;
  height: number;
  onToggleExpand: (
    nodeId: string,
    options?: { keepSiblings?: boolean },
  ) => void;
}

export type OrgFlowNode = Node<OrgNodeCardData, 'orgNode'>;

const LEVEL_BADGE_STYLES: Record<OrgLevel, string> = {
  BUM: 'bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900',
  LM: 'bg-indigo-100 text-indigo-800 dark:bg-indigo-950/80 dark:text-indigo-200',
  AM: 'bg-sky-100 text-sky-800 dark:bg-sky-950/80 dark:text-sky-200',
  DM: 'bg-teal-100 text-teal-800 dark:bg-teal-950/80 dark:text-teal-200',
  Rep: 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300',
};

export const OrgNodeCard = memo(function OrgNodeCard({
  data,
}: NodeProps<OrgFlowNode>) {
  const isZoomedOut = useViewportStore(
    (s) => s.transform[2] < SIMPLIFIED_CARD_ZOOM_THRESHOLD,
  );
  const forceDetailed = useContext(ForceDetailedCardsContext);
  const isSimplified = isZoomedOut && !forceDetailed;

  const isRep = data.level === 'Rep';
  const hasChildren = data.visibleChildCount > 0;
  const shownLines = data.lines.slice(0, 2);
  const extraLineCount = Math.max(0, data.lines.length - 2);
  const expandTooltip = data.isExpanded
    ? 'Collapse team'
    : 'Expand team (Shift+Click to keep sibling branches open)';

  const handleToggleClick = (e: React.MouseEvent<HTMLButtonElement>) => {
    e.stopPropagation();
    data.onToggleExpand(data.id, { keepSiblings: e.shiftKey });
  };

  const achievementTextColor =
    data.achievementStatus === 'green'
      ? 'text-emerald-700 dark:text-emerald-400'
      : data.achievementStatus === 'red'
        ? 'text-red-700 dark:text-red-400'
        : 'text-slate-500 dark:text-slate-400';

  const achievementText =
    data.achievementPct === null ? '—' : `${data.achievementPct.toFixed(1)}%`;

  return (
    <div
      style={{ width: data.width, height: data.height }}
      data-simplified={isSimplified ? 'true' : undefined}
      className={cn(
        'relative flex flex-col justify-between rounded-xl px-3.5 py-2.5 text-left transition-shadow cursor-pointer select-none',
        data.isVacant
          ? 'border-2 border-dashed border-amber-500 bg-amber-50/85 hover:bg-amber-50 dark:bg-amber-950/35 dark:hover:bg-amber-950/50 dark:border-amber-500/80'
          : 'border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:border-slate-300 dark:hover:border-slate-600 shadow-xs hover:shadow-md',
        data.isFocusedLevel &&
          !data.isHighlighted &&
          'ring-2 ring-indigo-500/80 ring-offset-1 dark:ring-offset-slate-950',
        data.isSelected && 'border-indigo-500 ring-2 ring-indigo-500/30',
        data.isHighlighted &&
          'ring-4 ring-fuchsia-500/75 ring-offset-2 dark:ring-offset-slate-950 border-fuchsia-500 shadow-lg',
      )}
    >
      {/* Connection Handles (identical across normal and simplified modes) */}
      {isRep ? (
        <Handle
          id="left"
          type="target"
          position={Position.Left}
          className="!h-2 !w-2 !bg-slate-400 !border-white dark:!border-slate-900"
        />
      ) : (
        <>
          {data.level !== 'BUM' && (
            <Handle
              id="top"
              type="target"
              position={Position.Top}
              className="!h-2 !w-2 !bg-slate-400 !border-white dark:!border-slate-900"
            />
          )}
          <Handle
            id="bottom"
            type="source"
            position={Position.Bottom}
            className="!h-2 !w-2 !bg-slate-400 !border-white dark:!border-slate-900"
          />
        </>
      )}

      {isSimplified ? (
        <>
          {/* Simplified top row: large level badge + large expand button */}
          <div className="flex items-center justify-between gap-2">
            <span
              className={cn(
                'shrink-0 rounded-md px-2 py-0.5 text-sm font-extrabold tracking-wide',
                LEVEL_BADGE_STYLES[data.level],
              )}
            >
              {data.level}
            </span>

            {hasChildren && (
              <button
                type="button"
                onPointerDown={(e) => e.stopPropagation()}
                onMouseDown={(e) => e.stopPropagation()}
                onClick={handleToggleClick}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.stopPropagation();
                  }
                }}
                title={expandTooltip}
                aria-label={data.isExpanded ? 'Collapse team' : 'Expand team'}
                aria-expanded={data.isExpanded}
                className={cn(
                  'nodrag nopan inline-flex items-center gap-1 shrink-0 rounded-lg border px-2 py-1 text-sm font-bold transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500',
                  data.isExpanded
                    ? 'border-indigo-300 dark:border-indigo-700 bg-indigo-50 dark:bg-indigo-950/70 text-indigo-700 dark:text-indigo-200 hover:bg-indigo-100 dark:hover:bg-indigo-900/70'
                    : 'border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700',
                )}
              >
                <span className="tabular-nums">{data.visibleChildCount}</span>
                {data.isExpanded ? (
                  <ChevronDown className="h-4 w-4" />
                ) : (
                  <ChevronRight className="h-4 w-4" />
                )}
              </button>
            )}
          </div>

          {/* Simplified middle: large name */}
          <p
            className={cn(
              'font-extrabold text-slate-900 dark:text-slate-100 leading-tight line-clamp-2',
              isRep ? 'text-base' : 'text-lg',
            )}
            title={data.displayName}
          >
            {data.displayName}
          </p>

          {/* Simplified bottom: large achievement % + vacant count (or rep Vacant/New hire) */}
          <div className="flex items-end justify-between gap-2 pt-1 border-t border-slate-100/90 dark:border-slate-800">
            <span
              className={cn(
                'text-xl font-extrabold leading-none tabular-nums',
                achievementTextColor,
              )}
            >
              {achievementText}
            </span>

            {isRep ? (
              data.isVacant ? (
                <span className="inline-flex items-center gap-1 rounded-full border-2 border-dashed border-amber-500 bg-amber-100 dark:bg-amber-950/80 px-2.5 py-0.5 text-sm font-extrabold text-amber-900 dark:text-amber-300">
                  Vacant
                </span>
              ) : data.isNewHire ? (
                <span className="inline-flex items-center gap-1 rounded-full bg-indigo-100 dark:bg-indigo-950/80 px-2.5 py-0.5 text-sm font-extrabold text-indigo-800 dark:text-indigo-200">
                  New hire
                </span>
              ) : null
            ) : (
              <span
                className={cn(
                  'text-base font-bold leading-none tabular-nums',
                  data.vacantRepsBelow > 0
                    ? 'text-amber-800 dark:text-amber-400'
                    : 'text-slate-400 dark:text-slate-500',
                )}
              >
                {data.vacantRepsBelow} vacant
              </span>
            )}
          </div>
        </>
      ) : (
        <>
          {/* Normal top row: level, status badge, expand chevron */}
          <div className="flex items-center justify-between gap-1.5 min-w-0">
            <div className="flex items-center gap-1 min-w-0 overflow-hidden">
              <span
                className={cn(
                  'shrink-0 rounded px-1.5 py-0.5 text-[11px] font-bold tracking-wide leading-tight',
                  LEVEL_BADGE_STYLES[data.level],
                )}
              >
                {data.level}
              </span>

              {data.isVacant ? (
                <span className="inline-flex items-center gap-0.5 shrink-0 rounded-full border border-dashed border-amber-500 bg-amber-100 dark:bg-amber-950/70 px-1.5 py-0.5 text-[11px] font-semibold leading-tight text-amber-900 dark:text-amber-300">
                  <UserX className="h-3 w-3 shrink-0" />
                  Vacant
                </span>
              ) : data.isNewHire ? (
                <span className="inline-flex items-center gap-0.5 shrink-0 rounded-full bg-indigo-100 dark:bg-indigo-950/80 px-1.5 py-0.5 text-[11px] font-semibold leading-tight text-indigo-800 dark:text-indigo-200">
                  <UserCheck className="h-3 w-3 shrink-0" />
                  New hire
                </span>
              ) : (
                <span className="inline-flex items-center shrink-0 rounded-full bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-800 px-1.5 py-0.5 text-[11px] font-medium leading-tight text-emerald-700 dark:text-emerald-300">
                  Active
                </span>
              )}

              {data.isFromSales && (
                <span
                  title="From Sales"
                  className="inline-flex items-center truncate rounded-full border border-sky-200 dark:border-sky-800 bg-sky-50 dark:bg-sky-950/60 px-1.5 py-0.5 text-[11px] font-semibold leading-tight text-sky-700 dark:text-sky-300"
                >
                  Sales
                </span>
              )}
            </div>

            {hasChildren && (
              <button
                type="button"
                onPointerDown={(e) => e.stopPropagation()}
                onMouseDown={(e) => e.stopPropagation()}
                onClick={handleToggleClick}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.stopPropagation();
                  }
                }}
                title={expandTooltip}
                aria-label={data.isExpanded ? 'Collapse team' : 'Expand team'}
                aria-expanded={data.isExpanded}
                className={cn(
                  'nodrag nopan inline-flex items-center gap-0.5 shrink-0 rounded-md border px-1.5 py-0.5 text-[11px] font-semibold leading-tight transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500',
                  data.isExpanded
                    ? 'border-indigo-300 dark:border-indigo-700 bg-indigo-50 dark:bg-indigo-950/70 text-indigo-700 dark:text-indigo-200 hover:bg-indigo-100 dark:hover:bg-indigo-900/70'
                    : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-700',
                )}
              >
                <span className="tabular-nums">{data.visibleChildCount}</span>
                {data.isExpanded ? (
                  <ChevronDown className="h-3.5 w-3.5" />
                ) : (
                  <ChevronRight className="h-3.5 w-3.5" />
                )}
              </button>
            )}
          </div>

          {/* Name + lines */}
          <div className="min-w-0">
            <p
              className="text-[13px] font-bold text-slate-900 dark:text-slate-100 truncate leading-snug"
              title={data.displayName}
            >
              {data.displayName}
            </p>
            <div
              className="flex items-center gap-1 mt-0.5 overflow-hidden"
              title={data.lines.join(', ')}
            >
              {shownLines.map((line) => (
                <span
                  key={line}
                  className="truncate max-w-[116px] rounded bg-slate-100/90 dark:bg-slate-800 px-1.5 py-0.5 text-[11px] font-medium leading-tight text-slate-600 dark:text-slate-300"
                >
                  {line}
                </span>
              ))}
              {extraLineCount > 0 && (
                <span className="shrink-0 rounded bg-slate-100 dark:bg-slate-800 px-1.5 py-0.5 text-[11px] font-semibold leading-tight text-slate-500 dark:text-slate-400">
                  +{extraLineCount}
                </span>
              )}
            </div>
          </div>

          {/* Target/Sales + SVG mini gauge */}
          <div className="flex items-end justify-between gap-2 pt-1 border-t border-slate-100/90 dark:border-slate-800">
            <div className="min-w-0 space-y-0.5 text-[11px] tabular-nums leading-tight">
              <div
                className="flex items-center gap-1.5 text-slate-500 dark:text-slate-400"
                title={`Target: ${formatExactEgp(data.targetValue)}`}
              >
                <span className="w-9 shrink-0">Tgt</span>
                <span className="font-semibold text-slate-800 dark:text-slate-200 truncate">
                  {formatCompactNumber(data.targetValue)}
                </span>
              </div>
              <div
                className="flex items-center gap-1.5 text-slate-500 dark:text-slate-400"
                title={`Sales: ${formatExactEgp(data.salesValue)}`}
              >
                <span className="w-9 shrink-0">Sales</span>
                <span className="font-semibold text-slate-800 dark:text-slate-200 truncate">
                  {formatCompactNumber(data.salesValue)}
                </span>
              </div>
            </div>

            <AchievementMiniGauge
              achievementPct={data.achievementPct}
              status={data.achievementStatus}
            />
          </div>

          {/* Manager team rollup footer */}
          {!isRep && (
            <div className="flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400 pt-1 border-t border-slate-100/90 dark:border-slate-800 tabular-nums">
              <span>
                <strong className="text-slate-700 dark:text-slate-200">
                  {data.totalRepsBelow}
                </strong>{' '}
                reps
              </span>
              <span
                className={cn(
                  data.vacantRepsBelow > 0
                    ? 'font-semibold text-amber-800 dark:text-amber-400'
                    : 'text-slate-400 dark:text-slate-500',
                )}
              >
                {data.vacantRepsBelow} vacant
              </span>
            </div>
          )}
        </>
      )}
    </div>
  );
});

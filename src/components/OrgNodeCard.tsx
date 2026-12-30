import { memo } from 'react';
import { Handle, Position, type Node, type NodeProps } from '@xyflow/react';
import { ChevronDown, ChevronRight, UserCheck, UserX } from 'lucide-react';
import type { OrgLevel } from '../types/domain.ts';
import { cn, formatCompactNumber, formatExactEgp } from '../utils/formatters.ts';
import { AchievementMiniGauge } from './AchievementMiniGauge.tsx';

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
  onToggleExpand: (nodeId: string) => void;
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
  const isRep = data.level === 'Rep';
  const hasChildren = data.visibleChildCount > 0;
  const shownLines = data.lines.slice(0, 2);
  const extraLineCount = Math.max(0, data.lines.length - 2);

  return (
    <div
      style={{ width: data.width, height: data.height }}
      className={cn(
        'relative flex flex-col justify-between rounded-xl px-3 py-2.5 text-left transition-shadow cursor-pointer select-none',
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
      {/* Connection Handles */}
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
          <Handle
            id="bottom-spine"
            type="source"
            position={Position.Bottom}
            style={{ left: 10 }}
            className="!h-1.5 !w-1.5 !bg-slate-400 !border-white dark:!border-slate-900"
          />
        </>
      )}

      {/* Top row: level, status badge, expand chevron */}
      <div className="flex items-center justify-between gap-1.5">
        <div className="flex items-center gap-1 min-w-0">
          <span
            className={cn(
              'shrink-0 rounded px-1.5 py-0.5 text-[10px] font-bold tracking-wide',
              LEVEL_BADGE_STYLES[data.level],
            )}
          >
            {data.level}
          </span>

          {data.isVacant ? (
            <span className="inline-flex items-center gap-0.5 shrink-0 rounded-full border border-dashed border-amber-500 bg-amber-100 dark:bg-amber-950/70 px-1.5 py-0.5 text-[10px] font-semibold text-amber-900 dark:text-amber-300">
              <UserX className="h-2.5 w-2.5" />
              Vacant
            </span>
          ) : data.isNewHire ? (
            <span className="inline-flex items-center gap-0.5 shrink-0 rounded-full bg-indigo-100 dark:bg-indigo-950/80 px-1.5 py-0.5 text-[10px] font-semibold text-indigo-800 dark:text-indigo-200">
              <UserCheck className="h-2.5 w-2.5" />
              New hire
            </span>
          ) : (
            <span className="inline-flex items-center shrink-0 rounded-full bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-800 px-1.5 py-0.5 text-[10px] font-medium text-emerald-700 dark:text-emerald-300">
              Active
            </span>
          )}

          {data.isFromSales && (
            <span className="inline-flex items-center shrink-0 rounded-full border border-sky-200 dark:border-sky-800 bg-sky-50 dark:bg-sky-950/60 px-1.5 py-0.5 text-[9.5px] font-semibold text-sky-700 dark:text-sky-300">
              From Sales
            </span>
          )}
        </div>

        {hasChildren && (
          <button
            type="button"
            onPointerDown={(e) => e.stopPropagation()}
            onMouseDown={(e) => e.stopPropagation()}
            onClick={(e) => {
              e.stopPropagation();
              data.onToggleExpand(data.id);
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.stopPropagation();
              }
            }}
            aria-label={data.isExpanded ? 'Collapse team' : 'Expand team'}
            aria-expanded={data.isExpanded}
            className={cn(
              'nodrag nopan inline-flex items-center gap-0.5 shrink-0 rounded-md border px-1.5 py-0.5 text-[10px] font-semibold transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500',
              data.isExpanded
                ? 'border-indigo-300 dark:border-indigo-700 bg-indigo-50 dark:bg-indigo-950/70 text-indigo-700 dark:text-indigo-200 hover:bg-indigo-100 dark:hover:bg-indigo-900/70'
                : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-700',
            )}
          >
            <span className="tabular-nums">{data.visibleChildCount}</span>
            {data.isExpanded ? (
              <ChevronDown className="h-3 w-3" />
            ) : (
              <ChevronRight className="h-3 w-3" />
            )}
          </button>
        )}
      </div>

      {/* Name + lines */}
      <div className="min-w-0">
        <p
          className="text-xs font-bold text-slate-900 dark:text-slate-100 truncate leading-snug"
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
              className="truncate max-w-[105px] rounded bg-slate-100/90 dark:bg-slate-800 px-1.5 py-0.5 text-[9.5px] font-medium text-slate-600 dark:text-slate-300"
            >
              {line}
            </span>
          ))}
          {extraLineCount > 0 && (
            <span className="shrink-0 rounded bg-slate-100 dark:bg-slate-800 px-1 py-0.5 text-[9.5px] font-semibold text-slate-500 dark:text-slate-400">
              +{extraLineCount}
            </span>
          )}
        </div>
      </div>

      {/* Target/Sales + SVG mini gauge */}
      <div className="flex items-end justify-between gap-2 pt-1 border-t border-slate-100/90 dark:border-slate-800">
        <div className="min-w-0 space-y-0.5 text-[10.5px] tabular-nums leading-tight">
          <div
            className="flex items-center gap-1.5 text-slate-500 dark:text-slate-400"
            title={`Target: ${formatExactEgp(data.targetValue)}`}
          >
            <span className="w-8 shrink-0">Tgt</span>
            <span className="font-semibold text-slate-800 dark:text-slate-200">
              {formatCompactNumber(data.targetValue)}
            </span>
          </div>
          <div
            className="flex items-center gap-1.5 text-slate-500 dark:text-slate-400"
            title={`Sales: ${formatExactEgp(data.salesValue)}`}
          >
            <span className="w-8 shrink-0">Sales</span>
            <span className="font-semibold text-slate-800 dark:text-slate-200">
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
        <div className="flex items-center justify-between text-[10px] text-slate-500 dark:text-slate-400 pt-1 border-t border-slate-100/90 dark:border-slate-800 tabular-nums">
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
    </div>
  );
});

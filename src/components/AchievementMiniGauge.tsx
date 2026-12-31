import { memo } from 'react';
import { ACHIEVEMENT_THRESHOLDS } from '../config/sfuConfig.ts';

interface AchievementMiniGaugeProps {
  achievementPct: number | null;
  status: 'red' | 'green' | null;
}

const CX = 32;
const CY = 32;
const R = 24;
const SEMI_CIRCUMFERENCE = Math.PI * R;
const ARC_PATH = `M ${CX - R} ${CY} A ${R} ${R} 0 0 1 ${CX + R} ${CY}`;

export const AchievementMiniGauge = memo(function AchievementMiniGauge({
  achievementPct,
  status,
}: AchievementMiniGaugeProps) {
  const max = ACHIEVEMENT_THRESHOLDS.gaugeMax;
  const ratio =
    achievementPct === null
      ? 0
      : Math.max(0, Math.min(1, achievementPct / max));
  const dashLength = ratio * SEMI_CIRCUMFERENCE;

  const strokeColor =
    status === 'green'
      ? '#16a34a'
      : status === 'red'
        ? '#dc2626'
        : '#94a3b8';

  const textColor =
    status === 'green'
      ? 'text-emerald-700 dark:text-emerald-400'
      : status === 'red'
        ? 'text-red-700 dark:text-red-400'
        : 'text-slate-500 dark:text-slate-400';

  const displayLabel =
    achievementPct === null ? 'No target' : `${achievementPct.toFixed(1)}%`;

  return (
    <div className="flex flex-col items-center shrink-0 w-[72px]">
      <svg
        width="68"
        height="38"
        viewBox="0 0 64 36"
        aria-label={
          achievementPct === null
            ? 'No target'
            : `Achievement ${achievementPct.toFixed(1)} percent`
        }
        className="overflow-visible"
      >
        <path
          d={ARC_PATH}
          fill="none"
          strokeWidth="6"
          strokeLinecap="round"
          className="stroke-slate-200 dark:stroke-slate-700"
        />
        {achievementPct !== null && (
          <path
            d={ARC_PATH}
            fill="none"
            stroke={strokeColor}
            strokeWidth="6"
            strokeLinecap="round"
            strokeDasharray={`${dashLength} ${SEMI_CIRCUMFERENCE}`}
          />
        )}
      </svg>
      <span
        className={`-mt-2.5 text-[11px] font-semibold leading-none tabular-nums whitespace-nowrap ${textColor}`}
      >
        {displayLabel}
      </span>
    </div>
  );
});

import { useEffect, useRef } from 'react';
import * as echarts from 'echarts';
import { useSfuStore } from '../store/sfuStore.ts';
import type { GaugeStatus, LevelUtilizationMetric, OrgLevel } from '../types/domain.ts';
import { cn } from '../utils/formatters.ts';

interface UtilizationGaugeCardProps {
  metric: LevelUtilizationMetric;
  isFocused: boolean;
  onSelect: (level: OrgLevel) => void;
}

const STATUS_COLORS_LIGHT: Record<GaugeStatus, string> = {
  red: '#dc2626',
  amber: '#d97706',
  green: '#16a34a',
};

const STATUS_COLORS_DARK: Record<GaugeStatus, string> = {
  red: '#f87171',
  amber: '#fbbf24',
  green: '#4ade80',
};

const LEVEL_LABELS: Record<OrgLevel, string> = {
  BUM: 'Business Unit Mgr',
  LM: 'Line Manager',
  AM: 'Area Manager',
  DM: 'District Manager',
  Rep: 'Medical Rep',
};

export function UtilizationGaugeCard({
  metric,
  isFocused,
  onSelect,
}: UtilizationGaugeCardProps) {
  const chartContainerRef = useRef<HTMLDivElement | null>(null);
  const chartInstanceRef = useRef<echarts.ECharts | null>(null);
  const theme = useSfuStore((s) => s.theme);

  useEffect(() => {
    const el = chartContainerRef.current;
    if (!el) return;

    const chart = echarts.init(el, undefined, { renderer: 'canvas' });
    chartInstanceRef.current = chart;

    const observer = new ResizeObserver(() => {
      chart.resize();
    });
    observer.observe(el);

    return () => {
      observer.disconnect();
      chart.dispose();
      chartInstanceRef.current = null;
    };
  }, []);

  useEffect(() => {
    const chart = chartInstanceRef.current;
    if (!chart) return;

    const pct = metric.utilizationPct ?? 0;
    const isDark = theme === 'dark';
    const palette = isDark ? STATUS_COLORS_DARK : STATUS_COLORS_LIGHT;
    const color = metric.status ? palette[metric.status] : '#94a3b8';
    const trackColor = isDark ? '#334155' : '#e2e8f0';
    const emptyTextColor = isDark ? '#94a3b8' : '#64748b';

    chart.setOption({
      animationDuration: 350,
      series: [
        {
          type: 'gauge',
          startAngle: 205,
          endAngle: -25,
          min: 0,
          max: 100,
          radius: '98%',
          center: ['50%', '66%'],
          progress: {
            show: metric.utilizationPct !== null,
            width: 7,
            roundCap: true,
            itemStyle: {
              color,
            },
          },
          pointer: {
            show: false,
          },
          axisLine: {
            roundCap: true,
            lineStyle: {
              width: 7,
              color: [[1, trackColor]],
            },
          },
          axisTick: { show: false },
          splitLine: { show: false },
          axisLabel: { show: false },
          title: { show: false },
          detail: {
            valueAnimation: false,
            offsetCenter: [0, '6%'],
            fontSize: 15,
            fontWeight: 700,
            fontFamily: 'ui-sans-serif, system-ui, sans-serif',
            color: metric.utilizationPct === null ? emptyTextColor : color,
            formatter: () =>
              metric.utilizationPct === null ? '—' : `${pct.toFixed(1)}%`,
          },
          data: [{ value: metric.utilizationPct === null ? 0 : pct }],
        },
      ],
    });
  }, [metric.utilizationPct, metric.status, theme]);

  const badgeClasses =
    metric.status === 'green'
      ? 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-300 dark:border-emerald-800'
      : metric.status === 'amber'
        ? 'bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-950/60 dark:text-amber-300 dark:border-amber-800'
        : metric.status === 'red'
          ? 'bg-red-50 text-red-700 border-red-200 dark:bg-red-950/60 dark:text-red-300 dark:border-red-800'
          : 'bg-slate-100 text-slate-600 border-slate-200 dark:bg-slate-800 dark:text-slate-400 dark:border-slate-700';

  return (
    <button
      type="button"
      onClick={() => onSelect(metric.level)}
      aria-pressed={isFocused}
      title={`Click to focus ${metric.level} level in the tree · <80% red, 80–90% amber, ≥90% green`}
      className={cn(
        'group relative flex flex-col rounded-xl border bg-white dark:bg-slate-900 px-2.5 pt-2 pb-1.5 text-left transition-all cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500',
        isFocused
          ? 'border-indigo-500 ring-2 ring-indigo-500/20 shadow-sm'
          : 'border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700 hover:shadow-sm',
      )}
    >
      <div className="flex items-center justify-between gap-2 w-full">
        <div className="min-w-0">
          <div className="flex items-center gap-1.5">
            <span className="text-sm font-bold text-slate-900 dark:text-slate-100">
              {metric.level}
            </span>
            {isFocused && (
              <span className="text-[10px] font-semibold uppercase tracking-wide text-indigo-600 dark:text-indigo-300 bg-indigo-50 dark:bg-indigo-950/70 px-1.5 py-0.5 rounded">
                Focus
              </span>
            )}
          </div>
          <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
            {LEVEL_LABELS[metric.level]}
          </p>
        </div>
        {metric.vacancyPct !== null && (
          <span
            className={cn(
              'shrink-0 rounded-full border px-2 py-0.5 text-[10px] font-semibold tabular-nums',
              badgeClasses,
            )}
          >
            {metric.vacancyPct.toFixed(1)}% vac
          </span>
        )}
      </div>

      <div ref={chartContainerRef} className="w-full h-[72px] -mt-1" />

      <div className="mt-0 pt-1 border-t border-slate-100 dark:border-slate-800 text-[11px] text-slate-600 dark:text-slate-400 tabular-nums text-center w-full truncate">
        <span className="font-semibold text-slate-800 dark:text-slate-200">
          {metric.active}
        </span>{' '}
        active
        <span className="mx-1 text-slate-300 dark:text-slate-600">/</span>
        <span
          className={cn(
            'font-semibold',
            metric.vacant > 0
              ? 'text-amber-700 dark:text-amber-400'
              : 'text-slate-700 dark:text-slate-300',
          )}
        >
          {metric.vacant}
        </span>{' '}
        vacant
        <span className="mx-1 text-slate-300 dark:text-slate-600">/</span>
        <span className="font-semibold text-slate-800 dark:text-slate-200">
          {metric.total}
        </span>{' '}
        total
      </div>
    </button>
  );
}

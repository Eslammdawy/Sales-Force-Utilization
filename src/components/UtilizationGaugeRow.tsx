import { ChevronDown, ChevronUp } from 'lucide-react';
import { useSfuStore } from '../store/sfuStore.ts';
import { cn } from '../utils/formatters.ts';
import { UtilizationGaugeCard } from './UtilizationGaugeCard.tsx';

export function UtilizationGaugeRow() {
  const metrics = useSfuStore((s) => s.metrics);
  const focusedLevel = useSfuStore((s) => s.focusedLevel);
  const gaugesCollapsed = useSfuStore((s) => s.gaugesCollapsed);
  const setFocusedLevel = useSfuStore((s) => s.setFocusedLevel);
  const toggleGaugesCollapsed = useSfuStore((s) => s.toggleGaugesCollapsed);
  const selectedLines = useSfuStore((s) => s.selectedLines);

  if (!metrics) return null;

  return (
    <section
      aria-label="Utilization by level"
      className="shrink-0 border-b border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-900/50 px-4 py-2"
    >
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0 flex-wrap">
          <button
            type="button"
            onClick={toggleGaugesCollapsed}
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:text-slate-900 dark:hover:text-white cursor-pointer rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
          >
            {gaugesCollapsed ? (
              <ChevronDown className="h-3.5 w-3.5" />
            ) : (
              <ChevronUp className="h-3.5 w-3.5" />
            )}
            <span>Utilization (Active %) by Level</span>
          </button>

          {selectedLines.length > 0 && (
            <span className="rounded-full bg-indigo-50 dark:bg-indigo-950/60 border border-indigo-200 dark:border-indigo-800 px-2 py-0.5 text-[11px] font-medium text-indigo-700 dark:text-indigo-200">
              Filtered: {selectedLines.length}{' '}
              {selectedLines.length === 1 ? 'line' : 'lines'}
            </span>
          )}

          {gaugesCollapsed && (
            <div className="flex items-center gap-1.5 flex-wrap">
              {metrics.levelUtilization.map((m) => {
                const isFocused = focusedLevel === m.level;
                const dotColor =
                  m.status === 'green'
                    ? 'bg-emerald-500'
                    : m.status === 'amber'
                      ? 'bg-amber-500'
                      : m.status === 'red'
                        ? 'bg-red-500'
                        : 'bg-slate-400';
                return (
                  <button
                    key={m.level}
                    type="button"
                    onClick={() => setFocusedLevel(m.level)}
                    className={cn(
                      'inline-flex items-center gap-1.5 rounded-md border px-2 py-0.5 text-[11px] tabular-nums transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500',
                      isFocused
                        ? 'border-indigo-500 bg-indigo-50 dark:bg-indigo-950/60 text-indigo-800 dark:text-indigo-200 font-semibold'
                        : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800',
                    )}
                  >
                    <span className={cn('h-1.5 w-1.5 rounded-full', dotColor)} />
                    <span className="font-semibold">{m.level}</span>
                    <span>
                      {m.utilizationPct === null
                        ? '—'
                        : `${m.utilizationPct.toFixed(1)}%`}
                    </span>
                    <span className="text-slate-400">
                      ({m.active}/{m.total})
                    </span>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        <span className="hidden sm:inline text-[11px] text-slate-500 dark:text-slate-400 shrink-0">
          Click a gauge to focus that level · &lt;80% red, 80–90% amber, ≥90% green
        </span>
      </div>

      {!gaugesCollapsed && (
        <div className="mt-2 overflow-x-auto pb-0.5">
          <div className="grid grid-cols-5 gap-2.5 min-w-[780px]">
            {metrics.levelUtilization.map((metric) => (
              <UtilizationGaugeCard
                key={metric.level}
                metric={metric}
                isFocused={focusedLevel === metric.level}
                onSelect={setFocusedLevel}
              />
            ))}
          </div>
        </div>
      )}
    </section>
  );
}

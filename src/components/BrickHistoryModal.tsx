import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  History,
  Info,
  Loader2,
  RefreshCw,
  SearchX,
  X,
} from 'lucide-react';
import {
  buildBrickHistoryMatrix,
  formatHistoryUnits,
  formatHistoryValue,
  type BrickHistoryMetricMode,
  type BrickHistoryResponse,
  type BrickHistoryScopeMode,
} from '../domain/brickHistory.ts';
import type { AllocatedBrickRow } from '../domain/bricksHelper.ts';
import { normalizeKey } from '../domain/buildOrgAndJoin.ts';
import { useDialogA11y } from '../hooks/useDialogA11y.ts';
import { sheetsApi } from '../remote/sheetsApi.ts';
import { cn, formatSharePercent } from '../utils/formatters.ts';

const sessionCache = new Map<string, BrickHistoryResponse>();

export function clearBrickHistorySessionCache(): void {
  sessionCache.clear();
}

function buildCacheKey(brickName: string, brands: string[]): string {
  const normBrands = brands
    .map((b) => normalizeKey(b))
    .filter(Boolean)
    .sort();
  return `${normalizeKey(brickName)}||${normBrands.join('|')}`;
}

interface BrickHistoryModalProps {
  row: AllocatedBrickRow | null;
  brands: string[];
  isLive: boolean;
  onClose: () => void;
}

export function BrickHistoryModal({
  row,
  brands,
  isLive,
  onClose,
}: BrickHistoryModalProps) {
  const dialogRef = useRef<HTMLDivElement | null>(null);
  useDialogA11y(Boolean(row), dialogRef, onClose);

  const [metric, setMetric] = useState<BrickHistoryMetricMode>('value');
  const [scope, setScope] = useState<BrickHistoryScopeMode>('share');
  const [status, setStatus] = useState<'idle' | 'loading' | 'success' | 'error'>('idle');
  const [response, setResponse] = useState<BrickHistoryResponse | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [requestNonce, setRequestNonce] = useState(0);

  const brandsSignature = useMemo(() => brands.join('\t'), [brands]);
  const stableBrands = useMemo(
    () => (brandsSignature ? brandsSignature.split('\t') : []),
    [brandsSignature],
  );

  // Reset toggles whenever a new brick row is opened
  useEffect(() => {
    if (!row) return;
    setMetric('value');
    setScope('share');
  }, [row?.key]);

  useEffect(() => {
    if (!row) {
      setStatus('idle');
      setResponse(null);
      setErrorMsg(null);
      return;
    }

    if (!isLive || stableBrands.length === 0) {
      setStatus('idle');
      setResponse(null);
      setErrorMsg(null);
      return;
    }

    const cacheKey = buildCacheKey(row.brick, stableBrands);
    const isRetry = requestNonce > 0;
    if (!isRetry) {
      const cached = sessionCache.get(cacheKey);
      if (cached) {
        setResponse(cached);
        setStatus('success');
        setErrorMsg(null);
        return;
      }
    }

    let cancelled = false;
    setStatus('loading');
    setErrorMsg(null);

    sheetsApi
      .brickHistory(row.brick, stableBrands)
      .then((res) => {
        if (cancelled) return;
        sessionCache.set(cacheKey, res);
        setResponse(res);
        setStatus('success');
      })
      .catch((err) => {
        if (cancelled) return;
        setResponse(null);
        setErrorMsg(
          err instanceof Error ? err.message : 'Failed to load brick historical sales.',
        );
        setStatus('error');
      });

    return () => {
      cancelled = true;
    };
  }, [row?.brick, row?.key, isLive, stableBrands, requestNonce]);

  const handleRetry = useCallback(() => {
    setRequestNonce((n) => n + 1);
  }, []);

  const matrix = useMemo(() => {
    if (!row || !response || !response.found) return null;
    return buildBrickHistoryMatrix(response, stableBrands, row.share, metric, scope);
  }, [row, response, stableBrands, metric, scope]);

  if (!row) return null;

  const formatCell = metric === 'value' ? formatHistoryValue : formatHistoryUnits;
  const isZeroDisplay = (val: number) =>
    metric === 'value' ? Math.round(val) === 0 : Math.round(val * 10) / 10 === 0;

  return (
    <div
      className="fixed inset-0 z-[60] flex items-center justify-center bg-slate-900/60 dark:bg-slate-950/80 p-3 sm:p-5"
      onClick={(e) => {
        e.stopPropagation();
        onClose();
      }}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-label={`Historical sales for ${row.brick}`}
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-5xl max-h-[88vh] flex flex-col rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-2xl overflow-hidden"
      >
        {/* Header */}
        <div className="shrink-0 px-5 py-4 border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="inline-flex items-center gap-1 rounded-md bg-indigo-100 dark:bg-indigo-950/80 px-2 py-0.5 text-[10.5px] font-semibold text-indigo-700 dark:text-indigo-300">
                  <History className="h-3 w-3" />
                  Historical Sales
                </span>
                <span className="rounded bg-slate-100 dark:bg-slate-800 px-1.5 py-0.5 text-[10.5px] font-medium text-slate-700 dark:text-slate-300">
                  {row.line}
                </span>
                <span className="rounded bg-slate-100 dark:bg-slate-800 px-1.5 py-0.5 text-[10.5px] font-semibold text-slate-800 dark:text-slate-200 tabular-nums">
                  Share: {formatSharePercent(row.share)}
                </span>
                {matrix && matrix.loadedMonthCount > 0 && (
                  <span className="rounded border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/80 px-1.5 py-0.5 text-[10.5px] font-medium text-slate-600 dark:text-slate-300">
                    {matrix.periodLabel}
                  </span>
                )}
              </div>

              <h3 className="mt-1.5 text-base font-bold text-slate-900 dark:text-slate-100 break-words">
                {row.brick}
              </h3>

              <div className="mt-1 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[11px] text-slate-500 dark:text-slate-400">
                <span className="font-mono">Brick ID: {row.brickId || '—'}</span>
                <span className="inline-flex items-center gap-1.5">
                  · Rep:{' '}
                  <strong className="font-semibold text-slate-700 dark:text-slate-200">
                    {row.repName}
                  </strong>
                  {row.isVacant ? (
                    <span className="rounded-full border border-dashed border-amber-400 dark:border-amber-600 bg-amber-100 dark:bg-amber-950/70 px-1.5 py-0.5 text-[9.5px] font-semibold text-amber-900 dark:text-amber-300">
                      Vacant
                    </span>
                  ) : row.isNewHire ? (
                    <span className="rounded-full bg-indigo-100 dark:bg-indigo-950/70 px-1.5 py-0.5 text-[9.5px] font-semibold text-indigo-800 dark:text-indigo-200">
                      New hire
                    </span>
                  ) : null}
                </span>
                {response?.found && response.matchedBrickName && response.matchedBrickName !== row.brick && (
                  <span className="text-[10.5px] text-slate-400 dark:text-slate-500">
                    · Matched history name: {response.matchedBrickName}
                  </span>
                )}
              </div>
            </div>

            <button
              type="button"
              onClick={onClose}
              aria-label="Close historical sales modal"
              className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
            >
              <X className="h-4.5 w-4.5" />
            </button>
          </div>

          {/* Controls */}
          {isLive && stableBrands.length > 0 && status === 'success' && response?.found && (
            <div className="mt-3 flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-slate-100 dark:border-slate-800">
              <div className="flex flex-wrap items-center gap-2">
                <div
                  role="group"
                  aria-label="Metric toggle"
                  className="inline-flex rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-800 p-0.5"
                >
                  <button
                    type="button"
                    aria-pressed={metric === 'value'}
                    onClick={() => setMetric('value')}
                    className={cn(
                      'rounded-md px-2.5 py-1 text-[11px] font-semibold transition-colors cursor-pointer',
                      metric === 'value'
                        ? 'bg-white dark:bg-slate-900 text-indigo-700 dark:text-indigo-300 shadow-sm'
                        : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200',
                    )}
                  >
                    Value (EGP)
                  </button>
                  <button
                    type="button"
                    aria-pressed={metric === 'units'}
                    onClick={() => setMetric('units')}
                    className={cn(
                      'rounded-md px-2.5 py-1 text-[11px] font-semibold transition-colors cursor-pointer',
                      metric === 'units'
                        ? 'bg-white dark:bg-slate-900 text-indigo-700 dark:text-indigo-300 shadow-sm'
                        : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200',
                    )}
                  >
                    Units
                  </button>
                </div>

                <div
                  role="group"
                  aria-label="Allocation scope toggle"
                  className="inline-flex rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-800 p-0.5"
                >
                  <button
                    type="button"
                    aria-pressed={scope === 'share'}
                    onClick={() => setScope('share')}
                    className={cn(
                      'rounded-md px-2.5 py-1 text-[11px] font-semibold transition-colors cursor-pointer',
                      scope === 'share'
                        ? 'bg-white dark:bg-slate-900 text-indigo-700 dark:text-indigo-300 shadow-sm'
                        : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200',
                    )}
                  >
                    Rep share
                  </button>
                  <button
                    type="button"
                    aria-pressed={scope === 'full'}
                    onClick={() => setScope('full')}
                    className={cn(
                      'rounded-md px-2.5 py-1 text-[11px] font-semibold transition-colors cursor-pointer',
                      scope === 'full'
                        ? 'bg-white dark:bg-slate-900 text-indigo-700 dark:text-indigo-300 shadow-sm'
                        : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200',
                    )}
                  >
                    Full brick
                  </button>
                </div>

                {scope === 'share' && (
                  <span className="text-[11px] font-medium text-indigo-700 dark:text-indigo-300">
                    at current allocation ({formatSharePercent(row.share)})
                  </span>
                )}
              </div>

              <span className="text-[10.5px] text-slate-400 dark:text-slate-500">
                Includes tender &amp; non-tender sales
              </span>
            </div>
          )}
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto px-5 py-4 bg-slate-50/40 dark:bg-slate-950/40">
          {!isLive ? (
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-8 text-center text-xs text-slate-600 dark:text-slate-300">
              Historical sales needs the live connection
            </div>
          ) : stableBrands.length === 0 ? (
            <div className="rounded-xl border border-amber-200 dark:border-amber-800/70 bg-amber-50/70 dark:bg-amber-950/40 p-8 text-center space-y-1.5">
              <Info className="h-5 w-5 text-amber-600 dark:text-amber-400 mx-auto" />
              <p className="text-xs font-semibold text-amber-950 dark:text-amber-200">
                No brands matched for line &ldquo;{row.line}&rdquo;
              </p>
              <p className="text-[11px] text-amber-800 dark:text-amber-300/90 max-w-md mx-auto">
                Brands are inferred from matched Sales rows in the current dataset. No Sales rows were matched to positions in this line.
              </p>
            </div>
          ) : status === 'loading' ? (
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-12 flex flex-col items-center justify-center gap-2 text-xs text-slate-500 dark:text-slate-400">
              <Loader2 className="h-5 w-5 animate-spin text-indigo-600 dark:text-indigo-400" />
              <span>Loading historical sales for {row.brick}&hellip;</span>
            </div>
          ) : status === 'error' ? (
            <div className="rounded-xl border border-red-200 dark:border-red-800/80 bg-red-50/70 dark:bg-red-950/40 p-8 text-center space-y-3">
              <AlertCircle className="h-5 w-5 text-red-600 dark:text-red-400 mx-auto" />
              <div className="space-y-1">
                <p className="text-xs font-semibold text-red-900 dark:text-red-200">
                  Could not load historical sales
                </p>
                <p className="text-[11px] text-red-700 dark:text-red-300 max-w-md mx-auto">
                  {errorMsg || 'An unexpected error occurred.'}
                </p>
              </div>
              <button
                type="button"
                onClick={handleRetry}
                className="inline-flex items-center gap-1.5 h-8 rounded-lg bg-red-600 px-3 text-xs font-semibold text-white hover:bg-red-700 cursor-pointer"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                Retry
              </button>
            </div>
          ) : response && !response.found ? (
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-10 text-center space-y-1.5">
              <SearchX className="h-6 w-6 text-slate-400 dark:text-slate-500 mx-auto" />
              <p className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                No history found for &ldquo;{row.brick}&rdquo;
              </p>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 max-w-md mx-auto">
                This brick name did not match any record in the historical sales index. It is not displayed as zero sales.
              </p>
            </div>
          ) : matrix && matrix.loadedMonthCount === 0 ? (
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-10 text-center text-xs text-slate-500 dark:text-slate-400">
              No monthly history has been imported yet.
            </div>
          ) : matrix ? (
            <div className="space-y-2.5">
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
                <div className="overflow-x-auto max-h-[58vh] overflow-y-auto">
                  <table className="w-full border-separate border-spacing-0 text-xs tabular-nums">
                    <thead>
                      <tr>
                        <th className="sticky top-0 left-0 z-30 border-b border-r border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3.5 py-2.5 text-left text-[10.5px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400 whitespace-nowrap min-w-[104px]">
                          Month
                        </th>
                        {matrix.brands.map((brand) => (
                          <th
                            key={brand}
                            className="sticky top-0 z-20 border-b border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2.5 text-right text-[10.5px] font-semibold text-slate-600 dark:text-slate-300 whitespace-nowrap min-w-[108px]"
                          >
                            {brand}
                          </th>
                        ))}
                        <th className="sticky top-0 z-20 border-b border-l border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-800 px-3.5 py-2.5 text-right text-[10.5px] font-bold uppercase tracking-wide text-slate-800 dark:text-slate-100 whitespace-nowrap min-w-[112px]">
                          Total
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {matrix.rows.map((mRow) => (
                        <tr
                          key={mRow.month}
                          className="group hover:bg-indigo-50/40 dark:hover:bg-indigo-950/30 transition-colors"
                        >
                          <td className="sticky left-0 z-10 border-b border-r border-slate-100 dark:border-slate-800 bg-white dark:bg-slate-900 group-hover:bg-slate-50 dark:group-hover:bg-slate-800/90 px-3.5 py-2 font-medium text-slate-800 dark:text-slate-200 whitespace-nowrap">
                            {mRow.label}
                          </td>
                          {mRow.brandAmounts.map((amount, idx) => {
                            const zero = isZeroDisplay(amount);
                            return (
                              <td
                                key={`${mRow.month}-${matrix.brands[idx]}`}
                                className={cn(
                                  'border-b border-slate-100 dark:border-slate-800 px-3 py-2 text-right whitespace-nowrap',
                                  zero
                                    ? 'text-slate-400 dark:text-slate-500'
                                    : 'text-slate-800 dark:text-slate-200',
                                )}
                              >
                                {zero ? '0' : formatCell(amount)}
                              </td>
                            );
                          })}
                          <td
                            className={cn(
                              'border-b border-l border-slate-200 dark:border-slate-700 bg-slate-50/60 dark:bg-slate-800/40 px-3.5 py-2 text-right font-semibold whitespace-nowrap',
                              isZeroDisplay(mRow.total)
                                ? 'text-slate-400 dark:text-slate-500'
                                : 'text-slate-900 dark:text-slate-100',
                            )}
                          >
                            {isZeroDisplay(mRow.total) ? '0' : formatCell(mRow.total)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                    <tfoot>
                      <tr>
                        <td className="sticky bottom-0 left-0 z-30 border-t-2 border-r border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-800 px-3.5 py-2.5 font-bold text-slate-900 dark:text-slate-100 whitespace-nowrap">
                          Monthly average
                        </td>
                        {matrix.averageByBrand.map((avg, idx) => {
                          const zero = isZeroDisplay(avg);
                          return (
                            <td
                              key={`avg-${matrix.brands[idx]}`}
                              className={cn(
                                'sticky bottom-0 z-20 border-t-2 border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-800 px-3 py-2.5 text-right font-bold whitespace-nowrap',
                                zero
                                  ? 'text-slate-400 dark:text-slate-500'
                                  : 'text-slate-900 dark:text-slate-100',
                              )}
                            >
                              {zero ? '0' : formatCell(avg)}
                            </td>
                          );
                        })}
                        <td className="sticky bottom-0 z-20 border-t-2 border-l border-slate-200 dark:border-slate-700 bg-indigo-50 dark:bg-indigo-950/90 px-3.5 py-2.5 text-right font-bold text-indigo-900 dark:text-indigo-200 whitespace-nowrap">
                          {isZeroDisplay(matrix.averageTotal)
                            ? '0'
                            : formatCell(matrix.averageTotal)}
                        </td>
                      </tr>
                    </tfoot>
                  </table>
                </div>
              </div>

              {matrix.loadedMonthCount < 12 && (
                <p className="flex items-start gap-1.5 text-[11px] text-amber-800 dark:text-amber-300 bg-amber-50/80 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/70 rounded-lg px-3 py-2">
                  <Info className="h-3.5 w-3.5 shrink-0 mt-0.5 text-amber-600 dark:text-amber-400" />
                  <span>
                    Monthly average is divided by{' '}
                    <strong>
                      {matrix.loadedMonthCount}{' '}
                      {matrix.loadedMonthCount === 1 ? 'loaded month' : 'loaded months'}
                    </strong>{' '}
                    (fewer than 12 months loaded). Months with no sales count as zero.
                  </span>
                </p>
              )}
              {matrix.loadedMonthCount >= 12 && (
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  Monthly average is calculated across all 12 loaded months. Months with no sales count as zero.
                </p>
              )}
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
}

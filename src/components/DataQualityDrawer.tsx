import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ChevronLeft,
  ChevronRight,
  Download,
  ExternalLink,
  Info,
  Search,
  ShieldCheck,
  X,
} from 'lucide-react';
import {
  buildFullDataQualityWorkbook,
  buildUnmatchedSalesWorkbook,
  downloadWorkbook,
} from '../domain/excelExportImport.ts';
import { formatMonthLabel } from '../domain/monthArchive.ts';
import { useDialogA11y } from '../hooks/useDialogA11y.ts';
import { useSfuStore } from '../store/sfuStore.ts';
import {
  cn,
  formatCompactNumber,
  formatExactEgp,
} from '../utils/formatters.ts';

type DqTab = 'overview' | 'unmatched' | 'reps_no_sales' | 'shared_bricks';
type UnmatchedSubView = 'l4' | 'raw';
type RepStatusFilter = 'all' | 'active' | 'vacant';

const RAW_PAGE_SIZE = 50;
const REPS_PAGE_SIZE = 50;
const BRICKS_PAGE_SIZE = 30;

export function DataQualityDrawer() {
  const dqDrawerOpen = useSfuStore((s) => s.dqDrawerOpen);
  const dataset = useSfuStore((s) => s.dataset);
  const hiresByUsername = useSfuStore((s) => s.hiresByUsername);
  const resolvedPair = useSfuStore((s) => s.resolvedPair);
  const setDqDrawerOpen = useSfuStore((s) => s.setDqDrawerOpen);
  const jumpToNode = useSfuStore((s) => s.jumpToNode);

  const dialogRef = useRef<HTMLDivElement | null>(null);
  const closeDrawer = useCallback(() => setDqDrawerOpen(false), [setDqDrawerOpen]);
  useDialogA11y(dqDrawerOpen, dialogRef, closeDrawer);

  const [tab, setTab] = useState<DqTab>('overview');
  const [unmatchedSubView, setUnmatchedSubView] = useState<UnmatchedSubView>('l4');
  const [unmatchedSearch, setUnmatchedSearch] = useState('');
  const [unmatchedL4Filter, setUnmatchedL4Filter] = useState<string | null>(null);
  const [unmatchedPage, setUnmatchedPage] = useState(0);

  const [repSearch, setRepSearch] = useState('');
  const [repStatusFilter, setRepStatusFilter] = useState<RepStatusFilter>('all');
  const [repPage, setRepPage] = useState(0);

  const [brickSearch, setBrickSearch] = useState('');
  const [notHundredOnly, setNotHundredOnly] = useState(false);
  const [brickPage, setBrickPage] = useState(0);

  useEffect(() => {
    setUnmatchedPage(0);
  }, [unmatchedSearch, unmatchedL4Filter, unmatchedSubView]);

  useEffect(() => {
    setRepPage(0);
  }, [repSearch, repStatusFilter]);

  useEffect(() => {
    setBrickPage(0);
  }, [brickSearch, notHundredOnly]);

  const dq = dataset?.dataQuality;

  const filteredUnmatchedRows = useMemo(() => {
    if (!dq) return [];
    const q = unmatchedSearch.trim().toLowerCase();
    return dq.unmatchedSalesRows.filter((row) => {
      const groupName =
        row.l4Name.trim() || row.l3Name.trim() || row.l1Name.trim() || '(blank)';
      if (unmatchedL4Filter && groupName !== unmatchedL4Filter) return false;
      if (!q) return true;
      return (
        row.l1Name.toLowerCase().includes(q) ||
        row.l4Name.toLowerCase().includes(q) ||
        (row.l1PosName?.toLowerCase().includes(q) ?? false) ||
        row.employeeCode.toLowerCase().includes(q) ||
        row.lineName.toLowerCase().includes(q) ||
        row.brandName.toLowerCase().includes(q) ||
        row.itemName.toLowerCase().includes(q)
      );
    });
  }, [dq, unmatchedSearch, unmatchedL4Filter]);

  const filteredRepsNoSales = useMemo(() => {
    if (!dq) return [];
    const q = repSearch.trim().toLowerCase();
    return dq.repsWithNoSales.filter((rep) => {
      const localHire = resolvedPair.isLatestStructureMonth
        ? hiresByUsername[rep.positionUsername]
        : undefined;
      const isHired = Boolean(localHire && !localHire.archived);
      const isVacantNow = rep.isFileVacant && !isHired;

      if (repStatusFilter === 'active' && isVacantNow) return false;
      if (repStatusFilter === 'vacant' && !isVacantNow) return false;
      if (!q) return true;
      return (
        rep.displayName.toLowerCase().includes(q) ||
        rep.positionUsername.toLowerCase().includes(q) ||
        rep.emp1Code.toLowerCase().includes(q) ||
        rep.lines.some((l) => l.toLowerCase().includes(q)) ||
        (localHire?.employeeName.toLowerCase().includes(q) ?? false)
      );
    });
  }, [dq, repSearch, repStatusFilter, resolvedPair.isLatestStructureMonth, hiresByUsername]);

  const sharedNot100Count = useMemo(
    () => (dq ? dq.sharedLineBricks.filter((g) => !g.sumsTo100).length : 0),
    [dq],
  );

  const filteredSharedBricks = useMemo(() => {
    if (!dq) return [];
    const q = brickSearch.trim().toLowerCase();
    return dq.sharedLineBricks.filter((g) => {
      if (notHundredOnly && g.sumsTo100) return false;
      if (!q) return true;
      return (
        g.line.toLowerCase().includes(q) ||
        g.brick.toLowerCase().includes(q) ||
        g.brickId.toLowerCase().includes(q) ||
        g.positions.some(
          (p) =>
            p.displayName.toLowerCase().includes(q) ||
            p.positionUsername.toLowerCase().includes(q),
        )
      );
    });
  }, [dq, brickSearch, notHundredOnly]);

  if (!dqDrawerOpen || !dataset || !dq) return null;

  const handleDownloadFullReport = () => {
    const wb = buildFullDataQualityWorkbook(dq);
    const stamp = dq.allocationMonth ?? 'snapshot';
    downloadWorkbook(wb, `SFU_Data_Quality_Report_${stamp}.xlsx`);
  };

  const handleDownloadUnmatched = () => {
    const wb = buildUnmatchedSalesWorkbook(dq);
    const stamp = dq.salesMonth ?? dq.allocationMonth ?? 'snapshot';
    downloadWorkbook(wb, `SFU_Unmatched_Sales_${stamp}.xlsx`);
  };

  const rawPageCount = Math.max(1, Math.ceil(filteredUnmatchedRows.length / RAW_PAGE_SIZE));
  const rawPageRows = filteredUnmatchedRows.slice(
    unmatchedPage * RAW_PAGE_SIZE,
    (unmatchedPage + 1) * RAW_PAGE_SIZE,
  );

  const repsPageCount = Math.max(1, Math.ceil(filteredRepsNoSales.length / REPS_PAGE_SIZE));
  const repsPageRows = filteredRepsNoSales.slice(
    repPage * REPS_PAGE_SIZE,
    (repPage + 1) * REPS_PAGE_SIZE,
  );

  const bricksPageCount = Math.max(1, Math.ceil(filteredSharedBricks.length / BRICKS_PAGE_SIZE));
  const bricksPageRows = filteredSharedBricks.slice(
    brickPage * BRICKS_PAGE_SIZE,
    (brickPage + 1) * BRICKS_PAGE_SIZE,
  );

  const excludedBumEntries = Object.entries(dq.droppedExcludedBumCounts);
  const totalExcludedBumRows = excludedBumEntries.reduce((acc, [, n]) => acc + n, 0);

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-slate-900/40 dark:bg-slate-950/70"
      onClick={closeDrawer}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-label="Data Quality Diagnostics"
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-3xl h-full bg-white dark:bg-slate-900 border-l border-slate-200 dark:border-slate-800 shadow-2xl flex flex-col"
      >
        {/* Header */}
        <div className="shrink-0 px-5 pt-4 pb-3 border-b border-slate-200 dark:border-slate-800">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-amber-100 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300">
                <ShieldCheck className="h-4 w-4" />
              </div>
              <div className="min-w-0">
                <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                  Data Quality Diagnostics
                </h2>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  Structure:{' '}
                  <strong className="text-slate-700 dark:text-slate-200">
                    {dq.allocationMonth ? formatMonthLabel(dq.allocationMonth) : '—'}
                  </strong>{' '}
                  · Sales:{' '}
                  <strong className="text-slate-700 dark:text-slate-200">
                    {dq.salesMonth ? formatMonthLabel(dq.salesMonth) : 'None'}
                  </strong>
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleDownloadFullReport}
                className="inline-flex items-center gap-1.5 h-8 rounded-lg bg-indigo-600 px-3 text-xs font-semibold text-white hover:bg-indigo-700 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
              >
                <Download className="h-3.5 w-3.5" />
                Download Full DQ Report (.xlsx)
              </button>
              <button
                type="button"
                onClick={closeDrawer}
                aria-label="Close data quality drawer"
                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          </div>

          {/* Tabs */}
          <div className="mt-3 flex items-center gap-1 -mb-3 overflow-x-auto">
            {(
              [
                { id: 'overview', label: 'Overview', badge: null },
                {
                  id: 'unmatched',
                  label: 'Unmatched Sales',
                  badge: dq.unmatchedSalesRows.length,
                },
                {
                  id: 'reps_no_sales',
                  label: 'Reps w/ No Sales',
                  badge: dq.repsWithNoSales.length,
                },
                {
                  id: 'shared_bricks',
                  label: 'Shared Bricks',
                  badge: dq.sharedLineBricks.length,
                },
              ] as const
            ).map((t) => {
              const active = tab === t.id;
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setTab(t.id)}
                  className={cn(
                    'inline-flex items-center gap-1.5 whitespace-nowrap px-3 py-2 text-xs font-semibold border-b-2 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-indigo-500',
                    active
                      ? 'border-indigo-600 text-indigo-700 dark:border-indigo-400 dark:text-indigo-300'
                      : 'border-transparent text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200',
                  )}
                >
                  <span>{t.label}</span>
                  {t.badge !== null && (
                    <span
                      className={cn(
                        'rounded-full px-1.5 py-0.5 text-[10px] font-bold tabular-nums leading-none',
                        t.badge > 0
                          ? 'bg-amber-100 text-amber-900 dark:bg-amber-950/70 dark:text-amber-300'
                          : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-400',
                      )}
                    >
                      {t.badge.toLocaleString()}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5 bg-slate-50/50 dark:bg-slate-950/40 space-y-4">
          {tab === 'overview' && (
            <>
              {dq.monthMismatch && (
                <div className="rounded-xl border border-amber-300 dark:border-amber-700 bg-amber-50 dark:bg-amber-950/50 p-3.5 flex items-start gap-2.5">
                  <AlertTriangle className="h-4 w-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
                  <div className="text-xs text-amber-950 dark:text-amber-100">
                    <p className="font-bold">Month mismatch detected</p>
                    <p className="mt-0.5 text-amber-900 dark:text-amber-200/90">
                      Structure file is from{' '}
                      <strong>
                        {dq.allocationMonth
                          ? formatMonthLabel(dq.allocationMonth)
                          : 'unknown'}
                      </strong>{' '}
                      while Sales Achievement file is from{' '}
                      <strong>
                        {dq.salesMonth ? formatMonthLabel(dq.salesMonth) : 'unknown'}
                      </strong>
                      . Verify that join results reflect the expected territories.
                    </p>
                  </div>
                </div>
              )}

              {!dataset.salesFileName && (
                <div className="rounded-xl border border-sky-200 dark:border-sky-800 bg-sky-50 dark:bg-sky-950/50 p-3.5 flex items-start gap-2.5">
                  <Info className="h-4 w-4 text-sky-600 dark:text-sky-400 shrink-0 mt-0.5" />
                  <p className="text-xs text-sky-900 dark:text-sky-200">
                    No sales file is currently paired for this month. Upload a{' '}
                    <strong>Sales Achievement</strong> workbook to evaluate
                    target/sales matching and achievement gauges.
                  </p>
                </div>
              )}

              {/* Allocation Filtering */}
              <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-3">
                <h3 className="text-xs font-bold uppercase tracking-wide text-slate-600 dark:text-slate-400">
                  FFAllocation Row Filtering
                </h3>
                <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5">
                  <StatBox
                    label="Raw Rows"
                    value={dq.rawAllocationRowCount.toLocaleString()}
                  />
                  <StatBox
                    label="Empty Emp5"
                    value={dq.droppedEmptyEmp5Count.toLocaleString()}
                    tone="muted"
                  />
                  <StatBox
                    label="Excluded BUMs"
                    value={totalExcludedBumRows.toLocaleString()}
                    tone="muted"
                  />
                  <StatBox
                    label="Kept Rows"
                    value={dq.keptAllocationRowCount.toLocaleString()}
                    tone="emerald"
                  />
                  <StatBox
                    label="Zero-Share Rows"
                    value={dq.zeroShareRowsCount.toLocaleString()}
                    tone={dq.zeroShareRowsCount > 0 ? 'amber' : 'default'}
                  />
                </div>
                {excludedBumEntries.length > 0 && (
                  <div className="flex flex-wrap gap-1.5 pt-1">
                    {excludedBumEntries.map(([name, count]) => (
                      <span
                        key={name}
                        className="rounded-full bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 px-2.5 py-0.5 text-[11px] text-slate-700 dark:text-slate-300 tabular-nums"
                      >
                        {name}: <strong>{count.toLocaleString()}</strong>
                      </span>
                    ))}
                  </div>
                )}
              </section>

              {/* Sales Matching Summary */}
              <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-3">
                <h3 className="text-xs font-bold uppercase tracking-wide text-slate-600 dark:text-slate-400">
                  Sales Achievement Join Summary
                </h3>
                <div
                  className={cn(
                    'grid grid-cols-2 gap-2.5',
                    dq.matchCounts.position > 0 || dq.matchCounts.salesAdded > 0
                      ? 'sm:grid-cols-4'
                      : 'sm:grid-cols-5',
                  )}
                >
                  <StatBox
                    label="Total Sales Rows"
                    value={dq.totalSalesRowCount.toLocaleString()}
                  />
                  {dq.matchCounts.position > 0 || dq.matchCounts.salesAdded > 0 ? (
                    <>
                      <StatBox
                        label="By Position"
                        value={dq.matchCounts.position.toLocaleString()}
                        tone="emerald"
                      />
                      <StatBox
                        label="Added from Sales"
                        value={dq.matchCounts.salesAdded.toLocaleString()}
                        tone="emerald"
                      />
                    </>
                  ) : (
                    <>
                      <StatBox
                        label="By Emp1Code"
                        value={dq.matchCounts.emp1Code.toLocaleString()}
                        tone="emerald"
                      />
                      <StatBox
                        label="By Username"
                        value={dq.matchCounts.emp1Username.toLocaleString()}
                        tone="emerald"
                      />
                      <StatBox
                        label="By Unique Name"
                        value={dq.matchCounts.emp1Name.toLocaleString()}
                        tone="emerald"
                      />
                    </>
                  )}
                  <StatBox
                    label="Unmatched"
                    value={dq.matchCounts.unmatched.toLocaleString()}
                    tone={dq.matchCounts.unmatched > 0 ? 'amber' : 'emerald'}
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                  <ValueMatchCard
                    label="Target Value"
                    total={dq.totalTargetValue}
                    matched={dq.matchedTargetValue}
                    unmatched={dq.unmatchedTargetValue}
                    matchedPct={dq.matchedTargetPct}
                  />
                  <ValueMatchCard
                    label="Sales Value"
                    total={dq.totalSalesValue}
                    matched={dq.matchedSalesValue}
                    unmatched={dq.unmatchedSalesValue}
                    matchedPct={dq.matchedSalesPct}
                  />
                </div>

                <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/50 px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span className="text-slate-600 dark:text-slate-300">
                    Negative sales rows (returns kept in sums):{' '}
                    <strong className="text-slate-900 dark:text-slate-100 tabular-nums">
                      {dq.negativeSalesRowCount.toLocaleString()}
                    </strong>
                  </span>
                  <span className="font-semibold text-slate-900 dark:text-slate-100 tabular-nums">
                    {formatExactEgp(dq.negativeSalesTotal)}
                  </span>
                </div>
              </section>

              {/* Line Discrepancies */}
              <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-3">
                <h3 className="text-xs font-bold uppercase tracking-wide text-slate-600 dark:text-slate-400">
                  Line Alignment (Allocation vs Sales)
                </h3>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                  <div>
                    <p className="font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                      Allocation-only lines ({dq.allocationOnlyLines.length})
                    </p>
                    {dq.allocationOnlyLines.length === 0 ? (
                      <p className="text-slate-400 italic">None</p>
                    ) : (
                      <div className="flex flex-wrap gap-1">
                        {dq.allocationOnlyLines.map((l) => (
                          <span
                            key={l}
                            className="rounded-full bg-amber-50 dark:bg-amber-950/60 border border-amber-200 dark:border-amber-800 px-2 py-0.5 text-[11px] font-medium text-amber-800 dark:text-amber-300"
                          >
                            {l}
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                  <div>
                    <p className="font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                      Sales-only lines ({dq.salesOnlyLines.length})
                    </p>
                    {dq.salesOnlyLines.length === 0 ? (
                      <p className="text-slate-400 italic">None</p>
                    ) : (
                      <div className="flex flex-wrap gap-1">
                        {dq.salesOnlyLines.map((l) => (
                          <span
                            key={l}
                            className="rounded-full bg-indigo-50 dark:bg-indigo-950/60 border border-indigo-200 dark:border-indigo-800 px-2 py-0.5 text-[11px] font-medium text-indigo-800 dark:text-indigo-300"
                          >
                            {l}
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              </section>
            </>
          )}

          {tab === 'unmatched' && (
            <>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                <StatBox
                  label="Unmatched Rows"
                  value={dq.unmatchedSalesRows.length.toLocaleString()}
                  tone={dq.unmatchedSalesRows.length > 0 ? 'amber' : 'emerald'}
                />
                <StatBox
                  label="Unmatched Target"
                  value={formatExactEgp(dq.unmatchedTargetValue)}
                />
                <StatBox
                  label="Unmatched Sales"
                  value={formatExactEgp(dq.unmatchedSalesValue)}
                />
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3">
                <div className="inline-flex rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 p-0.5">
                  <button
                    type="button"
                    onClick={() => setUnmatchedSubView('l4')}
                    className={cn(
                      'rounded-md px-2.5 py-1 text-xs font-semibold transition-colors cursor-pointer',
                      unmatchedSubView === 'l4'
                        ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                        : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200',
                    )}
                  >
                    By L4 Group ({dq.unmatchedByL4.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setUnmatchedSubView('raw')}
                    className={cn(
                      'rounded-md px-2.5 py-1 text-xs font-semibold transition-colors cursor-pointer',
                      unmatchedSubView === 'raw'
                        ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                        : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200',
                    )}
                  >
                    Raw Rows ({dq.unmatchedSalesRows.length.toLocaleString()})
                  </button>
                </div>

                <button
                  type="button"
                  disabled={dq.unmatchedSalesRows.length === 0}
                  onClick={handleDownloadUnmatched}
                  className="inline-flex items-center gap-1.5 h-8 rounded-lg border border-indigo-300 dark:border-indigo-700 bg-indigo-50 dark:bg-indigo-950/60 px-3 text-xs font-semibold text-indigo-700 dark:text-indigo-200 hover:bg-indigo-100 dark:hover:bg-indigo-900/60 transition-colors cursor-pointer disabled:opacity-50"
                >
                  <Download className="h-3.5 w-3.5" />
                  Download Unmatched Sales (.xlsx)
                </button>
              </div>

              {dq.unmatchedSalesRows.length > 0 && (
                <div className="rounded-lg border border-sky-200 dark:border-sky-800/80 bg-sky-50/80 dark:bg-sky-950/40 px-3 py-2 text-[11px] text-sky-900 dark:text-sky-200 flex items-center gap-2">
                  <Info className="h-3.5 w-3.5 shrink-0" />
                  <span>
                    Showing only rows without a valid position or hierarchy that
                    could not be placed on the org tree.
                  </span>
                </div>
              )}

              {unmatchedSubView === 'l4' ? (
                <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-x-auto">
                  {dq.unmatchedByL4.length === 0 ? (
                    <p className="p-6 text-center text-xs text-slate-500 dark:text-slate-400">
                      No unmatched sales rows.
                    </p>
                  ) : (
                    <table className="w-full text-left text-xs">
                      <thead className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/60 text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                        <tr>
                          <th className="px-3 py-2">L4 / Fallback Group</th>
                          <th className="px-3 py-2 text-right">Rows</th>
                          <th className="px-3 py-2 text-right">Target</th>
                          <th className="px-3 py-2 text-right">Sales</th>
                          <th className="px-3 py-2 text-right">% of Unmatched</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                        {dq.unmatchedByL4.map((g) => {
                          const sharePct =
                            dq.unmatchedSalesValue !== 0
                              ? (g.salesValue / dq.unmatchedSalesValue) * 100
                              : 0;
                          return (
                            <tr
                              key={g.groupName}
                              onClick={() => {
                                setUnmatchedL4Filter(g.groupName);
                                setUnmatchedSubView('raw');
                              }}
                              className="hover:bg-indigo-50/60 dark:hover:bg-indigo-950/40 cursor-pointer transition-colors"
                              title="Click to inspect raw rows in this group"
                            >
                              <td className="px-3 py-2 font-semibold text-slate-900 dark:text-slate-100">
                                {g.groupName}
                              </td>
                              <td className="px-3 py-2 text-right tabular-nums text-slate-600 dark:text-slate-300">
                                {g.rowCount.toLocaleString()}
                              </td>
                              <td className="px-3 py-2 text-right tabular-nums text-slate-700 dark:text-slate-300">
                                {formatCompactNumber(g.targetValue)}
                              </td>
                              <td className="px-3 py-2 text-right tabular-nums font-semibold text-slate-900 dark:text-slate-100">
                                {formatCompactNumber(g.salesValue)}
                              </td>
                              <td className="px-3 py-2 text-right tabular-nums text-slate-500 dark:text-slate-400">
                                {sharePct.toFixed(1)}%
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  )}
                </div>
              ) : (
                <div className="space-y-2.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <div className="relative flex-1 min-w-[200px]">
                      <Search className="h-3.5 w-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                      <input
                        type="text"
                        value={unmatchedSearch}
                        onChange={(e) => setUnmatchedSearch(e.target.value)}
                        placeholder="Search L1, position, L4, code, line, brand, or item..."
                        className="w-full h-8 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 pl-8 pr-3 text-xs text-slate-800 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:border-indigo-500"
                      />
                    </div>
                    {unmatchedL4Filter && (
                      <button
                        type="button"
                        onClick={() => setUnmatchedL4Filter(null)}
                        className="inline-flex items-center gap-1 h-8 rounded-lg border border-indigo-300 dark:border-indigo-700 bg-indigo-50 dark:bg-indigo-950/60 px-2.5 text-xs font-semibold text-indigo-700 dark:text-indigo-200 cursor-pointer"
                      >
                        Group: {unmatchedL4Filter}
                        <X className="h-3 w-3" />
                      </button>
                    )}
                  </div>

                  <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-x-auto">
                    <table className="w-full text-left text-[11px]">
                      <thead className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/60 font-semibold text-slate-600 dark:text-slate-300">
                        <tr>
                          <th className="px-2.5 py-2">L1Name</th>
                          <th className="px-2.5 py-2">Position / Code</th>
                          <th className="px-2.5 py-2">L4Name</th>
                          <th className="px-2.5 py-2">Line / Brand</th>
                          <th className="px-2.5 py-2 text-right">Target</th>
                          <th className="px-2.5 py-2 text-right">Sales</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                        {rawPageRows.map((r, i) => (
                          <tr key={`${r.l1PosName ?? r.employeeCode}-${r.itemName}-${i}`}>
                            <td className="px-2.5 py-1.5 text-slate-900 dark:text-slate-100 font-medium">
                              {r.l1Name || '—'}
                            </td>
                            <td className="px-2.5 py-1.5 font-mono text-slate-500 dark:text-slate-400">
                              {r.l1PosName || r.employeeCode || '—'}
                            </td>
                            <td className="px-2.5 py-1.5 text-slate-700 dark:text-slate-300">
                              {r.l4Name || '—'}
                            </td>
                            <td className="px-2.5 py-1.5 text-slate-600 dark:text-slate-400">
                              {[r.lineName, r.brandName].filter(Boolean).join(' · ') || '—'}
                            </td>
                            <td className="px-2.5 py-1.5 text-right tabular-nums text-slate-700 dark:text-slate-300">
                              {formatCompactNumber(r.targetValue)}
                            </td>
                            <td className="px-2.5 py-1.5 text-right tabular-nums font-semibold text-slate-900 dark:text-slate-100">
                              {formatCompactNumber(r.salesValue)}
                            </td>
                          </tr>
                        ))}
                        {rawPageRows.length === 0 && (
                          <tr>
                            <td
                              colSpan={6}
                              className="px-3 py-6 text-center text-slate-500 dark:text-slate-400"
                            >
                              No unmatched rows match your filter.
                            </td>
                          </tr>
                        )}
                      </tbody>
                    </table>
                  </div>
                  <Pagination
                    page={unmatchedPage}
                    pageCount={rawPageCount}
                    total={filteredUnmatchedRows.length}
                    onPageChange={setUnmatchedPage}
                  />
                </div>
              )}
            </>
          )}

          {tab === 'reps_no_sales' && (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center gap-2">
                <div className="relative flex-1 min-w-[200px]">
                  <Search className="h-3.5 w-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="text"
                    value={repSearch}
                    onChange={(e) => setRepSearch(e.target.value)}
                    placeholder="Search rep name, username, code, or line..."
                    className="w-full h-8 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 pl-8 pr-3 text-xs text-slate-800 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:border-indigo-500"
                  />
                </div>
                <div className="inline-flex rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-0.5">
                  {(
                    [
                      { id: 'all', label: 'All' },
                      { id: 'active', label: 'Active only' },
                      { id: 'vacant', label: 'Vacant only' },
                    ] as const
                  ).map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setRepStatusFilter(opt.id)}
                      className={cn(
                        'rounded-md px-2.5 py-1 text-[11px] font-semibold transition-colors cursor-pointer',
                        repStatusFilter === opt.id
                          ? 'bg-indigo-600 text-white'
                          : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800',
                      )}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/60 text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                    <tr>
                      <th className="px-3 py-2">Rep</th>
                      <th className="px-3 py-2">Emp1Code</th>
                      <th className="px-3 py-2">Lines</th>
                      <th className="px-3 py-2">Status</th>
                      <th className="px-3 py-2 text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {repsPageRows.map((rep) => {
                      const localHire = resolvedPair.isLatestStructureMonth
                        ? hiresByUsername[rep.positionUsername]
                        : undefined;
                      const isHired = Boolean(localHire && !localHire.archived);
                      return (
                        <tr key={rep.positionUsername}>
                          <td className="px-3 py-2">
                            <div className="font-semibold text-slate-900 dark:text-slate-100">
                              {isHired && localHire
                                ? localHire.employeeName
                                : rep.displayName}
                            </div>
                            <div className="text-[10.5px] font-mono text-slate-400">
                              {rep.positionUsername}
                            </div>
                          </td>
                          <td className="px-3 py-2 font-mono text-slate-600 dark:text-slate-300">
                            {rep.emp1Code || '—'}
                          </td>
                          <td className="px-3 py-2 text-slate-600 dark:text-slate-300">
                            {rep.lines.join(', ') || '—'}
                          </td>
                          <td className="px-3 py-2">
                            {isHired ? (
                              <span className="rounded-full bg-indigo-100 dark:bg-indigo-950/70 px-2 py-0.5 text-[10px] font-semibold text-indigo-800 dark:text-indigo-200">
                                New hire
                              </span>
                            ) : rep.isFileVacant ? (
                              <span className="rounded-full border border-dashed border-amber-500 bg-amber-100 dark:bg-amber-950/60 px-2 py-0.5 text-[10px] font-semibold text-amber-900 dark:text-amber-300">
                                Vacant
                              </span>
                            ) : (
                              <span className="rounded-full bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-800 px-2 py-0.5 text-[10px] font-semibold text-emerald-700 dark:text-emerald-300">
                                Active
                              </span>
                            )}
                          </td>
                          <td className="px-3 py-2 text-right">
                            <button
                              type="button"
                              onClick={() => {
                                closeDrawer();
                                jumpToNode(rep.positionUsername);
                              }}
                              className="inline-flex items-center gap-1 rounded-md border border-indigo-200 dark:border-indigo-800 bg-indigo-50 dark:bg-indigo-950/60 px-2 py-1 text-[11px] font-semibold text-indigo-700 dark:text-indigo-200 hover:bg-indigo-100 dark:hover:bg-indigo-900/60 cursor-pointer"
                            >
                              <ExternalLink className="h-3 w-3" />
                              View in tree
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                    {repsPageRows.length === 0 && (
                      <tr>
                        <td
                          colSpan={5}
                          className="px-3 py-6 text-center text-slate-500 dark:text-slate-400"
                        >
                          No reps match your filter.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
              <Pagination
                page={repPage}
                pageCount={repsPageCount}
                total={filteredRepsNoSales.length}
                onPageChange={setRepPage}
              />
            </div>
          )}

          {tab === 'shared_bricks' && (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="relative flex-1 min-w-[200px]">
                  <Search className="h-3.5 w-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="text"
                    value={brickSearch}
                    onChange={(e) => setBrickSearch(e.target.value)}
                    placeholder="Search line, brick, or rep..."
                    className="w-full h-8 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 pl-8 pr-3 text-xs text-slate-800 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:border-indigo-500"
                  />
                </div>
                <label className="inline-flex items-center gap-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 h-8 text-xs font-medium text-slate-700 dark:text-slate-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={notHundredOnly}
                    onChange={(e) => setNotHundredOnly(e.target.checked)}
                    className="rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
                  />
                  <span>Not 100% only ({sharedNot100Count})</span>
                </label>
              </div>

              <div className="space-y-2.5">
                {bricksPageRows.length === 0 ? (
                  <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 text-center text-xs text-slate-500 dark:text-slate-400">
                    No shared line-brick groups match your filter.
                  </div>
                ) : (
                  bricksPageRows.map((g) => (
                    <div
                      key={`${g.line}||${g.brickId}`}
                      className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3.5 space-y-2"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <span className="rounded bg-slate-100 dark:bg-slate-800 px-1.5 py-0.5 text-[10px] font-bold text-slate-700 dark:text-slate-300">
                              {g.line}
                            </span>
                            <span className="text-xs font-bold text-slate-900 dark:text-slate-100">
                              {g.brick}
                            </span>
                            <span className="text-[10.5px] font-mono text-slate-400">
                              #{g.brickId}
                            </span>
                          </div>
                        </div>
                        <span
                          className={cn(
                            'rounded-full px-2 py-0.5 text-[10.5px] font-bold tabular-nums',
                            g.sumsTo100
                              ? 'bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300'
                              : 'bg-amber-100 dark:bg-amber-950/60 border border-amber-300 dark:border-amber-700 text-amber-900 dark:text-amber-300',
                          )}
                        >
                          {(g.shareSum * 100).toFixed(1)}% ·{' '}
                          {g.sumsTo100 ? 'Sums to 100%' : '≠ 100%'}
                        </span>
                      </div>
                      <ul className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
                        {g.positions.map((p, idx) => (
                          <li
                            key={`${p.positionUsername}-${idx}`}
                            className="flex items-center justify-between gap-2 py-1.5"
                          >
                            <div className="min-w-0 truncate">
                              <span className="font-medium text-slate-800 dark:text-slate-200">
                                {p.displayName}
                              </span>{' '}
                              <span className="text-[10.5px] font-mono text-slate-400">
                                ({p.positionUsername})
                              </span>
                            </div>
                            <div className="flex items-center gap-2 shrink-0">
                              <span className="font-semibold tabular-nums text-slate-700 dark:text-slate-300">
                                {(p.share * 100).toFixed(1)}%
                              </span>
                              <button
                                type="button"
                                onClick={() => {
                                  closeDrawer();
                                  jumpToNode(p.positionUsername);
                                }}
                                className="inline-flex items-center gap-1 rounded border border-indigo-200 dark:border-indigo-800 bg-indigo-50 dark:bg-indigo-950/60 px-1.5 py-0.5 text-[10.5px] font-semibold text-indigo-700 dark:text-indigo-200 hover:bg-indigo-100 dark:hover:bg-indigo-900/60 cursor-pointer"
                              >
                                View
                              </button>
                            </div>
                          </li>
                        ))}
                      </ul>
                    </div>
                  ))
                )}
              </div>
              <Pagination
                page={brickPage}
                pageCount={bricksPageCount}
                total={filteredSharedBricks.length}
                onPageChange={setBrickPage}
              />
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

function StatBox({
  label,
  value,
  tone = 'default',
}: {
  label: string;
  value: string;
  tone?: 'default' | 'muted' | 'emerald' | 'amber';
}) {
  const toneClass =
    tone === 'emerald'
      ? 'border-emerald-200 dark:border-emerald-800/70 bg-emerald-50/70 dark:bg-emerald-950/40'
      : tone === 'amber'
        ? 'border-amber-300 dark:border-amber-700/80 bg-amber-50/80 dark:bg-amber-950/40'
        : tone === 'muted'
          ? 'border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/40'
          : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900';

  return (
    <div className={cn('rounded-lg border px-2.5 py-2 min-w-0', toneClass)}>
      <span className="block text-[10px] font-medium text-slate-500 dark:text-slate-400 truncate">
        {label}
      </span>
      <span className="mt-0.5 block text-xs font-bold text-slate-900 dark:text-slate-100 tabular-nums truncate">
        {value}
      </span>
    </div>
  );
}

function ValueMatchCard({
  label,
  total,
  matched,
  unmatched,
  matchedPct,
}: {
  label: string;
  total: number;
  matched: number;
  unmatched: number;
  matchedPct: number | null;
}) {
  return (
    <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 p-3 space-y-1.5 text-xs">
      <div className="flex items-center justify-between gap-2">
        <span className="font-semibold text-slate-700 dark:text-slate-300">
          {label}
        </span>
        <span className="rounded-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 px-2 py-0.5 text-[10.5px] font-bold text-indigo-700 dark:text-indigo-300 tabular-nums">
          {matchedPct !== null ? `${matchedPct.toFixed(1)}% matched` : '—'}
        </span>
      </div>
      <div className="flex justify-between text-[11px] tabular-nums">
        <span className="text-slate-500 dark:text-slate-400">Total</span>
        <span className="font-semibold text-slate-900 dark:text-slate-100">
          {formatExactEgp(total)}
        </span>
      </div>
      <div className="flex justify-between text-[11px] tabular-nums">
        <span className="text-emerald-700 dark:text-emerald-400">Matched</span>
        <span className="font-medium text-emerald-800 dark:text-emerald-300">
          {formatExactEgp(matched)}
        </span>
      </div>
      <div className="flex justify-between text-[11px] tabular-nums">
        <span className="text-amber-700 dark:text-amber-400">Unmatched</span>
        <span className="font-medium text-amber-800 dark:text-amber-300">
          {formatExactEgp(unmatched)}
        </span>
      </div>
    </div>
  );
}

function Pagination({
  page,
  pageCount,
  total,
  onPageChange,
}: {
  page: number;
  pageCount: number;
  total: number;
  onPageChange: (next: number) => void;
}) {
  if (total === 0 || pageCount <= 1) return null;
  return (
    <div className="flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400 pt-1">
      <span className="tabular-nums">
        Page <strong className="text-slate-800 dark:text-slate-200">{page + 1}</strong> of{' '}
        <strong className="text-slate-800 dark:text-slate-200">{pageCount}</strong> ({total.toLocaleString()} items)
      </span>
      <div className="flex items-center gap-1">
        <button
          type="button"
          disabled={page === 0}
          onClick={() => onPageChange(Math.max(0, page - 1))}
          aria-label="Previous page"
          className="inline-flex items-center justify-center h-7 w-7 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-40 cursor-pointer"
        >
          <ChevronLeft className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          disabled={page >= pageCount - 1}
          onClick={() => onPageChange(Math.min(pageCount - 1, page + 1))}
          aria-label="Next page"
          className="inline-flex items-center justify-center h-7 w-7 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-40 cursor-pointer"
        >
          <ChevronRight className="h-3.5 w-3.5" />
        </button>
      </div>
    </div>
  );
}

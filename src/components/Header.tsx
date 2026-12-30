import { useRef, type ChangeEvent } from 'react';
import {
  AlertTriangle,
  Calendar,
  Download,
  History,
  Loader2,
  Moon,
  ShieldCheck,
  Sun,
  Upload,
  Users,
} from 'lucide-react';
import { LEVEL_ORDER } from '../config/sfuConfig.ts';
import { formatMonthLabel, NO_SALES_OVERRIDE } from '../domain/monthArchive.ts';
import { useSfuStore, type UploadKind } from '../store/sfuStore.ts';
import { cn } from '../utils/formatters.ts';
import { DataManagerPopover } from './DataManagerPopover.tsx';
import { LineMultiSelect } from './LineMultiSelect.tsx';
import { SearchAutocomplete } from './SearchAutocomplete.tsx';
import { SyncStatusControls } from './SyncStatusControls.tsx';

export function Header() {
  const structureInputRef = useRef<HTMLInputElement | null>(null);
  const salesInputRef = useRef<HTMLInputElement | null>(null);

  const isUploading = useSfuStore((s) => s.isUploading);
  const uploadMessage = useSfuStore((s) => s.uploadMessage);
  const backendMode = useSfuStore((s) => s.backendMode);
  const viewMode = useSfuStore((s) => s.viewMode);
  const role = useSfuStore((s) => s.role);
  const structureMonths = useSfuStore((s) => s.structureMonths);
  const salesMonths = useSfuStore((s) => s.salesMonths);
  const resolvedPair = useSfuStore((s) => s.resolvedPair);
  const salesMonthOverride = useSfuStore((s) => s.salesMonthOverride);
  const dataset = useSfuStore((s) => s.dataset);
  const metrics = useSfuStore((s) => s.metrics);
  const hiresByUsername = useSfuStore((s) => s.hiresByUsername);
  const remoteHires = useSfuStore((s) => s.remoteHires);
  const hireConflicts = useSfuStore((s) => s.hireConflicts);
  const liveHireConflicts = useSfuStore((s) => s.liveHireConflicts);
  const selectedLines = useSfuStore((s) => s.selectedLines);
  const focusedLevel = useSfuStore((s) => s.focusedLevel);
  const theme = useSfuStore((s) => s.theme);

  const isLive = backendMode === 'live';
  const isPreview = isLive && viewMode === 'preview';
  const isViewer = isLive && role === 'viewer';

  const startUpload = useSfuStore((s) => s.startUpload);
  const selectStructureMonth = useSfuStore((s) => s.selectStructureMonth);
  const setSalesMonthOverride = useSfuStore((s) => s.setSalesMonthOverride);
  const toggleLine = useSfuStore((s) => s.toggleLine);
  const setSelectedLines = useSfuStore((s) => s.setSelectedLines);
  const clearLines = useSfuStore((s) => s.clearLines);
  const setFocusedLevel = useSfuStore((s) => s.setFocusedLevel);
  const jumpToNode = useSfuStore((s) => s.jumpToNode);
  const setConflictModalOpen = useSfuStore((s) => s.setConflictModalOpen);
  const setHiresDrawerOpen = useSfuStore((s) => s.setHiresDrawerOpen);
  const setDqDrawerOpen = useSfuStore((s) => s.setDqDrawerOpen);
  const setExportModalOpen = useSfuStore((s) => s.setExportModalOpen);
  const toggleTheme = useSfuStore((s) => s.toggleTheme);

  const allHires = Object.values(hiresByUsername);
  const activeHireCount = isLive
    ? remoteHires.filter((h) => h.status === 'active').length
    : allHires.filter((h) => !h.archived).length;
  const hasArchivedHires = isLive
    ? remoteHires.some((h) => h.status !== 'active')
    : allHires.some((h) => Boolean(h.archived));
  const visibleConflictCount = isLive
    ? isPreview || isViewer
      ? 0
      : liveHireConflicts.length
    : resolvedPair.isLatestStructureMonth
      ? hireConflicts.length
      : 0;

  const dqAlertCount = dataset
    ? (dataset.dataQuality.monthMismatch ? 1 : 0) +
      (dataset.dataQuality.unmatchedSalesRows.length > 0 ? 1 : 0) +
      (dataset.dataQuality.repsWithNoSales.length > 0 ? 1 : 0) +
      (dataset.dataQuality.sharedLineBricks.some((g) => !g.sumsTo100) ? 1 : 0)
    : 0;

  const handleFileChange = (kind: UploadKind) => (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    void startUpload(kind, file);
  };

  const salesSelectValue = salesMonthOverride ?? '';
  const autoSalesLabel =
    resolvedPair.activeStructureMonth &&
    salesMonths.some((s) => s.month === resolvedPair.activeStructureMonth)
      ? `Auto (${formatMonthLabel(resolvedPair.activeStructureMonth)})`
      : salesMonths[0]
        ? `Auto (${formatMonthLabel(salesMonths[0].month)})`
        : 'Auto (None)';

  return (
    <header className="shrink-0 border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 z-30">
      {/* Primary top bar */}
      <div className="flex flex-wrap items-center justify-between gap-2.5 px-4 py-2.5 border-b border-slate-100 dark:border-slate-800">
        <div className="flex items-center gap-3 min-w-0 flex-wrap">
          <div className="flex items-center gap-2 shrink-0">
            <img
              src="/hpg-logo.jpg"
              alt="Hefny Pharma Group logo"
              className="h-9 w-9 shrink-0 rounded-lg bg-white object-contain p-0.5 border border-slate-200 dark:border-slate-700 shadow-xs"
            />
            <div>
              <h1 className="text-sm font-bold text-slate-900 dark:text-slate-100 leading-tight">
                Sales Force Utilization
              </h1>
              <p className="text-[10px] text-slate-500 dark:text-slate-400 leading-tight">
                {isLive
                  ? 'SFE Development Team'
                  : 'Egypt Pharma SFE · Browser-Local App'}
              </p>
            </div>
          </div>

          {dataset && (
            <div className="flex items-center gap-1.5 flex-wrap">
              <span className="inline-flex items-center gap-1 rounded-full border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-2.5 py-0.5 text-[11px] font-medium text-slate-700 dark:text-slate-300">
                <Calendar className="h-3 w-3 text-slate-400" />
                Structure:{' '}
                <strong className="text-slate-900 dark:text-slate-100">
                  {resolvedPair.activeStructureMonth
                    ? formatMonthLabel(resolvedPair.activeStructureMonth)
                    : '—'}
                </strong>
              </span>

              <span
                className={cn(
                  'inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-medium',
                  resolvedPair.activeSalesMonth
                    ? 'border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-300'
                    : 'border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-800/60 text-slate-500 dark:text-slate-400',
                )}
              >
                Sales:{' '}
                <strong className="text-slate-900 dark:text-slate-100">
                  {resolvedPair.activeSalesMonth
                    ? formatMonthLabel(resolvedPair.activeSalesMonth)
                    : 'None'}
                </strong>
                {resolvedPair.salesPairingMode === 'fallback' && (
                  <span className="text-[10px] text-amber-700 dark:text-amber-400">
                    (latest)
                  </span>
                )}
                {resolvedPair.salesPairingMode === 'override' && (
                  <span className="text-[10px] text-indigo-700 dark:text-indigo-400">
                    (manual)
                  </span>
                )}
              </span>

              {resolvedPair.monthMismatch && (
                <span
                  className="inline-flex items-center gap-1 rounded-full border border-amber-300 dark:border-amber-700 bg-amber-50 dark:bg-amber-950/60 px-2.5 py-0.5 text-[11px] font-semibold text-amber-800 dark:text-amber-200"
                  title="Structure and Sales files are from different months."
                >
                  <AlertTriangle className="h-3 w-3" />
                  Month mismatch
                </span>
              )}

              {!resolvedPair.isLatestStructureMonth && (
                <span
                  className="inline-flex items-center gap-1 rounded-full border border-indigo-200 dark:border-indigo-800 bg-indigo-50 dark:bg-indigo-950/60 px-2.5 py-0.5 text-[11px] font-medium text-indigo-700 dark:text-indigo-200"
                  title="Viewing an archived historical month. Local hires only apply to the latest uploaded structure month."
                >
                  <History className="h-3 w-3" />
                  Historical (read-only)
                </span>
              )}
            </div>
          )}
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          {isUploading && (
            <span className="inline-flex items-center gap-1.5 text-xs text-indigo-700 dark:text-indigo-200 bg-indigo-50 dark:bg-indigo-950/60 border border-indigo-200 dark:border-indigo-800 rounded-lg px-2.5 h-8">
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
              <span className="max-w-[200px] truncate">
                {uploadMessage ?? 'Parsing...'}
              </span>
            </span>
          )}

          <input
            ref={structureInputRef}
            type="file"
            accept=".xlsx,.xls"
            onChange={handleFileChange('structure')}
            className="hidden"
            data-testid="header-structure-input"
          />
          <input
            ref={salesInputRef}
            type="file"
            accept=".xlsx,.xls"
            onChange={handleFileChange('sales')}
            className="hidden"
            data-testid="header-sales-input"
          />

          <button
            type="button"
            disabled={isUploading}
            onClick={() => structureInputRef.current?.click()}
            className="inline-flex items-center gap-1.5 h-8 rounded-lg bg-indigo-600 px-3 text-xs font-semibold text-white hover:bg-indigo-700 transition-colors cursor-pointer disabled:opacity-50 whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
          >
            <Upload className="h-3.5 w-3.5" />
            {isLive ? 'Preview Structure' : 'Upload Structure'}
          </button>

          <button
            type="button"
            disabled={isUploading}
            onClick={() => salesInputRef.current?.click()}
            className="inline-flex items-center gap-1.5 h-8 rounded-lg border border-indigo-300 dark:border-indigo-700 bg-indigo-50 dark:bg-indigo-950/60 px-3 text-xs font-semibold text-indigo-700 dark:text-indigo-200 hover:bg-indigo-100 dark:hover:bg-indigo-900/60 transition-colors cursor-pointer disabled:opacity-50 whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
          >
            <Upload className="h-3.5 w-3.5" />
            {isLive ? 'Preview Sales' : 'Upload Sales'}
          </button>

          {visibleConflictCount > 0 && (
            <button
              type="button"
              onClick={() => setConflictModalOpen(true)}
              className="inline-flex items-center gap-1.5 h-8 rounded-lg border border-amber-400 dark:border-amber-600 bg-amber-100 dark:bg-amber-950/70 px-2.5 text-xs font-semibold text-amber-950 dark:text-amber-200 hover:bg-amber-200 dark:hover:bg-amber-900/70 transition-colors cursor-pointer whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500"
              title="Resolve hire conflicts"
            >
              <AlertTriangle className="h-3.5 w-3.5 text-amber-700 dark:text-amber-400" />
              <span>Conflicts</span>
              <span className="rounded-full bg-amber-600 px-1.5 py-0.5 text-[10px] font-bold text-white tabular-nums leading-none">
                {visibleConflictCount}
              </span>
            </button>
          )}

          {dataset && (
            <button
              type="button"
              onClick={() => setDqDrawerOpen(true)}
              className="inline-flex items-center gap-1.5 h-8 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 transition-colors cursor-pointer whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
            >
              <ShieldCheck className="h-3.5 w-3.5 text-amber-600 dark:text-amber-400" />
              <span>Data Quality</span>
              {dqAlertCount > 0 && (
                <span className="rounded-full bg-amber-100 dark:bg-amber-950/80 border border-amber-300 dark:border-amber-700 px-1.5 py-0.5 text-[10px] font-bold text-amber-900 dark:text-amber-300 tabular-nums leading-none">
                  {dqAlertCount}
                </span>
              )}
            </button>
          )}

          <button
            type="button"
            onClick={() => setHiresDrawerOpen(true)}
            className="relative inline-flex items-center gap-1.5 h-8 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 transition-colors cursor-pointer whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
          >
            <Users className="h-3.5 w-3.5 text-indigo-600 dark:text-indigo-400" />
            <span>Hires</span>
            {activeHireCount > 0 && (
              <span className="rounded-full bg-indigo-100 dark:bg-indigo-950/80 px-1.5 py-0.5 text-[10px] font-semibold text-indigo-700 dark:text-indigo-300 tabular-nums leading-none">
                {activeHireCount}
              </span>
            )}
            {hasArchivedHires && (
              <span
                className="h-1.5 w-1.5 rounded-full bg-slate-400"
                title="Contains archived hires"
              />
            )}
          </button>

          {!isLive && <DataManagerPopover />}

          <button
            type="button"
            onClick={() => setExportModalOpen(true)}
            className="inline-flex items-center gap-1.5 h-8 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 transition-colors cursor-pointer whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
          >
            <Download className="h-3.5 w-3.5 text-slate-500 dark:text-slate-400" />
            <span>Export</span>
          </button>

          <button
            type="button"
            onClick={toggleTheme}
            aria-label={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
            aria-pressed={theme === 'dark'}
            title={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
            className="inline-flex items-center justify-center h-8 w-8 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-amber-300 hover:bg-slate-50 dark:hover:bg-slate-700 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
          >
            {theme === 'dark' ? (
              <Sun className="h-3.5 w-3.5" />
            ) : (
              <Moon className="h-3.5 w-3.5" />
            )}
          </button>
        </div>
      </div>

      {/* Filter bar */}
      {dataset && metrics && (
        <div className="flex flex-wrap items-center gap-2.5 px-4 py-2 bg-white dark:bg-slate-900">
          {/* Month selector beside Line filter (hidden in live mode) */}
          {!isLive && (
            <div className="flex items-center gap-1.5">
              <label
                htmlFor="month-selector"
                className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 uppercase tracking-wide"
              >
                Month
              </label>
              <select
                id="month-selector"
                value={resolvedPair.activeStructureMonth ?? ''}
                onChange={(e) => void selectStructureMonth(e.target.value)}
                className="h-8 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2 text-xs font-medium text-slate-800 dark:text-slate-100 focus:outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20 cursor-pointer"
              >
                {structureMonths.map((s) => (
                  <option key={s.month} value={s.month}>
                    {formatMonthLabel(s.month)} ({s.month})
                  </option>
                ))}
              </select>
            </div>
          )}

          {/* Line multi-select */}
          <LineMultiSelect
            availableLines={dataset.availableLines}
            selectedLines={selectedLines}
            onToggleLine={toggleLine}
            onSelectAll={setSelectedLines}
            onClear={clearLines}
          />

          {/* Optional Sales month override (hidden in live mode) */}
          {!isLive && salesMonths.length > 0 && (
            <div className="flex items-center gap-1.5">
              <label
                htmlFor="sales-override-selector"
                className="text-[11px] font-medium text-slate-500 dark:text-slate-400"
              >
                Sales pair
              </label>
              <select
                id="sales-override-selector"
                value={salesSelectValue}
                onChange={(e) =>
                  void setSalesMonthOverride(
                    e.target.value === '' ? null : e.target.value,
                  )
                }
                className="h-8 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-2 text-xs text-slate-700 dark:text-slate-200 focus:outline-none focus:border-indigo-500 cursor-pointer"
              >
                <option value="">{autoSalesLabel}</option>
                {salesMonths.map((s) => (
                  <option key={s.month} value={s.month}>
                    {formatMonthLabel(s.month)} ({s.month})
                  </option>
                ))}
                <option value={NO_SALES_OVERRIDE}>No sales data</option>
              </select>
            </div>
          )}

          <div className="h-5 w-px bg-slate-200 dark:bg-slate-700 hidden md:block" />

          {/* Level filter pills */}
          <div
            role="group"
            aria-label="Focus level"
            className="inline-flex items-center rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 p-0.5"
          >
            <button
              type="button"
              onClick={() => setFocusedLevel(null)}
              className={cn(
                'h-7 rounded-md px-2 text-[11px] font-semibold transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500',
                focusedLevel === null
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                  : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white',
              )}
            >
              All
            </button>
            {LEVEL_ORDER.map((lvl) => {
              const active = focusedLevel === lvl;
              return (
                <button
                  key={lvl}
                  type="button"
                  onClick={() => setFocusedLevel(lvl)}
                  className={cn(
                    'h-7 rounded-md px-2 text-[11px] font-semibold transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500',
                    active
                      ? 'bg-indigo-600 text-white shadow-xs'
                      : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white',
                  )}
                >
                  {lvl}
                </button>
              );
            })}
          </div>

          <SyncStatusControls />

          {/* Search autocomplete pushed right */}
          <div className="flex-1 flex justify-end min-w-[200px]">
            <SearchAutocomplete
              dataset={dataset}
              nodeMetricsById={metrics.nodeMetricsById}
              includedNodeIds={metrics.includedNodeIds}
              onJumpToNode={jumpToNode}
            />
          </div>
        </div>
      )}
    </header>
  );
}

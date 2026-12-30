import { useEffect, useRef, useState, type ChangeEvent } from 'react';
import {
  AlertTriangle,
  Calendar,
  ChevronDown,
  Download,
  FileSpreadsheet,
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
  const uploadMenuRef = useRef<HTMLDivElement | null>(null);
  const [uploadMenuOpen, setUploadMenuOpen] = useState(false);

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

  useEffect(() => {
    if (isUploading) {
      setUploadMenuOpen(false);
    }
  }, [isUploading]);

  useEffect(() => {
    if (!uploadMenuOpen) return;
    const handlePointerDown = (e: MouseEvent) => {
      if (
        uploadMenuRef.current &&
        !uploadMenuRef.current.contains(e.target as Node)
      ) {
        setUploadMenuOpen(false);
      }
    };
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setUploadMenuOpen(false);
      }
    };
    window.addEventListener('mousedown', handlePointerDown);
    window.addEventListener('keydown', handleKey);
    return () => {
      window.removeEventListener('mousedown', handlePointerDown);
      window.removeEventListener('keydown', handleKey);
    };
  }, [uploadMenuOpen]);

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
      <div
        data-testid="header-primary-bar"
        className="flex items-center justify-between gap-2 flex-nowrap px-4 py-1.5 border-b border-slate-100 dark:border-slate-800"
      >
        <div className="flex items-center gap-2.5 min-w-0 flex-nowrap">
          <div className="flex items-center gap-2 shrink-0">
            <img
              src="/hpg-logo.jpg"
              alt="Hefny Pharma Group logo"
              className="h-8 w-8 shrink-0 rounded-lg bg-white object-contain p-0.5 border border-slate-200 dark:border-slate-700 shadow-xs"
            />
            <div className="min-w-0">
              <h1 className="text-sm font-bold text-slate-900 dark:text-slate-100 leading-tight whitespace-nowrap">
                Sales Force Utilization
              </h1>
              <p className="text-[10px] text-slate-500 dark:text-slate-400 leading-tight whitespace-nowrap">
                {isLive
                  ? 'SFE Development Team'
                  : 'Egypt Pharma SFE · Browser-Local App'}
              </p>
            </div>
          </div>

          {dataset && (
            <div className="flex items-center gap-1.5 flex-nowrap min-w-0">
              <span className="shrink-0 whitespace-nowrap inline-flex items-center gap-1 rounded-full border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-2 py-0.5 text-[11px] font-medium text-slate-700 dark:text-slate-300">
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
                  'shrink-0 whitespace-nowrap inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-medium',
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
                  className="shrink-0 whitespace-nowrap inline-flex items-center gap-1 rounded-full border border-amber-300 dark:border-amber-700 bg-amber-50 dark:bg-amber-950/60 px-2 py-0.5 text-[11px] font-semibold text-amber-800 dark:text-amber-200"
                  title="Structure and Sales files are from different months."
                >
                  <AlertTriangle className="h-3 w-3" />
                  Month mismatch
                </span>
              )}

              {!resolvedPair.isLatestStructureMonth && (
                <span
                  className="shrink-0 whitespace-nowrap inline-flex items-center gap-1 rounded-full border border-indigo-200 dark:border-indigo-800 bg-indigo-50 dark:bg-indigo-950/60 px-2 py-0.5 text-[11px] font-medium text-indigo-700 dark:text-indigo-200"
                  title="Viewing an archived historical month. Local hires only apply to the latest uploaded structure month."
                >
                  <History className="h-3 w-3" />
                  <span>Historical</span>
                  <span className="hidden xl:inline">(read-only)</span>
                </span>
              )}
            </div>
          )}
        </div>

        <div className="flex items-center gap-1.5 shrink-0 flex-nowrap">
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

          <div ref={uploadMenuRef} className="relative shrink-0">
            <button
              type="button"
              disabled={isUploading}
              onClick={() => setUploadMenuOpen((v) => !v)}
              aria-expanded={uploadMenuOpen}
              aria-haspopup="menu"
              title={
                isUploading
                  ? (uploadMessage ?? 'Parsing Excel workbook...')
                  : isLive
                    ? 'Preview Excel files in memory'
                    : 'Upload Structure or Sales Excel file'
              }
              className="inline-flex items-center gap-1.5 h-7 rounded-lg bg-indigo-600 px-2.5 text-[11px] font-semibold text-white hover:bg-indigo-700 transition-colors cursor-pointer disabled:opacity-50 whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
            >
              {isUploading ? (
                <>
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  <span>Parsing...</span>
                </>
              ) : (
                <>
                  <Upload className="h-3.5 w-3.5" />
                  <span>{isLive ? 'Preview' : 'Upload'}</span>
                  <ChevronDown className="h-3 w-3 opacity-80" />
                </>
              )}
            </button>

            {uploadMenuOpen && !isUploading && (
              <div
                role="menu"
                aria-label={isLive ? 'Preview Excel files' : 'Upload Excel files'}
                className="absolute right-0 top-full mt-1.5 z-50 w-56 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-lg p-1.5 text-xs"
              >
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setUploadMenuOpen(false);
                    structureInputRef.current?.click();
                  }}
                  className="w-full flex items-start gap-2 rounded-lg px-2.5 py-2 text-left hover:bg-indigo-50 dark:hover:bg-indigo-950/60 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
                >
                  <FileSpreadsheet className="h-4 w-4 text-indigo-600 dark:text-indigo-400 shrink-0 mt-0.5" />
                  <div className="min-w-0">
                    <p className="font-semibold text-slate-900 dark:text-slate-100 leading-tight">
                      {isLive ? 'Preview Structure' : 'Upload Structure'}
                    </p>
                    <p className="text-[10px] text-slate-500 dark:text-slate-400 mt-0.5">
                      FFAllocation (.xlsx / .xls)
                    </p>
                  </div>
                </button>
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setUploadMenuOpen(false);
                    salesInputRef.current?.click();
                  }}
                  className="w-full flex items-start gap-2 rounded-lg px-2.5 py-2 text-left hover:bg-indigo-50 dark:hover:bg-indigo-950/60 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
                >
                  <FileSpreadsheet className="h-4 w-4 text-indigo-600 dark:text-indigo-400 shrink-0 mt-0.5" />
                  <div className="min-w-0">
                    <p className="font-semibold text-slate-900 dark:text-slate-100 leading-tight">
                      {isLive ? 'Preview Sales' : 'Upload Sales'}
                    </p>
                    <p className="text-[10px] text-slate-500 dark:text-slate-400 mt-0.5">
                      Raw Data (.xlsx / .xls)
                    </p>
                  </div>
                </button>
              </div>
            )}
          </div>

          {visibleConflictCount > 0 && (
            <button
              type="button"
              onClick={() => setConflictModalOpen(true)}
              className="shrink-0 inline-flex items-center gap-1 h-7 rounded-lg border border-amber-400 dark:border-amber-600 bg-amber-100 dark:bg-amber-950/70 px-2 text-[11px] font-semibold text-amber-950 dark:text-amber-200 hover:bg-amber-200 dark:hover:bg-amber-900/70 transition-colors cursor-pointer whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500"
              title="Resolve hire conflicts"
            >
              <AlertTriangle className="h-3.5 w-3.5 text-amber-700 dark:text-amber-400" />
              <span className="sr-only xl:not-sr-only">Conflicts</span>
              <span className="rounded-full bg-amber-600 px-1.5 py-0.5 text-[10px] font-bold text-white tabular-nums leading-none">
                {visibleConflictCount}
              </span>
            </button>
          )}

          {dataset && (
            <button
              type="button"
              onClick={() => setDqDrawerOpen(true)}
              title="Data Quality"
              className="shrink-0 inline-flex items-center gap-1 h-7 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2 text-[11px] font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 transition-colors cursor-pointer whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
            >
              <ShieldCheck className="h-3.5 w-3.5 text-amber-600 dark:text-amber-400" />
              <span className="sr-only xl:not-sr-only">Data Quality</span>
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
            title="Hires"
            className="relative shrink-0 inline-flex items-center gap-1 h-7 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2 text-[11px] font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 transition-colors cursor-pointer whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
          >
            <Users className="h-3.5 w-3.5 text-indigo-600 dark:text-indigo-400" />
            <span className="sr-only xl:not-sr-only">Hires</span>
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
            title="Export"
            className="shrink-0 inline-flex items-center gap-1 h-7 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2 text-[11px] font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 transition-colors cursor-pointer whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
          >
            <Download className="h-3.5 w-3.5 text-slate-500 dark:text-slate-400" />
            <span className="sr-only xl:not-sr-only">Export</span>
          </button>

          <button
            type="button"
            onClick={toggleTheme}
            aria-label={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
            aria-pressed={theme === 'dark'}
            title={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
            className="shrink-0 inline-flex items-center justify-center h-7 w-7 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-amber-300 hover:bg-slate-50 dark:hover:bg-slate-700 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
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

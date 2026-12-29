import { useCallback, useEffect, useMemo, useRef, useState, type ChangeEvent } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  Info,
  ShieldAlert,
  Upload,
  X,
} from 'lucide-react';
import {
  buildHiresExportWorkbook,
  buildUtilizationSnapshotWorkbook,
  downloadWorkbook,
  parseHiresImportBuffer,
  type HiresImportMode,
} from '../domain/excelExportImport.ts';
import { formatMonthLabel } from '../domain/monthArchive.ts';
import { useDialogA11y } from '../hooks/useDialogA11y.ts';
import { useSfuStore } from '../store/sfuStore.ts';
import { cn } from '../utils/formatters.ts';

export function ExportImportModal() {
  const backendMode = useSfuStore((s) => s.backendMode);
  const role = useSfuStore((s) => s.role);
  const remoteHires = useSfuStore((s) => s.remoteHires);
  const exportModalOpen = useSfuStore((s) => s.exportModalOpen);
  const hiresByUsername = useSfuStore((s) => s.hiresByUsername);
  const dataset = useSfuStore((s) => s.dataset);
  const metrics = useSfuStore((s) => s.metrics);
  const selectedLines = useSfuStore((s) => s.selectedLines);
  const resolvedPair = useSfuStore((s) => s.resolvedPair);
  const setExportModalOpen = useSfuStore((s) => s.setExportModalOpen);
  const importHires = useSfuStore((s) => s.importHires);

  const isLive = backendMode === 'live';
  const isViewer = isLive && role === 'viewer';

  const dialogRef = useRef<HTMLDivElement | null>(null);
  const importInputRef = useRef<HTMLInputElement | null>(null);

  const closeModal = useCallback(() => setExportModalOpen(false), [setExportModalOpen]);
  useDialogA11y(exportModalOpen, dialogRef, closeModal);

  const [includeSalaries, setIncludeSalaries] = useState(true);
  const [includeArchived, setIncludeArchived] = useState(true);

  const [importMode, setImportMode] = useState<HiresImportMode>('merge');
  const [pendingBuffer, setPendingBuffer] = useState<ArrayBuffer | null>(null);
  const [pendingFileName, setPendingFileName] = useState<string | null>(null);
  const [importError, setImportError] = useState<string | null>(null);
  const [importSuccess, setImportSuccess] = useState<string | null>(null);
  const [isImporting, setIsImporting] = useState(false);

  useEffect(() => {
    if (!exportModalOpen) {
      setPendingBuffer(null);
      setPendingFileName(null);
      setImportError(null);
      setImportSuccess(null);
      setImportMode('merge');
    }
  }, [exportModalOpen]);

  const allHires = useMemo(() => {
    if (isLive) {
      return remoteHires.map((r) => ({
        positionUsername: r.positionUsername,
        level: r.level,
        employeeName: r.employeeName,
        hiringDate: r.hiringDate,
        salaryEgp: r.salaryEGP ?? 0,
        yearsOfExperience: r.yearsOfExperience,
        createdAt: r.createdAt,
        updatedAt: r.updatedAt,
        archived: r.status !== 'active',
      }));
    }
    return Object.values(hiresByUsername);
  }, [isLive, remoteHires, hiresByUsername]);
  const activeCount = useMemo(
    () => allHires.filter((h) => !h.archived).length,
    [allHires],
  );
  const archivedCount = allHires.length - activeCount;
  const exportableCount = includeArchived ? allHires.length : activeCount;

  const previewResult = useMemo(() => {
    if (!pendingBuffer) return { preview: null, error: null };
    try {
      const preview = parseHiresImportBuffer(
        pendingBuffer,
        hiresByUsername,
        importMode,
      );
      return { preview, error: null };
    } catch (err) {
      return {
        preview: null,
        error: err instanceof Error ? err.message : 'Failed to parse hires file.',
      };
    }
  }, [pendingBuffer, hiresByUsername, importMode]);

  if (!exportModalOpen) return null;

  const handleExportHires = () => {
    const effectiveIncludeSalaries = isViewer ? false : includeSalaries;
    const wb = buildHiresExportWorkbook(allHires, {
      includeSalaries: effectiveIncludeSalaries,
      includeArchived,
    });
    const suffix = effectiveIncludeSalaries ? 'with_salaries' : 'no_salaries';
    const stamp = new Date().toISOString().slice(0, 10);
    downloadWorkbook(wb, `SFU_Hires_${suffix}_${stamp}.xlsx`);
  };

  const handleImportFileChange = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setImportError(null);
    setImportSuccess(null);
    try {
      const buffer = await file.arrayBuffer();
      // Validate immediately so errors show right away
      parseHiresImportBuffer(buffer, hiresByUsername, importMode);
      setPendingBuffer(buffer);
      setPendingFileName(file.name);
    } catch (err) {
      setPendingBuffer(null);
      setPendingFileName(null);
      setImportError(
        err instanceof Error ? err.message : 'Could not read Excel file.',
      );
    }
  };

  const handleConfirmImport = async () => {
    const preview = previewResult.preview;
    if (!preview || preview.validRows.length === 0) return;
    setIsImporting(true);
    setImportError(null);
    try {
      await importHires(
        preview.validRows.map((r) => r.record),
        importMode,
      );
      const count = preview.validRows.length;
      const skipped = preview.errorRows.length;
      setPendingBuffer(null);
      setPendingFileName(null);
      setImportSuccess(
        `Imported ${count} ${count === 1 ? 'hire' : 'hires'} (${importMode === 'replace' ? 'replace all' : 'merge'})${skipped > 0 ? `; ${skipped} flagged row(s) skipped` : ''}.`,
      );
    } catch (err) {
      setImportError(err instanceof Error ? err.message : 'Import failed.');
    } finally {
      setIsImporting(false);
    }
  };

  const handleExportSnapshot = () => {
    if (!dataset || !metrics) return;
    const wb = buildUtilizationSnapshotWorkbook(
      dataset,
      metrics,
      selectedLines,
      resolvedPair,
    );
    const monthTag = resolvedPair.activeStructureMonth ?? 'snapshot';
    const scopeTag =
      selectedLines.length === 0 ? 'all_lines' : `${selectedLines.length}_lines`;
    downloadWorkbook(wb, `SFU_Utilization_${monthTag}_${scopeTag}.xlsx`);
  };

  const preview = previewResult.preview;
  const displayImportError = importError ?? previewResult.error;
  const addCount = preview
    ? preview.validRows.filter((r) => r.action === 'add').length
    : 0;
  const updateCount = preview
    ? preview.validRows.filter((r) => r.action === 'update').length
    : 0;
  const preservedCount = preview
    ? preview.validRows.filter((r) => r.salaryPreservedFromLocal).length
    : 0;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 dark:bg-slate-950/75 p-4"
      onClick={closeModal}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-label="Export and Import"
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-2xl max-h-[90vh] rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-2xl flex flex-col overflow-hidden"
      >
        {/* Header */}
        <div className="shrink-0 flex items-center justify-between gap-3 px-5 py-3.5 border-b border-slate-200 dark:border-slate-800">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-indigo-100 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300">
              <FileSpreadsheet className="h-4 w-4" />
            </div>
            <div>
              <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                Export &amp; Import
              </h2>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                Backup/restore local hires or export a filtered utilization snapshot.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={closeModal}
            aria-label="Close export modal"
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-5 bg-slate-50/40 dark:bg-slate-950/30">
          {/* Section 1: Local Hires */}
          <section className="space-y-3">
            <h3 className="text-xs font-bold uppercase tracking-wide text-slate-600 dark:text-slate-400">
              1. Local Hires Backup &amp; Restore
            </h3>

            {/* Export Sub-card */}
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h4 className="text-xs font-bold text-slate-900 dark:text-slate-100">
                    Export Hires to Excel
                  </h4>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                    {activeCount} active · {archivedCount} archived
                  </p>
                </div>
                <button
                  type="button"
                  disabled={exportableCount === 0}
                  onClick={handleExportHires}
                  className="inline-flex items-center gap-1.5 h-8 rounded-lg bg-indigo-600 px-3 text-xs font-semibold text-white hover:bg-indigo-700 transition-colors cursor-pointer disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
                >
                  <Download className="h-3.5 w-3.5" />
                  Export Hires (.xlsx)
                </button>
              </div>

              <div className="flex flex-wrap gap-4 pt-1">
                {!isViewer && (
                  <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700 dark:text-slate-200 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={includeSalaries}
                      onChange={(e) => setIncludeSalaries(e.target.checked)}
                      className="rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
                    />
                    <span>Include salaries (recommended for lossless round-trip)</span>
                  </label>
                )}

                <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700 dark:text-slate-200 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={includeArchived}
                    onChange={(e) => setIncludeArchived(e.target.checked)}
                    className="rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
                  />
                  <span>{isLive ? 'Include closed / removed hires' : 'Include archived hires'}</span>
                </label>
              </div>

              {!isViewer && includeSalaries ? (
                <div className="rounded-lg border border-amber-300 dark:border-amber-700 bg-amber-50 dark:bg-amber-950/50 px-3 py-2 flex items-start gap-2 text-[11px] text-amber-950 dark:text-amber-200">
                  <AlertTriangle className="h-3.5 w-3.5 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
                  <span>
                    <strong>Confidential data:</strong> the exported Excel file
                    will include employee names and salaries (EGP). Store
                    securely and never commit it to Git.
                  </span>
                </div>
              ) : (
                <div className="rounded-lg border border-sky-200 dark:border-sky-800 bg-sky-50 dark:bg-sky-950/40 px-3 py-2 flex items-start gap-2 text-[11px] text-sky-900 dark:text-sky-200">
                  <Info className="h-3.5 w-3.5 text-sky-600 dark:text-sky-400 shrink-0 mt-0.5" />
                  <span>
                    Salaries will be omitted from the exported file. When
                    re-importing, existing local hires will preserve their
                    stored salary, while brand-new hires will require a salary
                    value.
                  </span>
                </div>
              )}
            </div>

            {/* Import Sub-card (disabled in live Google Sheets mode) */}
            {isLive ? (
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 p-4 text-xs text-slate-600 dark:text-slate-300">
                Hires are managed in Google Sheets, so bulk Excel import is disabled in live mode.
              </div>
            ) : (
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h4 className="text-xs font-bold text-slate-900 dark:text-slate-100">
                    Import Hires from Excel
                  </h4>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    Preview changes and choose Merge or Replace All before saving.
                  </p>
                </div>

                <input
                  ref={importInputRef}
                  type="file"
                  accept=".xlsx,.xls"
                  onChange={(e) => void handleImportFileChange(e)}
                  className="hidden"
                  data-testid="import-hires-input"
                />
                <button
                  type="button"
                  onClick={() => importInputRef.current?.click()}
                  className="inline-flex items-center gap-1.5 h-8 rounded-lg border border-indigo-300 dark:border-indigo-700 bg-indigo-50 dark:bg-indigo-950/60 px-3 text-xs font-semibold text-indigo-700 dark:text-indigo-200 hover:bg-indigo-100 dark:hover:bg-indigo-900/60 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
                >
                  <Upload className="h-3.5 w-3.5" />
                  Import Hires (.xlsx)
                </button>
              </div>

              {importSuccess && (
                <div className="rounded-lg border border-emerald-200 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/50 px-3 py-2 flex items-center gap-2 text-xs text-emerald-800 dark:text-emerald-200">
                  <CheckCircle2 className="h-4 w-4 shrink-0" />
                  <span>{importSuccess}</span>
                </div>
              )}

              {displayImportError && (
                <div className="rounded-lg border border-red-200 dark:border-red-800 bg-red-50 dark:bg-red-950/50 px-3 py-2 flex items-start gap-2 text-xs text-red-800 dark:text-red-200">
                  <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
                  <span>{displayImportError}</span>
                </div>
              )}

              {preview && (
                <div className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-800/40 p-3.5 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-xs font-bold text-slate-900 dark:text-slate-100 truncate">
                        Preview: {pendingFileName}
                      </p>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400">
                        Sheet &ldquo;{preview.sheetName}&rdquo; ·{' '}
                        {preview.totalDataRows} data row(s)
                      </p>
                    </div>

                    <div
                      role="group"
                      aria-label="Import mode"
                      className="inline-flex rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-0.5"
                    >
                      <button
                        type="button"
                        onClick={() => setImportMode('merge')}
                        className={cn(
                          'rounded-md px-2.5 py-1 text-[11px] font-semibold cursor-pointer',
                          importMode === 'merge'
                            ? 'bg-indigo-600 text-white'
                            : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800',
                        )}
                      >
                        Merge
                      </button>
                      <button
                        type="button"
                        onClick={() => setImportMode('replace')}
                        className={cn(
                          'rounded-md px-2.5 py-1 text-[11px] font-semibold cursor-pointer',
                          importMode === 'replace'
                            ? 'bg-red-600 text-white'
                            : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800',
                        )}
                      >
                        Replace All
                      </button>
                    </div>
                  </div>

                  {!preview.salaryColumnPresent && (
                    <div className="rounded-lg border border-sky-200 dark:border-sky-800 bg-sky-50 dark:bg-sky-950/40 px-3 py-2 text-[11px] text-sky-900 dark:text-sky-200">
                      This file has no <code>salaryEgp</code> column. Existing
                      local hires keep their stored salary; new hires without a
                      salary are flagged below and skipped.
                    </div>
                  )}

                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-center">
                    <MiniPill label="Add" value={addCount} tone="emerald" />
                    <MiniPill label="Update" value={updateCount} tone="indigo" />
                    <MiniPill
                      label="Salary preserved"
                      value={preservedCount}
                      tone="sky"
                    />
                    <MiniPill
                      label={importMode === 'replace' ? 'Will remove' : 'Flagged'}
                      value={
                        importMode === 'replace'
                          ? preview.willRemoveCount
                          : preview.errorRows.length
                      }
                      tone={
                        (importMode === 'replace'
                          ? preview.willRemoveCount
                          : preview.errorRows.length) > 0
                          ? 'amber'
                          : 'default'
                      }
                    />
                  </div>

                  {importMode === 'replace' && preview.errorRows.length > 0 && (
                    <p className="text-[11px] text-amber-800 dark:text-amber-300 font-medium">
                      {preview.errorRows.length} flagged row(s) will be skipped.
                    </p>
                  )}

                  {preview.errorRows.length > 0 && (
                    <div className="rounded-lg border border-amber-300 dark:border-amber-700 bg-amber-50/70 dark:bg-amber-950/40 max-h-40 overflow-y-auto divide-y divide-amber-200/70 dark:divide-amber-800/60">
                      {preview.errorRows.map((errRow) => (
                        <div
                          key={`${errRow.rowNumber}-${errRow.positionUsername}`}
                          className="px-3 py-2 text-[11px]"
                        >
                          <div className="font-semibold text-amber-950 dark:text-amber-200">
                            Row {errRow.rowNumber}: {errRow.positionUsername} (
                            {errRow.employeeName})
                          </div>
                          <div className="text-amber-900 dark:text-amber-300/90 mt-0.5">
                            {errRow.reasons.join(' · ')}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}

                  <div className="flex items-center justify-end gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => {
                        setPendingBuffer(null);
                        setPendingFileName(null);
                        setImportError(null);
                      }}
                      className="h-8 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                    >
                      Cancel Preview
                    </button>
                    <button
                      type="button"
                      disabled={preview.validRows.length === 0 || isImporting}
                      onClick={() => void handleConfirmImport()}
                      className={cn(
                        'h-8 rounded-lg px-3.5 text-xs font-semibold text-white transition-colors cursor-pointer disabled:opacity-50',
                        importMode === 'replace'
                          ? 'bg-red-600 hover:bg-red-700'
                          : 'bg-indigo-600 hover:bg-indigo-700',
                      )}
                    >
                      Confirm Import ({preview.validRows.length})
                    </button>
                  </div>
                </div>
              )}
            </div>
            )}
          </section>

          {/* Section 2: Utilization Snapshot */}
          <section className="space-y-3">
            <h3 className="text-xs font-bold uppercase tracking-wide text-slate-600 dark:text-slate-400">
              2. Utilization &amp; Vacancies Snapshot
            </h3>
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 flex flex-wrap items-center justify-between gap-3">
              <div className="space-y-0.5 text-xs">
                <p className="font-bold text-slate-900 dark:text-slate-100">
                  Export Current Filtered View (.xlsx)
                </p>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  Structure:{' '}
                  <strong>
                    {resolvedPair.activeStructureMonth
                      ? formatMonthLabel(resolvedPair.activeStructureMonth)
                      : '—'}
                  </strong>{' '}
                  · Sales:{' '}
                  <strong>
                    {resolvedPair.activeSalesMonth
                      ? formatMonthLabel(resolvedPair.activeSalesMonth)
                      : 'None'}
                  </strong>{' '}
                  · Scope:{' '}
                  <strong>
                    {selectedLines.length === 0
                      ? 'All lines'
                      : `${selectedLines.length} selected line(s)`}
                  </strong>
                </p>
              </div>
              <button
                type="button"
                disabled={!dataset || !metrics}
                onClick={handleExportSnapshot}
                className="inline-flex items-center gap-1.5 h-8 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 text-xs font-semibold text-slate-800 dark:text-slate-100 hover:bg-slate-50 dark:hover:bg-slate-700 transition-colors cursor-pointer disabled:opacity-50"
              >
                <Download className="h-3.5 w-3.5" />
                Export Utilization Snapshot (.xlsx)
              </button>
            </div>
          </section>
        </div>

        {/* Footer */}
        <div className="shrink-0 px-5 py-3 border-t border-slate-200 dark:border-slate-800 bg-amber-50/80 dark:bg-amber-950/40 flex items-start gap-2">
          <ShieldAlert className="h-4 w-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
          <p className="text-[11px] text-amber-900 dark:text-amber-200 leading-snug">
            Browser storage (IndexedDB) is not access control. Multi-user use
            requires a backend with login and role-based permissions.
          </p>
        </div>
      </div>
    </div>
  );
}

function MiniPill({
  label,
  value,
  tone,
}: {
  label: string;
  value: number;
  tone: 'default' | 'emerald' | 'indigo' | 'sky' | 'amber';
}) {
  const cls =
    tone === 'emerald'
      ? 'bg-emerald-50 dark:bg-emerald-950/50 border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-300'
      : tone === 'indigo'
        ? 'bg-indigo-50 dark:bg-indigo-950/50 border-indigo-200 dark:border-indigo-800 text-indigo-800 dark:text-indigo-300'
        : tone === 'sky'
          ? 'bg-sky-50 dark:bg-sky-950/50 border-sky-200 dark:border-sky-800 text-sky-800 dark:text-sky-300'
          : tone === 'amber'
            ? 'bg-amber-50 dark:bg-amber-950/50 border-amber-300 dark:border-amber-700 text-amber-900 dark:text-amber-300'
            : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300';
  return (
    <div className={cn('rounded-lg border px-2 py-1.5', cls)}>
      <span className="block text-[10px] opacity-80">{label}</span>
      <span className="block text-sm font-bold tabular-nums">{value}</span>
    </div>
  );
}

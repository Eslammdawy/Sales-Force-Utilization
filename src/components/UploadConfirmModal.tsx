import { useCallback, useEffect, useRef, useState } from 'react';
import { AlertTriangle, Calendar, X } from 'lucide-react';
import { formatMonthLabel, isValidMonthKey } from '../domain/monthArchive.ts';
import { useDialogA11y } from '../hooks/useDialogA11y.ts';
import { useSfuStore } from '../store/sfuStore.ts';

export function UploadConfirmModal() {
  const pendingUpload = useSfuStore((s) => s.pendingUpload);
  const structureMonths = useSfuStore((s) => s.structureMonths);
  const salesMonths = useSfuStore((s) => s.salesMonths);
  const isUploading = useSfuStore((s) => s.isUploading);
  const confirmPendingUpload = useSfuStore((s) => s.confirmPendingUpload);
  const cancelPendingUpload = useSfuStore((s) => s.cancelPendingUpload);

  const [manualMonth, setManualMonth] = useState('');
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const closeModal = useCallback(() => cancelPendingUpload(), [cancelPendingUpload]);
  useDialogA11y(Boolean(pendingUpload), dialogRef, closeModal);

  useEffect(() => {
    if (pendingUpload) {
      setManualMonth(pendingUpload.detectedMonth ?? '');
    }
  }, [pendingUpload]);

  if (!pendingUpload) return null;

  const isStructure = pendingUpload.kind === 'structure';
  const kindLabel = isStructure ? 'Structure' : 'Sales Achievement';
  const rowCount = pendingUpload.result.rows.length;

  const effectiveMonth = pendingUpload.needsManualMonth
    ? manualMonth.trim()
    : pendingUpload.detectedMonth ?? '';
  const validMonth = isValidMonthKey(effectiveMonth);
  const existingList = isStructure ? structureMonths : salesMonths;
  const willOverwrite =
    validMonth && existingList.some((s) => s.month === effectiveMonth);

  return (
    <div
      className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-900/40 dark:bg-slate-950/75 p-4"
      onClick={closeModal}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="upload-confirm-title"
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-md rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-2xl overflow-hidden"
      >
        <div className="flex items-start justify-between gap-3 px-5 pt-4 pb-3 border-b border-slate-100 dark:border-slate-800">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-amber-50 dark:bg-amber-950/60 text-amber-600 dark:text-amber-400">
              {pendingUpload.needsManualMonth ? (
                <Calendar className="h-5 w-5" />
              ) : (
                <AlertTriangle className="h-5 w-5" />
              )}
            </div>
            <div>
              <h2
                id="upload-confirm-title"
                className="text-sm font-bold text-slate-900 dark:text-slate-100"
              >
                {pendingUpload.needsManualMonth
                  ? `Confirm month for ${kindLabel}`
                  : `Replace ${formatMonthLabel(effectiveMonth)} ${kindLabel}?`}
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 truncate max-w-[280px]">
                {pendingUpload.fileName} · {rowCount.toLocaleString()} rows
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={closeModal}
            aria-label="Close upload confirmation"
            className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-600 dark:hover:text-slate-200 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="px-5 py-4 space-y-3 text-xs text-slate-700 dark:text-slate-300">
          {pendingUpload.needsManualMonth ? (
            <>
              <p>
                Could not auto-detect a valid <span className="font-mono">YYYYMM</span>{' '}
                month from the file&apos;s <span className="font-mono">Date</span> column.
                Enter the month key to archive this snapshot under:
              </p>
              <div>
                <label
                  htmlFor="manual-month-input"
                  className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1"
                >
                  Month (YYYYMM)
                </label>
                <input
                  id="manual-month-input"
                  type="text"
                  maxLength={6}
                  placeholder="e.g. 202612"
                  value={manualMonth}
                  onChange={(e) => setManualMonth(e.target.value)}
                  className="w-full h-9 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 text-sm font-mono text-slate-900 dark:text-slate-100 focus:outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20"
                />
                {manualMonth.trim().length > 0 && !validMonth && (
                  <p className="mt-1 text-[11px] text-red-600 dark:text-red-400">
                    Must be 6 digits: YYYYMM (months 01–12).
                  </p>
                )}
              </div>
              {willOverwrite && (
                <p className="rounded-lg bg-amber-50 dark:bg-amber-950/50 border border-amber-200 dark:border-amber-700 px-3 py-2 text-[11px] text-amber-900 dark:text-amber-200">
                  A {kindLabel} snapshot for {formatMonthLabel(effectiveMonth)} already
                  exists and will be overwritten.
                </p>
              )}
            </>
          ) : (
            <p className="leading-relaxed">
              {kindLabel} data for{' '}
              <span className="font-semibold text-slate-900 dark:text-slate-100">
                {formatMonthLabel(effectiveMonth)} ({effectiveMonth})
              </span>{' '}
              is already stored in this browser. Replace it with{' '}
              <span className="font-medium">{pendingUpload.fileName}</span>?
              Other stored months and local hires will remain intact.
            </p>
          )}
        </div>

        <div className="flex items-center justify-end gap-2 px-5 py-3 border-t border-slate-100 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/80">
          <button
            type="button"
            disabled={isUploading}
            onClick={closeModal}
            className="h-8 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 cursor-pointer disabled:opacity-50"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={isUploading || !validMonth}
            onClick={() => void confirmPendingUpload(effectiveMonth)}
            className="h-8 rounded-lg bg-indigo-600 px-3.5 text-xs font-semibold text-white hover:bg-indigo-700 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
          >
            {willOverwrite ? 'Replace Snapshot' : 'Save Snapshot'}
          </button>
        </div>
      </div>
    </div>
  );
}

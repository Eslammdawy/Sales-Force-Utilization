import { useRef, useState, type ChangeEvent, type DragEvent } from 'react';
import {
  AlertCircle,
  FileSpreadsheet,
  KeyRound,
  Loader2,
  Lock,
  TrendingUp,
  Upload,
} from 'lucide-react';
import { useSfuStore, type UploadKind } from '../store/sfuStore.ts';
import { cn } from '../utils/formatters.ts';

function isExcelFile(file: File): boolean {
  return /\.(xlsx|xls)$/i.test(file.name);
}

export function EmptyState() {
  const structureInputRef = useRef<HTMLInputElement | null>(null);
  const salesInputRef = useRef<HTMLInputElement | null>(null);

  const [dragKind, setDragKind] = useState<UploadKind | null>(null);
  const [dropError, setDropError] = useState<string | null>(null);
  const [confirmForget, setConfirmForget] = useState(false);

  const isUploading = useSfuStore((s) => s.isUploading);
  const uploadMessage = useSfuStore((s) => s.uploadMessage);
  const salesMonths = useSfuStore((s) => s.salesMonths);
  const backendMode = useSfuStore((s) => s.backendMode);
  const syncStatus = useSfuStore((s) => s.syncStatus);
  const syncError = useSfuStore((s) => s.syncError);
  const syncFromSheets = useSfuStore((s) => s.syncFromSheets);
  const forgetAccessKey = useSfuStore((s) => s.forgetAccessKey);
  const startUpload = useSfuStore((s) => s.startUpload);

  const onFile = (kind: UploadKind) => (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setDropError(null);
    void startUpload(kind, file);
  };

  const handleDragOver = (kind: UploadKind) => (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    if (!isUploading) setDragKind(kind);
  };

  const handleDragLeave = (kind: UploadKind) => () => {
    if (dragKind === kind) setDragKind(null);
  };

  const handleDrop = (kind: UploadKind) => (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setDragKind(null);
    if (isUploading) return;
    const file = e.dataTransfer.files?.[0];
    if (!file) return;
    if (!isExcelFile(file)) {
      setDropError(
        `"${file.name}" is not a supported Excel workbook. Please drop an .xlsx or .xls file.`,
      );
      return;
    }
    setDropError(null);
    void startUpload(kind, file);
  };

  return (
    <div className="flex-1 flex items-center justify-center p-6 bg-slate-50 dark:bg-slate-950">
      <div className="w-full max-w-2xl rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-8 shadow-sm text-center">
        <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl bg-indigo-50 dark:bg-indigo-950/60 text-indigo-600 dark:text-indigo-400">
          {isUploading ? (
            <Loader2 className="h-6 w-6 animate-spin" />
          ) : (
            <FileSpreadsheet className="h-6 w-6" />
          )}
        </div>

        <h2 className="mt-4 text-lg font-bold text-slate-900 dark:text-slate-100">
          {isUploading
            ? uploadMessage ?? 'Parsing Excel workbook...'
            : backendMode === 'live'
              ? syncStatus === 'syncing'
                ? 'Loading data from Google Sheets...'
                : 'Could not load Google Sheets data'
              : 'Load your monthly SFE files to get started'}
        </h2>
        <p className="mt-2 text-sm text-slate-600 dark:text-slate-400 leading-relaxed max-w-lg mx-auto">
          {backendMode === 'live' ? (
            <>
              {syncError ??
                'Syncing with your Google Sheet. You can also drop an Excel file below for a temporary in-memory preview.'}
            </>
          ) : (
            <>
              Drag and drop or upload an <strong>FFAllocation</strong> workbook
              to build the organisation tree and utilization gauges, plus a{' '}
              <strong>Sales Achievement</strong> workbook for target &amp; sales
              metrics.
            </>
          )}
        </p>

        {backendMode === 'live' && (
          <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
            {syncStatus !== 'syncing' && (
              <button
                type="button"
                onClick={() => void syncFromSheets({ force: true })}
                className="inline-flex items-center gap-1.5 h-9 rounded-lg bg-indigo-600 px-4 text-xs font-semibold text-white hover:bg-indigo-700 cursor-pointer"
              >
                Retry Google Sheets Sync
              </button>
            )}

            {!confirmForget ? (
              <button
                type="button"
                onClick={() => setConfirmForget(true)}
                className="inline-flex items-center gap-1.5 h-9 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-4 text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-red-50 dark:hover:bg-red-950/50 hover:text-red-700 dark:hover:text-red-300 hover:border-red-200 dark:hover:border-red-800 cursor-pointer"
              >
                <KeyRound className="h-3.5 w-3.5" />
                Forget key
              </button>
            ) : (
              <div className="inline-flex items-center gap-1.5 text-xs">
                <span className="text-red-700 dark:text-red-300 font-medium">
                  Clear key &amp; cache?
                </span>
                <button
                  type="button"
                  onClick={() => {
                    setConfirmForget(false);
                    void forgetAccessKey();
                  }}
                  className="h-9 rounded-lg bg-red-600 px-3 font-semibold text-white hover:bg-red-700 cursor-pointer"
                >
                  Yes
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmForget(false)}
                  className="h-9 rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800 px-3 font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 cursor-pointer"
                >
                  Cancel
                </button>
              </div>
            )}
          </div>
        )}

        {salesMonths.length > 0 && (
          <p className="mt-3 inline-block rounded-full bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800 px-3 py-1 text-xs font-medium text-emerald-800 dark:text-emerald-300">
            {salesMonths.length} sales{' '}
            {salesMonths.length === 1 ? 'month' : 'months'} already archived —
            upload a Structure file to view the tree.
          </p>
        )}

        {dropError && (
          <div
            role="alert"
            className="mt-4 rounded-lg border border-red-200 dark:border-red-800 bg-red-50 dark:bg-red-950/50 px-3 py-2 text-xs text-red-700 dark:text-red-300 flex items-center justify-center gap-1.5"
          >
            <AlertCircle className="h-3.5 w-3.5 shrink-0" />
            <span>{dropError}</span>
          </div>
        )}

        <input
          ref={structureInputRef}
          type="file"
          accept=".xlsx,.xls"
          onChange={onFile('structure')}
          className="hidden"
          data-testid="empty-structure-input"
        />
        <input
          ref={salesInputRef}
          type="file"
          accept=".xlsx,.xls"
          onChange={onFile('sales')}
          className="hidden"
          data-testid="empty-sales-input"
        />

        <div className="mt-6 grid grid-cols-1 sm:grid-cols-2 gap-3 text-center">
          <div
            onDragOver={handleDragOver('structure')}
            onDragLeave={handleDragLeave('structure')}
            onDrop={handleDrop('structure')}
            className={cn(
              'rounded-xl border-2 border-dashed p-5 transition-colors flex flex-col items-center gap-2.5',
              dragKind === 'structure'
                ? 'border-indigo-500 bg-indigo-50/70 dark:bg-indigo-950/40'
                : 'border-slate-300 dark:border-slate-700 bg-slate-50/60 dark:bg-slate-800/40 hover:border-indigo-400',
            )}
          >
            <FileSpreadsheet className="h-6 w-6 text-indigo-600 dark:text-indigo-400" />
            <div>
              <p className="text-xs font-bold text-slate-900 dark:text-slate-100">
                Structure (FFAllocation)
              </p>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                Drop .xlsx / .xls here
              </p>
            </div>
            <button
              type="button"
              disabled={isUploading}
              onClick={() => structureInputRef.current?.click()}
              className="inline-flex items-center gap-1.5 h-9 rounded-lg bg-indigo-600 px-4 text-xs font-semibold text-white hover:bg-indigo-700 transition-colors cursor-pointer disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
            >
              <Upload className="h-3.5 w-3.5" />
              Upload Structure
            </button>
          </div>

          <div
            onDragOver={handleDragOver('sales')}
            onDragLeave={handleDragLeave('sales')}
            onDrop={handleDrop('sales')}
            className={cn(
              'rounded-xl border-2 border-dashed p-5 transition-colors flex flex-col items-center gap-2.5',
              dragKind === 'sales'
                ? 'border-indigo-500 bg-indigo-50/70 dark:bg-indigo-950/40'
                : 'border-slate-300 dark:border-slate-700 bg-slate-50/60 dark:bg-slate-800/40 hover:border-indigo-400',
            )}
          >
            <TrendingUp className="h-6 w-6 text-emerald-600 dark:text-emerald-400" />
            <div>
              <p className="text-xs font-bold text-slate-900 dark:text-slate-100">
                Sales Achievement (Raw Data)
              </p>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                Drop .xlsx / .xls here
              </p>
            </div>
            <button
              type="button"
              disabled={isUploading}
              onClick={() => salesInputRef.current?.click()}
              className="inline-flex items-center gap-1.5 h-9 rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 px-4 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors cursor-pointer disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
            >
              <Upload className="h-3.5 w-3.5" />
              Upload Sales
            </button>
          </div>
        </div>

        <div className="mt-6 pt-4 border-t border-slate-100 dark:border-slate-800 flex items-center justify-center gap-1.5 text-xs text-slate-500 dark:text-slate-400">
          <Lock className="h-3.5 w-3.5 text-slate-400" />
          <span>
            {backendMode === 'live'
              ? 'Synced from your private Google Sheet via access keys. Excel previews stay in memory only.'
              : 'Processed strictly in your browser (Web Worker + IndexedDB). No data leaves your device.'}
          </span>
        </div>
      </div>
    </div>
  );
}

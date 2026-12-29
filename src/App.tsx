import { useEffect } from 'react';
import { AlertCircle, Loader2, X } from 'lucide-react';
import { AccessKeyGate } from './components/AccessKeyGate.tsx';
import { DataQualityDrawer } from './components/DataQualityDrawer.tsx';
import { EmptyState } from './components/EmptyState.tsx';
import { ExportImportModal } from './components/ExportImportModal.tsx';
import { Header } from './components/Header.tsx';
import { HireConflictModal } from './components/HireConflictModal.tsx';
import { LegacyMigrationModal } from './components/LegacyMigrationModal.tsx';
import { LocalHiresDrawer } from './components/LocalHiresDrawer.tsx';
import { OrgTreeCanvas } from './components/OrgTreeCanvas.tsx';
import { PositionDetailModal } from './components/PositionDetailModal.tsx';
import { PreviewBanner } from './components/PreviewBanner.tsx';
import { SyncStatusBar } from './components/SyncStatusBar.tsx';
import { UploadConfirmModal } from './components/UploadConfirmModal.tsx';
import { UtilizationGaugeRow } from './components/UtilizationGaugeRow.tsx';
import { useSfuStore } from './store/sfuStore.ts';

function HydrationSkeleton() {
  return (
    <main
      aria-busy="true"
      aria-label="Loading stored monthly snapshots"
      className="flex-1 flex flex-col bg-slate-50 dark:bg-slate-950"
    >
      <div className="shrink-0 border-b border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-900/50 px-4 py-3">
        <div className="h-4 w-48 rounded bg-slate-200 dark:bg-slate-800 animate-pulse mb-2.5" />
        <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5">
          {[0, 1, 2, 3, 4].map((i) => (
            <div
              key={i}
              className="h-[150px] rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3 flex flex-col justify-between animate-pulse"
            >
              <div className="flex justify-between">
                <div className="h-4 w-12 rounded bg-slate-200 dark:bg-slate-800" />
                <div className="h-4 w-14 rounded-full bg-slate-200 dark:bg-slate-800" />
              </div>
              <div className="mx-auto h-16 w-28 rounded-t-full bg-slate-100 dark:bg-slate-800/80" />
              <div className="h-3 w-full rounded bg-slate-200 dark:bg-slate-800" />
            </div>
          ))}
        </div>
      </div>

      <div className="flex-1 flex flex-col items-center justify-center gap-3 p-6">
        <div className="flex items-center gap-2 text-sm text-slate-600 dark:text-slate-300">
          <Loader2 className="h-4 w-4 animate-spin text-indigo-600 dark:text-indigo-400" />
          <span>Loading stored monthly snapshots...</span>
        </div>
        <div className="grid grid-cols-3 gap-4 mt-2">
          {[0, 1, 2].map((i) => (
            <div
              key={i}
              className="h-24 w-44 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 animate-pulse"
            />
          ))}
        </div>
      </div>
    </main>
  );
}

export default function App() {
  const isHydrating = useSfuStore((s) => s.isHydrating);
  const isUploading = useSfuStore((s) => s.isUploading);
  const uploadMessage = useSfuStore((s) => s.uploadMessage);
  const dataset = useSfuStore((s) => s.dataset);
  const error = useSfuStore((s) => s.error);
  const backendMode = useSfuStore((s) => s.backendMode);
  const accessKey = useSfuStore((s) => s.accessKey);
  const hydrate = useSfuStore((s) => s.hydrate);
  const syncFromSheets = useSfuStore((s) => s.syncFromSheets);
  const clearError = useSfuStore((s) => s.clearError);

  useEffect(() => {
    void hydrate();
  }, [hydrate]);

  // Recheck version when window regains focus in live mode
  useEffect(() => {
    if (backendMode !== 'live' || !accessKey) return;
    const onFocus = () => {
      void syncFromSheets({ silent: true });
    };
    window.addEventListener('focus', onFocus);
    return () => window.removeEventListener('focus', onFocus);
  }, [backendMode, accessKey, syncFromSheets]);

  if (!isHydrating && backendMode === 'live' && !accessKey) {
    return <AccessKeyGate />;
  }

  return (
    <div className="h-screen min-h-[640px] flex flex-col overflow-x-hidden overflow-y-auto bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100">
      <Header />
      <SyncStatusBar />
      <PreviewBanner />

      {error && (
        <div
          role="alert"
          className="shrink-0 flex items-center justify-between gap-3 bg-red-50 dark:bg-red-950/60 border-b border-red-200 dark:border-red-900 px-4 py-2 text-xs text-red-800 dark:text-red-200"
        >
          <div className="flex items-center gap-2 min-w-0">
            <AlertCircle className="h-4 w-4 text-red-600 dark:text-red-400 shrink-0" />
            <span className="truncate">{error}</span>
          </div>
          <button
            type="button"
            onClick={clearError}
            aria-label="Dismiss error"
            className="rounded p-0.5 text-red-500 hover:bg-red-100 dark:hover:bg-red-900/60 hover:text-red-700 dark:hover:text-red-200 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-500"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {isHydrating ? (
        <HydrationSkeleton />
      ) : dataset ? (
        <div className="flex-1 flex flex-col min-h-0 relative">
          <UtilizationGaugeRow />
          <main className="flex-1 min-h-[380px] relative">
            <OrgTreeCanvas />
          </main>

          {isUploading && (
            <div
              role="status"
              aria-live="polite"
              className="absolute inset-0 z-20 flex items-center justify-center bg-white/60 dark:bg-slate-950/65 backdrop-blur-[1px]"
            >
              <div className="flex items-center gap-3 rounded-xl border border-indigo-200 dark:border-indigo-800 bg-white dark:bg-slate-900 px-5 py-3.5 shadow-lg">
                <Loader2 className="h-5 w-5 animate-spin text-indigo-600 dark:text-indigo-400 shrink-0" />
                <div className="text-xs">
                  <p className="font-bold text-slate-900 dark:text-slate-100">
                    {uploadMessage ?? 'Parsing Excel workbook...'}
                  </p>
                  <p className="text-slate-500 dark:text-slate-400 mt-0.5">
                    Processing inside a browser Web Worker
                  </p>
                </div>
              </div>
            </div>
          )}
        </div>
      ) : (
        <EmptyState />
      )}

      <PositionDetailModal />
      <HireConflictModal />
      <LocalHiresDrawer />
      <DataQualityDrawer />
      <ExportImportModal />
      <UploadConfirmModal />
      <LegacyMigrationModal />
    </div>
  );
}

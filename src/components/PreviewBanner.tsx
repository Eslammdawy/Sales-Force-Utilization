import { ArrowLeft, FileSpreadsheet } from 'lucide-react';
import { useSfuStore } from '../store/sfuStore.ts';

export function PreviewBanner() {
  const backendMode = useSfuStore((s) => s.backendMode);
  const viewMode = useSfuStore((s) => s.viewMode);
  const previewInfo = useSfuStore((s) => s.previewInfo);
  const exitPreviewMode = useSfuStore((s) => s.exitPreviewMode);

  if (backendMode !== 'live' || viewMode !== 'preview') return null;

  const files = [
    previewInfo?.structureFileName
      ? `Structure: ${previewInfo.structureFileName}`
      : null,
    previewInfo?.salesFileName ? `Sales: ${previewInfo.salesFileName}` : null,
  ]
    .filter(Boolean)
    .join(' · ');

  return (
    <div
      role="status"
      className="shrink-0 flex flex-wrap items-center justify-between gap-2 px-4 py-2 border-b border-amber-300 dark:border-amber-700 bg-amber-50 dark:bg-amber-950/60 text-xs text-amber-950 dark:text-amber-100"
    >
      <div className="flex items-center gap-2 min-w-0">
        <FileSpreadsheet className="h-4 w-4 text-amber-700 dark:text-amber-400 shrink-0" />
        <div className="min-w-0">
          <span className="font-bold">Excel Preview Mode (in memory only)</span>
          <span className="ml-2 text-amber-800 dark:text-amber-200">
            {files ? `${files}. ` : ''}Nothing is saved to Google Sheets or
            browser storage. Hiring and conflict checks are disabled.
          </span>
        </div>
      </div>

      <button
        type="button"
        onClick={exitPreviewMode}
        className="inline-flex items-center gap-1.5 h-7 rounded-lg bg-amber-700 dark:bg-amber-600 px-3 text-xs font-semibold text-white hover:bg-amber-800 dark:hover:bg-amber-500 cursor-pointer shrink-0"
      >
        <ArrowLeft className="h-3.5 w-3.5" />
        Back to live data
      </button>
    </div>
  );
}

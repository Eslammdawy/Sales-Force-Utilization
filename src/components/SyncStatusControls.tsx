import {
  AlertTriangle,
  CheckCircle2,
  CloudOff,
  Loader2,
  RefreshCw,
} from 'lucide-react';
import { useSfuStore } from '../store/sfuStore.ts';
import { cn, formatRelativeTimestamp } from '../utils/formatters.ts';

function formatCompactSyncTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;

  const now = new Date();
  const isToday =
    date.getFullYear() === now.getFullYear() &&
    date.getMonth() === now.getMonth() &&
    date.getDate() === now.getDate();

  if (isToday) {
    return date.toLocaleTimeString('en-GB', {
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    });
  }

  return date.toLocaleString('en-GB', {
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
}

export function SyncStatusControls() {
  const backendMode = useSfuStore((s) => s.backendMode);
  const syncStatus = useSfuStore((s) => s.syncStatus);
  const lastSyncedAt = useSfuStore((s) => s.lastSyncedAt);
  const syncError = useSfuStore((s) => s.syncError);
  const syncFromSheets = useSfuStore((s) => s.syncFromSheets);

  if (backendMode !== 'live') return null;

  const isSyncing = syncStatus === 'syncing';
  const isOffline = syncStatus === 'offline';
  const isError = syncStatus === 'error';

  return (
    <>
      <div className="h-5 w-px bg-slate-200 dark:bg-slate-700 hidden md:block" />

      <div className="flex items-center gap-2 shrink-0 flex-wrap">
        <span
          className="inline-flex items-center gap-1 text-[11px] text-slate-500 dark:text-slate-400"
          title={
            isSyncing
              ? 'Syncing with Google Sheets...'
              : isOffline
                ? 'Offline — showing cached data'
                : isError
                  ? syncError ?? 'Sync failed'
                  : lastSyncedAt
                    ? `Last synced ${formatRelativeTimestamp(lastSyncedAt)}`
                    : 'Not synced yet'
          }
        >
          {isSyncing ? (
            <>
              <Loader2 className="h-3 w-3 animate-spin text-indigo-600 dark:text-indigo-400" />
              <span>Syncing...</span>
            </>
          ) : isOffline ? (
            <>
              <CloudOff className="h-3 w-3 text-amber-600 dark:text-amber-400" />
              <span className="text-amber-800 dark:text-amber-300 font-medium">
                Offline
              </span>
            </>
          ) : isError ? (
            <>
              <AlertTriangle className="h-3 w-3 text-red-600 dark:text-red-400" />
              <span className="text-red-700 dark:text-red-300 font-medium truncate max-w-[160px] lg:max-w-[220px]">
                {syncError ?? 'Sync failed'}
              </span>
            </>
          ) : lastSyncedAt ? (
            <>
              <CheckCircle2 className="h-3 w-3 text-emerald-600 dark:text-emerald-400" />
              <span>Synced {formatCompactSyncTime(lastSyncedAt)}</span>
            </>
          ) : (
            <span>Not synced</span>
          )}
        </span>

        <button
          type="button"
          disabled={isSyncing}
          onClick={() => void syncFromSheets({ force: true })}
          title="Refresh from Google Sheets"
          className="inline-flex items-center gap-1 h-7 rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2 text-[11px] font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 cursor-pointer disabled:opacity-50 whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
        >
          <RefreshCw className={cn('h-3 w-3', isSyncing && 'animate-spin')} />
          <span>Refresh</span>
        </button>
      </div>
    </>
  );
}

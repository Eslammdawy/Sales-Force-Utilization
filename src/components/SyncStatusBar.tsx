import { useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  CloudOff,
  Eye,
  KeyRound,
  Loader2,
  RefreshCw,
  ShieldCheck,
} from 'lucide-react';
import { formatMonthLabel } from '../domain/monthArchive.ts';
import { useSfuStore } from '../store/sfuStore.ts';
import { cn, formatRelativeTimestamp } from '../utils/formatters.ts';

export function SyncStatusBar() {
  const [confirmForget, setConfirmForget] = useState(false);

  const backendMode = useSfuStore((s) => s.backendMode);
  const viewMode = useSfuStore((s) => s.viewMode);
  const role = useSfuStore((s) => s.role);
  const syncStatus = useSfuStore((s) => s.syncStatus);
  const lastSyncedAt = useSfuStore((s) => s.lastSyncedAt);
  const syncError = useSfuStore((s) => s.syncError);
  const resolvedPair = useSfuStore((s) => s.resolvedPair);
  const syncFromSheets = useSfuStore((s) => s.syncFromSheets);
  const forgetAccessKey = useSfuStore((s) => s.forgetAccessKey);

  if (backendMode !== 'live') return null;

  const isSyncing = syncStatus === 'syncing';
  const isOffline = syncStatus === 'offline';
  const isError = syncStatus === 'error';

  return (
    <div className="shrink-0 flex flex-wrap items-center justify-between gap-2 px-4 py-1.5 border-b border-slate-200 dark:border-slate-800 bg-slate-100/80 dark:bg-slate-900/80 text-[11px]">
      <div className="flex flex-wrap items-center gap-2 min-w-0">
        {role && (
          <span
            className={cn(
              'inline-flex items-center gap-1 rounded-full px-2 py-0.5 font-semibold border',
              role === 'owner'
                ? 'border-indigo-200 dark:border-indigo-800 bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-200'
                : 'border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200',
            )}
          >
            {role === 'owner' ? (
              <>
                <ShieldCheck className="h-3 w-3" />
                Owner
              </>
            ) : (
              <>
                <Eye className="h-3 w-3" />
                View-only
              </>
            )}
          </span>
        )}

        {viewMode === 'live' && resolvedPair.activeStructureMonth && (
          <span className="text-slate-600 dark:text-slate-300">
            Sheet month:{' '}
            <strong className="text-slate-900 dark:text-slate-100">
              {formatMonthLabel(resolvedPair.activeStructureMonth)}
            </strong>
            {resolvedPair.activeSalesMonth &&
              resolvedPair.activeSalesMonth !== resolvedPair.activeStructureMonth && (
                <span className="ml-1.5 inline-flex items-center gap-0.5 text-amber-700 dark:text-amber-400 font-semibold">
                  <AlertTriangle className="h-3 w-3" />
                  Sales: {formatMonthLabel(resolvedPair.activeSalesMonth)}
                </span>
              )}
          </span>
        )}

        <span className="inline-flex items-center gap-1 text-slate-500 dark:text-slate-400">
          {isSyncing ? (
            <>
              <Loader2 className="h-3 w-3 animate-spin text-indigo-600 dark:text-indigo-400" />
              <span>Syncing with Google Sheets...</span>
            </>
          ) : isOffline ? (
            <>
              <CloudOff className="h-3 w-3 text-amber-600 dark:text-amber-400" />
              <span className="text-amber-800 dark:text-amber-300 font-medium">
                Offline — showing cached data
              </span>
            </>
          ) : isError ? (
            <>
              <AlertTriangle className="h-3 w-3 text-red-600 dark:text-red-400" />
              <span className="text-red-700 dark:text-red-300 font-medium truncate max-w-[360px]" title={syncError ?? undefined}>
                {syncError ?? 'Sync failed'}
              </span>
            </>
          ) : lastSyncedAt ? (
            <>
              <CheckCircle2 className="h-3 w-3 text-emerald-600 dark:text-emerald-400" />
              <span>Last synced {formatRelativeTimestamp(lastSyncedAt)}</span>
            </>
          ) : (
            <span>Not synced yet</span>
          )}
        </span>
      </div>

      <div className="flex items-center gap-2 shrink-0">
        <button
          type="button"
          disabled={isSyncing}
          onClick={() => void syncFromSheets({ force: true })}
          className="inline-flex items-center gap-1 h-6 rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2 font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 cursor-pointer disabled:opacity-50"
        >
          <RefreshCw className={cn('h-3 w-3', isSyncing && 'animate-spin')} />
          Refresh
        </button>

        {!confirmForget ? (
          <button
            type="button"
            onClick={() => setConfirmForget(true)}
            className="inline-flex items-center gap-1 h-6 rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2 font-medium text-slate-600 dark:text-slate-300 hover:bg-red-50 dark:hover:bg-red-950/50 hover:text-red-700 dark:hover:text-red-300 hover:border-red-200 dark:hover:border-red-800 cursor-pointer"
          >
            <KeyRound className="h-3 w-3" />
            Forget key
          </button>
        ) : (
          <div className="flex items-center gap-1">
            <span className="text-red-700 dark:text-red-300 font-medium">
              Clear key &amp; cache?
            </span>
            <button
              type="button"
              onClick={() => {
                setConfirmForget(false);
                void forgetAccessKey();
              }}
              className="h-6 rounded bg-red-600 px-2 font-semibold text-white hover:bg-red-700 cursor-pointer"
            >
              Yes
            </button>
            <button
              type="button"
              onClick={() => setConfirmForget(false)}
              className="h-6 rounded border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800 px-2 font-medium text-slate-700 dark:text-slate-200 cursor-pointer"
            >
              Cancel
            </button>
          </div>
        )}
      </div>
    </div>
  );
}

import { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  CloudOff,
  Eye,
  KeyRound,
  Loader2,
  RefreshCw,
  ShieldCheck,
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
  const [menuOpen, setMenuOpen] = useState(false);
  const [confirmForget, setConfirmForget] = useState(false);
  const menuRef = useRef<HTMLDivElement | null>(null);

  const backendMode = useSfuStore((s) => s.backendMode);
  const role = useSfuStore((s) => s.role);
  const syncStatus = useSfuStore((s) => s.syncStatus);
  const lastSyncedAt = useSfuStore((s) => s.lastSyncedAt);
  const syncError = useSfuStore((s) => s.syncError);
  const syncFromSheets = useSfuStore((s) => s.syncFromSheets);
  const forgetAccessKey = useSfuStore((s) => s.forgetAccessKey);

  useEffect(() => {
    if (!menuOpen) return;
    const handlePointerDown = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setMenuOpen(false);
        setConfirmForget(false);
      }
    };
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setMenuOpen(false);
        setConfirmForget(false);
      }
    };
    window.addEventListener('mousedown', handlePointerDown);
    window.addEventListener('keydown', handleKey);
    return () => {
      window.removeEventListener('mousedown', handlePointerDown);
      window.removeEventListener('keydown', handleKey);
    };
  }, [menuOpen]);

  if (backendMode !== 'live') return null;

  const isSyncing = syncStatus === 'syncing';
  const isOffline = syncStatus === 'offline';
  const isError = syncStatus === 'error';

  const closeMenu = () => {
    setMenuOpen(false);
    setConfirmForget(false);
  };

  return (
    <>
      <div className="h-5 w-px bg-slate-200 dark:bg-slate-700 hidden md:block" />

      <div className="flex items-center gap-2 shrink-0 flex-wrap">
        {role && (
          <div ref={menuRef} className="relative">
            <button
              type="button"
              onClick={() => {
                setMenuOpen((prev) => {
                  const next = !prev;
                  if (!next) setConfirmForget(false);
                  return next;
                });
              }}
              aria-expanded={menuOpen}
              aria-haspopup="dialog"
              title="Access key options"
              className={cn(
                'inline-flex items-center gap-1 h-7 rounded-full px-2 text-[11px] font-semibold border transition-colors cursor-pointer whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500',
                role === 'owner'
                  ? 'border-indigo-200 dark:border-indigo-800 bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-200 hover:bg-indigo-100 dark:hover:bg-indigo-900/60'
                  : 'border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700',
              )}
            >
              {role === 'owner' ? (
                <>
                  <ShieldCheck className="h-3 w-3" />
                  <span>Owner</span>
                </>
              ) : (
                <>
                  <Eye className="h-3 w-3" />
                  <span>View-only</span>
                </>
              )}
              <ChevronDown className="h-3 w-3 opacity-60" />
            </button>

            {menuOpen && (
              <div
                role="dialog"
                aria-label="Access key options"
                className="absolute left-0 top-full mt-1.5 z-50 w-56 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-lg p-2.5 text-xs"
              >
                <div>
                  <p className="font-semibold text-slate-900 dark:text-slate-100">
                    {role === 'owner' ? 'Owner access' : 'View-only access'}
                  </p>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                    {role === 'owner'
                      ? 'Can edit live hires'
                      : 'Read-only live workspace'}
                  </p>
                </div>

                <div className="border-t border-slate-100 dark:border-slate-800 my-2" />

                {!confirmForget ? (
                  <button
                    type="button"
                    onClick={() => setConfirmForget(true)}
                    className="w-full inline-flex items-center gap-1.5 rounded-lg px-2 py-1.5 text-left font-medium text-slate-700 dark:text-slate-200 hover:bg-red-50 dark:hover:bg-red-950/50 hover:text-red-700 dark:hover:text-red-300 transition-colors cursor-pointer"
                  >
                    <KeyRound className="h-3.5 w-3.5" />
                    <span>Forget key</span>
                  </button>
                ) : (
                  <div className="space-y-2">
                    <p className="text-[11px] font-medium text-red-700 dark:text-red-300">
                      Clear key &amp; cache?
                    </p>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => {
                          closeMenu();
                          void forgetAccessKey();
                        }}
                        className="flex-1 h-7 rounded-md bg-red-600 px-2 text-[11px] font-semibold text-white hover:bg-red-700 cursor-pointer"
                      >
                        Yes
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmForget(false)}
                        className="flex-1 h-7 rounded-md border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800 px-2 text-[11px] font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 cursor-pointer"
                      >
                        Cancel
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        )}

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

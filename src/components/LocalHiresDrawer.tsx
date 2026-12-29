import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Download,
  ExternalLink,
  Eye,
  EyeOff,
  Search,
  ShieldAlert,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import { LEVEL_ORDER } from '../config/sfuConfig.ts';
import { useDialogA11y } from '../hooks/useDialogA11y.ts';
import { useSfuStore } from '../store/sfuStore.ts';
import type { OrgLevel } from '../types/domain.ts';
import {
  cn,
  formatDateDisplay,
  formatExactEgp,
} from '../utils/formatters.ts';

type DrawerTab = 'active' | 'archived';

export function LocalHiresDrawer() {
  const backendMode = useSfuStore((s) => s.backendMode);
  const role = useSfuStore((s) => s.role);
  const remoteHires = useSfuStore((s) => s.remoteHires);
  const liveHireConflicts = useSfuStore((s) => s.liveHireConflicts);
  const removeLiveHire = useSfuStore((s) => s.removeLiveHire);
  const hiresDrawerOpen = useSfuStore((s) => s.hiresDrawerOpen);
  const hiresByUsername = useSfuStore((s) => s.hiresByUsername);
  const hireConflicts = useSfuStore((s) => s.hireConflicts);
  const dataset = useSfuStore((s) => s.dataset);
  const resolvedPair = useSfuStore((s) => s.resolvedPair);

  const isLive = backendMode === 'live';
  const isViewer = isLive && role === 'viewer';

  const setHiresDrawerOpen = useSfuStore((s) => s.setHiresDrawerOpen);
  const setExportModalOpen = useSfuStore((s) => s.setExportModalOpen);
  const setConflictModalOpen = useSfuStore((s) => s.setConflictModalOpen);
  const jumpToNode = useSfuStore((s) => s.jumpToNode);
  const selectNode = useSfuStore((s) => s.selectNode);
  const removeHire = useSfuStore((s) => s.removeHire);

  const dialogRef = useRef<HTMLDivElement | null>(null);
  const closeDrawer = useCallback(() => setHiresDrawerOpen(false), [setHiresDrawerOpen]);
  useDialogA11y(hiresDrawerOpen, dialogRef, closeDrawer);

  const [tab, setTab] = useState<DrawerTab>('active');
  const [search, setSearch] = useState('');
  const [levelFilter, setLevelFilter] = useState<OrgLevel | 'ALL'>('ALL');
  const [revealedIds, setRevealedIds] = useState<Set<string>>(() => new Set());
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  // Reset sensitive salary visibility & delete confirmation whenever drawer closes
  useEffect(() => {
    if (!hiresDrawerOpen) {
      setRevealedIds(new Set());
      setConfirmDeleteId(null);
      setActionError(null);
    }
  }, [hiresDrawerOpen]);

  const conflictMap = useMemo(() => {
    const map = new Map<string, string>();
    if (isLive) {
      for (const c of liveHireConflicts) {
        map.set(c.hire.positionUsername, c.kind);
      }
    } else {
      for (const c of hireConflicts) {
        map.set(c.positionUsername, c.kind);
      }
    }
    return map;
  }, [isLive, liveHireConflicts, hireConflicts]);

  const { activeHires, archivedHires } = useMemo(() => {
    if (isLive) {
      const sorted = [...remoteHires].sort((a, b) =>
        b.updatedAt.localeCompare(a.updatedAt),
      );
      const mapRow = (r: (typeof sorted)[number]) => ({
        hireId: r.hireId,
        positionUsername: r.positionUsername,
        level: r.level,
        employeeName: r.employeeName,
        hiringDate: r.hiringDate,
        salaryEgp: r.salaryEGP ?? 0,
        yearsOfExperience: r.yearsOfExperience,
        createdAt: r.createdAt,
        updatedAt: r.updatedAt,
        archived: r.status !== 'active',
        status: r.status,
      });
      return {
        activeHires: sorted.filter((h) => h.status === 'active').map(mapRow),
        archivedHires: sorted.filter((h) => h.status !== 'active').map(mapRow),
      };
    }
    const all = Object.values(hiresByUsername)
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
      .map((h) => ({ ...h, hireId: h.positionUsername, status: h.archived ? 'archived' : 'active' }));
    return {
      activeHires: all.filter((h) => !h.archived),
      archivedHires: all.filter((h) => Boolean(h.archived)),
    };
  }, [isLive, remoteHires, hiresByUsername]);

  const visibleHires = useMemo(() => {
    const source = tab === 'active' ? activeHires : archivedHires;
    const q = search.trim().toLowerCase();
    return source.filter((h) => {
      if (levelFilter !== 'ALL' && h.level !== levelFilter) return false;
      if (!q) return true;
      return (
        h.employeeName.toLowerCase().includes(q) ||
        h.positionUsername.toLowerCase().includes(q)
      );
    });
  }, [tab, activeHires, archivedHires, search, levelFilter]);

  if (!hiresDrawerOpen) return null;

  const toggleReveal = (id: string) => {
    setRevealedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-slate-900/35 dark:bg-slate-950/70"
      onClick={closeDrawer}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-label="Local Hires Registry"
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-xl h-full bg-white dark:bg-slate-900 border-l border-slate-200 dark:border-slate-800 shadow-2xl flex flex-col"
      >
        {/* Header */}
        <div className="shrink-0 px-5 pt-4 pb-3 border-b border-slate-200 dark:border-slate-800">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-indigo-100 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300">
                <Users className="h-4 w-4" />
              </div>
              <div>
                <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                  {isLive ? 'Hires Registry (Google Sheets)' : 'Local Hires Registry'}
                </h2>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  {isLive
                    ? 'Live records from the Hires tab in Google Sheets. Never cached in IndexedDB.'
                    : 'Stored separately from imported Excel snapshots, keyed by position username.'}
                </p>
              </div>
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={() => {
                  setHiresDrawerOpen(false);
                  setExportModalOpen(true);
                }}
                className="inline-flex items-center gap-1 h-7 rounded-lg border border-indigo-300 dark:border-indigo-700 bg-indigo-50 dark:bg-indigo-950/60 px-2.5 text-[11px] font-semibold text-indigo-700 dark:text-indigo-200 hover:bg-indigo-100 dark:hover:bg-indigo-900/60 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
              >
                <Download className="h-3 w-3" />
                Export / Import
              </button>
              <button
                type="button"
                onClick={closeDrawer}
                aria-label="Close hires drawer"
                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          </div>

          {/* Tabs */}
          <div className="mt-3 flex items-center gap-1 -mb-3">
            <button
              type="button"
              onClick={() => setTab('active')}
              className={cn(
                'px-3 py-2 text-xs font-semibold border-b-2 transition-colors cursor-pointer',
                tab === 'active'
                  ? 'border-indigo-600 text-indigo-700 dark:border-indigo-400 dark:text-indigo-300'
                  : 'border-transparent text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200',
              )}
            >
              Active Hires ({activeHires.length})
            </button>
            <button
              type="button"
              onClick={() => setTab('archived')}
              className={cn(
                'px-3 py-2 text-xs font-semibold border-b-2 transition-colors cursor-pointer',
                tab === 'archived'
                  ? 'border-indigo-600 text-indigo-700 dark:border-indigo-400 dark:text-indigo-300'
                  : 'border-transparent text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200',
              )}
            >
              {isLive ? `Closed / Removed (${archivedHires.length})` : `Archived (${archivedHires.length})`}
            </button>
          </div>
        </div>

        {/* Filters */}
        <div className="shrink-0 px-5 py-3 border-b border-slate-100 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/60 space-y-2.5">
          <div className="relative">
            <Search className="h-3.5 w-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search employee name or position username..."
              className="w-full h-8 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 pl-8 pr-3 text-xs text-slate-800 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:border-indigo-500"
            />
          </div>

          <div className="flex items-center gap-1 flex-wrap">
            {(['ALL', ...LEVEL_ORDER] as const).map((lvl) => (
              <button
                key={lvl}
                type="button"
                onClick={() => setLevelFilter(lvl)}
                className={cn(
                  'h-6 rounded-md px-2 text-[10.5px] font-semibold transition-colors cursor-pointer',
                  levelFilter === lvl
                    ? 'bg-indigo-600 text-white'
                    : 'bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-700',
                )}
              >
                {lvl === 'ALL' ? 'All Levels' : lvl}
              </button>
            ))}
          </div>
        </div>

        {/* List */}
        <div className="flex-1 overflow-y-auto p-5 space-y-3 bg-slate-50/40 dark:bg-slate-950/40">
          {actionError && (
            <div
              role="alert"
              className="rounded-lg border border-red-200 dark:border-red-800 bg-red-50 dark:bg-red-950/50 px-3 py-2 text-xs text-red-700 dark:text-red-300"
            >
              {actionError}
            </div>
          )}
          {visibleHires.length === 0 ? (
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-8 text-center text-xs text-slate-500 dark:text-slate-400">
              {tab === 'active'
                ? activeHires.length === 0
                  ? 'No local hires recorded yet. Click any vacant position on the org tree to record a new hire.'
                  : 'No active hires match your search/level filter.'
                : archivedHires.length === 0
                  ? 'No archived hires.'
                  : 'No archived hires match your search/level filter.'}
            </div>
          ) : (
            visibleHires.map((hire) => {
              const id = hire.positionUsername;
              const rowKey = hire.hireId;
              const isRevealed = revealedIds.has(rowKey);
              const isConfirming = confirmDeleteId === rowKey;
              const positionNode = dataset?.positionsById[id];
              const isLocalOverride = Boolean(
                !isLive && !hire.archived && positionNode && !positionNode.isFileVacant,
              );
              const hasConflict = !hire.archived && conflictMap.has(id);
              const canViewInTree = Boolean(
                !hire.archived &&
                  positionNode &&
                  resolvedPair.isLatestStructureMonth,
              );

              return (
                <div
                  key={rowKey}
                  className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3.5 space-y-2.5 shadow-xs"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span className="rounded bg-slate-900 dark:bg-slate-100 px-1.5 py-0.5 text-[10px] font-bold text-white dark:text-slate-900">
                          {hire.level}
                        </span>
                        <span className="text-xs font-bold text-slate-900 dark:text-slate-100 truncate">
                          {hire.employeeName}
                        </span>
                        {hire.archived ? (
                          <span className="rounded-full bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 px-1.5 py-0.5 text-[10px] font-semibold text-slate-600 dark:text-slate-300">
                            Archived
                          </span>
                        ) : hasConflict ? (
                          <span className="inline-flex items-center gap-0.5 rounded-full bg-amber-100 dark:bg-amber-950/70 border border-amber-300 dark:border-amber-700 px-1.5 py-0.5 text-[10px] font-semibold text-amber-900 dark:text-amber-300">
                            <AlertTriangle className="h-2.5 w-2.5" />
                            Conflict
                          </span>
                        ) : isLocalOverride ? (
                          <span className="rounded-full bg-purple-100 dark:bg-purple-950/70 px-1.5 py-0.5 text-[10px] font-semibold text-purple-800 dark:text-purple-300">
                            Local override
                          </span>
                        ) : (
                          <span className="rounded-full bg-indigo-100 dark:bg-indigo-950/70 px-1.5 py-0.5 text-[10px] font-semibold text-indigo-800 dark:text-indigo-200">
                            New hire
                          </span>
                        )}
                      </div>
                      <p className="text-[11px] font-mono text-slate-500 dark:text-slate-400 mt-0.5 truncate">
                        {hire.positionUsername}
                      </p>
                    </div>
                  </div>

                  <div className={cn('grid gap-2 text-[11px]', isViewer ? 'grid-cols-2' : 'grid-cols-3')}>
                    <div className="rounded-lg bg-slate-50 dark:bg-slate-800/60 border border-slate-100 dark:border-slate-700 px-2.5 py-1.5">
                      <span className="block text-[9.5px] text-slate-400 font-medium">
                        Hiring Date
                      </span>
                      <span className="font-semibold text-slate-800 dark:text-slate-200">
                        {formatDateDisplay(hire.hiringDate)}
                      </span>
                    </div>
                    <div className="rounded-lg bg-slate-50 dark:bg-slate-800/60 border border-slate-100 dark:border-slate-700 px-2.5 py-1.5">
                      <span className="block text-[9.5px] text-slate-400 font-medium">
                        Experience
                      </span>
                      <span className="font-semibold text-slate-800 dark:text-slate-200 tabular-nums">
                        {hire.yearsOfExperience} yrs
                      </span>
                    </div>
                    {!isViewer && (
                      <div className="rounded-lg bg-slate-50 dark:bg-slate-800/60 border border-slate-100 dark:border-slate-700 px-2 py-1.5 flex items-center justify-between gap-1">
                        <div className="min-w-0">
                          <span className="block text-[9.5px] text-slate-400 font-medium">
                            Salary
                          </span>
                          <span className="font-semibold text-slate-800 dark:text-slate-200 tabular-nums truncate block">
                            {isRevealed
                              ? formatExactEgp(hire.salaryEgp)
                              : '•••••• EGP'}
                          </span>
                        </div>
                        <button
                          type="button"
                          onClick={() => toggleReveal(rowKey)}
                          aria-label={isRevealed ? 'Hide salary' : 'Reveal salary'}
                          className="shrink-0 rounded p-0.5 text-slate-400 hover:bg-slate-200 dark:hover:bg-slate-700 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
                        >
                          {isRevealed ? (
                            <EyeOff className="h-3.5 w-3.5" />
                          ) : (
                            <Eye className="h-3.5 w-3.5" />
                          )}
                        </button>
                      </div>
                    )}
                  </div>

                  {/* Actions */}
                  {!isConfirming ? (
                    <div className="flex flex-wrap items-center justify-end gap-1.5 pt-0.5">
                      {hasConflict && !isViewer && (
                        <button
                          type="button"
                          onClick={() => {
                            setHiresDrawerOpen(false);
                            setConflictModalOpen(true);
                          }}
                          className="inline-flex items-center gap-1 h-7 rounded-md bg-amber-600 px-2.5 text-[11px] font-semibold text-white hover:bg-amber-700 cursor-pointer"
                        >
                          <AlertTriangle className="h-3 w-3" />
                          Resolve conflict
                        </button>
                      )}
                      {canViewInTree && (
                        <button
                          type="button"
                          onClick={() => {
                            setHiresDrawerOpen(false);
                            jumpToNode(id);
                            selectNode(id);
                          }}
                          className="inline-flex items-center gap-1 h-7 rounded-md border border-indigo-200 dark:border-indigo-800 bg-indigo-50 dark:bg-indigo-950/60 px-2.5 text-[11px] font-semibold text-indigo-700 dark:text-indigo-200 hover:bg-indigo-100 dark:hover:bg-indigo-900/60 cursor-pointer"
                        >
                          <ExternalLink className="h-3 w-3" />
                          View in tree
                        </button>
                      )}
                      {!isViewer && (!isLive || !hire.archived) && (
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(rowKey)}
                          className="inline-flex items-center gap-1 h-7 rounded-md border border-red-200 dark:border-red-800 bg-white dark:bg-slate-900 px-2.5 text-[11px] font-medium text-red-700 dark:text-red-300 hover:bg-red-50 dark:hover:bg-red-950/50 cursor-pointer"
                        >
                          <Trash2 className="h-3 w-3" />
                          {isLive ? 'Undo' : 'Remove'}
                        </button>
                      )}
                    </div>
                  ) : (
                    <div className="rounded-lg border border-red-200 dark:border-red-800 bg-red-50 dark:bg-red-950/50 px-3 py-2 flex items-center justify-between gap-2">
                      <span className="text-[11px] font-medium text-red-900 dark:text-red-200">
                        {isLive
                          ? 'Undo this hire and restore the previous name in Google Sheets?'
                          : 'Remove this hire record permanently?'}
                      </span>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(null)}
                          className="h-6 rounded border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800 px-2 text-[11px] font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 cursor-pointer"
                        >
                          Cancel
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setConfirmDeleteId(null);
                            setActionError(null);
                            if (isLive) {
                              void removeLiveHire(hire.hireId).catch((err) => {
                                setActionError(
                                  err instanceof Error ? err.message : 'Undo failed.',
                                );
                              });
                            } else {
                              void removeHire(id);
                            }
                          }}
                          className="h-6 rounded bg-red-600 px-2 text-[11px] font-semibold text-white hover:bg-red-700 cursor-pointer"
                        >
                          {isLive ? 'Confirm Undo' : 'Confirm Remove'}
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>

        {/* Footer security notice */}
        <div className="shrink-0 px-5 py-3 border-t border-slate-200 dark:border-slate-800 bg-amber-50/80 dark:bg-amber-950/40 flex items-start gap-2">
          <ShieldAlert className="h-4 w-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
          <p className="text-[11px] text-amber-900 dark:text-amber-200 leading-snug">
            {isLive
              ? 'Live hires are stored in the private Hires tab in Google Sheets. Salaries are never cached in your browser or returned to viewer keys.'
              : 'Browser storage (IndexedDB) is not access control. Multi-user use requires a backend with login and role-based permissions.'}
          </p>
        </div>
      </div>
    </div>
  );
}

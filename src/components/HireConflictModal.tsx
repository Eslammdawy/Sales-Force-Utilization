import { useCallback, useRef, useState } from 'react';
import {
  AlertTriangle,
  Archive,
  CheckCircle2,
  Trash2,
  UserCheck,
  X,
} from 'lucide-react';
import { formatMonthLabel } from '../domain/monthArchive.ts';
import { useDialogA11y } from '../hooks/useDialogA11y.ts';
import { useSfuStore } from '../store/sfuStore.ts';
import { cn, formatDateDisplay } from '../utils/formatters.ts';

export function HireConflictModal() {
  const backendMode = useSfuStore((s) => s.backendMode);
  const viewMode = useSfuStore((s) => s.viewMode);
  const role = useSfuStore((s) => s.role);
  const liveHireConflicts = useSfuStore((s) => s.liveHireConflicts);
  const saveLiveHire = useSfuStore((s) => s.saveLiveHire);
  const closeLiveHire = useSfuStore((s) => s.closeLiveHire);
  const conflictModalOpen = useSfuStore((s) => s.conflictModalOpen);
  const resolvedPair = useSfuStore((s) => s.resolvedPair);
  const hireConflicts = useSfuStore((s) => s.hireConflicts);

  const setConflictModalOpen = useSfuStore((s) => s.setConflictModalOpen);
  const acceptFileForConflict = useSfuStore((s) => s.acceptFileForConflict);
  const keepLocalOverrideForConflict = useSfuStore(
    (s) => s.keepLocalOverrideForConflict,
  );
  const removeMissingHireConflict = useSfuStore(
    (s) => s.removeMissingHireConflict,
  );
  const archiveMissingHireConflict = useSfuStore(
    (s) => s.archiveMissingHireConflict,
  );

  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const isLive = backendMode === 'live';
  const isOpen = isLive
    ? conflictModalOpen && viewMode === 'live' && role === 'owner'
    : conflictModalOpen && resolvedPair.isLatestStructureMonth;
  const closeModal = useCallback(
    () => {
      setActionError(null);
      setConflictModalOpen(false);
    },
    [setConflictModalOpen],
  );
  useDialogA11y(isOpen, dialogRef, closeModal);

  if (!isOpen) return null;

  const runAction = async (key: string, fn: () => Promise<void>) => {
    setBusyKey(key);
    setActionError(null);
    try {
      await fn();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Action failed.');
    } finally {
      setBusyKey(null);
    }
  };

  const monthLabel = resolvedPair.activeStructureMonth
    ? formatMonthLabel(resolvedPair.activeStructureMonth)
    : 'the latest month';

  if (isLive) {
    return (
      <div
        className="fixed inset-0 z-[70] flex items-center justify-center bg-slate-900/50 dark:bg-slate-950/75 p-4"
        onClick={closeModal}
      >
        <div
          ref={dialogRef}
          role="dialog"
          aria-modal="true"
          aria-labelledby="hire-conflict-title"
          onClick={(e) => e.stopPropagation()}
          className="w-full max-w-2xl max-h-[85vh] flex flex-col rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-2xl overflow-hidden"
        >
          <div className="shrink-0 flex items-start justify-between gap-3 px-5 py-4 border-b border-slate-200 dark:border-slate-800 bg-amber-50/70 dark:bg-amber-950/40">
            <div className="flex items-start gap-2.5">
              <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-amber-100 dark:bg-amber-950/70 text-amber-700 dark:text-amber-300 shrink-0">
                {liveHireConflicts.length === 0 ? (
                  <CheckCircle2 className="h-5 w-5 text-emerald-600 dark:text-emerald-400" />
                ) : (
                  <AlertTriangle className="h-5 w-5" />
                )}
              </div>
              <div>
                <div className="flex items-center gap-2 flex-wrap">
                  <h2
                    id="hire-conflict-title"
                    className="text-sm font-bold text-slate-900 dark:text-slate-100"
                  >
                    Live Hire Conflicts
                  </h2>
                  {liveHireConflicts.length > 0 && (
                    <span className="rounded-full bg-amber-200 dark:bg-amber-900 px-2 py-0.5 text-[10.5px] font-bold text-amber-950 dark:text-amber-200 tabular-nums">
                      {liveHireConflicts.length} unresolved
                    </span>
                  )}
                </div>
                <p className="text-xs text-slate-600 dark:text-slate-300 mt-0.5">
                  The Google Sheet no longer matches these active records in{' '}
                  <strong>Hires</strong>. Nothing is overwritten automatically.
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={closeModal}
              aria-label="Close conflict modal"
              className="rounded-lg p-1 text-slate-400 hover:bg-amber-100 dark:hover:bg-amber-900/50 cursor-pointer shrink-0"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          <div className="flex-1 overflow-y-auto p-5 space-y-3 bg-slate-50/50 dark:bg-slate-950/40">
            {actionError && (
              <div
                role="alert"
                className="rounded-lg border border-red-200 dark:border-red-800 bg-red-50 dark:bg-red-950/60 px-3 py-2 text-xs text-red-800 dark:text-red-200"
              >
                {actionError}
              </div>
            )}

            {liveHireConflicts.length === 0 ? (
              <div className="rounded-xl border border-emerald-200 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/50 p-6 text-center space-y-2">
                <CheckCircle2 className="h-8 w-8 text-emerald-600 dark:text-emerald-400 mx-auto" />
                <p className="text-sm font-bold text-emerald-900 dark:text-emerald-200">
                  All hires are in sync
                </p>
              </div>
            ) : (
              liveHireConflicts.map((conflict) => {
                const { hire, kind, sheetNameNow, dmOwnNames } = conflict;
                const isBusy = busyKey === hire.hireId;
                const kindLabel =
                  kind === 'vacant_again'
                    ? 'Vacant again in sheet'
                    : kind === 'different_name'
                      ? 'Different name in sheet'
                      : kind === 'dm_mismatch'
                        ? 'DM own rows disagree'
                        : 'Missing from sheet';

                return (
                  <div
                    key={hire.hireId}
                    className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-3 shadow-xs"
                  >
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span className="rounded bg-slate-900 dark:bg-slate-100 px-1.5 py-0.5 text-[10px] font-bold text-white dark:text-slate-900">
                          {hire.level}
                        </span>
                        <span className="text-xs font-mono font-semibold text-slate-800 dark:text-slate-200">
                          {hire.positionUsername}
                        </span>
                      </div>
                      <span className="rounded-full px-2 py-0.5 text-[10.5px] font-semibold bg-amber-100 dark:bg-amber-950/70 text-amber-900 dark:text-amber-200 border border-amber-300 dark:border-amber-700">
                        {kindLabel}
                      </span>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
                      <div className="rounded-lg border border-indigo-200 dark:border-indigo-800 bg-indigo-50/50 dark:bg-indigo-950/40 p-2.5">
                        <p className="text-[10px] font-semibold uppercase tracking-wide text-indigo-700 dark:text-indigo-300">
                          Hires tab record
                        </p>
                        <p className="mt-1 font-bold text-slate-900 dark:text-slate-100">
                          {hire.sheetName}
                        </p>
                        <p className="text-[11px] text-slate-600 dark:text-slate-400">
                          Hired: {formatDateDisplay(hire.hiringDate)}
                        </p>
                      </div>
                      <div className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/60 p-2.5">
                        <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                          Current sheet ({monthLabel})
                        </p>
                        <p className="mt-1 font-bold text-slate-900 dark:text-slate-100">
                          {sheetNameNow ?? '(not found)'}
                        </p>
                        {dmOwnNames && dmOwnNames.length > 0 && (
                          <p className="text-[11px] text-amber-800 dark:text-amber-300 mt-0.5">
                            Own rows: {dmOwnNames.join(', ')}
                          </p>
                        )}
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
                      {kind === 'vacant_again' && sheetNameNow && (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() =>
                            void runAction(hire.hireId, async () => {
                              // Close the stale record first, then re-apply via saveHire
                              await closeLiveHire(hire.hireId);
                              await saveLiveHire({
                                positionUsername: hire.positionUsername,
                                level: hire.level,
                                expectedCurrentName: sheetNameNow,
                                newName: hire.sheetName,
                                hiringDate: hire.hiringDate,
                                salary: hire.salaryEGP ?? 1,
                                yearsOfExperience: hire.yearsOfExperience,
                              });
                            })
                          }
                          className="inline-flex items-center gap-1 h-8 rounded-lg bg-indigo-600 px-3 text-xs font-semibold text-white hover:bg-indigo-700 cursor-pointer disabled:opacity-50"
                        >
                          <UserCheck className="h-3.5 w-3.5" />
                          Apply again
                        </button>
                      )}
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() =>
                          void runAction(hire.hireId, () =>
                            closeLiveHire(hire.hireId),
                          )
                        }
                        className="inline-flex items-center gap-1 h-8 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 cursor-pointer disabled:opacity-50"
                      >
                        <Archive className="h-3.5 w-3.5" />
                        Close hire
                      </button>
                    </div>
                  </div>
                );
              })
            )}
          </div>

          <div className="shrink-0 flex items-center justify-end px-5 py-3 border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
            <button
              type="button"
              onClick={closeModal}
              className="h-8 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-4 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 cursor-pointer"
            >
              {liveHireConflicts.length === 0 ? 'Done' : 'Resolve Later'}
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div
      className="fixed inset-0 z-[70] flex items-center justify-center bg-slate-900/50 dark:bg-slate-950/75 p-4"
      onClick={closeModal}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="hire-conflict-title"
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-2xl max-h-[85vh] flex flex-col rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-2xl overflow-hidden"
      >
        {/* Header */}
        <div className="shrink-0 flex items-start justify-between gap-3 px-5 py-4 border-b border-slate-200 dark:border-slate-800 bg-amber-50/70 dark:bg-amber-950/40">
          <div className="flex items-start gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-amber-100 dark:bg-amber-950/70 text-amber-700 dark:text-amber-300 shrink-0">
              {hireConflicts.length === 0 ? (
                <CheckCircle2 className="h-5 w-5 text-emerald-600 dark:text-emerald-400" />
              ) : (
                <AlertTriangle className="h-5 w-5" />
              )}
            </div>
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <h2
                  id="hire-conflict-title"
                  className="text-sm font-bold text-slate-900 dark:text-slate-100"
                >
                  Hire Conflict Resolution
                </h2>
                {hireConflicts.length > 0 && (
                  <span className="rounded-full bg-amber-200 dark:bg-amber-900 px-2 py-0.5 text-[10.5px] font-bold text-amber-950 dark:text-amber-200 tabular-nums">
                    {hireConflicts.length} unresolved
                  </span>
                )}
              </div>
              <p className="text-xs text-slate-600 dark:text-slate-300 mt-0.5">
                The structure file for <strong>{monthLabel}</strong> differs
                from locally recorded hires below. Unresolved local overrides
                stay active on the tree until you choose an action.
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={closeModal}
            aria-label="Close conflict modal"
            className="rounded-lg p-1 text-slate-400 hover:bg-amber-100 dark:hover:bg-amber-900/50 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-3 bg-slate-50/50 dark:bg-slate-950/40">
          {hireConflicts.length === 0 ? (
            <div className="rounded-xl border border-emerald-200 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/50 p-6 text-center space-y-2">
              <CheckCircle2 className="h-8 w-8 text-emerald-600 dark:text-emerald-400 mx-auto" />
              <p className="text-sm font-bold text-emerald-900 dark:text-emerald-200">
                All conflicts resolved
              </p>
              <p className="text-xs text-emerald-800 dark:text-emerald-300">
                Every local hire matches the current {monthLabel} structure or
                has an accepted resolution.
              </p>
            </div>
          ) : (
            hireConflicts.map((conflict) => {
              const isBusy = busyKey === conflict.positionUsername;
              const isFilled = conflict.kind === 'filled_in_file';
              return (
                <div
                  key={conflict.positionUsername}
                  className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-3 shadow-xs"
                >
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span className="rounded bg-slate-900 dark:bg-slate-100 px-1.5 py-0.5 text-[10px] font-bold text-white dark:text-slate-900">
                        {conflict.fileLevel ?? conflict.hire.level}
                      </span>
                      <span className="text-xs font-mono font-semibold text-slate-800 dark:text-slate-200">
                        {conflict.positionUsername}
                      </span>
                    </div>
                    <span
                      className={cn(
                        'rounded-full px-2 py-0.5 text-[10.5px] font-semibold',
                        isFilled
                          ? 'bg-purple-100 dark:bg-purple-950/70 text-purple-800 dark:text-purple-200 border border-purple-200 dark:border-purple-800'
                          : 'bg-red-50 dark:bg-red-950/60 text-red-700 dark:text-red-300 border border-red-200 dark:border-red-800',
                      )}
                    >
                      {isFilled ? 'Filled in new file' : 'Removed from file'}
                    </span>
                  </div>

                  {isFilled ? (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
                      <div className="rounded-lg border border-indigo-200 dark:border-indigo-800 bg-indigo-50/50 dark:bg-indigo-950/40 p-2.5">
                        <p className="text-[10px] font-semibold uppercase tracking-wide text-indigo-700 dark:text-indigo-300">
                          Local Hire (active override)
                        </p>
                        <p className="mt-1 font-bold text-slate-900 dark:text-slate-100">
                          {conflict.hire.employeeName}
                        </p>
                        <p className="text-[11px] text-slate-600 dark:text-slate-400">
                          Hired: {formatDateDisplay(conflict.hire.hiringDate)}
                        </p>
                      </div>
                      <div className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/60 p-2.5">
                        <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                          New Structure File ({monthLabel})
                        </p>
                        <p className="mt-1 font-bold text-slate-900 dark:text-slate-100">
                          {conflict.fileEmployeeName ?? '—'}
                        </p>
                        <p className="text-[11px] text-slate-600 dark:text-slate-400">
                          Status: Filled in CRM
                        </p>
                      </div>
                    </div>
                  ) : (
                    <div className="rounded-lg border border-red-100 dark:border-red-900/60 bg-red-50/40 dark:bg-red-950/30 p-2.5 text-xs">
                      <p className="text-[10px] font-semibold uppercase tracking-wide text-red-700 dark:text-red-300">
                        Local Hire (position no longer in {monthLabel})
                      </p>
                      <p className="mt-1 font-bold text-slate-900 dark:text-slate-100">
                        {conflict.hire.employeeName}
                      </p>
                      <p className="text-[11px] text-slate-600 dark:text-slate-400">
                        Hired: {formatDateDisplay(conflict.hire.hiringDate)}
                      </p>
                    </div>
                  )}

                  <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
                    {isFilled ? (
                      <>
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() =>
                            void runAction(conflict.positionUsername, () =>
                              acceptFileForConflict(conflict.positionUsername),
                            )
                          }
                          className="inline-flex items-center gap-1 h-8 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 cursor-pointer disabled:opacity-50"
                        >
                          <Trash2 className="h-3.5 w-3.5 text-slate-500 dark:text-slate-400" />
                          Accept new file (drop local hire)
                        </button>
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() =>
                            void runAction(conflict.positionUsername, () =>
                              keepLocalOverrideForConflict(
                                conflict.positionUsername,
                              ),
                            )
                          }
                          className="inline-flex items-center gap-1 h-8 rounded-lg bg-indigo-600 px-3 text-xs font-semibold text-white hover:bg-indigo-700 cursor-pointer disabled:opacity-50"
                        >
                          <UserCheck className="h-3.5 w-3.5" />
                          Keep local override
                        </button>
                      </>
                    ) : (
                      <>
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() =>
                            void runAction(conflict.positionUsername, () =>
                              removeMissingHireConflict(
                                conflict.positionUsername,
                              ),
                            )
                          }
                          className="inline-flex items-center gap-1 h-8 rounded-lg border border-red-200 dark:border-red-800 bg-red-50 dark:bg-red-950/60 px-3 text-xs font-semibold text-red-700 dark:text-red-300 hover:bg-red-100 dark:hover:bg-red-900/60 cursor-pointer disabled:opacity-50"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                          Remove
                        </button>
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() =>
                            void runAction(conflict.positionUsername, () =>
                              archiveMissingHireConflict(
                                conflict.positionUsername,
                              ),
                            )
                          }
                          className="inline-flex items-center gap-1 h-8 rounded-lg bg-slate-800 dark:bg-slate-700 px-3 text-xs font-semibold text-white hover:bg-slate-900 dark:hover:bg-slate-600 cursor-pointer disabled:opacity-50"
                        >
                          <Archive className="h-3.5 w-3.5" />
                          Keep archived for export
                        </button>
                      </>
                    )}
                  </div>
                </div>
              );
            })
          )}
        </div>

        {/* Footer */}
        <div className="shrink-0 flex items-center justify-end gap-2 px-5 py-3 border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
          <button
            type="button"
            onClick={closeModal}
            className={cn(
              'h-8 rounded-lg px-4 text-xs font-semibold cursor-pointer transition-colors',
              hireConflicts.length === 0
                ? 'bg-emerald-600 text-white hover:bg-emerald-700'
                : 'border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700',
            )}
          >
            {hireConflicts.length === 0 ? 'Done' : 'Resolve Later'}
          </button>
        </div>
      </div>
    </div>
  );
}

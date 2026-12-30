import { useEffect, useRef, useState } from 'react';
import { Database, ShieldAlert, Trash2 } from 'lucide-react';
import { formatMonthLabel } from '../domain/monthArchive.ts';
import { useSfuStore, type UploadKind } from '../store/sfuStore.ts';
import type { SnapshotSummary } from '../types/domain.ts';
import { formatRelativeTimestamp } from '../utils/formatters.ts';

function SnapshotSection({
  title,
  kind,
  items,
  activeMonth,
  confirmDeleteKey,
  onRequestDelete,
  onCancelDelete,
  onConfirmDelete,
}: {
  title: string;
  kind: UploadKind;
  items: SnapshotSummary[];
  activeMonth: string | null;
  confirmDeleteKey: string | null;
  onRequestDelete: (key: string) => void;
  onCancelDelete: () => void;
  onConfirmDelete: (kind: UploadKind, month: string) => void;
}) {
  return (
    <div>
      <h4 className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 mb-1.5">
        {title} ({items.length})
      </h4>
      {items.length === 0 ? (
        <p className="text-xs text-slate-400 italic py-1">No months uploaded</p>
      ) : (
        <ul className="space-y-1.5">
          {items.map((item) => {
            const key = `${kind}:${item.month}`;
            const isActive = activeMonth === item.month;
            const isConfirming = confirmDeleteKey === key;
            return (
              <li
                key={key}
                className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-800/60 px-2.5 py-2"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <span className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                        {formatMonthLabel(item.month)}
                      </span>
                      <span className="text-[10px] text-slate-400 font-mono">
                        {item.month}
                      </span>
                      {isActive && (
                        <span className="rounded bg-indigo-100 dark:bg-indigo-950/80 px-1.5 py-0.5 text-[10px] font-semibold text-indigo-700 dark:text-indigo-200">
                          Active
                        </span>
                      )}
                    </div>
                    <p
                      className="text-[11px] text-slate-600 dark:text-slate-400 truncate mt-0.5"
                      title={item.fileName}
                    >
                      {item.fileName}
                    </p>
                    <p className="text-[10px] text-slate-400 mt-0.5 tabular-nums">
                      {item.rowCount.toLocaleString()} rows ·{' '}
                      {formatRelativeTimestamp(item.loadedAt)}
                    </p>
                  </div>

                  {!isConfirming ? (
                    <button
                      type="button"
                      onClick={() => onRequestDelete(key)}
                      title={`Delete ${formatMonthLabel(item.month)} snapshot`}
                      className="shrink-0 rounded p-1 text-slate-400 hover:bg-red-50 dark:hover:bg-red-950/50 hover:text-red-600 dark:hover:text-red-400 cursor-pointer"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  ) : (
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => onConfirmDelete(kind, item.month)}
                        className="rounded bg-red-600 px-2 py-0.5 text-[10px] font-semibold text-white hover:bg-red-700 cursor-pointer"
                      >
                        Delete
                      </button>
                      <button
                        type="button"
                        onClick={onCancelDelete}
                        className="rounded border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800 px-2 py-0.5 text-[10px] font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-700 cursor-pointer"
                      >
                        Cancel
                      </button>
                    </div>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

export function DataManagerPopover() {
  const [open, setOpen] = useState(false);
  const [confirmDeleteKey, setConfirmDeleteKey] = useState<string | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);

  const structureMonths = useSfuStore((s) => s.structureMonths);
  const salesMonths = useSfuStore((s) => s.salesMonths);
  const resolvedPair = useSfuStore((s) => s.resolvedPair);
  const deleteSnapshot = useSfuStore((s) => s.deleteSnapshot);

  useEffect(() => {
    if (!open) return;
    const handlePointerDown = (e: MouseEvent) => {
      if (
        containerRef.current &&
        !containerRef.current.contains(e.target as Node)
      ) {
        setOpen(false);
        setConfirmDeleteKey(null);
      }
    };
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpen(false);
        setConfirmDeleteKey(null);
      }
    };
    window.addEventListener('mousedown', handlePointerDown);
    window.addEventListener('keydown', handleKey);
    return () => {
      window.removeEventListener('mousedown', handlePointerDown);
      window.removeEventListener('keydown', handleKey);
    };
  }, [open]);

  const totalCount = structureMonths.length + salesMonths.length;

  return (
    <div ref={containerRef} className="relative shrink-0">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        title="Manage Data"
        className="shrink-0 inline-flex items-center gap-1 h-7 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2 text-[11px] font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 transition-colors cursor-pointer whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
      >
        <Database className="h-3.5 w-3.5 text-slate-500 dark:text-slate-400" />
        <span className="sr-only xl:not-sr-only">Manage Data</span>
        {totalCount > 0 && (
          <span className="rounded-full bg-slate-100 dark:bg-slate-700 px-1.5 py-0.5 text-[10px] font-semibold text-slate-600 dark:text-slate-200 tabular-nums leading-none">
            {totalCount}
          </span>
        )}
      </button>

      {open && (
        <div className="absolute right-0 top-full mt-1.5 z-50 w-96 max-w-[calc(100vw-2rem)] rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-xl overflow-hidden">
          <div className="px-3.5 py-2.5 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between">
            <h3 className="text-xs font-bold text-slate-900 dark:text-slate-100">
              Stored Monthly Snapshots
            </h3>
            <button
              type="button"
              onClick={() => setOpen(false)}
              className="text-[11px] text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200 cursor-pointer"
            >
              Close
            </button>
          </div>

          <div className="p-3.5 space-y-4 max-h-[60vh] overflow-y-auto">
            <SnapshotSection
              title="Structure (FFAllocation)"
              kind="structure"
              items={structureMonths}
              activeMonth={resolvedPair.activeStructureMonth}
              confirmDeleteKey={confirmDeleteKey}
              onRequestDelete={setConfirmDeleteKey}
              onCancelDelete={() => setConfirmDeleteKey(null)}
              onConfirmDelete={(kind, month) => {
                setConfirmDeleteKey(null);
                void deleteSnapshot(kind, month);
              }}
            />
            <SnapshotSection
              title="Sales Achievement (Raw Data)"
              kind="sales"
              items={salesMonths}
              activeMonth={resolvedPair.activeSalesMonth}
              confirmDeleteKey={confirmDeleteKey}
              onRequestDelete={setConfirmDeleteKey}
              onCancelDelete={() => setConfirmDeleteKey(null)}
              onConfirmDelete={(kind, month) => {
                setConfirmDeleteKey(null);
                void deleteSnapshot(kind, month);
              }}
            />
          </div>

          <div className="px-3.5 py-2.5 border-t border-slate-100 dark:border-slate-800 bg-amber-50/70 dark:bg-amber-950/40 flex items-start gap-2">
            <ShieldAlert className="h-3.5 w-3.5 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
            <p className="text-[11px] text-amber-900 dark:text-amber-200 leading-snug">
              Static local-only app — uploaded Excel files and monthly snapshots
              stay strictly inside your browser&apos;s storage (IndexedDB) and
              are never sent to a server. Each visitor opening this link has
              their own private local workspace.
            </p>
          </div>
        </div>
      )}
    </div>
  );
}

import { useCallback, useRef, useState } from 'react';
import * as XLSX from 'xlsx';
import {
  AlertTriangle,
  Archive,
  CheckCircle2,
  Download,
  Loader2,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { formatMonthLabel } from '../domain/monthArchive.ts';
import { prefillHireName } from '../domain/liveHires.ts';
import { useDialogA11y } from '../hooks/useDialogA11y.ts';
import { sfuRepository } from '../repositories/dexieRepository.ts';
import { useSfuStore } from '../store/sfuStore.ts';
import { normalizeDateForInput } from '../utils/formatters.ts';

type MigrationRowStatus =
  | { state: 'idle' }
  | { state: 'running' }
  | { state: 'done' }
  | { state: 'error'; message: string };

export function LegacyMigrationModal() {
  const legacyDataPrompt = useSfuStore((s) => s.legacyDataPrompt);
  const liveDataset = useSfuStore((s) => s.liveDataset);
  const saveLiveHire = useSfuStore((s) => s.saveLiveHire);
  const discardLegacyHire = useSfuStore((s) => s.discardLegacyHire);
  const deleteLegacyArchivedMonths = useSfuStore(
    (s) => s.deleteLegacyArchivedMonths,
  );
  const dismissLegacyPrompt = useSfuStore((s) => s.dismissLegacyPrompt);

  const [statuses, setStatuses] = useState<Record<string, MigrationRowStatus>>({});
  const [migrating, setMigrating] = useState(false);
  const [exportingArchive, setExportingArchive] = useState(false);
  const [confirmDeleteArchive, setConfirmDeleteArchive] = useState(false);

  const dialogRef = useRef<HTMLDivElement | null>(null);
  const closeModal = useCallback(() => dismissLegacyPrompt(), [dismissLegacyPrompt]);
  useDialogA11y(Boolean(legacyDataPrompt), dialogRef, closeModal);

  if (!legacyDataPrompt) return null;

  const { hires, structureMonths, salesMonths } = legacyDataPrompt;
  const hasArchive = structureMonths.length > 0 || salesMonths.length > 0;

  const handleMigrateAll = async () => {
    setMigrating(true);
    try {
      for (const h of hires) {
        const key = h.positionUsername;
        if (statuses[key]?.state === 'done') continue;
        setStatuses((prev) => ({ ...prev, [key]: { state: 'running' } }));

        const node = liveDataset?.positionsById[key];
        if (!node) {
          setStatuses((prev) => ({
            ...prev,
            [key]: { state: 'error', message: 'Position not found in the live sheet.' },
          }));
          continue;
        }
        if (node.level !== 'Rep' && node.level !== 'DM') {
          setStatuses((prev) => ({
            ...prev,
            [key]: {
              state: 'error',
              message: `${node.level} positions are read-only in Google Sheets.`,
            },
          }));
          continue;
        }

        try {
          await saveLiveHire({
            positionUsername: key,
            level: node.level,
            expectedCurrentName: node.displayName,
            newName: prefillHireName(node.displayName, h.employeeName),
            hiringDate: normalizeDateForInput(h.hiringDate) || h.hiringDate,
            salary: h.salaryEgp,
            yearsOfExperience: h.yearsOfExperience,
          });
          await discardLegacyHire(key);
          setStatuses((prev) => ({ ...prev, [key]: { state: 'done' } }));
        } catch (err) {
          setStatuses((prev) => ({
            ...prev,
            [key]: {
              state: 'error',
              message: err instanceof Error ? err.message : 'Migration failed.',
            },
          }));
        }
      }
    } finally {
      setMigrating(false);
    }
  };

  const handleExportArchive = async () => {
    setExportingArchive(true);
    try {
      for (const s of structureMonths) {
        const snap = await sfuRepository.getStructureSnapshot(s.month);
        if (!snap) continue;
        const rows = snap.ffResult.rows.map((r) => ({
          PositionID: r.positionId,
          BrickID: r.brickId,
          Brick: r.brick,
          Line: r.line,
          Share: r.share,
          Date: r.date,
          HiringDate: r.hiringDate,
          Emp1Code: r.emp1Code,
          Emp1Name: r.emp1Name,
          Emp1Username: r.emp1Username,
          Emp2Name: r.emp2Name,
          Emp2Username: r.emp2Username,
          Emp3Name: r.emp3Name,
          Emp3Username: r.emp3Username,
          Emp4Name: r.emp4Name,
          Emp4Username: r.emp4Username,
          Emp5Name: r.emp5Name,
          Emp5Username: r.emp5Username,
        }));
        const wb = XLSX.utils.book_new();
        XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(rows), 'FFAllocation');
        XLSX.writeFile(wb, `SFU_Archived_FFAllocation_${s.month}.xlsx`);
      }
      for (const s of salesMonths) {
        const snap = await sfuRepository.getSalesSnapshot(s.month);
        if (!snap) continue;
        const rows = snap.salesResult.rows.map((r) => ({
          L1Name: r.l1Name,
          L2Name: r.l2Name,
          L3Name: r.l3Name,
          L4Name: r.l4Name,
          EmployeeCode: r.employeeCode,
          LineName: r.lineName,
          BrandName: r.brandName,
          ItemName: r.itemName,
          TargetValue: r.targetValue,
          SalesValue: r.salesValue,
          LastYearValue: r.lastYearValue,
          Date: r.date,
        }));
        const wb = XLSX.utils.book_new();
        XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(rows), 'Raw Data');
        XLSX.writeFile(wb, `SFU_Archived_Sales_${s.month}.xlsx`);
      }
    } finally {
      setExportingArchive(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[80] flex items-center justify-center bg-slate-900/55 dark:bg-slate-950/80 p-4"
      onClick={closeModal}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="legacy-migration-title"
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-2xl max-h-[85vh] flex flex-col rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-2xl overflow-hidden"
      >
        <div className="shrink-0 flex items-start justify-between gap-3 px-5 py-4 border-b border-slate-200 dark:border-slate-800">
          <div>
            <h2
              id="legacy-migration-title"
              className="text-sm font-bold text-slate-900 dark:text-slate-100"
            >
              Previous Browser Data Detected
            </h2>
            <p className="text-xs text-slate-600 dark:text-slate-300 mt-0.5">
              Old local data from before Google Sheets sync was found in this
              browser. Nothing is deleted automatically.
            </p>
          </div>
          <button
            type="button"
            onClick={closeModal}
            aria-label="Close"
            className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-5 space-y-5 bg-slate-50/40 dark:bg-slate-950/30">
          {hires.length > 0 && (
            <section className="space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-xs font-bold text-slate-800 dark:text-slate-200">
                  Old Local Hires ({hires.length})
                </h3>
                <button
                  type="button"
                  disabled={migrating}
                  onClick={() => void handleMigrateAll()}
                  className="inline-flex items-center gap-1.5 h-8 rounded-lg bg-indigo-600 px-3 text-xs font-semibold text-white hover:bg-indigo-700 cursor-pointer disabled:opacity-50"
                >
                  {migrating ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Upload className="h-3.5 w-3.5" />
                  )}
                  Migrate all to Google Sheets
                </button>
              </div>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                Each hire is sent through <code>saveHire</code>. Successful rows
                are removed from this browser (including salaries). Any conflict
                or error stays listed below until you discard or resolve it.
              </p>

              <ul className="space-y-2">
                {hires.map((h) => {
                  const st = statuses[h.positionUsername] ?? { state: 'idle' };
                  return (
                    <li
                      key={h.positionUsername}
                      className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3 flex flex-wrap items-center justify-between gap-2 text-xs"
                    >
                      <div className="min-w-0">
                        <p className="font-bold text-slate-900 dark:text-slate-100">
                          {h.employeeName}{' '}
                          <span className="font-normal text-slate-500">
                            ({h.level})
                          </span>
                        </p>
                        <p className="text-[11px] font-mono text-slate-500">
                          {h.positionUsername} · {h.hiringDate}
                        </p>
                        {st.state === 'error' && (
                          <p className="mt-1 inline-flex items-center gap-1 text-[11px] text-red-700 dark:text-red-300">
                            <AlertTriangle className="h-3 w-3 shrink-0" />
                            {st.message}
                          </p>
                        )}
                      </div>
                      <div className="flex items-center gap-2">
                        {st.state === 'running' && (
                          <Loader2 className="h-4 w-4 animate-spin text-indigo-600" />
                        )}
                        {st.state === 'done' && (
                          <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                        )}
                        <button
                          type="button"
                          disabled={migrating}
                          onClick={() => void discardLegacyHire(h.positionUsername)}
                          className="inline-flex items-center gap-1 h-7 rounded-md border border-red-200 dark:border-red-800 px-2 text-[11px] font-medium text-red-700 dark:text-red-300 hover:bg-red-50 dark:hover:bg-red-950/50 cursor-pointer disabled:opacity-50"
                        >
                          <Trash2 className="h-3 w-3" />
                          Discard from browser
                        </button>
                      </div>
                    </li>
                  );
                })}
              </ul>
            </section>
          )}

          {hasArchive && (
            <section className="space-y-2.5 pt-2 border-t border-slate-200 dark:border-slate-800">
              <div className="flex items-center gap-2">
                <Archive className="h-4 w-4 text-slate-500" />
                <h3 className="text-xs font-bold text-slate-800 dark:text-slate-200">
                  Archived Monthly Snapshots ({structureMonths.length} structure ·{' '}
                  {salesMonths.length} sales)
                </h3>
              </div>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                Live mode shows only the current month from Google Sheets. You
                can export your old browser snapshots to Excel before deleting
                them:
              </p>
              <div className="flex flex-wrap gap-1.5 text-[11px]">
                {structureMonths.map((s) => (
                  <span
                    key={`ff-${s.month}`}
                    className="rounded-full border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-0.5"
                  >
                    FF: {formatMonthLabel(s.month)}
                  </span>
                ))}
                {salesMonths.map((s) => (
                  <span
                    key={`s-${s.month}`}
                    className="rounded-full border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-0.5"
                  >
                    Sales: {formatMonthLabel(s.month)}
                  </span>
                ))}
              </div>

              <div className="flex flex-wrap items-center gap-2 pt-1">
                <button
                  type="button"
                  disabled={exportingArchive}
                  onClick={() => void handleExportArchive()}
                  className="inline-flex items-center gap-1.5 h-8 rounded-lg border border-indigo-300 dark:border-indigo-700 bg-indigo-50 dark:bg-indigo-950/60 px-3 text-xs font-semibold text-indigo-700 dark:text-indigo-200 hover:bg-indigo-100 cursor-pointer disabled:opacity-50"
                >
                  {exportingArchive ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Download className="h-3.5 w-3.5" />
                  )}
                  Export all (.xlsx)
                </button>

                {!confirmDeleteArchive ? (
                  <button
                    type="button"
                    onClick={() => setConfirmDeleteArchive(true)}
                    className="inline-flex items-center gap-1.5 h-8 rounded-lg border border-red-200 dark:border-red-800 px-3 text-xs font-medium text-red-700 dark:text-red-300 hover:bg-red-50 dark:hover:bg-red-950/50 cursor-pointer"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    Delete archived months
                  </button>
                ) : (
                  <div className="flex items-center gap-1.5 text-xs">
                    <span className="text-red-700 dark:text-red-300 font-medium">
                      Delete permanently?
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        setConfirmDeleteArchive(false);
                        void deleteLegacyArchivedMonths();
                      }}
                      className="h-7 rounded bg-red-600 px-2.5 font-semibold text-white hover:bg-red-700 cursor-pointer"
                    >
                      Confirm
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmDeleteArchive(false)}
                      className="h-7 rounded border border-slate-300 dark:border-slate-600 px-2.5 cursor-pointer"
                    >
                      Cancel
                    </button>
                  </div>
                )}
              </div>
            </section>
          )}
        </div>

        <div className="shrink-0 flex justify-end px-5 py-3 border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
          <button
            type="button"
            disabled={migrating}
            onClick={closeModal}
            className="h-8 rounded-lg border border-slate-300 dark:border-slate-700 px-4 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer disabled:opacity-50"
          >
            Decide Later
          </button>
        </div>
      </div>
    </div>
  );
}

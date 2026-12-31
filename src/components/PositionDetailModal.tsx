import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ChevronLeft,
  ChevronRight,
  Eye,
  EyeOff,
  History,
  MapPin,
  Pencil,
  Search,
  ShieldAlert,
  UserCheck,
  UserPlus,
  UserX,
  X,
} from 'lucide-react';
import {
  getLineBrandsMap,
} from '../domain/brickHistory.ts';
import {
  collectNodeBricks,
  type AllocatedBrickRow,
} from '../domain/bricksHelper.ts';
import { isVacantName, normalizeKey } from '../domain/buildOrgAndJoin.ts';
import { formatMonthLabel } from '../domain/monthArchive.ts';
import { getAncestorIds } from '../domain/treeLayout.ts';
import { useDialogA11y } from '../hooks/useDialogA11y.ts';
import { useSfuStore } from '../store/sfuStore.ts';
import {
  cn,
  formatDateDisplay,
  formatExactEgp,
  formatPercent,
  formatSharePercent,
} from '../utils/formatters.ts';
import { BrickHistoryModal } from './BrickHistoryModal.tsx';
import { HireForm } from './HireForm.tsx';

type ModalTab = 'overview' | 'bricks' | 'history' | 'brands';

const PAGE_SIZE = 25;

export function PositionDetailModal() {
  const selectedNodeId = useSfuStore((s) => s.selectedNodeId);
  const dataset = useSfuStore((s) => s.dataset);
  const metrics = useSfuStore((s) => s.metrics);
  const selectedLines = useSfuStore((s) => s.selectedLines);
  const resolvedPair = useSfuStore((s) => s.resolvedPair);
  const structureMonths = useSfuStore((s) => s.structureMonths);
  const hireConflicts = useSfuStore((s) => s.hireConflicts);
  const backendMode = useSfuStore((s) => s.backendMode);
  const viewMode = useSfuStore((s) => s.viewMode);
  const liveHireConflicts = useSfuStore((s) => s.liveHireConflicts);

  const selectNode = useSfuStore((s) => s.selectNode);
  const jumpToNode = useSfuStore((s) => s.jumpToNode);
  const saveHire = useSfuStore((s) => s.saveHire);
  const saveLiveHire = useSfuStore((s) => s.saveLiveHire);
  const switchToLatestStructureMonth = useSfuStore(
    (s) => s.switchToLatestStructureMonth,
  );
  const setConflictModalOpen = useSfuStore((s) => s.setConflictModalOpen);

  const isLive = backendMode === 'live';
  const isPreview = isLive && viewMode === 'preview';

  const [activeTab, setActiveTab] = useState<ModalTab>('overview');
  const [isEditingHire, setIsEditingHire] = useState(false);
  const [salaryRevealed, setSalaryRevealed] = useState(false);

  const [brickSearch, setBrickSearch] = useState('');
  const [brickVacantOnly, setBrickVacantOnly] = useState(false);
  const [brickPage, setBrickPage] = useState(1);

  const [historySearch, setHistorySearch] = useState('');
  const [historyVacantOnly, setHistoryVacantOnly] = useState(false);
  const [historyPage, setHistoryPage] = useState(1);
  const [historyTarget, setHistoryTarget] = useState<AllocatedBrickRow | null>(null);

  const [brandSearch, setBrandSearch] = useState('');

  // Reset all transient modal UI state (including salary reveal) on close or node change
  useEffect(() => {
    setActiveTab('overview');
    setIsEditingHire(false);
    setSalaryRevealed(false);
    setBrickSearch('');
    setBrickVacantOnly(false);
    setBrickPage(1);
    setHistorySearch('');
    setHistoryVacantOnly(false);
    setHistoryPage(1);
    setHistoryTarget(null);
    setBrandSearch('');
  }, [selectedNodeId]);

  const dialogRef = useRef<HTMLDivElement | null>(null);
  const closeModal = useCallback(() => selectNode(null), [selectNode]);
  const closeHistoryModal = useCallback(() => setHistoryTarget(null), []);
  useDialogA11y(Boolean(selectedNodeId), dialogRef, closeModal, {
    paused: Boolean(historyTarget),
  });

  useEffect(() => {
    setBrickPage(1);
  }, [brickSearch, brickVacantOnly]);

  useEffect(() => {
    setHistoryPage(1);
  }, [historySearch, historyVacantOnly]);

  const node = selectedNodeId && dataset ? dataset.positionsById[selectedNodeId] : null;
  const nodeMetric =
    selectedNodeId && metrics ? metrics.nodeMetricsById[selectedNodeId] : null;

  const bricksResult = useMemo(() => {
    if (!dataset || !metrics || !selectedNodeId) {
      return { rows: [], uniqueBrickCount: 0, vacantRepRowCount: 0 };
    }
    return collectNodeBricks(dataset, selectedNodeId, metrics, selectedLines);
  }, [dataset, metrics, selectedNodeId, selectedLines]);

  const filteredBrickRows = useMemo(() => {
    const q = brickSearch.trim().toLowerCase();
    return bricksResult.rows.filter((row) => {
      if (brickVacantOnly && !row.isVacant) return false;
      if (!q) return true;
      return (
        row.brick.toLowerCase().includes(q) ||
        row.brickId.toLowerCase().includes(q) ||
        row.line.toLowerCase().includes(q) ||
        row.repName.toLowerCase().includes(q) ||
        row.repUsername.toLowerCase().includes(q)
      );
    });
  }, [bricksResult.rows, brickSearch, brickVacantOnly]);

  const filteredHistoryRows = useMemo(() => {
    const q = historySearch.trim().toLowerCase();
    return bricksResult.rows.filter((row) => {
      if (historyVacantOnly && !row.isVacant) return false;
      if (!q) return true;
      return (
        row.brick.toLowerCase().includes(q) ||
        row.brickId.toLowerCase().includes(q) ||
        row.line.toLowerCase().includes(q) ||
        row.repName.toLowerCase().includes(q) ||
        row.repUsername.toLowerCase().includes(q)
      );
    });
  }, [bricksResult.rows, historySearch, historyVacantOnly]);

  const lineBrandsMap = useMemo(() => {
    if (!dataset) return {};
    return getLineBrandsMap(dataset);
  }, [dataset]);

  const filteredBrands = useMemo(() => {
    if (!nodeMetric) return [];
    const q = brandSearch.trim().toLowerCase();
    if (!q) return nodeMetric.brandAchievements;
    return nodeMetric.brandAchievements.filter((b) =>
      b.brandName.toLowerCase().includes(q),
    );
  }, [nodeMetric, brandSearch]);

  if (!selectedNodeId || !dataset || !metrics || !node || !nodeMetric) {
    return null;
  }

  const isRep = node.level === 'Rep';
  const isWritableLevel = node.level === 'Rep' || node.level === 'DM';
  const isLocalOverride = !isLive && Boolean(nodeMetric.hire && !node.isFileVacant);
  const unresolvedConflict = !isLive
    ? hireConflicts.find((c) => c.positionUsername === node.id)
    : undefined;
  const unresolvedLiveConflict = isLive && !isPreview
    ? liveHireConflicts.find((c) => c.hire.positionUsername === node.id)
    : undefined;
  const latestMonth = structureMonths[0]?.month ?? null;

  const managerChain = getAncestorIds(dataset, selectedNodeId)
    .reverse()
    .map((id) => ({
      id,
      name:
        metrics.nodeMetricsById[id]?.displayName ??
        dataset.positionsById[id]?.displayName ??
        id,
      level: dataset.positionsById[id]?.level ?? '',
    }));

  const totalBrickPages = Math.max(
    1,
    Math.ceil(filteredBrickRows.length / PAGE_SIZE),
  );
  const safeBrickPage = Math.min(brickPage, totalBrickPages);
  const brickStartIdx = (safeBrickPage - 1) * PAGE_SIZE;
  const pageBrickRows = filteredBrickRows.slice(
    brickStartIdx,
    brickStartIdx + PAGE_SIZE,
  );

  const totalHistoryPages = Math.max(
    1,
    Math.ceil(filteredHistoryRows.length / PAGE_SIZE),
  );
  const safeHistoryPage = Math.min(historyPage, totalHistoryPages);
  const historyStartIdx = (safeHistoryPage - 1) * PAGE_SIZE;
  const pageHistoryRows = filteredHistoryRows.slice(
    historyStartIdx,
    historyStartIdx + PAGE_SIZE,
  );

  const historyTargetBrands = historyTarget
    ? (lineBrandsMap[normalizeKey(historyTarget.line)] ?? [])
    : [];

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 dark:bg-slate-950/75 p-3 sm:p-5"
      onClick={closeModal}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-label={`${nodeMetric.displayName} details`}
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-3xl max-h-[90vh] flex flex-col rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-2xl overflow-hidden"
      >
        {/* Header */}
        <div className="shrink-0 px-5 pt-4 pb-3 border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <div className="flex items-center gap-1.5 flex-wrap">
                <span className="rounded bg-slate-900 dark:bg-slate-100 px-2 py-0.5 text-[10px] font-bold text-white dark:text-slate-900 tracking-wide">
                  {node.level}
                </span>
                {nodeMetric.isVacant ? (
                  <span className="inline-flex items-center gap-1 rounded-full border border-dashed border-amber-500 bg-amber-100 dark:bg-amber-950/70 px-2 py-0.5 text-[11px] font-semibold text-amber-900 dark:text-amber-300">
                    <UserX className="h-3 w-3" />
                    Vacant
                  </span>
                ) : isLocalOverride ? (
                  <span className="inline-flex items-center gap-1 rounded-full border border-purple-200 dark:border-purple-800 bg-purple-100 dark:bg-purple-950/70 px-2 py-0.5 text-[11px] font-semibold text-purple-800 dark:text-purple-200">
                    <UserCheck className="h-3 w-3" />
                    Local Override
                  </span>
                ) : nodeMetric.isNewHire ? (
                  <span className="inline-flex items-center gap-1 rounded-full bg-indigo-100 dark:bg-indigo-950/70 px-2 py-0.5 text-[11px] font-semibold text-indigo-800 dark:text-indigo-200">
                    <UserCheck className="h-3 w-3" />
                    New hire
                  </span>
                ) : (
                  <span className="inline-flex items-center rounded-full bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-800 px-2 py-0.5 text-[11px] font-semibold text-emerald-700 dark:text-emerald-300">
                    Active
                  </span>
                )}
                {node.source === 'sales' && (
                  <span className="inline-flex items-center rounded-full border border-sky-200 dark:border-sky-800 bg-sky-50 dark:bg-sky-950/60 px-2 py-0.5 text-[10px] font-semibold text-sky-700 dark:text-sky-300">
                    From Sales
                  </span>
                )}
                {nodeMetric.lines.map((line) => (
                  <span
                    key={line}
                    className="rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-1.5 py-0.5 text-[10px] font-medium text-slate-600 dark:text-slate-300"
                  >
                    {line}
                  </span>
                ))}
              </div>

              <h2 className="mt-1.5 text-lg font-bold text-slate-900 dark:text-slate-100 break-words leading-snug">
                {nodeMetric.displayName}
              </h2>

              {nodeMetric.hire && (
                <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                  File name:{' '}
                  <span className="font-medium text-slate-700 dark:text-slate-300">
                    {nodeMetric.originalName}
                  </span>
                </p>
              )}

              <div className="mt-1 flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-[11px] text-slate-500 dark:text-slate-400 font-mono">
                <span>{node.username}</span>
                {node.position && node.position !== node.username && (
                  <span>· Pos: {node.position}</span>
                )}
                {node.emp1Code && <span>· Code: {node.emp1Code}</span>}
                {node.positionId && <span>· PosID: {node.positionId}</span>}
                {node.hiringDate && (
                  <span className="font-sans">
                    · CRM Hired: {formatDateDisplay(node.hiringDate)}
                  </span>
                )}
              </div>
            </div>

            <button
              type="button"
              onClick={closeModal}
              aria-label="Close modal"
              className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
            >
              <X className="h-4.5 w-4.5" />
            </button>
          </div>

          {/* Tab bar */}
          <div
            role="tablist"
            aria-label="Position details sections"
            className="mt-3 flex items-center gap-1 border-b border-transparent -mb-3"
          >
            {(
              [
                { id: 'overview', label: 'Overview', count: null },
                {
                  id: 'bricks',
                  label: 'Allocated Bricks',
                  count: bricksResult.rows.length,
                },
                {
                  id: 'history',
                  label: 'Bricks Sales History',
                  count: bricksResult.rows.length,
                },
                {
                  id: 'brands',
                  label: 'Achievement by Brand',
                  count: nodeMetric.brandAchievements.length,
                },
              ] as const
            ).map((tab) => {
              const active = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  role="tab"
                  type="button"
                  aria-selected={active}
                  onClick={() => setActiveTab(tab.id)}
                  className={cn(
                    'inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold border-b-2 transition-colors cursor-pointer whitespace-nowrap',
                    active
                      ? 'border-indigo-600 text-indigo-700 dark:border-indigo-400 dark:text-indigo-300'
                      : 'border-transparent text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200 hover:border-slate-300 dark:hover:border-slate-600',
                  )}
                >
                  <span>{tab.label}</span>
                  {tab.count !== null && (
                    <span
                      className={cn(
                        'rounded-full px-1.5 py-0.5 text-[10px] tabular-nums',
                        active
                          ? 'bg-indigo-100 dark:bg-indigo-950/70 text-indigo-700 dark:text-indigo-200'
                          : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400',
                      )}
                    >
                      {tab.count.toLocaleString()}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto px-5 py-4 space-y-5 bg-slate-50/40 dark:bg-slate-950/40">
          {activeTab === 'overview' && (
            <>
              {/* Manager chain */}
              {managerChain.length > 0 && (
                <div>
                  <h3 className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400 mb-1.5">
                    Manager Chain
                  </h3>
                  <div className="flex flex-wrap items-center gap-1 text-xs">
                    {managerChain.map((m, idx) => (
                      <div key={m.id} className="inline-flex items-center gap-1">
                        {idx > 0 && (
                          <ChevronRight className="h-3 w-3 text-slate-300 dark:text-slate-600" />
                        )}
                        <button
                          type="button"
                          onClick={() => {
                            jumpToNode(m.id);
                            selectNode(m.id);
                          }}
                          className="rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-2 py-0.5 text-slate-700 dark:text-slate-200 hover:border-indigo-300 dark:hover:border-indigo-700 hover:bg-indigo-50 dark:hover:bg-indigo-950/60 hover:text-indigo-700 dark:hover:text-indigo-200 transition-colors cursor-pointer"
                        >
                          <span className="font-bold text-[10px] mr-1 text-slate-400">
                            {m.level}
                          </span>
                          {m.name}
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Sales KPIs */}
              <div>
                <h3 className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400 mb-2">
                  Sales Achievement
                </h3>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3">
                    <p className="text-[10px] font-medium text-slate-500 dark:text-slate-400">
                      Target
                    </p>
                    <p className="mt-1 text-sm font-bold text-slate-900 dark:text-slate-100 tabular-nums">
                      {formatExactEgp(nodeMetric.targetValue)}
                    </p>
                  </div>
                  <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3">
                    <p className="text-[10px] font-medium text-slate-500 dark:text-slate-400">
                      Sales
                    </p>
                    <p className="mt-1 text-sm font-bold text-slate-900 dark:text-slate-100 tabular-nums">
                      {formatExactEgp(nodeMetric.salesValue)}
                    </p>
                  </div>
                  <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3">
                    <p className="text-[10px] font-medium text-slate-500 dark:text-slate-400">
                      Achievement %
                    </p>
                    <p
                      className={cn(
                        'mt-1 text-sm font-bold tabular-nums',
                        nodeMetric.achievementStatus === 'green'
                          ? 'text-emerald-700 dark:text-emerald-400'
                          : nodeMetric.achievementStatus === 'red'
                            ? 'text-red-700 dark:text-red-400'
                            : 'text-slate-500 dark:text-slate-400',
                      )}
                    >
                      {formatPercent(nodeMetric.achievementPct)}
                    </p>
                  </div>
                </div>
              </div>

              {/* Team Rollup (Managers only) */}
              {!isRep && (
                <div>
                  <h3 className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400 mb-2">
                    Team Rollup
                  </h3>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3 flex items-center justify-between">
                      <div>
                        <p className="text-[10px] font-medium text-slate-500 dark:text-slate-400">
                          Medical Reps Below
                        </p>
                        <p className="mt-0.5 text-base font-bold text-slate-900 dark:text-slate-100 tabular-nums">
                          {nodeMetric.totalRepsBelow}
                        </p>
                      </div>
                      <span
                        className={cn(
                          'rounded-full px-2 py-0.5 text-[11px] font-semibold tabular-nums',
                          nodeMetric.vacantRepsBelow > 0
                            ? 'bg-amber-100 dark:bg-amber-950/70 text-amber-900 dark:text-amber-300 border border-dashed border-amber-400 dark:border-amber-600'
                            : 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300',
                        )}
                      >
                        {nodeMetric.vacantRepsBelow} vacant
                      </span>
                    </div>
                    <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3 flex items-center justify-between">
                      <div>
                        <p className="text-[10px] font-medium text-slate-500 dark:text-slate-400">
                          All Positions Below
                        </p>
                        <p className="mt-0.5 text-base font-bold text-slate-900 dark:text-slate-100 tabular-nums">
                          {nodeMetric.totalPositionsBelow}
                        </p>
                      </div>
                      <span
                        className={cn(
                          'rounded-full px-2 py-0.5 text-[11px] font-semibold tabular-nums',
                          nodeMetric.vacantPositionsBelow > 0
                            ? 'bg-amber-100 dark:bg-amber-950/70 text-amber-900 dark:text-amber-300 border border-dashed border-amber-400 dark:border-amber-600'
                            : 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300',
                        )}
                      >
                        {nodeMetric.vacantPositionsBelow} vacant
                      </span>
                    </div>
                  </div>
                </div>
              )}

              {/* Hiring / Assignment Section */}
              <div>
                <h3 className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400 mb-2">
                  Hiring &amp; Assignment
                </h3>

                {isPreview ? (
                  <div className="rounded-xl border border-amber-300 dark:border-amber-700 bg-amber-50/80 dark:bg-amber-950/50 p-4 text-xs text-amber-900 dark:text-amber-200">
                    Excel preview mode (in memory only) — hiring and conflict checks are disabled.
                  </div>
                ) : !resolvedPair.isLatestStructureMonth ? (
                  <div className="rounded-xl border border-indigo-200 dark:border-indigo-800 bg-indigo-50/80 dark:bg-indigo-950/50 p-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                    <div className="flex items-start gap-2.5">
                      <History className="h-4.5 w-4.5 text-indigo-600 dark:text-indigo-400 shrink-0 mt-0.5" />
                      <div>
                        <p className="text-xs font-semibold text-indigo-950 dark:text-indigo-100">
                          Historical month (read-only)
                        </p>
                        <p className="text-[11px] text-indigo-800 dark:text-indigo-200 mt-0.5">
                          You are viewing{' '}
                          <strong>
                            {resolvedPair.activeStructureMonth
                              ? formatMonthLabel(resolvedPair.activeStructureMonth)
                              : 'an archived month'}
                          </strong>
                          . Local hires can only be recorded or edited on the
                          latest uploaded structure month.
                        </p>
                      </div>
                    </div>
                    {latestMonth && (
                      <button
                        type="button"
                        onClick={() => void switchToLatestStructureMonth()}
                        className="shrink-0 h-8 rounded-lg bg-indigo-600 px-3 text-xs font-semibold text-white hover:bg-indigo-700 transition-colors cursor-pointer whitespace-nowrap"
                      >
                        Switch to latest month ({formatMonthLabel(latestMonth)})
                      </button>
                    )}
                  </div>
                ) : nodeMetric.hire ? (
                  <div className="rounded-xl border border-indigo-200 dark:border-indigo-800 bg-white dark:bg-slate-900 p-4 space-y-3">
                    {unresolvedConflict && (
                      <div className="rounded-lg border border-amber-300 dark:border-amber-700 bg-amber-50 dark:bg-amber-950/50 px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-xs text-amber-900 dark:text-amber-200">
                        <div className="flex items-center gap-2">
                          <AlertTriangle className="h-4 w-4 text-amber-600 dark:text-amber-400 shrink-0" />
                          <span>
                            Unresolved conflict: the structure file now lists{' '}
                            <strong>{nodeMetric.originalName}</strong> for this
                            position.
                          </span>
                        </div>
                        <button
                          type="button"
                          onClick={() => setConflictModalOpen(true)}
                          className="rounded-md bg-amber-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-amber-700 cursor-pointer"
                        >
                          Resolve conflict
                        </button>
                      </div>
                    )}

                    {isEditingHire ? (
                      <>
                        <div className="flex items-center justify-between">
                          <span className="text-xs font-bold text-slate-900 dark:text-slate-100">
                            Edit Local Hire
                          </span>
                          <span className="text-[11px] text-slate-500 dark:text-slate-400 font-mono">
                            {node.username}
                          </span>
                        </div>
                        <HireForm
                          mode="edit"
                          level={node.level}
                          positionUsername={node.id}
                          initialValues={{
                            employeeName: nodeMetric.hire.employeeName,
                            hiringDate: nodeMetric.hire.hiringDate,
                            salaryEgp: nodeMetric.hire.salaryEgp,
                            yearsOfExperience:
                              nodeMetric.hire.yearsOfExperience,
                          }}
                          onCancel={() => setIsEditingHire(false)}
                          onSubmit={async (values) => {
                            await saveHire({
                              positionUsername: node.id,
                              level: node.level,
                              ...values,
                            });
                            setIsEditingHire(false);
                            setSalaryRevealed(false);
                          }}
                        />
                      </>
                    ) : (
                      <>
                        <div className="flex flex-wrap items-start justify-between gap-2">
                          <div>
                            <div className="flex items-center gap-2">
                              <span className="text-sm font-bold text-slate-900 dark:text-slate-100">
                                {nodeMetric.hire.employeeName}
                              </span>
                              <span
                                className={cn(
                                  'rounded-full px-2 py-0.5 text-[10px] font-semibold',
                                  isLocalOverride
                                    ? 'bg-purple-100 dark:bg-purple-950/70 text-purple-800 dark:text-purple-200'
                                    : 'bg-indigo-100 dark:bg-indigo-950/70 text-indigo-800 dark:text-indigo-200',
                                )}
                              >
                                {isLocalOverride ? 'Local Override' : 'New hire'}
                              </span>
                            </div>
                            <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                              {isLocalOverride
                                ? `Overriding file employee "${nodeMetric.originalName}"`
                                : `Recorded against vacant position "${nodeMetric.originalName}"`}
                            </p>
                          </div>

                          {!isLive && (
                            <div className="flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => setIsEditingHire(true)}
                                className="inline-flex items-center gap-1 h-7 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 cursor-pointer"
                              >
                                <Pencil className="h-3 w-3" />
                                Edit Hire
                              </button>
                            </div>
                          )}
                        </div>

                        <div className="grid grid-cols-1 gap-2.5 pt-1 sm:grid-cols-3">
                          <div className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-800/60 px-3 py-2">
                            <p className="text-[10px] font-medium text-slate-500 dark:text-slate-400">
                              Hiring Date
                            </p>
                            <p className="mt-0.5 text-xs font-semibold text-slate-900 dark:text-slate-100">
                              {formatDateDisplay(nodeMetric.hire.hiringDate)}
                            </p>
                          </div>
                          <div className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-800/60 px-3 py-2">
                            <p className="text-[10px] font-medium text-slate-500 dark:text-slate-400">
                              Experience
                            </p>
                            <p className="mt-0.5 text-xs font-semibold text-slate-900 dark:text-slate-100 tabular-nums">
                              {nodeMetric.hire.yearsOfExperience}{' '}
                              {nodeMetric.hire.yearsOfExperience === 1
                                ? 'year'
                                : 'years'}
                            </p>
                          </div>
                          <div className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-800/60 px-3 py-2 flex items-center justify-between gap-2">
                            <div className="min-w-0">
                              <p className="text-[10px] font-medium text-slate-500 dark:text-slate-400">
                                Monthly Salary
                              </p>
                              <p className="mt-0.5 text-xs font-semibold text-slate-900 dark:text-slate-100 tabular-nums truncate">
                                {salaryRevealed
                                  ? formatExactEgp(nodeMetric.hire.salaryEgp)
                                  : '•••••• EGP'}
                              </p>
                            </div>
                            <button
                              type="button"
                              onClick={() => setSalaryRevealed((v) => !v)}
                              aria-label={
                                salaryRevealed
                                  ? 'Hide salary'
                                  : 'Reveal salary'
                              }
                              className="shrink-0 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-1.5 text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-700 hover:text-slate-800 dark:hover:text-slate-200 cursor-pointer"
                            >
                              {salaryRevealed ? (
                                <EyeOff className="h-3.5 w-3.5" />
                              ) : (
                                <Eye className="h-3.5 w-3.5" />
                              )}
                            </button>
                          </div>
                        </div>
                      </>
                    )}
                  </div>
                ) : nodeMetric.isVacant ? (
                  node.source === 'sales' ? (
                    <div className="rounded-xl border border-sky-200 dark:border-sky-800 bg-sky-50/70 dark:bg-sky-950/40 p-4 text-xs text-sky-900 dark:text-sky-200">
                      Position added from Sales (not in FFAllocation yet). Add this position to FFAllocation in Google Sheets to record a hire.
                    </div>
                  ) : isLive && node.ffDisplayName && !isVacantName(node.ffDisplayName) ? (
                    <div className="rounded-xl border border-amber-300 dark:border-amber-700 bg-amber-50/80 dark:bg-amber-950/50 p-4 text-xs text-amber-900 dark:text-amber-200">
                      FFAllocation still lists <strong>{node.ffDisplayName}</strong> while Sales marks this position Vacant. Update FFAllocation to Vacant before recording a new hire.
                    </div>
                  ) : isLive && !isWritableLevel ? (
                    <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/50 p-4 text-xs text-slate-600 dark:text-slate-300">
                      Read-only in Google Sheets — only <strong>Rep</strong> and <strong>DM</strong> positions can be hired here.
                    </div>
                  ) : (
                    <div className="rounded-xl border-2 border-dashed border-amber-400 dark:border-amber-600 bg-amber-50/40 dark:bg-amber-950/30 p-4 space-y-3">
                      {unresolvedLiveConflict && (
                        <div className="rounded-lg border border-amber-300 dark:border-amber-700 bg-amber-50 dark:bg-amber-950/50 px-3 py-2 flex items-center justify-between gap-2 text-xs text-amber-900 dark:text-amber-200">
                          <span>This position has an active hire conflict in Google Sheets.</span>
                          <button
                            type="button"
                            onClick={() => setConflictModalOpen(true)}
                            className="rounded-md bg-amber-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-amber-700 cursor-pointer"
                          >
                            Resolve
                          </button>
                        </div>
                      )}
                      <div className="flex items-center gap-2">
                        <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-indigo-100 dark:bg-indigo-950/70 text-indigo-700 dark:text-indigo-300">
                          <UserPlus className="h-4 w-4" />
                        </div>
                        <div>
                          <h4 className="text-xs font-bold text-slate-900 dark:text-slate-100">
                            Record New Hire
                          </h4>
                          <p className="text-[11px] text-slate-600 dark:text-slate-300">
                            {isLive
                              ? `Writes this ${node.level} hire directly to Google Sheets after confirmation.`
                              : `Fill this vacant ${node.level} position. Gauges and tree counts update immediately upon saving.`}
                          </p>
                        </div>
                      </div>
                      <HireForm
                        mode="create"
                        level={node.level}
                        positionUsername={node.id}
                        isLiveMode={isLive}
                        currentSheetName={node.ffDisplayName ?? node.displayName}
                        onSubmit={async (values) => {
                          if (isLive && (node.level === 'Rep' || node.level === 'DM')) {
                            await saveLiveHire({
                              positionUsername: node.id,
                              level: node.level,
                              expectedCurrentName: node.ffDisplayName ?? node.displayName,
                              newName: values.sheetName ?? values.employeeName,
                              hiringDate: values.hiringDate,
                              salary: values.salaryEgp,
                              yearsOfExperience: values.yearsOfExperience,
                            });
                            return;
                          }
                          await saveHire({
                            positionUsername: node.id,
                            level: node.level,
                            employeeName: values.employeeName,
                            hiringDate: values.hiringDate,
                            salaryEgp: values.salaryEgp,
                            yearsOfExperience: values.yearsOfExperience,
                          });
                        }}
                      />
                    </div>
                  )
                ) : (
                  <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-4 py-3 flex items-center justify-between gap-3">
                    <div className="flex items-center gap-2.5">
                      <span className="h-2.5 w-2.5 rounded-full bg-emerald-500 shrink-0" />
                      <div>
                        <p className="text-xs font-semibold text-slate-800 dark:text-slate-100">
                          Filled in structure file
                        </p>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400">
                          {node.hiringDate
                            ? `CRM hiring date: ${formatDateDisplay(node.hiringDate)}`
                            : 'No CRM hiring date recorded.'}
                        </p>
                      </div>
                    </div>
                    <span className="rounded-full bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-800 px-2 py-0.5 text-[11px] font-medium text-emerald-700 dark:text-emerald-300">
                      Active
                    </span>
                  </div>
                )}

                <div className="mt-2.5 flex items-start gap-1.5 text-[10.5px] text-slate-500 dark:text-slate-400">
                  <ShieldAlert className="h-3.5 w-3.5 text-slate-400 shrink-0 mt-0.5" />
                  <span>
                    {isLive
                      ? 'Salaries are stored only in the Hires tab in Google Sheets and are never cached in your browser.'
                      : 'Browser storage (IndexedDB) is not access control. Multi-user use requires a backend with login and role-based permissions.'}
                  </span>
                </div>
              </div>
            </>
          )}

          {activeTab === 'bricks' && (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 flex-wrap">
                  <MapPin className="h-4 w-4 text-slate-400" />
                  <span className="text-xs font-semibold text-slate-800 dark:text-slate-200 tabular-nums">
                    {bricksResult.uniqueBrickCount.toLocaleString()} unique{' '}
                    {bricksResult.uniqueBrickCount === 1 ? 'brick' : 'bricks'} ·{' '}
                    {bricksResult.rows.length.toLocaleString()}{' '}
                    {bricksResult.rows.length === 1
                      ? 'assignment'
                      : 'assignments'}
                  </span>
                  {selectedLines.length > 0 && (
                    <span className="rounded-full border border-indigo-200 dark:border-indigo-800 bg-indigo-50 dark:bg-indigo-950/60 px-2 py-0.5 text-[10.5px] font-medium text-indigo-700 dark:text-indigo-200">
                      Filtered to {selectedLines.length}{' '}
                      {selectedLines.length === 1 ? 'line' : 'lines'}
                    </span>
                  )}
                </div>

                {!isRep && bricksResult.rows.length > 0 && (
                  <div className="flex flex-wrap items-center gap-2">
                    <div className="relative">
                      <Search className="h-3.5 w-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                      <input
                        type="text"
                        value={brickSearch}
                        onChange={(e) => setBrickSearch(e.target.value)}
                        placeholder="Search brick, line, or rep..."
                        className="h-8 w-52 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 pl-8 pr-2.5 text-xs text-slate-800 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:border-indigo-500"
                      />
                    </div>
                    <button
                      type="button"
                      onClick={() => setBrickVacantOnly((v) => !v)}
                      aria-pressed={brickVacantOnly}
                      className={cn(
                        'h-8 rounded-lg border px-2.5 text-[11px] font-semibold transition-colors cursor-pointer whitespace-nowrap',
                        brickVacantOnly
                          ? 'border-amber-400 dark:border-amber-600 bg-amber-100 dark:bg-amber-950/70 text-amber-900 dark:text-amber-200'
                          : 'border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700',
                      )}
                    >
                      Vacant reps only ({bricksResult.vacantRepRowCount})
                    </button>
                  </div>
                )}
              </div>

              {filteredBrickRows.length === 0 ? (
                <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-8 text-center text-xs text-slate-500 dark:text-slate-400">
                  {bricksResult.rows.length === 0
                    ? 'No bricks allocated for this position under the active line filter.'
                    : 'No brick assignments match your search filter.'}
                </div>
              ) : (
                <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead className="bg-slate-50 dark:bg-slate-800/60 border-b border-slate-200 dark:border-slate-800 text-[10.5px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                        <tr>
                          <th className="px-3.5 py-2">Brick</th>
                          {isRep && <th className="px-3 py-2">Brick ID</th>}
                          <th className="px-3 py-2">Line</th>
                          {!isRep && <th className="px-3 py-2">Medical Rep</th>}
                          <th className="px-3.5 py-2 text-right">Share</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                        {(isRep ? bricksResult.rows : pageBrickRows).map(
                          (row) => (
                            <tr
                              key={row.key}
                              className="hover:bg-slate-50/70 dark:hover:bg-slate-800/50 transition-colors"
                            >
                              <td className="px-3.5 py-2">
                                <p className="font-medium text-slate-900 dark:text-slate-100">
                                  {row.brick || '—'}
                                </p>
                                {!isRep && (
                                  <p className="text-[10px] font-mono text-slate-400">
                                    ID: {row.brickId || '—'}
                                  </p>
                                )}
                              </td>
                              {isRep && (
                                <td className="px-3 py-2 font-mono text-[11px] text-slate-500 dark:text-slate-400">
                                  {row.brickId || '—'}
                                </td>
                              )}
                              <td className="px-3 py-2">
                                <span className="rounded bg-slate-100 dark:bg-slate-800 px-1.5 py-0.5 text-[10.5px] font-medium text-slate-700 dark:text-slate-300">
                                  {row.line}
                                </span>
                              </td>
                              {!isRep && (
                                <td className="px-3 py-2">
                                  <div className="flex items-center gap-1.5 flex-wrap">
                                    <button
                                      type="button"
                                      onClick={() => {
                                        jumpToNode(row.repId);
                                        selectNode(row.repId);
                                      }}
                                      className="font-medium text-indigo-700 dark:text-indigo-300 hover:underline text-left cursor-pointer"
                                    >
                                      {row.repName}
                                    </button>
                                    {row.isVacant ? (
                                      <span className="rounded-full border border-dashed border-amber-400 dark:border-amber-600 bg-amber-100 dark:bg-amber-950/70 px-1.5 py-0.5 text-[9.5px] font-semibold text-amber-900 dark:text-amber-300">
                                        Vacant
                                      </span>
                                    ) : row.isNewHire ? (
                                      <span className="rounded-full bg-indigo-100 dark:bg-indigo-950/70 px-1.5 py-0.5 text-[9.5px] font-semibold text-indigo-800 dark:text-indigo-200">
                                        New hire
                                      </span>
                                    ) : null}
                                  </div>
                                </td>
                              )}
                              <td className="px-3.5 py-2 text-right font-semibold text-slate-800 dark:text-slate-200 tabular-nums">
                                {formatSharePercent(row.share)}
                              </td>
                            </tr>
                          ),
                        )}
                      </tbody>
                    </table>
                  </div>

                  {/* Footer */}
                  <div className="px-3.5 py-2 border-t border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/40 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-600 dark:text-slate-400 tabular-nums">
                    {isRep ? (
                      <span>
                        Total allocated bricks:{' '}
                        <strong className="text-slate-900 dark:text-slate-100">
                          {bricksResult.rows.length}
                        </strong>
                      </span>
                    ) : (
                      <>
                        <span>
                          Showing{' '}
                          <strong className="text-slate-900 dark:text-slate-100">
                            {brickStartIdx + 1}–
                            {Math.min(
                              brickStartIdx + PAGE_SIZE,
                              filteredBrickRows.length,
                            )}
                          </strong>{' '}
                          of{' '}
                          <strong className="text-slate-900 dark:text-slate-100">
                            {filteredBrickRows.length.toLocaleString()}
                          </strong>{' '}
                          assignments
                        </span>
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            disabled={safeBrickPage <= 1}
                            onClick={() =>
                              setBrickPage((p) => Math.max(1, p - 1))
                            }
                            aria-label="Previous page"
                            className="inline-flex items-center gap-0.5 h-7 rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-40 cursor-pointer disabled:cursor-not-allowed"
                          >
                            <ChevronLeft className="h-3.5 w-3.5" />
                            Prev
                          </button>
                          <span className="px-1.5 font-medium">
                            Page {safeBrickPage} of {totalBrickPages}
                          </span>
                          <button
                            type="button"
                            disabled={safeBrickPage >= totalBrickPages}
                            onClick={() =>
                              setBrickPage((p) =>
                                Math.min(totalBrickPages, p + 1),
                              )
                            }
                            aria-label="Next page"
                            className="inline-flex items-center gap-0.5 h-7 rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-40 cursor-pointer disabled:cursor-not-allowed"
                          >
                            Next
                            <ChevronRight className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </>
                    )}
                  </div>
                </div>
              )}
            </div>
          )}

          {activeTab === 'history' && (
            <div className="space-y-3">
              {!isLive ? (
                <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-8 text-center text-xs text-slate-600 dark:text-slate-300">
                  Historical sales needs the live connection
                </div>
              ) : (
                <>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2 flex-wrap">
                      <History className="h-4 w-4 text-slate-400" />
                      <span className="text-xs font-semibold text-slate-800 dark:text-slate-200 tabular-nums">
                        {bricksResult.uniqueBrickCount.toLocaleString()} unique{' '}
                        {bricksResult.uniqueBrickCount === 1 ? 'brick' : 'bricks'} ·{' '}
                        {bricksResult.rows.length.toLocaleString()}{' '}
                        {bricksResult.rows.length === 1
                          ? 'assignment'
                          : 'assignments'}
                      </span>
                      {selectedLines.length > 0 && (
                        <span className="rounded-full border border-indigo-200 dark:border-indigo-800 bg-indigo-50 dark:bg-indigo-950/60 px-2 py-0.5 text-[10.5px] font-medium text-indigo-700 dark:text-indigo-200">
                          Filtered to {selectedLines.length}{' '}
                          {selectedLines.length === 1 ? 'line' : 'lines'}
                        </span>
                      )}
                    </div>

                    {!isRep && bricksResult.rows.length > 0 && (
                      <div className="flex flex-wrap items-center gap-2">
                        <div className="relative">
                          <Search className="h-3.5 w-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                          <input
                            type="text"
                            value={historySearch}
                            onChange={(e) => setHistorySearch(e.target.value)}
                            placeholder="Search brick, line, or rep..."
                            className="h-8 w-52 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 pl-8 pr-2.5 text-xs text-slate-800 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:border-indigo-500"
                          />
                        </div>
                        <button
                          type="button"
                          onClick={() => setHistoryVacantOnly((v) => !v)}
                          aria-pressed={historyVacantOnly}
                          className={cn(
                            'h-8 rounded-lg border px-2.5 text-[11px] font-semibold transition-colors cursor-pointer whitespace-nowrap',
                            historyVacantOnly
                              ? 'border-amber-400 dark:border-amber-600 bg-amber-100 dark:bg-amber-950/70 text-amber-900 dark:text-amber-200'
                              : 'border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700',
                          )}
                        >
                          Vacant reps only ({bricksResult.vacantRepRowCount})
                        </button>
                      </div>
                    )}
                  </div>

                  {filteredHistoryRows.length === 0 ? (
                    <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-8 text-center text-xs text-slate-500 dark:text-slate-400">
                      {bricksResult.rows.length === 0
                        ? 'No bricks allocated for this position under the active line filter.'
                        : 'No brick assignments match your search filter.'}
                    </div>
                  ) : (
                    <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
                      <div className="overflow-x-auto">
                        <table className="w-full text-left text-xs">
                          <thead className="bg-slate-50 dark:bg-slate-800/60 border-b border-slate-200 dark:border-slate-800 text-[10.5px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                            <tr>
                              <th className="px-3.5 py-2">Brick</th>
                              <th className="px-3 py-2">Brick ID</th>
                              <th className="px-3 py-2">Line</th>
                              {!isRep && <th className="px-3 py-2">Medical Rep</th>}
                              <th className="px-3 py-2 text-right">Share</th>
                              <th className="px-3.5 py-2 text-right">History</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                            {(isRep ? bricksResult.rows : pageHistoryRows).map(
                              (row) => (
                                <tr
                                  key={row.key}
                                  className="hover:bg-slate-50/70 dark:hover:bg-slate-800/50 transition-colors"
                                >
                                  <td className="px-3.5 py-2 font-medium text-slate-900 dark:text-slate-100">
                                    {row.brick || '—'}
                                  </td>
                                  <td className="px-3 py-2 font-mono text-[11px] text-slate-500 dark:text-slate-400">
                                    {row.brickId || '—'}
                                  </td>
                                  <td className="px-3 py-2">
                                    <span className="rounded bg-slate-100 dark:bg-slate-800 px-1.5 py-0.5 text-[10.5px] font-medium text-slate-700 dark:text-slate-300">
                                      {row.line}
                                    </span>
                                  </td>
                                  {!isRep && (
                                    <td className="px-3 py-2">
                                      <div className="flex items-center gap-1.5 flex-wrap">
                                        <button
                                          type="button"
                                          onClick={() => {
                                            jumpToNode(row.repId);
                                            selectNode(row.repId);
                                          }}
                                          className="font-medium text-indigo-700 dark:text-indigo-300 hover:underline text-left cursor-pointer"
                                        >
                                          {row.repName}
                                        </button>
                                        {row.isVacant ? (
                                          <span className="rounded-full border border-dashed border-amber-400 dark:border-amber-600 bg-amber-100 dark:bg-amber-950/70 px-1.5 py-0.5 text-[9.5px] font-semibold text-amber-900 dark:text-amber-300">
                                            Vacant
                                          </span>
                                        ) : row.isNewHire ? (
                                          <span className="rounded-full bg-indigo-100 dark:bg-indigo-950/70 px-1.5 py-0.5 text-[9.5px] font-semibold text-indigo-800 dark:text-indigo-200">
                                            New hire
                                          </span>
                                        ) : null}
                                      </div>
                                    </td>
                                  )}
                                  <td className="px-3 py-2 text-right font-semibold text-slate-800 dark:text-slate-200 tabular-nums">
                                    {formatSharePercent(row.share)}
                                  </td>
                                  <td className="px-3.5 py-2 text-right whitespace-nowrap">
                                    <button
                                      type="button"
                                      onClick={() => setHistoryTarget(row)}
                                      className="inline-flex items-center gap-1 h-7 rounded-md border border-indigo-200 dark:border-indigo-800 bg-indigo-50 dark:bg-indigo-950/60 px-2.5 text-[11px] font-semibold text-indigo-700 dark:text-indigo-300 hover:bg-indigo-100 dark:hover:bg-indigo-900/70 transition-colors cursor-pointer"
                                    >
                                      <History className="h-3 w-3" />
                                      Show historical sales
                                    </button>
                                  </td>
                                </tr>
                              ),
                            )}
                          </tbody>
                        </table>
                      </div>

                      {/* Footer */}
                      <div className="px-3.5 py-2 border-t border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/40 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-600 dark:text-slate-400 tabular-nums">
                        {isRep ? (
                          <span>
                            Total allocated bricks:{' '}
                            <strong className="text-slate-900 dark:text-slate-100">
                              {bricksResult.rows.length}
                            </strong>
                          </span>
                        ) : (
                          <>
                            <span>
                              Showing{' '}
                              <strong className="text-slate-900 dark:text-slate-100">
                                {historyStartIdx + 1}–
                                {Math.min(
                                  historyStartIdx + PAGE_SIZE,
                                  filteredHistoryRows.length,
                                )}
                              </strong>{' '}
                              of{' '}
                              <strong className="text-slate-900 dark:text-slate-100">
                                {filteredHistoryRows.length.toLocaleString()}
                              </strong>{' '}
                              assignments
                            </span>
                            <div className="flex items-center gap-1.5">
                              <button
                                type="button"
                                disabled={safeHistoryPage <= 1}
                                onClick={() =>
                                  setHistoryPage((p) => Math.max(1, p - 1))
                                }
                                aria-label="Previous page"
                                className="inline-flex items-center gap-0.5 h-7 rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-40 cursor-pointer disabled:cursor-not-allowed"
                              >
                                <ChevronLeft className="h-3.5 w-3.5" />
                                Prev
                              </button>
                              <span className="px-1.5 font-medium">
                                Page {safeHistoryPage} of {totalHistoryPages}
                              </span>
                              <button
                                type="button"
                                disabled={safeHistoryPage >= totalHistoryPages}
                                onClick={() =>
                                  setHistoryPage((p) =>
                                    Math.min(totalHistoryPages, p + 1),
                                  )
                                }
                                aria-label="Next page"
                                className="inline-flex items-center gap-0.5 h-7 rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-40 cursor-pointer disabled:cursor-not-allowed"
                              >
                                Next
                                <ChevronRight className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          </>
                        )}
                      </div>
                    </div>
                  )}
                </>
              )}
            </div>
          )}

          {activeTab === 'brands' && (
            <div className="space-y-3">
              {nodeMetric.brandAchievements.length > 5 && (
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                    {filteredBrands.length} of{' '}
                    {nodeMetric.brandAchievements.length} brands
                  </span>
                  <div className="relative">
                    <Search className="h-3.5 w-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type="text"
                      value={brandSearch}
                      onChange={(e) => setBrandSearch(e.target.value)}
                      placeholder="Filter brands..."
                      className="h-8 w-48 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 pl-8 pr-2.5 text-xs text-slate-800 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:border-indigo-500"
                    />
                  </div>
                </div>
              )}

              {nodeMetric.brandAchievements.length === 0 ? (
                <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-8 text-center text-xs text-slate-500 dark:text-slate-400">
                  {resolvedPair.activeSalesMonth
                    ? 'No matched sales or target rows for this position.'
                    : 'No sales achievement file is currently paired with this month.'}
                </div>
              ) : filteredBrands.length === 0 ? (
                <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-8 text-center text-xs text-slate-500 dark:text-slate-400">
                  No brands match "{brandSearch.trim()}".
                </div>
              ) : (
                <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead className="bg-slate-50 dark:bg-slate-800/60 border-b border-slate-200 dark:border-slate-800 text-[10.5px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                        <tr>
                          <th className="px-3.5 py-2">Brand</th>
                          <th className="px-3 py-2 text-right">Target</th>
                          <th className="px-3 py-2 text-right">Sales</th>
                          <th className="px-3.5 py-2 text-right">
                            Achievement %
                          </th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-slate-800 tabular-nums">
                        {filteredBrands.map((brand) => {
                          const isGreen =
                            brand.achievementPct !== null &&
                            brand.achievementPct >= 90;
                          const isRed =
                            brand.achievementPct !== null &&
                            brand.achievementPct < 90;
                          return (
                            <tr
                              key={brand.brandName}
                              className="hover:bg-slate-50/70 dark:hover:bg-slate-800/50 transition-colors"
                            >
                              <td className="px-3.5 py-2 font-medium text-slate-900 dark:text-slate-100">
                                {brand.brandName}
                              </td>
                              <td className="px-3 py-2 text-right text-slate-700 dark:text-slate-300">
                                {formatExactEgp(brand.targetValue)}
                              </td>
                              <td className="px-3 py-2 text-right font-semibold text-slate-900 dark:text-slate-100">
                                {formatExactEgp(brand.salesValue)}
                              </td>
                              <td className="px-3.5 py-2 text-right">
                                {brand.achievementPct === null ? (
                                  <span className="text-[11px] text-slate-400">
                                    No target
                                  </span>
                                ) : (
                                  <span
                                    className={cn(
                                      'inline-flex rounded-full px-2 py-0.5 text-[11px] font-bold',
                                      isGreen
                                        ? 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800'
                                        : isRed
                                          ? 'bg-red-50 dark:bg-red-950/60 text-red-700 dark:text-red-300 border border-red-200 dark:border-red-800'
                                          : 'text-slate-600 dark:text-slate-400',
                                    )}
                                  >
                                    {formatPercent(brand.achievementPct)}
                                  </span>
                                )}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                      <tfoot className="border-t-2 border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/60 font-bold text-slate-900 dark:text-slate-100 tabular-nums">
                        <tr>
                          <td className="px-3.5 py-2.5">Total</td>
                          <td className="px-3 py-2.5 text-right">
                            {formatExactEgp(nodeMetric.targetValue)}
                          </td>
                          <td className="px-3 py-2.5 text-right">
                            {formatExactEgp(nodeMetric.salesValue)}
                          </td>
                          <td className="px-3.5 py-2.5 text-right">
                            <span
                              className={cn(
                                nodeMetric.achievementStatus === 'green'
                                  ? 'text-emerald-700 dark:text-emerald-400'
                                  : nodeMetric.achievementStatus === 'red'
                                    ? 'text-red-700 dark:text-red-400'
                                    : 'text-slate-500 dark:text-slate-400',
                              )}
                            >
                              {formatPercent(nodeMetric.achievementPct)}
                            </span>
                          </td>
                        </tr>
                      </tfoot>
                    </table>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      <BrickHistoryModal
        row={historyTarget}
        brands={historyTargetBrands}
        isLive={isLive}
        onClose={closeHistoryModal}
      />
    </div>
  );
}

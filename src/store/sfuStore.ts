import { create } from 'zustand';
import { buildOrgDataset, normalizeKey } from '../domain/buildOrgAndJoin.ts';
import {
  computeDashboardMetrics,
  detectHireConflicts,
  type DashboardMetricsResult,
} from '../domain/calculateMetrics.ts';
import {
  isValidMonthKey,
  resolveActiveMonthPair,
} from '../domain/monthArchive.ts';
import { HireRecordSchema } from '../domain/schemas.ts';
import {
  computeVacantBranchNodeIds,
  getAllExpandableIds,
  getAncestorIds,
  getExpandedIdsForLevel,
} from '../domain/treeLayout.ts';
import { sfuRepository } from '../repositories/dexieRepository.ts';
import type {
  HireConflict,
  HireRecord,
  OrgLevel,
  ParsedDataset,
  ParseFFResult,
  ParseSalesResult,
  ResolvedMonthPair,
  SnapshotSummary,
} from '../types/domain.ts';
import type { HiresImportMode } from '../domain/excelExportImport.ts';
import {
  applyThemeClass,
  loadUiPreferences,
  saveUiPreferences,
  type ThemeMode,
} from '../utils/preferences.ts';
import { parseFFInWorker, parseSalesInWorker } from '../workers/parseClient.ts';

export type UploadKind = 'structure' | 'sales';

export type PendingUpload =
  | {
      kind: 'structure';
      fileName: string;
      detectedMonth: string | null;
      alreadyExists: boolean;
      needsManualMonth: boolean;
      result: ParseFFResult;
    }
  | {
      kind: 'sales';
      fileName: string;
      detectedMonth: string | null;
      alreadyExists: boolean;
      needsManualMonth: boolean;
      result: ParseSalesResult;
    };

const EMPTY_PAIR: ResolvedMonthPair = {
  activeStructureMonth: null,
  activeSalesMonth: null,
  salesPairingMode: 'none',
  isLatestStructureMonth: false,
  monthMismatch: false,
};

function computeMetricsForState(
  dataset: ParsedDataset | null,
  selectedLines: string[],
  hiresByUsername: Record<string, HireRecord>,
  isLatestStructureMonth: boolean,
): DashboardMetricsResult | null {
  if (!dataset) return null;
  const effectiveHires = isLatestStructureMonth ? hiresByUsername : {};
  return computeDashboardMetrics(dataset, selectedLines, effectiveHires);
}

function computeConflictsForState(
  dataset: ParsedDataset | null,
  hiresByUsername: Record<string, HireRecord>,
  pair: ResolvedMonthPair,
): HireConflict[] {
  if (!dataset || !pair.isLatestStructureMonth) return [];
  return detectHireConflicts(
    dataset,
    Object.values(hiresByUsername),
    pair.activeStructureMonth,
  );
}

function toHiresMap(hires: HireRecord[]): Record<string, HireRecord> {
  const map: Record<string, HireRecord> = {};
  for (const h of hires) {
    map[normalizeKey(h.positionUsername)] = h;
  }
  return map;
}

export interface SaveHireInput {
  positionUsername: string;
  level: OrgLevel;
  employeeName: string;
  hiringDate: string;
  salaryEgp: number;
  yearsOfExperience: number;
}

export interface SfuStoreState {
  isHydrating: boolean;
  isUploading: boolean;
  uploadMessage: string | null;
  error: string | null;

  structureMonths: SnapshotSummary[];
  salesMonths: SnapshotSummary[];
  selectedStructureMonth: string | null;
  salesMonthOverride: string | null;
  resolvedPair: ResolvedMonthPair;

  dataset: ParsedDataset | null;
  hiresByUsername: Record<string, HireRecord>;
  hireConflicts: HireConflict[];
  metrics: DashboardMetricsResult | null;

  selectedLines: string[];
  focusedLevel: OrgLevel | null;
  vacanciesOnly: boolean;
  expandedIds: string[];
  highlightedNodeId: string | null;
  selectedNodeId: string | null;
  gaugesCollapsed: boolean;
  conflictModalOpen: boolean;
  hiresDrawerOpen: boolean;
  dqDrawerOpen: boolean;
  exportModalOpen: boolean;
  theme: ThemeMode;

  pendingUpload: PendingUpload | null;
  fitViewNonce: number;
  focusNodeRequest: { nodeId: string; nonce: number } | null;

  hydrate: () => Promise<void>;
  startUpload: (kind: UploadKind, file: File) => Promise<void>;
  confirmPendingUpload: (manualMonth?: string) => Promise<void>;
  cancelPendingUpload: () => void;
  deleteSnapshot: (kind: UploadKind, month: string) => Promise<void>;
  clearAllData: () => Promise<void>;

  selectStructureMonth: (month: string) => Promise<void>;
  setSalesMonthOverride: (monthOrNull: string | null) => Promise<void>;

  setSelectedLines: (lines: string[]) => void;
  toggleLine: (line: string) => void;
  clearLines: () => void;

  setFocusedLevel: (level: OrgLevel | null) => void;
  toggleVacanciesOnly: () => void;

  toggleExpandNode: (nodeId: string) => void;
  expandAll: () => void;
  collapseAll: () => void;
  requestFitView: () => void;
  jumpToNode: (nodeId: string) => void;
  clearHighlight: () => void;
  selectNode: (nodeId: string | null) => void;
  toggleGaugesCollapsed: () => void;
  clearError: () => void;

  saveHire: (input: SaveHireInput) => Promise<void>;
  removeHire: (positionUsername: string) => Promise<void>;
  acceptFileForConflict: (positionUsername: string) => Promise<void>;
  keepLocalOverrideForConflict: (positionUsername: string) => Promise<void>;
  removeMissingHireConflict: (positionUsername: string) => Promise<void>;
  archiveMissingHireConflict: (positionUsername: string) => Promise<void>;
  switchToLatestStructureMonth: () => Promise<void>;
  setConflictModalOpen: (open: boolean) => void;
  setHiresDrawerOpen: (open: boolean) => void;
  setDqDrawerOpen: (open: boolean) => void;
  setExportModalOpen: (open: boolean) => void;
  setTheme: (theme: ThemeMode) => void;
  toggleTheme: () => void;
  importHires: (records: HireRecord[], mode: HiresImportMode) => Promise<void>;
}

async function loadAndBuildActiveDataset(
  structureSummaries: SnapshotSummary[],
  salesSummaries: SnapshotSummary[],
  selectedStructureMonth: string | null,
  salesMonthOverride: string | null,
): Promise<{ pair: ResolvedMonthPair; dataset: ParsedDataset | null }> {
  const pair = resolveActiveMonthPair(
    structureSummaries.map((s) => s.month),
    salesSummaries.map((s) => s.month),
    selectedStructureMonth,
    salesMonthOverride,
  );

  if (!pair.activeStructureMonth) {
    return { pair, dataset: null };
  }

  const [structSnap, salesSnap] = await Promise.all([
    sfuRepository.getStructureSnapshot(pair.activeStructureMonth),
    pair.activeSalesMonth
      ? sfuRepository.getSalesSnapshot(pair.activeSalesMonth)
      : Promise.resolve(null),
  ]);

  if (!structSnap) {
    return { pair: EMPTY_PAIR, dataset: null };
  }

  const dataset = buildOrgDataset(
    structSnap.ffResult,
    salesSnap ? salesSnap.salesResult : null,
    {
      allocationFileName: structSnap.fileName,
      salesFileName: salesSnap ? salesSnap.fileName : null,
      loadedAt: structSnap.loadedAt,
    },
  );

  return { pair, dataset };
}

export const useSfuStore = create<SfuStoreState>((set, get) => ({
  isHydrating: true,
  isUploading: false,
  uploadMessage: null,
  error: null,

  structureMonths: [],
  salesMonths: [],
  selectedStructureMonth: null,
  salesMonthOverride: null,
  resolvedPair: EMPTY_PAIR,

  dataset: null,
  hiresByUsername: {},
  hireConflicts: [],
  metrics: null,

  selectedLines: [],
  focusedLevel: null,
  vacanciesOnly: false,
  expandedIds: [],
  highlightedNodeId: null,
  selectedNodeId: null,
  gaugesCollapsed: false,
  conflictModalOpen: false,
  hiresDrawerOpen: false,
  dqDrawerOpen: false,
  exportModalOpen: false,
  theme: loadUiPreferences().theme,

  pendingUpload: null,
  fitViewNonce: 0,
  focusNodeRequest: null,

  hydrate: async () => {
    set({ isHydrating: true, error: null });
    try {
      let [structureMonths, salesMonths, hires] = await Promise.all([
        sfuRepository.listStructureMonths(),
        sfuRepository.listSalesMonths(),
        sfuRepository.listHires(),
      ]);

      // One-time migration from legacy v1 single-dataset storage if snapshots are empty
      if (structureMonths.length === 0 && salesMonths.length === 0) {
        const legacy = await sfuRepository.loadDataset();
        if (legacy) {
          const ffMonth = legacy.ffResult.allocationMonth;
          if (ffMonth && isValidMonthKey(ffMonth)) {
            await sfuRepository.saveStructureSnapshot({
              month: ffMonth,
              fileName: legacy.allocationFileName,
              loadedAt: legacy.loadedAt,
              ffResult: legacy.ffResult,
            });
          }
          if (legacy.salesResult?.salesMonth && isValidMonthKey(legacy.salesResult.salesMonth)) {
            await sfuRepository.saveSalesSnapshot({
              month: legacy.salesResult.salesMonth,
              fileName: legacy.salesFileName ?? 'Sales.xlsx',
              loadedAt: legacy.loadedAt,
              salesResult: legacy.salesResult,
            });
          }
          [structureMonths, salesMonths] = await Promise.all([
            sfuRepository.listStructureMonths(),
            sfuRepository.listSalesMonths(),
          ]);
        }
      }

      const prefs = loadUiPreferences();
      applyThemeClass(prefs.theme);
      const hiresByUsername = toHiresMap(hires);
      const { pair, dataset } = await loadAndBuildActiveDataset(
        structureMonths,
        salesMonths,
        null,
        null,
      );
      const nextLines = dataset
        ? prefs.selectedLines.filter((l) => dataset.availableLines.includes(l))
        : [];
      const metrics = computeMetricsForState(
        dataset,
        nextLines,
        hiresByUsername,
        pair.isLatestStructureMonth,
      );
      const hireConflicts = computeConflictsForState(
        dataset,
        hiresByUsername,
        pair,
      );

      set((state) => ({
        isHydrating: false,
        structureMonths,
        salesMonths,
        selectedStructureMonth: pair.activeStructureMonth,
        salesMonthOverride: null,
        resolvedPair: pair,
        dataset,
        hiresByUsername,
        hireConflicts,
        metrics,
        selectedLines: nextLines,
        vacanciesOnly: prefs.vacanciesOnly,
        gaugesCollapsed: prefs.gaugesCollapsed,
        theme: prefs.theme,
        expandedIds: [],
        conflictModalOpen: false,
        fitViewNonce: state.fitViewNonce + 1,
      }));
    } catch (err) {
      set({
        isHydrating: false,
        error: err instanceof Error ? err.message : 'Failed to load stored data.',
      });
    }
  },

  startUpload: async (kind, file) => {
    set({
      isUploading: true,
      uploadMessage:
        kind === 'structure'
          ? `Parsing structure file "${file.name}"...`
          : `Parsing sales file "${file.name}"...`,
      error: null,
    });

    try {
      if (kind === 'structure') {
        const result = await parseFFInWorker(file);
        const rawMonth = result.allocationMonth?.trim() ?? '';
        const detectedMonth = isValidMonthKey(rawMonth) ? rawMonth : null;
        const alreadyExists = detectedMonth
          ? get().structureMonths.some((s) => s.month === detectedMonth)
          : false;

        if (!detectedMonth || alreadyExists) {
          set({
            isUploading: false,
            uploadMessage: null,
            pendingUpload: {
              kind: 'structure',
              fileName: file.name,
              detectedMonth,
              alreadyExists,
              needsManualMonth: !detectedMonth,
              result,
            },
          });
          return;
        }

        await sfuRepository.saveStructureSnapshot({
          month: detectedMonth,
          fileName: file.name,
          loadedAt: new Date().toISOString(),
          ffResult: result,
        });

        const [structureMonths, salesMonths] = await Promise.all([
          sfuRepository.listStructureMonths(),
          sfuRepository.listSalesMonths(),
        ]);

        const { pair, dataset } = await loadAndBuildActiveDataset(
          structureMonths,
          salesMonths,
          detectedMonth,
          null,
        );
        const nextLines = dataset
          ? get().selectedLines.filter((l) => dataset.availableLines.includes(l))
          : [];
        const metrics = computeMetricsForState(
          dataset,
          nextLines,
          get().hiresByUsername,
          pair.isLatestStructureMonth,
        );
        const hireConflicts = computeConflictsForState(
          dataset,
          get().hiresByUsername,
          pair,
        );

        saveUiPreferences({
          selectedLines: nextLines,
          vacanciesOnly: get().vacanciesOnly,
          gaugesCollapsed: get().gaugesCollapsed,
          theme: get().theme,
        });

        set((state) => ({
          isUploading: false,
          uploadMessage: null,
          structureMonths,
          salesMonths,
          selectedStructureMonth: pair.activeStructureMonth,
          salesMonthOverride: null,
          resolvedPair: pair,
          dataset,
          hireConflicts,
          metrics,
          selectedLines: nextLines,
          focusedLevel: null,
          expandedIds: [],
          selectedNodeId: null,
          highlightedNodeId: null,
          conflictModalOpen:
            pair.isLatestStructureMonth && hireConflicts.length > 0,
          fitViewNonce: state.fitViewNonce + 1,
        }));
      } else {
        const result = await parseSalesInWorker(file);
        const rawMonth = result.salesMonth?.trim() ?? '';
        const detectedMonth = isValidMonthKey(rawMonth) ? rawMonth : null;
        const alreadyExists = detectedMonth
          ? get().salesMonths.some((s) => s.month === detectedMonth)
          : false;

        if (!detectedMonth || alreadyExists) {
          set({
            isUploading: false,
            uploadMessage: null,
            pendingUpload: {
              kind: 'sales',
              fileName: file.name,
              detectedMonth,
              alreadyExists,
              needsManualMonth: !detectedMonth,
              result,
            },
          });
          return;
        }

        await sfuRepository.saveSalesSnapshot({
          month: detectedMonth,
          fileName: file.name,
          loadedAt: new Date().toISOString(),
          salesResult: result,
        });

        const [structureMonths, salesMonths] = await Promise.all([
          sfuRepository.listStructureMonths(),
          sfuRepository.listSalesMonths(),
        ]);

        const currentStruct = get().selectedStructureMonth;
        const nextSalesOverride =
          currentStruct && currentStruct !== detectedMonth
            ? get().salesMonthOverride
            : null;
        const { pair, dataset } = await loadAndBuildActiveDataset(
          structureMonths,
          salesMonths,
          currentStruct,
          nextSalesOverride,
        );
        const metrics = computeMetricsForState(
          dataset,
          get().selectedLines,
          get().hiresByUsername,
          pair.isLatestStructureMonth,
        );

        set({
          isUploading: false,
          uploadMessage: null,
          structureMonths,
          salesMonths,
          selectedStructureMonth: pair.activeStructureMonth,
          salesMonthOverride: nextSalesOverride,
          resolvedPair: pair,
          dataset,
          metrics,
        });
      }
    } catch (err) {
      set({
        isUploading: false,
        uploadMessage: null,
        error: err instanceof Error ? err.message : 'Failed to parse Excel file.',
      });
    }
  },

  confirmPendingUpload: async (manualMonth) => {
    const pending = get().pendingUpload;
    if (!pending) return;

    const targetMonth = (manualMonth ?? pending.detectedMonth ?? '').trim();
    if (!isValidMonthKey(targetMonth)) {
      set({ error: 'Please enter a valid month in YYYYMM format (e.g., 202612).' });
      return;
    }

    set({ isUploading: true, uploadMessage: 'Saving snapshot...', error: null });
    try {
      const now = new Date().toISOString();
      if (pending.kind === 'structure') {
        await sfuRepository.saveStructureSnapshot({
          month: targetMonth,
          fileName: pending.fileName,
          loadedAt: now,
          ffResult: pending.result,
        });
      } else {
        await sfuRepository.saveSalesSnapshot({
          month: targetMonth,
          fileName: pending.fileName,
          loadedAt: now,
          salesResult: pending.result,
        });
      }

      const [structureMonths, salesMonths] = await Promise.all([
        sfuRepository.listStructureMonths(),
        sfuRepository.listSalesMonths(),
      ]);

      const nextStructMonth =
        pending.kind === 'structure'
          ? targetMonth
          : get().selectedStructureMonth;
      const nextSalesOverride =
        pending.kind === 'structure' ? null : get().salesMonthOverride;

      const { pair, dataset } = await loadAndBuildActiveDataset(
        structureMonths,
        salesMonths,
        nextStructMonth,
        nextSalesOverride,
      );

      const nextLines = dataset
        ? get().selectedLines.filter((l) => dataset.availableLines.includes(l))
        : [];
      const metrics = computeMetricsForState(
        dataset,
        nextLines,
        get().hiresByUsername,
        pair.isLatestStructureMonth,
      );
      const hireConflicts =
        pending.kind === 'structure'
          ? computeConflictsForState(dataset, get().hiresByUsername, pair)
          : get().hireConflicts;

      if (pending.kind === 'structure') {
        saveUiPreferences({
          selectedLines: nextLines,
          vacanciesOnly: get().vacanciesOnly,
          gaugesCollapsed: get().gaugesCollapsed,
          theme: get().theme,
        });
      }

      set((state) => ({
        isUploading: false,
        uploadMessage: null,
        pendingUpload: null,
        structureMonths,
        salesMonths,
        selectedStructureMonth: pair.activeStructureMonth,
        salesMonthOverride: nextSalesOverride,
        resolvedPair: pair,
        dataset,
        hireConflicts,
        metrics,
        selectedLines: nextLines,
        ...(pending.kind === 'structure'
          ? {
              focusedLevel: null,
              expandedIds: [],
              selectedNodeId: null,
              highlightedNodeId: null,
              conflictModalOpen:
                pair.isLatestStructureMonth && hireConflicts.length > 0,
              fitViewNonce: state.fitViewNonce + 1,
            }
          : {}),
      }));
    } catch (err) {
      set({
        isUploading: false,
        uploadMessage: null,
        error: err instanceof Error ? err.message : 'Failed to save snapshot.',
      });
    }
  },

  cancelPendingUpload: () => set({ pendingUpload: null }),

  deleteSnapshot: async (kind, month) => {
    set({ error: null });
    try {
      if (kind === 'structure') {
        await sfuRepository.deleteStructureSnapshot(month);
      } else {
        await sfuRepository.deleteSalesSnapshot(month);
      }

      const [structureMonths, salesMonths] = await Promise.all([
        sfuRepository.listStructureMonths(),
        sfuRepository.listSalesMonths(),
      ]);

      const prevStruct = get().selectedStructureMonth;
      const nextStruct =
        kind === 'structure' && prevStruct === month ? null : prevStruct;
      const prevOverride = get().salesMonthOverride;
      const nextOverride =
        kind === 'sales' && prevOverride === month ? null : prevOverride;

      const { pair, dataset } = await loadAndBuildActiveDataset(
        structureMonths,
        salesMonths,
        nextStruct,
        nextOverride,
      );
      const nextLines = dataset
        ? get().selectedLines.filter((l) => dataset.availableLines.includes(l))
        : [];
      const metrics = computeMetricsForState(
        dataset,
        nextLines,
        get().hiresByUsername,
        pair.isLatestStructureMonth,
      );
      const hireConflicts = computeConflictsForState(
        dataset,
        get().hiresByUsername,
        pair,
      );

      set((state) => ({
        structureMonths,
        salesMonths,
        selectedStructureMonth: pair.activeStructureMonth,
        salesMonthOverride: nextOverride,
        resolvedPair: pair,
        dataset,
        hireConflicts,
        conflictModalOpen:
          hireConflicts.length === 0 ? false : state.conflictModalOpen,
        metrics,
        selectedLines: nextLines,
        selectedNodeId:
          dataset && state.selectedNodeId && dataset.positionsById[state.selectedNodeId]
            ? state.selectedNodeId
            : null,
        ...(kind === 'structure'
          ? { expandedIds: [], focusedLevel: null, fitViewNonce: state.fitViewNonce + 1 }
          : {}),
      }));
    } catch (err) {
      set({
        error: err instanceof Error ? err.message : 'Failed to delete snapshot.',
      });
    }
  },

  clearAllData: async () => {
    set({ error: null });
    try {
      await sfuRepository.clearAllSnapshots();
      saveUiPreferences({
        selectedLines: [],
        vacanciesOnly: false,
        gaugesCollapsed: get().gaugesCollapsed,
        theme: get().theme,
      });
      set({
        structureMonths: [],
        salesMonths: [],
        selectedStructureMonth: null,
        salesMonthOverride: null,
        resolvedPair: EMPTY_PAIR,
        dataset: null,
        hireConflicts: [],
        conflictModalOpen: false,
        hiresDrawerOpen: false,
        metrics: null,
        selectedLines: [],
        focusedLevel: null,
        vacanciesOnly: false,
        expandedIds: [],
        highlightedNodeId: null,
        selectedNodeId: null,
      });
    } catch (err) {
      set({
        error: err instanceof Error ? err.message : 'Failed to clear data.',
      });
    }
  },

  selectStructureMonth: async (month) => {
    const state = get();
    if (month === state.selectedStructureMonth) return;

    set({ error: null });
    try {
      const { pair, dataset } = await loadAndBuildActiveDataset(
        state.structureMonths,
        state.salesMonths,
        month,
        null,
      );
      const nextLines = dataset
        ? state.selectedLines.filter((l) => dataset.availableLines.includes(l))
        : [];
      const metrics = computeMetricsForState(
        dataset,
        nextLines,
        state.hiresByUsername,
        pair.isLatestStructureMonth,
      );
      const hireConflicts = computeConflictsForState(
        dataset,
        state.hiresByUsername,
        pair,
      );

      set((prev) => ({
        selectedStructureMonth: pair.activeStructureMonth,
        salesMonthOverride: null,
        resolvedPair: pair,
        dataset,
        hireConflicts,
        conflictModalOpen:
          hireConflicts.length === 0 ? false : prev.conflictModalOpen,
        metrics,
        selectedLines: nextLines,
        focusedLevel: null,
        expandedIds: [],
        selectedNodeId: null,
        highlightedNodeId: null,
        fitViewNonce: prev.fitViewNonce + 1,
      }));
    } catch (err) {
      set({
        error: err instanceof Error ? err.message : 'Failed to switch month.',
      });
    }
  },

  setSalesMonthOverride: async (monthOrNull) => {
    const state = get();
    set({ error: null });
    try {
      const { pair, dataset } = await loadAndBuildActiveDataset(
        state.structureMonths,
        state.salesMonths,
        state.selectedStructureMonth,
        monthOrNull,
      );
      const metrics = computeMetricsForState(
        dataset,
        state.selectedLines,
        state.hiresByUsername,
        pair.isLatestStructureMonth,
      );

      set({
        salesMonthOverride: monthOrNull,
        resolvedPair: pair,
        dataset,
        metrics,
      });
    } catch (err) {
      set({
        error:
          err instanceof Error ? err.message : 'Failed to switch sales month.',
      });
    }
  },

  setSelectedLines: (lines) => {
    const state = get();
    const metrics = computeMetricsForState(
      state.dataset,
      lines,
      state.hiresByUsername,
      state.resolvedPair.isLatestStructureMonth,
    );
    saveUiPreferences({
      selectedLines: lines,
      vacanciesOnly: state.vacanciesOnly,
      gaugesCollapsed: state.gaugesCollapsed,
      theme: state.theme,
    });
    set((prev) => ({
      selectedLines: lines,
      metrics,
      fitViewNonce: prev.fitViewNonce + 1,
    }));
  },

  toggleLine: (line) => {
    const current = get().selectedLines;
    const next = current.includes(line)
      ? current.filter((l) => l !== line)
      : [...current, line];
    get().setSelectedLines(next);
  },

  clearLines: () => {
    get().setSelectedLines([]);
  },

  setFocusedLevel: (level) => {
    const state = get();
    const nextLevel = state.focusedLevel === level ? null : level;
    if (!nextLevel || !state.dataset || !state.metrics) {
      set((prev) => ({
        focusedLevel: null,
        expandedIds: nextLevel === null ? [] : prev.expandedIds,
        fitViewNonce: prev.fitViewNonce + 1,
      }));
      return;
    }

    const expandedIds = getExpandedIdsForLevel(
      state.dataset,
      state.metrics.includedNodeIds,
      nextLevel,
    );
    set((prev) => ({
      focusedLevel: nextLevel,
      expandedIds,
      fitViewNonce: prev.fitViewNonce + 1,
    }));
  },

  toggleVacanciesOnly: () => {
    set((prev) => {
      const next = !prev.vacanciesOnly;
      saveUiPreferences({
        selectedLines: prev.selectedLines,
        vacanciesOnly: next,
        gaugesCollapsed: prev.gaugesCollapsed,
        theme: prev.theme,
      });
      return {
        vacanciesOnly: next,
        fitViewNonce: prev.fitViewNonce + 1,
      };
    });
  },

  toggleExpandNode: (nodeId) => {
    set((prev) => {
      const exists = prev.expandedIds.includes(nodeId);
      return {
        expandedIds: exists
          ? prev.expandedIds.filter((id) => id !== nodeId)
          : [...prev.expandedIds, nodeId],
      };
    });
  },

  expandAll: () => {
    const { dataset, metrics, vacanciesOnly } = get();
    if (!dataset || !metrics) return;
    const vacantBranchIds = vacanciesOnly
      ? computeVacantBranchNodeIds(
          dataset,
          metrics.nodeMetricsById,
          metrics.includedNodeIds,
        )
      : null;
    const expandedIds = getAllExpandableIds(
      dataset,
      metrics.includedNodeIds,
      vacantBranchIds,
    );
    set((prev) => ({
      expandedIds,
      fitViewNonce: prev.fitViewNonce + 1,
    }));
  },

  collapseAll: () => {
    set((prev) => ({
      expandedIds: [],
      focusedLevel: null,
      fitViewNonce: prev.fitViewNonce + 1,
    }));
  },

  requestFitView: () => {
    set((prev) => ({ fitViewNonce: prev.fitViewNonce + 1 }));
  },

  jumpToNode: (nodeId) => {
    const { dataset, metrics, vacanciesOnly, expandedIds, focusNodeRequest } =
      get();
    if (!dataset || !metrics || !dataset.positionsById[nodeId]) return;

    let nextVacanciesOnly = vacanciesOnly;
    if (vacanciesOnly) {
      const vacantBranches = computeVacantBranchNodeIds(
        dataset,
        metrics.nodeMetricsById,
        metrics.includedNodeIds,
      );
      if (!vacantBranches.has(nodeId)) {
        nextVacanciesOnly = false;
      }
    }

    const ancestors = getAncestorIds(dataset, nodeId);
    const mergedExpanded = Array.from(new Set([...expandedIds, ...ancestors]));

    set({
      vacanciesOnly: nextVacanciesOnly,
      expandedIds: mergedExpanded,
      highlightedNodeId: nodeId,
      focusNodeRequest: {
        nodeId,
        nonce: (focusNodeRequest?.nonce ?? 0) + 1,
      },
    });
  },

  clearHighlight: () => set({ highlightedNodeId: null }),

  selectNode: (nodeId) => set({ selectedNodeId: nodeId }),

  toggleGaugesCollapsed: () =>
    set((prev) => {
      const next = !prev.gaugesCollapsed;
      saveUiPreferences({
        selectedLines: prev.selectedLines,
        vacanciesOnly: prev.vacanciesOnly,
        gaugesCollapsed: next,
        theme: prev.theme,
      });
      return { gaugesCollapsed: next };
    }),

  clearError: () => set({ error: null }),

  saveHire: async (input) => {
    const state = get();
    const key = normalizeKey(input.positionUsername);
    const existing = state.hiresByUsername[key];
    const now = new Date().toISOString();

    const record: HireRecord = HireRecordSchema.parse({
      positionUsername: key,
      level: input.level,
      employeeName: input.employeeName.trim(),
      hiringDate: input.hiringDate.trim(),
      salaryEgp: input.salaryEgp,
      yearsOfExperience: input.yearsOfExperience,
      createdAt: existing?.createdAt ?? now,
      updatedAt: now,
      archived: false,
      ...(existing?.overrideAcceptedForMonth
        ? { overrideAcceptedForMonth: existing.overrideAcceptedForMonth }
        : {}),
    });

    await sfuRepository.upsertHire(record);

    const nextHires = {
      ...get().hiresByUsername,
      [key]: record,
    };
    const nextMetrics = computeMetricsForState(
      get().dataset,
      get().selectedLines,
      nextHires,
      get().resolvedPair.isLatestStructureMonth,
    );
    const nextConflicts = computeConflictsForState(
      get().dataset,
      nextHires,
      get().resolvedPair,
    );

    set((prev) => ({
      hiresByUsername: nextHires,
      metrics: nextMetrics,
      hireConflicts: nextConflicts,
      conflictModalOpen:
        nextConflicts.length === 0 ? false : prev.conflictModalOpen,
    }));
  },

  removeHire: async (positionUsername) => {
    const key = normalizeKey(positionUsername);
    await sfuRepository.deleteHire(key);

    const nextHires = { ...get().hiresByUsername };
    delete nextHires[key];

    const nextMetrics = computeMetricsForState(
      get().dataset,
      get().selectedLines,
      nextHires,
      get().resolvedPair.isLatestStructureMonth,
    );
    const nextConflicts = computeConflictsForState(
      get().dataset,
      nextHires,
      get().resolvedPair,
    );

    set((prev) => ({
      hiresByUsername: nextHires,
      metrics: nextMetrics,
      hireConflicts: nextConflicts,
      conflictModalOpen:
        nextConflicts.length === 0 ? false : prev.conflictModalOpen,
    }));
  },

  acceptFileForConflict: async (positionUsername) => {
    await get().removeHire(positionUsername);
  },

  keepLocalOverrideForConflict: async (positionUsername) => {
    const state = get();
    const key = normalizeKey(positionUsername);
    const existing = state.hiresByUsername[key];
    const activeMonth = state.resolvedPair.activeStructureMonth;
    if (!existing || !activeMonth) return;

    const updated: HireRecord = {
      ...existing,
      overrideAcceptedForMonth: activeMonth,
      updatedAt: new Date().toISOString(),
    };

    await sfuRepository.upsertHire(updated);

    const nextHires = {
      ...get().hiresByUsername,
      [key]: updated,
    };
    const nextMetrics = computeMetricsForState(
      get().dataset,
      get().selectedLines,
      nextHires,
      get().resolvedPair.isLatestStructureMonth,
    );
    const nextConflicts = computeConflictsForState(
      get().dataset,
      nextHires,
      get().resolvedPair,
    );

    set((prev) => ({
      hiresByUsername: nextHires,
      metrics: nextMetrics,
      hireConflicts: nextConflicts,
      conflictModalOpen:
        nextConflicts.length === 0 ? false : prev.conflictModalOpen,
    }));
  },

  removeMissingHireConflict: async (positionUsername) => {
    await get().removeHire(positionUsername);
  },

  archiveMissingHireConflict: async (positionUsername) => {
    const state = get();
    const key = normalizeKey(positionUsername);
    const existing = state.hiresByUsername[key];
    if (!existing) return;

    const updated: HireRecord = {
      ...existing,
      archived: true,
      updatedAt: new Date().toISOString(),
    };

    await sfuRepository.upsertHire(updated);

    const nextHires = {
      ...get().hiresByUsername,
      [key]: updated,
    };
    const nextMetrics = computeMetricsForState(
      get().dataset,
      get().selectedLines,
      nextHires,
      get().resolvedPair.isLatestStructureMonth,
    );
    const nextConflicts = computeConflictsForState(
      get().dataset,
      nextHires,
      get().resolvedPair,
    );

    set((prev) => ({
      hiresByUsername: nextHires,
      metrics: nextMetrics,
      hireConflicts: nextConflicts,
      conflictModalOpen:
        nextConflicts.length === 0 ? false : prev.conflictModalOpen,
    }));
  },

  switchToLatestStructureMonth: async () => {
    const latest = get().structureMonths[0]?.month;
    if (latest) {
      await get().selectStructureMonth(latest);
    }
  },

  setConflictModalOpen: (open) => set({ conflictModalOpen: open }),

  setHiresDrawerOpen: (open) => set({ hiresDrawerOpen: open }),

  setDqDrawerOpen: (open) => set({ dqDrawerOpen: open }),

  setExportModalOpen: (open) => set({ exportModalOpen: open }),

  setTheme: (theme) => {
    const state = get();
    applyThemeClass(theme);
    saveUiPreferences({
      selectedLines: state.selectedLines,
      vacanciesOnly: state.vacanciesOnly,
      gaugesCollapsed: state.gaugesCollapsed,
      theme,
    });
    set({ theme });
  },

  toggleTheme: () => {
    const next: ThemeMode = get().theme === 'dark' ? 'light' : 'dark';
    get().setTheme(next);
  },

  importHires: async (records, mode) => {
    const normalized = records.map((r) => ({
      ...r,
      positionUsername: normalizeKey(r.positionUsername),
    }));

    let nextHires: Record<string, HireRecord>;
    if (mode === 'replace') {
      await sfuRepository.replaceAllHires(normalized);
      nextHires = toHiresMap(normalized);
    } else {
      await sfuRepository.bulkUpsertHires(normalized);
      nextHires = { ...get().hiresByUsername };
      for (const r of normalized) {
        nextHires[r.positionUsername] = r;
      }
    }

    const state = get();
    const nextMetrics = computeMetricsForState(
      state.dataset,
      state.selectedLines,
      nextHires,
      state.resolvedPair.isLatestStructureMonth,
    );
    const nextConflicts = computeConflictsForState(
      state.dataset,
      nextHires,
      state.resolvedPair,
    );

    set((prev) => ({
      hiresByUsername: nextHires,
      metrics: nextMetrics,
      hireConflicts: nextConflicts,
      conflictModalOpen:
        nextConflicts.length > 0 ? true : prev.conflictModalOpen,
    }));
  },
}));

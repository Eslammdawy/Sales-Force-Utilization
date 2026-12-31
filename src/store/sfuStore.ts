import { create } from 'zustand';
import { IGNORED_EMPLOYEE_NAME_PATTERN } from '../config/sfuConfig.ts';
import {
  buildOrgDataset,
  normalizeKey,
} from '../domain/buildOrgAndJoin.ts';
import {
  computeDashboardMetrics,
  detectHireConflicts,
  type DashboardMetricsResult,
} from '../domain/calculateMetrics.ts';
import {
  computeProtectedHireUsernames,
  detectLiveHireConflicts,
  looseName,
  patchLiveSnapshotForHire,
  patchLiveSnapshotForRemove,
  type LiveHireConflict,
} from '../domain/liveHires.ts';
import {
  isValidMonthKey,
  resolveActiveMonthPair,
} from '../domain/monthArchive.ts';
import { HireRecordSchema } from '../domain/schemas.ts';
import {
  computeVacantBranchNodeIds,
  getAllExpandableIds,
  getAncestorIds,
  getDescendantIds,
  getExpandedIdsForLevel,
  getSiblingIds,
} from '../domain/treeLayout.ts';
import {
  clearStoredAccessKey,
  getStoredAccessKey,
  isLiveBackendConfigured,
  setStoredAccessKey,
} from '../remote/accessKey.ts';
import {
  ApiError,
  sheetsApi,
  type AccessRole,
  type RemoteHireRow,
  type SaveHireRequest,
} from '../remote/sheetsApi.ts';
import {
  decodeSnapshotPayload,
  type DmOwnEntry,
} from '../remote/snapshotCodec.ts';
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

export type BackendMode = 'live' | 'local';
export type ViewMode = 'live' | 'preview';
export type SyncStatus = 'idle' | 'syncing' | 'synced' | 'offline' | 'error';

export interface PreviewInfo {
  structureFileName: string | null;
  salesFileName: string | null;
}

export interface LegacyDataPrompt {
  hires: HireRecord[];
  structureMonths: SnapshotSummary[];
  salesMonths: SnapshotSummary[];
}

export interface SfuStoreState {
  isHydrating: boolean;
  isUploading: boolean;
  uploadMessage: string | null;
  error: string | null;

  // Live Google Sheets backend state
  backendMode: BackendMode;
  viewMode: ViewMode;
  accessKey: string | null;
  role: AccessRole | null;
  authError: string | null;
  syncStatus: SyncStatus;
  syncVersion: string | null;
  lastSyncedAt: string | null;
  syncError: string | null;
  liveFfResult: ParseFFResult | null;
  liveSalesResult: ParseSalesResult | null;
  liveDmOwn: Record<string, DmOwnEntry>;
  liveDataset: ParsedDataset | null;
  remoteHires: RemoteHireRow[]; // In memory only — NEVER persisted to IndexedDB
  liveHireConflicts: LiveHireConflict[];
  isSavingHire: boolean;
  previewFfResult: ParseFFResult | null;
  previewSalesResult: ParseSalesResult | null;
  previewInfo: PreviewInfo | null;
  legacyDataPrompt: LegacyDataPrompt | null;
  legacyPromptDismissed: boolean;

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
  activeBranchNodeId: string | null;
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
  focusNodeRequest: {
    nodeId: string;
    includeChildren?: boolean;
    fitTopLevel?: boolean;
    nonce: number;
  } | null;

  hydrate: () => Promise<void>;
  submitAccessKey: (key: string) => Promise<void>;
  forgetAccessKey: () => Promise<void>;
  syncFromSheets: (opts?: { force?: boolean; silent?: boolean }) => Promise<void>;
  exitPreviewMode: () => void;
  saveLiveHire: (req: SaveHireRequest) => Promise<RemoteHireRow>;
  removeLiveHire: (hireId: string) => Promise<void>;
  closeLiveHire: (hireId: string) => Promise<void>;
  refreshRemoteHires: () => Promise<void>;
  dismissLegacyPrompt: () => void;
  discardLegacyHire: (positionUsername: string) => Promise<void>;
  deleteLegacyArchivedMonths: () => Promise<void>;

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

  toggleExpandNode: (
    nodeId: string,
    options?: { keepSiblings?: boolean },
  ) => void;
  collapseToBreadcrumbNode: (nodeId: string | null) => void;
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

function buildSheetResolvedPair(dataset: ParsedDataset | null): ResolvedMonthPair {
  const ffMonth = dataset?.dataQuality.allocationMonth ?? null;
  const salesMonth = dataset?.dataQuality.salesMonth ?? null;
  return {
    activeStructureMonth: ffMonth,
    activeSalesMonth: salesMonth,
    salesPairingMode: salesMonth ? 'exact' : 'none',
    isLatestStructureMonth: true,
    monthMismatch: Boolean(ffMonth && salesMonth && ffMonth !== salesMonth),
  };
}

let lastFocusSyncMs = 0;

export const useSfuStore = create<SfuStoreState>((set, get) => {
  const handleUnauthorized = async (message?: string) => {
    clearStoredAccessKey();
    await sfuRepository.clearLiveCache().catch(() => undefined);
    set({
      accessKey: null,
      role: null,
      authError:
        message ?? 'Access key was rejected or revoked. Please enter a valid key.',
      syncStatus: 'idle',
      syncVersion: null,
      lastSyncedAt: null,
      syncError: null,
      liveFfResult: null,
      liveSalesResult: null,
      liveDmOwn: {},
      liveDataset: null,
      remoteHires: [],
      liveHireConflicts: [],
      dataset: null,
      hiresByUsername: {},
      hireConflicts: [],
      metrics: null,
      resolvedPair: EMPTY_PAIR,
      selectedNodeId: null,
      conflictModalOpen: false,
      hiresDrawerOpen: false,
    });
  };

  const recomputeLiveView = (
    dataset: ParsedDataset | null,
    dmOwn: Record<string, DmOwnEntry>,
    remoteHires: RemoteHireRow[],
    selectedLines: string[],
    viewMode: ViewMode,
  ) => {
    const pair = buildSheetResolvedPair(dataset);
    if (!dataset) {
      return {
        pair,
        hiresByUsername: {} as Record<string, HireRecord>,
        liveHireConflicts: [] as LiveHireConflict[],
        metrics: null,
      };
    }
    if (viewMode === 'preview') {
      // No hire badges or conflict checks on Excel preview files
      return {
        pair,
        hiresByUsername: {} as Record<string, HireRecord>,
        liveHireConflicts: [] as LiveHireConflict[],
        metrics: computeDashboardMetrics(dataset, selectedLines, {}, { mode: 'sheet' }),
      };
    }
    const { conflicts, inSyncByUsername } = detectLiveHireConflicts(
      dataset,
      dmOwn,
      remoteHires,
    );
    return {
      pair,
      hiresByUsername: inSyncByUsername,
      liveHireConflicts: conflicts,
      metrics: computeDashboardMetrics(dataset, selectedLines, inSyncByUsername, {
        mode: 'sheet',
      }),
    };
  };

  const applyPatchedLiveSnapshot = async (
    nextFf: ParseFFResult,
    nextDmOwn: Record<string, DmOwnEntry>,
    nextRemoteHires: RemoteHireRow[],
    nextVersion: string,
  ) => {
    const state = get();
    const now = new Date().toISOString();
    const nextLiveDataset = buildOrgDataset(nextFf, state.liveSalesResult, {
      allocationFileName: 'Google Sheets (FFAllocation)',
      salesFileName: state.liveSalesResult ? 'Google Sheets (Sales)' : null,
      loadedAt: now,
      protectedHireUsernames: computeProtectedHireUsernames(
        nextFf,
        state.liveSalesResult,
        nextRemoteHires,
      ),
    });

    await sfuRepository.saveLiveCache({
      version: nextVersion,
      allocationMonth: nextFf.allocationMonth,
      salesMonth: state.liveSalesResult?.salesMonth ?? null,
      syncedAt: now,
      ffResult: nextFf,
      salesResult: state.liveSalesResult,
      dmOwn: nextDmOwn,
    });

    const currentState = get();
    const activeDataset =
      currentState.viewMode === 'preview'
        ? currentState.dataset
        : nextLiveDataset;
    const nextLines = activeDataset
      ? currentState.selectedLines.filter((l) =>
          activeDataset.availableLines.includes(l),
        )
      : [];
    const computed = recomputeLiveView(
      activeDataset,
      nextDmOwn,
      nextRemoteHires,
      nextLines,
      currentState.viewMode,
    );

    set((prev) => ({
      syncStatus: 'synced',
      syncVersion: nextVersion,
      lastSyncedAt: now,
      syncError: null,
      liveFfResult: nextFf,
      liveDmOwn: nextDmOwn,
      liveDataset: nextLiveDataset,
      remoteHires: nextRemoteHires,
      liveHireConflicts: computed.liveHireConflicts,
      ...(prev.viewMode === 'live'
        ? {
            dataset: nextLiveDataset,
            resolvedPair: computed.pair,
            hiresByUsername: computed.hiresByUsername,
            metrics: computed.metrics,
            selectedLines: nextLines,
            conflictModalOpen:
              computed.liveHireConflicts.length === 0
                ? false
                : prev.conflictModalOpen,
          }
        : {}),
    }));
  };

  return {
  isHydrating: true,
  isUploading: false,
  uploadMessage: null,
  error: null,

  backendMode: isLiveBackendConfigured() ? 'live' : 'local',
  viewMode: 'live',
  accessKey: null,
  role: null,
  authError: null,
  syncStatus: 'idle',
  syncVersion: null,
  lastSyncedAt: null,
  syncError: null,
  liveFfResult: null,
  liveSalesResult: null,
  liveDmOwn: {},
  liveDataset: null,
  remoteHires: [],
  liveHireConflicts: [],
  isSavingHire: false,
  previewFfResult: null,
  previewSalesResult: null,
  previewInfo: null,
  legacyDataPrompt: null,
  legacyPromptDismissed: false,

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
  activeBranchNodeId: null,
  highlightedNodeId: null,
  selectedNodeId: null,
  gaugesCollapsed: true,
  conflictModalOpen: false,
  hiresDrawerOpen: false,
  dqDrawerOpen: false,
  exportModalOpen: false,
  theme: loadUiPreferences().theme,

  pendingUpload: null,
  fitViewNonce: 0,
  focusNodeRequest: null,

  submitAccessKey: async (rawKey) => {
    const key = rawKey.trim();
    if (!key) {
      throw new Error('Please enter your access key.');
    }
    const ver = await sheetsApi.version(key);
    setStoredAccessKey(key);
    set({
      accessKey: key,
      role: ver.role,
      authError: null,
      legacyPromptDismissed: false,
    });
    await get().syncFromSheets({ force: false });
  },

  forgetAccessKey: async () => {
    clearStoredAccessKey();
    await sfuRepository.clearLiveCache().catch(() => undefined);
    set({
      accessKey: null,
      role: null,
      authError: null,
      viewMode: 'live',
      syncStatus: 'idle',
      syncVersion: null,
      lastSyncedAt: null,
      syncError: null,
      liveFfResult: null,
      liveSalesResult: null,
      liveDmOwn: {},
      liveDataset: null,
      remoteHires: [],
      liveHireConflicts: [],
      previewFfResult: null,
      previewSalesResult: null,
      previewInfo: null,
      legacyDataPrompt: null,
      dataset: null,
      hiresByUsername: {},
      hireConflicts: [],
      metrics: null,
      resolvedPair: EMPTY_PAIR,
      selectedNodeId: null,
      expandedIds: [],
      activeBranchNodeId: null,
      conflictModalOpen: false,
      hiresDrawerOpen: false,
    });
  },

  syncFromSheets: async (opts) => {
    const state = get();
    if (state.backendMode !== 'live') return;
    const key = state.accessKey;
    if (!key) return;

    // Throttle silent focus-triggered checks to once every 5s
    if (opts?.silent && !opts?.force) {
      const now = Date.now();
      if (now - lastFocusSyncMs < 5_000) return;
      lastFocusSyncMs = now;
    }

    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      set({
        syncStatus: 'offline',
        syncError: 'You appear to be offline. Showing cached data.',
      });
      return;
    }

    set({ syncStatus: 'syncing', syncError: null });

    try {
      const ver = await sheetsApi.version(key);
      let nextFf = get().liveFfResult;
      let nextSales = get().liveSalesResult;
      let nextDmOwn = get().liveDmOwn;
      let nextLiveDataset = get().liveDataset;
      let nextVersion = get().syncVersion;
      let nextSyncedAt = get().lastSyncedAt;

      const needsSnapshot =
        Boolean(opts?.force) ||
        !nextLiveDataset ||
        nextVersion !== ver.version;

      if (needsSnapshot) {
        const snapRes = await sheetsApi.snapshot(
          key,
          opts?.force ? null : nextVersion,
        );
        if (!snapRes.notModified) {
          const decoded = await decodeSnapshotPayload(snapRes.payload);
          nextFf = decoded.ffResult;
          nextSales = decoded.salesResult;
          nextDmOwn = decoded.dmOwn;
          nextVersion = snapRes.version;
          nextSyncedAt = new Date().toISOString();

          // Cache ONLY the snapshot (no hires, no salaries)
          await sfuRepository.saveLiveCache({
            version: snapRes.version,
            allocationMonth: decoded.ffResult.allocationMonth,
            salesMonth: decoded.salesResult?.salesMonth ?? null,
            syncedAt: nextSyncedAt,
            ffResult: decoded.ffResult,
            salesResult: decoded.salesResult,
            dmOwn: decoded.dmOwn,
          });
        }
      }

      const hiresRes = await sheetsApi.hires(key);
      const nextRemoteHires = hiresRes.hires;

      if (nextFf) {
        nextLiveDataset = buildOrgDataset(nextFf, nextSales, {
          allocationFileName: 'Google Sheets (FFAllocation)',
          salesFileName: nextSales ? 'Google Sheets (Sales)' : null,
          loadedAt: nextSyncedAt ?? new Date().toISOString(),
          protectedHireUsernames: computeProtectedHireUsernames(
            nextFf,
            nextSales,
            nextRemoteHires,
          ),
        });
      }

      const currentState = get();
      const activeDataset =
        currentState.viewMode === 'preview'
          ? currentState.dataset
          : nextLiveDataset;
      const nextLines = activeDataset
        ? currentState.selectedLines.filter((l) =>
            activeDataset.availableLines.includes(l),
          )
        : [];
      const computed = recomputeLiveView(
        activeDataset,
        nextDmOwn,
        nextRemoteHires,
        nextLines,
        currentState.viewMode,
      );

      // Check for legacy IndexedDB data once for owners
      let legacyDataPrompt = currentState.legacyDataPrompt;
      if (
        ver.role === 'owner' &&
        !currentState.legacyPromptDismissed &&
        !legacyDataPrompt
      ) {
        const [oldHires, oldStruct, oldSales] = await Promise.all([
          sfuRepository.listHires(),
          sfuRepository.listStructureMonths(),
          sfuRepository.listSalesMonths(),
        ]);
        if (oldHires.length > 0 || oldStruct.length > 0 || oldSales.length > 0) {
          legacyDataPrompt = {
            hires: oldHires,
            structureMonths: oldStruct,
            salesMonths: oldSales,
          };
        }
      }

      const prevConflictCount = currentState.liveHireConflicts.length;
      const shouldOpenConflicts =
        currentState.viewMode === 'live' &&
        ver.role === 'owner' &&
        computed.liveHireConflicts.length > 0 &&
        prevConflictCount === 0 &&
        !opts?.silent;

      set((prev) => ({
        role: ver.role,
        syncStatus: 'synced',
        syncVersion: nextVersion,
        lastSyncedAt: nextSyncedAt ?? new Date().toISOString(),
        syncError: null,
        liveFfResult: nextFf,
        liveSalesResult: nextSales,
        liveDmOwn: nextDmOwn,
        liveDataset: nextLiveDataset,
        remoteHires: nextRemoteHires,
        liveHireConflicts: computed.liveHireConflicts,
        legacyDataPrompt,
        ...(prev.viewMode === 'live'
          ? {
              dataset: nextLiveDataset,
              resolvedPair: computed.pair,
              hiresByUsername: computed.hiresByUsername,
              metrics: computed.metrics,
              selectedLines: nextLines,
              fitViewNonce:
                needsSnapshot || !prev.dataset
                  ? prev.fitViewNonce + 1
                  : prev.fitViewNonce,
              conflictModalOpen: shouldOpenConflicts
                ? true
                : computed.liveHireConflicts.length === 0
                  ? false
                  : prev.conflictModalOpen,
            }
          : {}),
      }));
    } catch (err) {
      if (err instanceof ApiError && err.code === 'UNAUTHORIZED') {
        await handleUnauthorized(err.message);
        return;
      }
      const isOffline =
        (err instanceof ApiError && err.isNetworkError) ||
        (typeof navigator !== 'undefined' && navigator.onLine === false);
      set({
        syncStatus: isOffline ? 'offline' : 'error',
        syncError:
          err instanceof Error
            ? err.message
            : 'Failed to sync from Google Sheets.',
      });
    }
  },

  exitPreviewMode: () => {
    const state = get();
    if (state.backendMode !== 'live') return;
    const liveDataset = state.liveDataset;
    const nextLines = liveDataset
      ? state.selectedLines.filter((l) => liveDataset.availableLines.includes(l))
      : [];
    const computed = recomputeLiveView(
      liveDataset,
      state.liveDmOwn,
      state.remoteHires,
      nextLines,
      'live',
    );
    set((prev) => ({
      viewMode: 'live',
      previewFfResult: null,
      previewSalesResult: null,
      previewInfo: null,
      dataset: liveDataset,
      resolvedPair: computed.pair,
      hiresByUsername: computed.hiresByUsername,
      liveHireConflicts: computed.liveHireConflicts,
      metrics: computed.metrics,
      selectedLines: nextLines,
      selectedNodeId: null,
      expandedIds: [],
      activeBranchNodeId: null,
      focusedLevel: null,
      fitViewNonce: prev.fitViewNonce + 1,
    }));
  },

  refreshRemoteHires: async () => {
    const { accessKey, backendMode } = get();
    if (backendMode !== 'live' || !accessKey) return;
    try {
      const res = await sheetsApi.hires(accessKey);
      const state = get();
      const nextLiveDataset = state.liveFfResult
        ? buildOrgDataset(state.liveFfResult, state.liveSalesResult, {
            allocationFileName: 'Google Sheets (FFAllocation)',
            salesFileName: state.liveSalesResult ? 'Google Sheets (Sales)' : null,
            loadedAt: state.lastSyncedAt ?? new Date().toISOString(),
            protectedHireUsernames: computeProtectedHireUsernames(
              state.liveFfResult,
              state.liveSalesResult,
              res.hires,
            ),
          })
        : state.liveDataset;
      const activeDataset =
        state.viewMode === 'live' ? nextLiveDataset : state.dataset;
      const computed = recomputeLiveView(
        activeDataset,
        state.liveDmOwn,
        res.hires,
        state.selectedLines,
        state.viewMode,
      );
      set({
        liveDataset: nextLiveDataset,
        remoteHires: res.hires,
        ...(state.viewMode === 'live'
          ? {
              dataset: nextLiveDataset,
              hiresByUsername: computed.hiresByUsername,
              liveHireConflicts: computed.liveHireConflicts,
              metrics: computed.metrics,
            }
          : {}),
      });
    } catch (err) {
      if (err instanceof ApiError && err.code === 'UNAUTHORIZED') {
        await handleUnauthorized(err.message);
      }
    }
  },

  saveLiveHire: async (req) => {
    const { accessKey, backendMode, role } = get();
    if (backendMode !== 'live' || !accessKey) {
      throw new Error('Live backend is not active.');
    }
    if (role !== 'owner') {
      throw new Error('Read-only access key cannot save hires.');
    }
    set({ isSavingHire: true, error: null });
    try {
      const res = await sheetsApi.saveHire(accessKey, req);
      const state = get();
      const canPatch =
        Boolean(res.previousVersion) &&
        state.syncVersion === res.previousVersion &&
        Boolean(state.liveFfResult) &&
        !IGNORED_EMPLOYEE_NAME_PATTERN.test(res.hire.sheetName);

      if (canPatch) {
        const patched = patchLiveSnapshotForHire(
          state.liveFfResult!,
          state.liveDmOwn,
          res.hire,
          res.writtenHiringDateText,
        );
        const nextRemoteHires = [
          ...state.remoteHires.filter((h) => h.hireId !== res.hire.hireId),
          res.hire,
        ];
        await applyPatchedLiveSnapshot(
          patched.ffResult,
          patched.dmOwn,
          nextRemoteHires,
          res.version,
        );
      } else {
        await get().syncFromSheets({ force: false });
      }
      return res.hire;
    } catch (err) {
      if (err instanceof ApiError && err.code === 'UNAUTHORIZED') {
        await handleUnauthorized(err.message);
      } else if (err instanceof ApiError && err.isTimeout) {
        // Save may have completed server-side — sync both snapshot and hires
        await get().syncFromSheets({ force: false });
        const after = get();
        const targetKey = normalizeKey(req.positionUsername);
        const confirmedHire =
          after.syncStatus === 'synced' && after.hiresByUsername[targetKey]
            ? after.remoteHires.find(
                (h) =>
                  normalizeKey(h.positionUsername) === targetKey &&
                  h.status === 'active' &&
                  looseName(h.sheetName) === looseName(req.newName),
              )
            : undefined;
        if (confirmedHire) {
          return confirmedHire;
        }
        throw new ApiError(
          'TIMEOUT',
          'Save timed out. We synced with Google Sheets — please check whether the hire was saved before retrying.',
          { isTimeout: true },
        );
      }
      throw err;
    } finally {
      set({ isSavingHire: false });
    }
  },

  removeLiveHire: async (hireId) => {
    const { accessKey, backendMode, role } = get();
    if (backendMode !== 'live' || !accessKey) {
      throw new Error('Live backend is not active.');
    }
    if (role !== 'owner') {
      throw new Error('Read-only access key cannot remove hires.');
    }
    set({ isSavingHire: true, error: null });
    try {
      const res = await sheetsApi.removeHire(accessKey, hireId);
      const state = get();
      const canPatch =
        Boolean(res.previousVersion) &&
        state.syncVersion === res.previousVersion &&
        Boolean(state.liveFfResult) &&
        res.restoredNameText !== undefined &&
        !IGNORED_EMPLOYEE_NAME_PATTERN.test(res.restoredNameText);

      if (canPatch) {
        const patched = patchLiveSnapshotForRemove(
          state.liveFfResult!,
          state.liveDmOwn,
          res.hire,
          {
            nameText: res.restoredNameText!,
            hiringDateText: res.restoredHiringDateText ?? '',
            ownNameText: res.restoredOwnNameText ?? '',
            ownHiringDateText: res.restoredOwnHiringDateText ?? '',
          },
        );
        const nextRemoteHires = state.remoteHires.map((h) =>
          h.hireId === res.hire.hireId ? res.hire : h,
        );
        await applyPatchedLiveSnapshot(
          patched.ffResult,
          patched.dmOwn,
          nextRemoteHires,
          res.version,
        );
      } else {
        await get().syncFromSheets({ force: false });
      }
    } catch (err) {
      if (err instanceof ApiError && err.code === 'UNAUTHORIZED') {
        await handleUnauthorized(err.message);
      } else if (err instanceof ApiError && err.isTimeout) {
        await get().syncFromSheets({ force: false });
        if (
          get().syncStatus === 'synced' &&
          get().remoteHires.some((h) => h.hireId === hireId && h.status === 'removed')
        ) {
          return;
        }
      }
      throw err;
    } finally {
      set({ isSavingHire: false });
    }
  },

  closeLiveHire: async (hireId) => {
    const { accessKey, backendMode, role } = get();
    if (backendMode !== 'live' || !accessKey) {
      throw new Error('Live backend is not active.');
    }
    if (role !== 'owner') {
      throw new Error('Read-only access key cannot close hires.');
    }
    set({ isSavingHire: true, error: null });
    try {
      await sheetsApi.closeHire(accessKey, hireId);
      await get().refreshRemoteHires();
      if (get().liveHireConflicts.length === 0) {
        set({ conflictModalOpen: false });
      }
    } catch (err) {
      if (err instanceof ApiError && err.code === 'UNAUTHORIZED') {
        await handleUnauthorized(err.message);
      }
      throw err;
    } finally {
      set({ isSavingHire: false });
    }
  },

  dismissLegacyPrompt: () => set({ legacyDataPrompt: null, legacyPromptDismissed: true }),

  discardLegacyHire: async (positionUsername) => {
    await sfuRepository.deleteHire(positionUsername);
    set((prev) => {
      if (!prev.legacyDataPrompt) return {};
      const hires = prev.legacyDataPrompt.hires.filter(
        (h) => normalizeKey(h.positionUsername) !== normalizeKey(positionUsername),
      );
      const empty =
        hires.length === 0 &&
        prev.legacyDataPrompt.structureMonths.length === 0 &&
        prev.legacyDataPrompt.salesMonths.length === 0;
      return {
        legacyDataPrompt: empty ? null : { ...prev.legacyDataPrompt, hires },
      };
    });
  },

  deleteLegacyArchivedMonths: async () => {
    await sfuRepository.clearAllSnapshots();
    set((prev) => {
      if (!prev.legacyDataPrompt) return {};
      const empty = prev.legacyDataPrompt.hires.length === 0;
      return {
        structureMonths: [],
        salesMonths: [],
        legacyDataPrompt: empty
          ? null
          : {
              ...prev.legacyDataPrompt,
              structureMonths: [],
              salesMonths: [],
            },
      };
    });
  },

  hydrate: async () => {
    set({ isHydrating: true, error: null });
    try {
      const prefs = loadUiPreferences();
      applyThemeClass(prefs.theme);

      if (get().backendMode === 'live') {
        const storedKey = getStoredAccessKey();
        if (!storedKey) {
          set({
            isHydrating: false,
            accessKey: null,
            vacanciesOnly: prefs.vacanciesOnly,
            gaugesCollapsed: prefs.gaugesCollapsed,
            theme: prefs.theme,
          });
          return;
        }

        // Show cached snapshot immediately before calling version
        const cached = await sfuRepository.getLiveCache();
        const needsSchemaRefresh = Boolean(
          cached &&
            cached.ffResult.rows.length > 0 &&
            cached.ffResult.rows[0]?.position === undefined,
        );
        let cachedDataset: ParsedDataset | null = null;
        if (cached) {
          cachedDataset = buildOrgDataset(cached.ffResult, cached.salesResult, {
            allocationFileName: 'Google Sheets (FFAllocation)',
            salesFileName: cached.salesResult ? 'Google Sheets (Sales)' : null,
            loadedAt: cached.syncedAt,
          });
        }
        const nextLines = cachedDataset
          ? prefs.selectedLines.filter((l) =>
              cachedDataset.availableLines.includes(l),
            )
          : [];
        const computed = recomputeLiveView(
          cachedDataset,
          cached?.dmOwn ?? {},
          [],
          nextLines,
          'live',
        );

        set((state) => ({
          isHydrating: false,
          accessKey: storedKey,
          syncVersion: cached?.version ?? null,
          lastSyncedAt: cached?.syncedAt ?? null,
          liveFfResult: cached?.ffResult ?? null,
          liveSalesResult: cached?.salesResult ?? null,
          liveDmOwn: cached?.dmOwn ?? {},
          liveDataset: cachedDataset,
          dataset: cachedDataset,
          resolvedPair: computed.pair,
          hiresByUsername: computed.hiresByUsername,
          liveHireConflicts: [],
          metrics: computed.metrics,
          selectedLines: nextLines,
          vacanciesOnly: prefs.vacanciesOnly,
          gaugesCollapsed: prefs.gaugesCollapsed,
          theme: prefs.theme,
          expandedIds: [],
          activeBranchNodeId: null,
          fitViewNonce: state.fitViewNonce + 1,
        }));

        // Background version check + refresh
        void get().syncFromSheets({ silent: true, force: needsSchemaRefresh });
        return;
      }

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
        activeBranchNodeId: null,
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
      // Live backend mode: Excel upload is ALWAYS an in-memory preview only.
      // Never writes to the sheet, the archive, or the live Dexie cache.
      if (get().backendMode === 'live') {
        const state = get();
        if (kind === 'structure') {
          const result = await parseFFInWorker(file);
          const salesToUse = state.previewSalesResult ?? state.liveSalesResult;
          const previewInfo: PreviewInfo = {
            structureFileName: file.name,
            salesFileName:
              state.previewInfo?.salesFileName ??
              (state.liveSalesResult ? 'Google Sheets (Sales)' : null),
          };
          const dataset = buildOrgDataset(result, salesToUse, {
            allocationFileName: file.name,
            salesFileName: previewInfo.salesFileName,
            loadedAt: new Date().toISOString(),
          });
          const nextLines = state.selectedLines.filter((l) =>
            dataset.availableLines.includes(l),
          );
          const computed = recomputeLiveView(
            dataset,
            {},
            [],
            nextLines,
            'preview',
          );
          set((prev) => ({
            isUploading: false,
            uploadMessage: null,
            viewMode: 'preview',
            previewFfResult: result,
            previewInfo,
            dataset,
            resolvedPair: computed.pair,
            hiresByUsername: {},
            liveHireConflicts: [],
            conflictModalOpen: false,
            metrics: computed.metrics,
            selectedLines: nextLines,
            focusedLevel: null,
            expandedIds: [],
            activeBranchNodeId: null,
            selectedNodeId: null,
            highlightedNodeId: null,
            fitViewNonce: prev.fitViewNonce + 1,
          }));
        } else {
          const result = await parseSalesInWorker(file);
          const ffToUse = state.previewFfResult ?? state.liveFfResult;
          const previewInfo: PreviewInfo = {
            structureFileName:
              state.previewInfo?.structureFileName ??
              (state.liveFfResult ? 'Google Sheets (FFAllocation)' : null),
            salesFileName: file.name,
          };
          const dataset = ffToUse
            ? buildOrgDataset(ffToUse, result, {
                allocationFileName:
                  previewInfo.structureFileName ?? 'FFAllocation',
                salesFileName: file.name,
                loadedAt: new Date().toISOString(),
              })
            : null;
          const nextLines = dataset
            ? state.selectedLines.filter((l) =>
                dataset.availableLines.includes(l),
              )
            : [];
          const computed = recomputeLiveView(
            dataset,
            {},
            [],
            nextLines,
            'preview',
          );
          set({
            isUploading: false,
            uploadMessage: null,
            viewMode: 'preview',
            previewSalesResult: result,
            previewInfo,
            dataset,
            resolvedPair: computed.pair,
            hiresByUsername: {},
            liveHireConflicts: [],
            conflictModalOpen: false,
            metrics: computed.metrics,
            selectedLines: nextLines,
          });
        }
        return;
      }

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
          activeBranchNodeId: null,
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
              activeBranchNodeId: null,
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
          ? { expandedIds: [], activeBranchNodeId: null, focusedLevel: null, fitViewNonce: state.fitViewNonce + 1 }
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
        activeBranchNodeId: null,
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
        activeBranchNodeId: null,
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
    const metrics =
      state.backendMode === 'live'
        ? state.dataset
          ? computeDashboardMetrics(
              state.dataset,
              lines,
              state.viewMode === 'live' ? state.hiresByUsername : {},
              { mode: 'sheet' },
            )
          : null
        : computeMetricsForState(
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
        activeBranchNodeId: null,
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
      activeBranchNodeId: null,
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

  toggleExpandNode: (nodeId, options) => {
    set((prev) => {
      const dataset = prev.dataset;
      const exists = prev.expandedIds.includes(nodeId);
      const nextNonce = (prev.focusNodeRequest?.nonce ?? 0) + 1;

      if (exists) {
        // Collapsing: close nodeId and all descendants
        const toClose = dataset
          ? getDescendantIds(dataset, nodeId)
          : new Set<string>([nodeId]);
        const nextExpandedIds = prev.expandedIds.filter((id) => !toClose.has(id));
        const parentId = dataset?.positionsById[nodeId]?.parentId ?? null;

        if (parentId) {
          return {
            expandedIds: nextExpandedIds,
            activeBranchNodeId: parentId,
            focusedLevel: null,
            focusNodeRequest: {
              nodeId: parentId,
              includeChildren: true,
              nonce: nextNonce,
            },
          };
        }

        // Top-level node collapsed
        if (nextExpandedIds.length === 0) {
          return {
            expandedIds: nextExpandedIds,
            activeBranchNodeId: null,
            focusedLevel: null,
            fitViewNonce: prev.fitViewNonce + 1,
          };
        }

        return {
          expandedIds: nextExpandedIds,
          activeBranchNodeId: null,
          focusedLevel: null,
          focusNodeRequest: {
            nodeId,
            fitTopLevel: true,
            nonce: nextNonce,
          },
        };
      }

      // Expanding
      let nextExpandedIds: string[];
      if (options?.keepSiblings || !dataset) {
        nextExpandedIds = [...prev.expandedIds, nodeId];
      } else {
        const siblings = getSiblingIds(dataset, nodeId);
        const toClose = new Set<string>();
        for (const sibId of siblings) {
          for (const id of getDescendantIds(dataset, sibId)) {
            toClose.add(id);
          }
        }
        const ancestorSet = new Set(getAncestorIds(dataset, nodeId));
        const kept = prev.expandedIds.filter(
          (id) => !toClose.has(id) || ancestorSet.has(id),
        );
        nextExpandedIds = kept.includes(nodeId) ? kept : [...kept, nodeId];
      }

      return {
        expandedIds: nextExpandedIds,
        activeBranchNodeId: nodeId,
        focusedLevel: null,
        focusNodeRequest: {
          nodeId,
          includeChildren: true,
          nonce: nextNonce,
        },
      };
    });
  },

  collapseToBreadcrumbNode: (nodeId) => {
    const { dataset, focusNodeRequest } = get();
    if (!nodeId || !dataset || !dataset.positionsById[nodeId]) {
      set((prev) => ({
        expandedIds: [],
        activeBranchNodeId: null,
        focusedLevel: null,
        fitViewNonce: prev.fitViewNonce + 1,
      }));
      return;
    }

    const ancestors = getAncestorIds(dataset, nodeId).reverse();
    const nextExpandedIds = [...ancestors, nodeId];
    set({
      expandedIds: nextExpandedIds,
      activeBranchNodeId: nodeId,
      focusedLevel: null,
      focusNodeRequest: {
        nodeId,
        includeChildren: true,
        nonce: (focusNodeRequest?.nonce ?? 0) + 1,
      },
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
      activeBranchNodeId: null,
      fitViewNonce: prev.fitViewNonce + 1,
    }));
  },

  collapseAll: () => {
    set((prev) => ({
      expandedIds: [],
      activeBranchNodeId: null,
      focusedLevel: null,
      fitViewNonce: prev.fitViewNonce + 1,
    }));
  },

  requestFitView: () => {
    set((prev) => ({ fitViewNonce: prev.fitViewNonce + 1 }));
  },

  jumpToNode: (nodeId) => {
    const { dataset, metrics, vacanciesOnly, focusNodeRequest } = get();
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

    // Open ONLY the ancestor path to the searched result
    const ancestors = getAncestorIds(dataset, nodeId).reverse();

    set({
      vacanciesOnly: nextVacanciesOnly,
      expandedIds: ancestors,
      activeBranchNodeId: nodeId,
      focusedLevel: null,
      highlightedNodeId: nodeId,
      focusNodeRequest: {
        nodeId,
        includeChildren: false,
        nonce: (focusNodeRequest?.nonce ?? 0) + 1,
      },
    });
  },

  clearHighlight: () => set({ highlightedNodeId: null }),

  selectNode: (nodeId) => set({ selectedNodeId: nodeId }),

  toggleGaugesCollapsed: () =>
    set((prev) => ({ gaugesCollapsed: !prev.gaugesCollapsed })),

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
  };
});

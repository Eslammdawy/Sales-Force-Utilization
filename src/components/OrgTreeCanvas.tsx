import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
} from 'react';
import {
  Background,
  BackgroundVariant,
  ControlButton,
  Controls,
  MiniMap,
  ReactFlow,
  ReactFlowProvider,
  useReactFlow,
  type Edge,
} from '@xyflow/react';
import {
  AlertTriangle,
  Camera,
  ChevronRight,
  ChevronsDownUp,
  ChevronsUpDown,
  Filter,
  Loader2,
  Maximize2,
  Minimize2,
  Scan,
  Tv,
  X,
} from 'lucide-react';
import { formatMonthLabel } from '../domain/monthArchive.ts';
import {
  buildHybridTreeLayout,
  getAncestorIds,
  MANAGER_NODE_WIDTH,
  MAX_REP_GRID_COLUMNS,
  MAX_ROOT_GRID_COLUMNS,
  REP_COL_GAP,
  REP_COL_GUTTER,
  REP_NODE_WIDTH,
  ROOT_GRID_GAP_X,
  ROOT_GRID_MARGIN,
} from '../domain/treeLayout.ts';
import { markNativeFullscreenExit } from '../hooks/useDialogA11y.ts';
import { useSfuStore } from '../store/sfuStore.ts';
import {
  buildSnapshotFilename,
  captureWholeBranchSnapshot,
  computeTopAlignedFitViewport,
  computeWholeBranchSnapshotPlan,
  SNAPSHOT_MAX_DIMENSION_PX,
  type WholeBranchSnapshotPlan,
} from '../utils/canvasSnapshot.ts';
import { cn } from '../utils/formatters.ts';
import { ForceDetailedCardsContext } from './CanvasSnapshotContext.tsx';
import { LineMultiSelect } from './LineMultiSelect.tsx';
import { OrgNodeCard, type OrgFlowNode } from './OrgNodeCard.tsx';
import { RepGutterEdge } from './RepGutterEdge.tsx';
import { SearchAutocomplete } from './SearchAutocomplete.tsx';

// Module-scope nodeTypes and edgeTypes to prevent React Flow remounts
const nodeTypes = {
  orgNode: OrgNodeCard,
};

const edgeTypes = {
  repGutter: RepGutterEdge,
};

const LAPTOP_MIN_AUTO_ZOOM = 0.8;
const LAPTOP_MAX_AUTO_ZOOM = 1.15;
const TV_MIN_AUTO_ZOOM = 1.0;
const TV_MAX_AUTO_ZOOM = 1.6;
const MANUAL_FIT_MIN_ZOOM = 0.08;

function getAnimationDuration(baseMs: number): number {
  if (
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
  ) {
    return 0;
  }
  return baseMs;
}

function OrgTreeInner() {
  const { setViewport } = useReactFlow();

  const dataset = useSfuStore((s) => s.dataset);
  const metrics = useSfuStore((s) => s.metrics);
  const resolvedPair = useSfuStore((s) => s.resolvedPair);
  const selectedLines = useSfuStore((s) => s.selectedLines);
  const expandedIds = useSfuStore((s) => s.expandedIds);
  const activeBranchNodeId = useSfuStore((s) => s.activeBranchNodeId);
  const vacanciesOnly = useSfuStore((s) => s.vacanciesOnly);
  const focusedLevel = useSfuStore((s) => s.focusedLevel);
  const highlightedNodeId = useSfuStore((s) => s.highlightedNodeId);
  const selectedNodeId = useSfuStore((s) => s.selectedNodeId);
  const fitViewNonce = useSfuStore((s) => s.fitViewNonce);
  const focusNodeRequest = useSfuStore((s) => s.focusNodeRequest);
  const theme = useSfuStore((s) => s.theme);

  const toggleExpandNode = useSfuStore((s) => s.toggleExpandNode);
  const collapseToBreadcrumbNode = useSfuStore(
    (s) => s.collapseToBreadcrumbNode,
  );
  const selectNode = useSfuStore((s) => s.selectNode);
  const expandAll = useSfuStore((s) => s.expandAll);
  const collapseAll = useSfuStore((s) => s.collapseAll);
  const toggleVacanciesOnly = useSfuStore((s) => s.toggleVacanciesOnly);
  const clearHighlight = useSfuStore((s) => s.clearHighlight);
  const toggleLine = useSfuStore((s) => s.toggleLine);
  const setSelectedLines = useSfuStore((s) => s.setSelectedLines);
  const clearLines = useSfuStore((s) => s.clearLines);
  const jumpToNode = useSfuStore((s) => s.jumpToNode);

  const expandedSet = useMemo(() => new Set(expandedIds), [expandedIds]);
  const canvasRef = useRef<HTMLDivElement | null>(null);
  const fullscreenTriggerRef = useRef<HTMLButtonElement | null>(null);
  const tvTriggerRef = useRef<HTMLButtonElement | null>(null);
  const wasFullscreenRef = useRef(false);
  const wasNativeFullscreenRef = useRef(false);
  const lastMeasuredSizeRef = useRef({ width: 1280, height: 600 });

  const [canvasSize, setCanvasSize] = useState({ width: 1280, height: 600 });
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [isTvMode, setIsTvMode] = useState(false);
  const [isPreparingSnapshot, setIsPreparingSnapshot] = useState(false);
  const [snapshotWarningPlan, setSnapshotWarningPlan] =
    useState<WholeBranchSnapshotPlan | null>(null);
  const [snapshotError, setSnapshotError] = useState<string | null>(null);

  const maxAutoZoom = isTvMode ? TV_MAX_AUTO_ZOOM : LAPTOP_MAX_AUTO_ZOOM;

  // Measure visible canvas width & height
  useEffect(() => {
    const el = canvasRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const measure = () => {
      const rect = el.getBoundingClientRect();
      const nextW = Math.round(rect.width);
      const nextH = Math.round(rect.height);
      if (nextW > 0 && nextH > 0) {
        setCanvasSize((prev) =>
          prev.width === nextW && prev.height === nextH
            ? prev
            : { width: nextW, height: nextH },
        );
      }
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const rootGridColumns = useMemo(() => {
    const available = Math.max(
      MANAGER_NODE_WIDTH,
      canvasSize.width - ROOT_GRID_MARGIN * 2,
    );
    const rawCols = Math.floor(
      (available + ROOT_GRID_GAP_X) / (MANAGER_NODE_WIDTH + ROOT_GRID_GAP_X),
    );
    return Math.max(1, Math.min(MAX_ROOT_GRID_COLUMNS, rawCols));
  }, [canvasSize.width]);

  const maxRepGridColumns = useMemo(() => {
    const effectiveZoom = isTvMode ? TV_MIN_AUTO_ZOOM : LAPTOP_MIN_AUTO_ZOOM;
    const unscaledAvailable =
      (canvasSize.width - 64) / effectiveZoom - REP_COL_GUTTER * 2;
    const rawCols = Math.floor(
      (unscaledAvailable + REP_COL_GAP) / (REP_NODE_WIDTH + REP_COL_GAP),
    );
    return Math.max(1, Math.min(MAX_REP_GRID_COLUMNS, rawCols));
  }, [canvasSize.width, isTvMode]);

  const layoutResult = useMemo(() => {
    if (!dataset || !metrics) {
      return {
        nodes: [],
        edges: [],
        totalVisibleCount: 0,
        visibleVacantCount: 0,
        isRootGrid: false,
      };
    }
    return buildHybridTreeLayout({
      dataset,
      nodeMetricsById: metrics.nodeMetricsById,
      includedNodeIds: metrics.includedNodeIds,
      expandedIds: expandedSet,
      vacanciesOnly,
      rootGridColumns,
      maxRepGridColumns,
    });
  }, [
    dataset,
    metrics,
    expandedSet,
    vacanciesOnly,
    rootGridColumns,
    maxRepGridColumns,
  ]);

  const flowNodes = useMemo<OrgFlowNode[]>(() => {
    if (!metrics) return [];
    return layoutResult.nodes.map((item) => {
      const m = metrics.nodeMetricsById[item.id]!;
      return {
        id: item.id,
        type: 'orgNode',
        position: item.position,
        width: item.width,
        height: item.height,
        data: {
          id: item.id,
          level: m.level,
          displayName: m.displayName,
          lines: m.lines,
          isVacant: m.isVacant,
          isNewHire: m.isNewHire,
          isFromSales: dataset?.positionsById[item.id]?.source === 'sales',
          targetValue: m.targetValue,
          salesValue: m.salesValue,
          achievementPct: m.achievementPct,
          achievementStatus: m.achievementStatus,
          totalRepsBelow: m.totalRepsBelow,
          vacantRepsBelow: m.vacantRepsBelow,
          visibleChildCount: item.visibleChildCount,
          isExpanded: item.isExpanded,
          isFocusedLevel: focusedLevel !== null && m.level === focusedLevel,
          isHighlighted: highlightedNodeId === item.id,
          isSelected: selectedNodeId === item.id,
          width: item.width,
          height: item.height,
          onToggleExpand: toggleExpandNode,
        },
      };
    });
  }, [
    dataset,
    layoutResult.nodes,
    metrics,
    focusedLevel,
    highlightedNodeId,
    selectedNodeId,
    toggleExpandNode,
  ]);

  const flowEdges = useMemo<Edge[]>(() => {
    return layoutResult.edges.map((edge) => ({
      id: edge.id,
      source: edge.source,
      target: edge.target,
      sourceHandle: edge.sourceHandle,
      targetHandle: edge.targetHandle,
      type: edge.isRepEdge ? 'repGutter' : 'smoothstep',
      data: edge.isRepEdge
        ? { busY: edge.busY, railX: edge.railX }
        : undefined,
      style: {
        stroke:
          theme === 'dark'
            ? edge.isRepEdge
              ? '#475569'
              : '#64748b'
            : edge.isRepEdge
              ? '#94a3b8'
              : '#64748b',
        strokeWidth: edge.isRepEdge ? 1.25 : 1.5,
      },
    }));
  }, [layoutResult.edges, theme]);

  // Breadcrumb trail derived from activeBranchNodeId, focusedLevel, or expanded state
  const breadcrumbTrail = useMemo(() => {
    if (!dataset || !metrics) {
      return {
        items: [] as Array<{ id: string; label: string; level: string }>,
        statusLabel: null as string | null,
      };
    }

    if (activeBranchNodeId && dataset.positionsById[activeBranchNodeId]) {
      const ancestorIds = getAncestorIds(dataset, activeBranchNodeId).reverse();
      const ids = [...ancestorIds, activeBranchNodeId];
      return {
        items: ids.map((id) => ({
          id,
          label:
            metrics.nodeMetricsById[id]?.displayName ??
            dataset.positionsById[id]?.displayName ??
            id,
          level: dataset.positionsById[id]?.level ?? '',
        })),
        statusLabel: null,
      };
    }

    if (focusedLevel) {
      return {
        items: [],
        statusLabel: `Level: ${focusedLevel}`,
      };
    }

    if (expandedIds.length > 0 && !layoutResult.isRootGrid) {
      return {
        items: [],
        statusLabel: 'Expanded view',
      };
    }

    return {
      items: [],
      statusLabel: null,
    };
  }, [
    dataset,
    metrics,
    activeBranchNodeId,
    focusedLevel,
    expandedIds.length,
    layoutResult.isRootGrid,
  ]);

  const breadcrumbText = useMemo(() => {
    if (breadcrumbTrail.items.length > 0) {
      return [
        'All BUMs',
        ...breadcrumbTrail.items.map((item) => item.label),
      ].join(' > ');
    }
    if (breadcrumbTrail.statusLabel) {
      return `All BUMs > ${breadcrumbTrail.statusLabel}`;
    }
    return 'All BUMs';
  }, [breadcrumbTrail]);

  // Refs for stable viewport calculation callbacks
  const layoutResultRef = useRef(layoutResult);
  const canvasSizeRef = useRef(canvasSize);
  const isTvModeRef = useRef(isTvMode);
  const activeBranchNodeIdRef = useRef(activeBranchNodeId);
  const datasetRef = useRef(dataset);

  useEffect(() => {
    layoutResultRef.current = layoutResult;
    canvasSizeRef.current = canvasSize;
    isTvModeRef.current = isTvMode;
    activeBranchNodeIdRef.current = activeBranchNodeId;
    datasetRef.current = dataset;
  });

  const getViewportBounds = useCallback(() => {
    const el = canvasRef.current;
    const width = el?.clientWidth || canvasSizeRef.current.width;
    const height = el?.clientHeight || canvasSizeRef.current.height;
    return { width, height };
  }, []);

  const fitManualView = useCallback(
    (duration = 320) => {
      const currentLayout = layoutResultRef.current;
      if (currentLayout.nodes.length === 0) return;
      const { width, height } = getViewportBounds();
      const maxZoom = isTvModeRef.current
        ? TV_MAX_AUTO_ZOOM
        : LAPTOP_MAX_AUTO_ZOOM;
      const next = computeTopAlignedFitViewport({
        nodes: currentLayout.nodes,
        containerWidth: width,
        containerHeight: height,
        padding: 0.06,
        minZoom: MANUAL_FIT_MIN_ZOOM,
        maxZoom,
        topPadding: 28,
      });
      if (next) {
        void setViewport(next, { duration: getAnimationDuration(duration) });
      }
    },
    [getViewportBounds, setViewport],
  );

  const fitCurrentFocus = useCallback(
    (duration = 340) => {
      const currentLayout = layoutResultRef.current;
      if (currentLayout.nodes.length === 0) return;

      const { width, height } = getViewportBounds();
      const minZoom = isTvModeRef.current
        ? TV_MIN_AUTO_ZOOM
        : LAPTOP_MIN_AUTO_ZOOM;
      const maxZoom = isTvModeRef.current
        ? TV_MAX_AUTO_ZOOM
        : LAPTOP_MAX_AUTO_ZOOM;

      const activeId = activeBranchNodeIdRef.current;
      if (activeId) {
        const anchorNode = currentLayout.nodes.find((n) => n.id === activeId);
        if (anchorNode) {
          const targetIds = new Set<string>([activeId]);
          if (anchorNode.isExpanded) {
            for (const e of currentLayout.edges) {
              if (e.source === activeId) targetIds.add(e.target);
            }
          }
          const targetNodes = currentLayout.nodes.filter((n) =>
            targetIds.has(n.id),
          );
          const next = computeTopAlignedFitViewport({
            nodes: targetNodes,
            containerWidth: width,
            containerHeight: height,
            anchorNode,
            padding: anchorNode.isExpanded ? 0.1 : 0.22,
            minZoom,
            maxZoom,
            topPadding: 28,
          });
          if (next) {
            void setViewport(next, {
              duration: getAnimationDuration(duration),
            });
          }
          return;
        }
      }

      if (currentLayout.isRootGrid) {
        // Anchor to top-row leftmost BUM so if root grid doesn't fit at minZoom, user starts at top
        const firstNode = currentLayout.nodes[0];
        const next = computeTopAlignedFitViewport({
          nodes: currentLayout.nodes,
          containerWidth: width,
          containerHeight: height,
          anchorNode: firstNode,
          padding: 0.06,
          minZoom,
          maxZoom,
          topPadding: 28,
        });
        if (next) {
          void setViewport(next, { duration: getAnimationDuration(duration) });
        }
        return;
      }

      // Multi-branch view (Expand all or level focus): allow zooming out to show all
      const next = computeTopAlignedFitViewport({
        nodes: currentLayout.nodes,
        containerWidth: width,
        containerHeight: height,
        padding: 0.06,
        minZoom: MANUAL_FIT_MIN_ZOOM,
        maxZoom,
        topPadding: 28,
      });
      if (next) {
        void setViewport(next, { duration: getAnimationDuration(duration) });
      }
    },
    [getViewportBounds, setViewport],
  );

  // Refit on explicit fitViewNonce (initial load, Collapse all, Expand all, level focus, filters)
  useEffect(() => {
    if (flowNodes.length === 0) return;
    const raf = requestAnimationFrame(() => {
      fitCurrentFocus(320);
    });
    return () => cancelAnimationFrame(raf);
  }, [fitViewNonce, fitCurrentFocus]); // eslint-disable-line react-hooks/exhaustive-deps

  // Auto-focus on every expand, collapse, breadcrumb click, and search jump
  useEffect(() => {
    if (!focusNodeRequest) return;
    const raf = requestAnimationFrame(() => {
      const currentLayout = layoutResultRef.current;
      const ds = datasetRef.current;
      if (currentLayout.nodes.length === 0) return;

      const { width, height } = getViewportBounds();
      const minZoom = isTvModeRef.current
        ? TV_MIN_AUTO_ZOOM
        : LAPTOP_MIN_AUTO_ZOOM;
      const maxZoom = isTvModeRef.current
        ? TV_MAX_AUTO_ZOOM
        : LAPTOP_MAX_AUTO_ZOOM;

      if (focusNodeRequest.fitTopLevel && ds) {
        const rootIdSet = new Set(ds.rootIds);
        const topNodes = currentLayout.nodes.filter((n) => rootIdSet.has(n.id));
        if (topNodes.length > 0) {
          const next = computeTopAlignedFitViewport({
            nodes: topNodes,
            containerWidth: width,
            containerHeight: height,
            anchorNode: topNodes[0],
            padding: 0.08,
            minZoom,
            maxZoom,
            topPadding: 28,
          });
          if (next) {
            void setViewport(next, { duration: getAnimationDuration(350) });
          }
          return;
        }
      }

      const targetNode = currentLayout.nodes.find(
        (n) => n.id === focusNodeRequest.nodeId,
      );
      if (!targetNode) return;

      const targetIds = new Set<string>([focusNodeRequest.nodeId]);
      if (focusNodeRequest.includeChildren) {
        for (const e of currentLayout.edges) {
          if (e.source === focusNodeRequest.nodeId) targetIds.add(e.target);
        }
      }
      const targetNodes = currentLayout.nodes.filter((n) =>
        targetIds.has(n.id),
      );
      const next = computeTopAlignedFitViewport({
        nodes: targetNodes,
        containerWidth: width,
        containerHeight: height,
        anchorNode: targetNode,
        padding: focusNodeRequest.includeChildren ? 0.1 : 0.22,
        minZoom,
        maxZoom,
        topPadding: 28,
      });

      if (next) {
        void setViewport(next, { duration: getAnimationDuration(360) });
      }
    });
    return () => cancelAnimationFrame(raf);
  }, [focusNodeRequest, getViewportBounds, setViewport]);

  // Refit on meaningful canvas resize (window resize, gauge row toggle)
  useEffect(() => {
    const prev = lastMeasuredSizeRef.current;
    const dw = Math.abs(canvasSize.width - prev.width);
    const dh = Math.abs(canvasSize.height - prev.height);
    if (dw <= 8 && dh <= 8) return;
    lastMeasuredSizeRef.current = canvasSize;

    const timer = window.setTimeout(() => {
      fitCurrentFocus(260);
    }, 120);
    return () => window.clearTimeout(timer);
  }, [canvasSize, fitCurrentFocus]);

  const enterTvMode = useCallback(() => {
    setIsFullscreen(true);
    setIsTvMode(true);
    if (
      typeof document !== 'undefined' &&
      !document.fullscreenElement &&
      typeof document.documentElement.requestFullscreen === 'function'
    ) {
      void document.documentElement.requestFullscreen().catch(() => {
        // Fallback silently to CSS fixed-overlay fullscreen
      });
    }
  }, []);

  const exitFullscreenAndTv = useCallback(() => {
    setIsFullscreen(false);
    setIsTvMode(false);
    if (
      typeof document !== 'undefined' &&
      document.fullscreenElement &&
      typeof document.exitFullscreen === 'function'
    ) {
      void document.exitFullscreen().catch(() => undefined);
    }
  }, []);

  const toggleTvMode = useCallback(() => {
    if (isTvMode) {
      exitFullscreenAndTv();
    } else {
      enterTvMode();
    }
  }, [isTvMode, enterTvMode, exitFullscreenAndTv]);

  // Track native browser fullscreen changes (including browser-handled Esc with open dialog)
  useEffect(() => {
    const handleFullscreenChange = () => {
      const isNativeFs = Boolean(document.fullscreenElement);
      if (isNativeFs) {
        wasNativeFullscreenRef.current = true;
        return;
      }
      if (wasNativeFullscreenRef.current) {
        wasNativeFullscreenRef.current = false;
        markNativeFullscreenExit();
        setIsTvMode(false);
        setIsFullscreen(false);
      }
    };

    document.addEventListener('fullscreenchange', handleFullscreenChange);
    return () => {
      document.removeEventListener('fullscreenchange', handleFullscreenChange);
    };
  }, []);

  // CSS overlay Escape handler (only exits when no dialog is open)
  useEffect(() => {
    if (!isFullscreen) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const handleKeyDown = (e: globalThis.KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented) return;
      if (document.querySelector('[role="dialog"]')) return;
      e.preventDefault();
      exitFullscreenAndTv();
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [isFullscreen, exitFullscreenAndTv]);

  // Re-fit when entering/leaving fullscreen or TV mode; restore focus only if no dialog is open
  useEffect(() => {
    const fsChanged = wasFullscreenRef.current !== isFullscreen;
    wasFullscreenRef.current = isFullscreen;

    let focusRaf = 0;
    let fitRaf1 = 0;
    let fitRaf2 = 0;

    if (fsChanged && !isFullscreen) {
      focusRaf = requestAnimationFrame(() => {
        if (!document.querySelector('[role="dialog"]')) {
          fullscreenTriggerRef.current?.focus();
        }
      });
    }

    fitRaf1 = requestAnimationFrame(() => {
      fitRaf2 = requestAnimationFrame(() => {
        fitCurrentFocus(280);
      });
    });

    return () => {
      cancelAnimationFrame(focusRaf);
      cancelAnimationFrame(fitRaf1);
      cancelAnimationFrame(fitRaf2);
    };
  }, [isFullscreen, isTvMode, fitCurrentFocus]);

  const executeSnapshotCapture = useCallback(
    async (plan: WholeBranchSnapshotPlan) => {
      setSnapshotWarningPlan(null);
      setSnapshotError(null);
      setIsPreparingSnapshot(true);

      try {
        // Let React re-render with onlyRenderVisibleElements={false} and ForceDetailedCardsContext={true}
        await new Promise<void>((resolve) => {
          requestAnimationFrame(() => {
            requestAnimationFrame(() => resolve());
          });
        });

        const viewportEl = canvasRef.current?.querySelector(
          '.react-flow__viewport',
        ) as HTMLElement | null;
        if (!viewportEl) {
          throw new Error('Could not find React Flow viewport element.');
        }

        const monthLabel = resolvedPair.activeStructureMonth
          ? `Month: ${formatMonthLabel(resolvedPair.activeStructureMonth)}`
          : '';
        const filterParts: string[] = [];
        if (selectedLines.length > 0) {
          filterParts.push(
            selectedLines.length === 1
              ? `Line: ${selectedLines[0]}`
              : `Lines: ${selectedLines.length}`,
          );
        }
        if (vacanciesOnly) {
          filterParts.push('Vacancies only');
        }
        const filtersLabel =
          filterParts.length > 0 ? filterParts.join(' + ') : 'All lines';
        const exportDate = new Date().toLocaleDateString('en-GB', {
          year: 'numeric',
          month: 'short',
          day: 'numeric',
        });

        await captureWholeBranchSnapshot({
          viewportElement: viewportEl,
          plan,
          backgroundColor: theme === 'dark' ? '#020617' : '#f8fafc',
          isDark: theme === 'dark',
          titleMeta: {
            breadcrumb: breadcrumbText,
            monthLabel,
            filtersLabel,
            exportDate,
          },
          filename: buildSnapshotFilename(),
        });
      } catch (err) {
        console.error('Failed to capture canvas snapshot:', err);
        setSnapshotError('Failed to export PNG snapshot. Please try again.');
      } finally {
        setIsPreparingSnapshot(false);
      }
    },
    [
      breadcrumbText,
      resolvedPair.activeStructureMonth,
      selectedLines,
      theme,
      vacanciesOnly,
    ],
  );

  const handleSnapshotClick = useCallback(() => {
    if (isPreparingSnapshot || layoutResult.nodes.length === 0) return;
    setSnapshotError(null);
    const plan = computeWholeBranchSnapshotPlan({ nodes: layoutResult.nodes });
    if (!plan) return;
    if (plan.isTooLargeToStayReadable) {
      setSnapshotWarningPlan(plan);
      return;
    }
    void executeSnapshotCapture(plan);
  }, [executeSnapshotCapture, isPreparingSnapshot, layoutResult.nodes]);

  const handleCanvasKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const target = e.target as HTMLElement | null;
    if (target?.closest('button')) return;

    const active = document.activeElement as HTMLElement | null;
    const nodeEl = active?.closest('.react-flow__node') as HTMLElement | null;
    if (!nodeEl) return;

    const nodeId = nodeEl.getAttribute('data-id');
    if (!nodeId) return;

    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      selectNode(nodeId);
    } else if (e.key === 'e' || e.key === 'E') {
      e.preventDefault();
      toggleExpandNode(nodeId, { keepSiblings: e.shiftKey });
    }
  };

  if (!dataset || !metrics) return null;

  const totalPositions = metrics.includedNodeIds.size;
  const toolbarBtnClass = cn(
    'inline-flex items-center gap-1.5 rounded-lg font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500',
    isTvMode ? 'h-10 px-3.5 text-sm' : 'h-7 px-2.5 text-xs',
  );
  const iconClass = isTvMode ? 'h-4 w-4' : 'h-3.5 w-3.5';

  return (
    <div
      data-org-fullscreen={isFullscreen ? 'true' : undefined}
      data-tv-mode={isTvMode ? 'true' : undefined}
      className={cn(
        'flex flex-col bg-slate-50 dark:bg-slate-950 overflow-hidden',
        isFullscreen
          ? 'fixed inset-0 z-40 w-screen h-screen'
          : 'flex-1 w-full min-h-0',
      )}
    >
      {/* Always-visible toolbar bar (stays visible in normal, fullscreen, and TV mode) */}
      <div
        data-testid="org-tree-toolbar"
        className={cn(
          'relative z-30 shrink-0 flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 dark:border-slate-800 bg-white/95 dark:bg-slate-900/95 backdrop-blur-xs',
          isTvMode ? 'px-5 py-2.5' : 'px-4 py-1.5',
        )}
      >
        <div className="flex flex-wrap items-center gap-1.5">
          <button type="button" onClick={expandAll} className={toolbarBtnClass}>
            <ChevronsUpDown className={iconClass} />
            Expand all
          </button>
          <button
            type="button"
            onClick={collapseAll}
            className={toolbarBtnClass}
          >
            <ChevronsDownUp className={iconClass} />
            Collapse all
          </button>
          <button
            type="button"
            onClick={() => fitManualView(320)}
            className={toolbarBtnClass}
            title="Fit the entire open tree (may zoom out below 70%)"
          >
            <Scan className={iconClass} />
            Fit
          </button>
          <button
            ref={fullscreenTriggerRef}
            type="button"
            onClick={() =>
              isFullscreen ? exitFullscreenAndTv() : setIsFullscreen(true)
            }
            className={toolbarBtnClass}
          >
            {isFullscreen ? (
              <>
                <Minimize2 className={iconClass} />
                Exit fullscreen
              </>
            ) : (
              <>
                <Maximize2 className={iconClass} />
                Fullscreen
              </>
            )}
          </button>
          <button
            ref={tvTriggerRef}
            type="button"
            onClick={toggleTvMode}
            aria-pressed={isTvMode}
            title="TV mode: native fullscreen, 1.0–1.6x zoom, enlarged controls for 40-inch TVs"
            className={cn(
              'inline-flex items-center gap-1.5 rounded-lg font-semibold transition-colors cursor-pointer whitespace-nowrap border focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500',
              isTvMode
                ? 'h-10 px-3.5 text-sm border-indigo-500 bg-indigo-600 text-white hover:bg-indigo-700'
                : 'h-7 px-2.5 text-xs border-transparent text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800',
            )}
          >
            <Tv className={iconClass} />
            TV mode
          </button>
          <button
            type="button"
            onClick={handleSnapshotClick}
            disabled={isPreparingSnapshot || layoutResult.totalVisibleCount === 0}
            title="Export full PNG snapshot of every open card (including off-screen)"
            className={cn(
              toolbarBtnClass,
              'disabled:opacity-50 disabled:cursor-not-allowed',
            )}
          >
            {isPreparingSnapshot ? (
              <Loader2 className={cn(iconClass, 'animate-spin')} />
            ) : (
              <Camera className={iconClass} />
            )}
            Snapshot
          </button>

          <div
            className={cn(
              'w-px bg-slate-200 dark:bg-slate-700 mx-0.5',
              isTvMode ? 'h-6' : 'h-4',
            )}
          />

          <button
            type="button"
            onClick={toggleVacanciesOnly}
            aria-pressed={vacanciesOnly}
            className={cn(
              'inline-flex items-center gap-1.5 rounded-lg font-semibold transition-colors cursor-pointer border whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500',
              isTvMode ? 'h-10 px-3.5 text-sm' : 'h-7 px-2.5 text-xs',
              vacanciesOnly
                ? 'border-amber-400 dark:border-amber-600 bg-amber-100 dark:bg-amber-950/70 text-amber-900 dark:text-amber-200'
                : 'border-transparent text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800',
            )}
          >
            <Filter className={iconClass} />
            Vacancies only
            {vacanciesOnly && (
              <span
                className={cn(
                  'rounded bg-amber-200/80 dark:bg-amber-900 px-1 tabular-nums',
                  isTvMode ? 'text-xs' : 'text-[11px]',
                )}
              >
                {layoutResult.visibleVacantCount}
              </span>
            )}
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2 ml-auto">
          {isFullscreen && (
            <>
              <LineMultiSelect
                availableLines={dataset.availableLines}
                selectedLines={selectedLines}
                onToggleLine={toggleLine}
                onSelectAll={setSelectedLines}
                onClear={clearLines}
                size={isTvMode ? 'tv' : 'compact'}
              />
              <SearchAutocomplete
                dataset={dataset}
                nodeMetricsById={metrics.nodeMetricsById}
                includedNodeIds={metrics.includedNodeIds}
                onJumpToNode={jumpToNode}
                activeInFullscreen={true}
                size={isTvMode ? 'tv' : 'compact'}
              />
            </>
          )}

          <span
            className={cn(
              'text-slate-500 dark:text-slate-400 tabular-nums whitespace-nowrap',
              isTvMode ? 'text-sm' : 'text-[11px]',
            )}
          >
            Showing{' '}
            <strong className="text-slate-800 dark:text-slate-100">
              {layoutResult.totalVisibleCount}
            </strong>{' '}
            of{' '}
            <strong className="text-slate-800 dark:text-slate-100">
              {totalPositions}
            </strong>{' '}
            positions
          </span>
        </div>
      </div>

      {/* Always-visible slim breadcrumb bar directly below the toolbar */}
      <nav
        aria-label="Org tree breadcrumb"
        data-testid="org-tree-breadcrumb"
        className={cn(
          'relative z-20 shrink-0 flex items-center gap-1 overflow-x-auto border-b border-slate-200 dark:border-slate-800 bg-slate-50/95 dark:bg-slate-900/70',
          isTvMode ? 'px-5 h-11 text-sm' : 'px-4 h-8 text-xs',
        )}
      >
        <button
          type="button"
          onClick={() => collapseToBreadcrumbNode(null)}
          className={cn(
            'shrink-0 whitespace-nowrap rounded px-1.5 py-0.5 font-semibold transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500',
            breadcrumbTrail.items.length === 0 && !breadcrumbTrail.statusLabel
              ? 'text-slate-900 dark:text-slate-100'
              : 'text-slate-600 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-slate-800 hover:text-slate-900 dark:hover:text-white',
          )}
        >
          All BUMs
        </button>

        {breadcrumbTrail.statusLabel && (
          <>
            <ChevronRight
              className={cn(
                'shrink-0 text-slate-400',
                isTvMode ? 'h-4 w-4' : 'h-3.5 w-3.5',
              )}
            />
            <span className="shrink-0 whitespace-nowrap font-semibold text-indigo-700 dark:text-indigo-300">
              {breadcrumbTrail.statusLabel}
            </span>
          </>
        )}

        {breadcrumbTrail.items.map((item, idx) => {
          const isLast = idx === breadcrumbTrail.items.length - 1;
          return (
            <div key={item.id} className="inline-flex items-center gap-1 shrink-0">
              <ChevronRight
                className={cn(
                  'shrink-0 text-slate-400',
                  isTvMode ? 'h-4 w-4' : 'h-3.5 w-3.5',
                )}
              />
              <button
                type="button"
                onClick={() => collapseToBreadcrumbNode(item.id)}
                aria-current={isLast ? 'page' : undefined}
                className={cn(
                  'inline-flex items-center gap-1 whitespace-nowrap rounded px-1.5 py-0.5 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500',
                  isLast
                    ? 'font-bold text-indigo-700 dark:text-indigo-300 bg-indigo-50 dark:bg-indigo-950/60'
                    : 'font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-slate-800 hover:text-slate-900 dark:hover:text-white',
                )}
              >
                <span
                  className={cn(
                    'rounded bg-slate-200/80 dark:bg-slate-800 px-1 font-bold text-slate-600 dark:text-slate-300',
                    isTvMode ? 'text-xs' : 'text-[10px]',
                  )}
                >
                  {item.level}
                </span>
                <span>{item.label}</span>
              </button>
            </div>
          );
        })}
      </nav>

      {/* Snapshot readability warning / error bar */}
      {snapshotWarningPlan && (
        <div
          role="alert"
          data-testid="snapshot-size-warning"
          className="relative z-20 shrink-0 flex flex-wrap items-center justify-between gap-2 border-b border-amber-300 dark:border-amber-700 bg-amber-50 dark:bg-amber-950/70 px-4 py-2 text-xs text-amber-950 dark:text-amber-100"
        >
          <div className="flex items-center gap-2 min-w-0">
            <AlertTriangle className="h-4 w-4 text-amber-600 dark:text-amber-400 shrink-0" />
            <span>
              This open tree ({snapshotWarningPlan.exportWidth}×
              {snapshotWarningPlan.exportHeight} px) is too large to stay
              readable within the {SNAPSHOT_MAX_DIMENSION_PX} px export limit (
              {Math.round(snapshotWarningPlan.scale * 100)}% scale). Consider
              exporting a single branch for a crisp image.
            </span>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => void executeSnapshotCapture(snapshotWarningPlan)}
              className="h-7 rounded-lg bg-amber-600 px-2.5 text-xs font-semibold text-white hover:bg-amber-700 cursor-pointer"
            >
              Export anyway
            </button>
            <button
              type="button"
              onClick={() => setSnapshotWarningPlan(null)}
              aria-label="Dismiss snapshot warning"
              className="h-7 rounded-lg border border-amber-300 dark:border-amber-700 px-2 text-xs font-medium hover:bg-amber-100 dark:hover:bg-amber-900/60 cursor-pointer"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      )}

      {snapshotError && (
        <div
          role="alert"
          className="relative z-20 shrink-0 flex items-center justify-between gap-2 border-b border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/60 px-4 py-1.5 text-xs text-red-800 dark:text-red-200"
        >
          <span>{snapshotError}</span>
          <button
            type="button"
            onClick={() => setSnapshotError(null)}
            aria-label="Dismiss snapshot error"
            className="rounded p-0.5 hover:bg-red-100 dark:hover:bg-red-900/60 cursor-pointer"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* Fixed-height React Flow canvas filling exact remaining height */}
      <div
        ref={canvasRef}
        data-testid="org-tree-canvas"
        data-theme={theme}
        onKeyDown={handleCanvasKeyDown}
        className={cn(
          'relative flex-1 min-h-0 w-full overflow-hidden bg-slate-50 dark:bg-slate-950',
          theme,
        )}
      >
        <div data-theme={theme} className={cn('absolute inset-0', theme)}>
          <ForceDetailedCardsContext.Provider value={isPreparingSnapshot}>
            <ReactFlow
              nodes={flowNodes}
              edges={flowEdges}
              nodeTypes={nodeTypes}
              edgeTypes={edgeTypes}
              onNodeClick={(_event, node) => selectNode(node.id)}
              onPaneClick={clearHighlight}
              nodesDraggable={false}
              nodesConnectable={false}
              nodesFocusable={true}
              minZoom={MANUAL_FIT_MIN_ZOOM}
              maxZoom={Math.max(1.75, maxAutoZoom)}
              onlyRenderVisibleElements={!isPreparingSnapshot}
              proOptions={{ hideAttribution: true }}
            >
              <Background
                variant={BackgroundVariant.Dots}
                gap={20}
                size={1}
                color={theme === 'dark' ? '#334155' : '#cbd5e1'}
              />
            </ReactFlow>
          </ForceDetailedCardsContext.Provider>
        </div>

        {/* Fixed HUD overlay pinned to visible canvas corners */}
        <div className="org-canvas-hud pointer-events-none absolute inset-0 z-10 flex flex-col justify-between p-3">
          <div className="flex items-start justify-between">
            <Controls
              showInteractive={false}
              showFitView={false}
              position="top-left"
              className="!static !m-0 pointer-events-auto"
            >
              <ControlButton
                className="react-flow__controls-fitview"
                onClick={() => fitManualView(320)}
                title="Fit view"
                aria-label="fit view"
              >
                <Scan className="h-3.5 w-3.5 !fill-none" />
              </ControlButton>
            </Controls>
          </div>

          <div className="flex items-end justify-end">
            <MiniMap
              pannable
              zoomable
              bgColor={theme === 'dark' ? '#0f172a' : '#ffffff'}
              nodeColor={(node) => {
                const data = node.data as OrgNodeCardDataLite | undefined;
                if (!data) return theme === 'dark' ? '#475569' : '#cbd5e1';
                if (data.isHighlighted) return '#d946ef';
                if (data.isVacant) return '#f59e0b';
                return '#64748b';
              }}
              maskColor={
                theme === 'dark'
                  ? 'rgba(2, 6, 23, 0.55)'
                  : 'rgba(15, 23, 42, 0.08)'
              }
              className="!static !m-0 pointer-events-auto !rounded-xl !border !border-slate-200 dark:!border-slate-700 !shadow-sm"
            />
          </div>
        </div>

        {layoutResult.totalVisibleCount === 0 && (
          <div className="absolute inset-0 z-20 flex items-center justify-center pointer-events-none">
            <div className="pointer-events-auto rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-5 py-4 text-center shadow-sm">
              <p className="text-sm font-semibold text-slate-800 dark:text-slate-100">
                {vacanciesOnly
                  ? 'No vacant positions match the current line filter.'
                  : 'No positions match the current filter.'}
              </p>
              {vacanciesOnly && (
                <button
                  type="button"
                  onClick={toggleVacanciesOnly}
                  className="mt-2.5 rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-indigo-700 cursor-pointer"
                >
                  Show all positions
                </button>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

interface OrgNodeCardDataLite {
  isVacant?: boolean;
  isHighlighted?: boolean;
}

export function OrgTreeCanvas() {
  return (
    <ReactFlowProvider>
      <OrgTreeInner />
    </ReactFlowProvider>
  );
}

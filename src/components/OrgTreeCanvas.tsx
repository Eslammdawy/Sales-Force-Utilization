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
  Camera,
  ChevronsDownUp,
  ChevronsUpDown,
  Filter,
  Loader2,
  Maximize2,
  Minimize2,
  Scan,
} from 'lucide-react';
import {
  buildHybridTreeLayout,
  MANAGER_NODE_WIDTH,
  MAX_ROOT_GRID_COLUMNS,
  ROOT_GRID_GAP_X,
  ROOT_GRID_MARGIN,
} from '../domain/treeLayout.ts';
import { useSfuStore } from '../store/sfuStore.ts';
import {
  buildSnapshotFilename,
  CANVAS_BASE_MIN_HEIGHT,
  captureVisibleCanvasSnapshot,
  computeTopAlignedFitViewport,
  computeTreeCanvasMinHeight,
  computeVisibleCanvasCrop,
} from '../utils/canvasSnapshot.ts';
import { cn } from '../utils/formatters.ts';
import { OrgNodeCard, type OrgFlowNode } from './OrgNodeCard.tsx';

// Module-scope nodeTypes to keep React Flow from remounting cards on render
const nodeTypes = {
  orgNode: OrgNodeCard,
};

function OrgTreeInner() {
  const { fitView, setViewport } = useReactFlow();

  const dataset = useSfuStore((s) => s.dataset);
  const metrics = useSfuStore((s) => s.metrics);
  const expandedIds = useSfuStore((s) => s.expandedIds);
  const vacanciesOnly = useSfuStore((s) => s.vacanciesOnly);
  const focusedLevel = useSfuStore((s) => s.focusedLevel);
  const highlightedNodeId = useSfuStore((s) => s.highlightedNodeId);
  const selectedNodeId = useSfuStore((s) => s.selectedNodeId);
  const fitViewNonce = useSfuStore((s) => s.fitViewNonce);
  const focusNodeRequest = useSfuStore((s) => s.focusNodeRequest);
  const theme = useSfuStore((s) => s.theme);

  const toggleExpandNode = useSfuStore((s) => s.toggleExpandNode);
  const selectNode = useSfuStore((s) => s.selectNode);
  const expandAll = useSfuStore((s) => s.expandAll);
  const collapseAll = useSfuStore((s) => s.collapseAll);
  const requestFitView = useSfuStore((s) => s.requestFitView);
  const toggleVacanciesOnly = useSfuStore((s) => s.toggleVacanciesOnly);
  const clearHighlight = useSfuStore((s) => s.clearHighlight);

  const expandedSet = useMemo(() => new Set(expandedIds), [expandedIds]);
  const canvasRef = useRef<HTMLDivElement | null>(null);
  const toolbarRef = useRef<HTMLDivElement | null>(null);
  const flowCaptureRef = useRef<HTMLDivElement | null>(null);
  const fullscreenScrollRef = useRef<HTMLDivElement | null>(null);
  const fullscreenTriggerRef = useRef<HTMLButtonElement | null>(null);
  const wasFullscreenRef = useRef(false);
  const isRootGridRef = useRef(false);
  const [canvasWidth, setCanvasWidth] = useState(1280);
  const [toolbarHeight, setToolbarHeight] = useState(40);
  const [viewportHeight, setViewportHeight] = useState(() =>
    typeof window !== 'undefined' ? window.innerHeight : 900,
  );
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [isCapturingSnapshot, setIsCapturingSnapshot] = useState(false);

  useEffect(() => {
    const el = canvasRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const measure = () => {
      const width = el.getBoundingClientRect().width;
      if (width > 0) setCanvasWidth(width);
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (isFullscreen) return;
    const el = toolbarRef.current;
    if (!el) return;
    const measure = () => {
      const height = el.getBoundingClientRect().height;
      if (height > 0) setToolbarHeight(Math.round(height));
    };
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, [isFullscreen]);

  useEffect(() => {
    const onResize = () => {
      setViewportHeight(window.innerHeight);
    };
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  const rootGridColumns = useMemo(() => {
    const available = Math.max(
      MANAGER_NODE_WIDTH,
      canvasWidth - ROOT_GRID_MARGIN * 2,
    );
    const rawCols = Math.floor(
      (available + ROOT_GRID_GAP_X) / (MANAGER_NODE_WIDTH + ROOT_GRID_GAP_X),
    );
    return Math.max(1, Math.min(MAX_ROOT_GRID_COLUMNS, rawCols));
  }, [canvasWidth]);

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
    });
  }, [dataset, metrics, expandedSet, vacanciesOnly, rootGridColumns]);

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
      type: 'smoothstep',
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

  const canvasMinHeight = useMemo(
    () =>
      computeTreeCanvasMinHeight(
        layoutResult.nodes,
        isFullscreen ? viewportHeight : CANVAS_BASE_MIN_HEIGHT,
      ),
    [layoutResult.nodes, isFullscreen, viewportHeight],
  );

  const layoutResultRef = useRef(layoutResult);
  const canvasWidthRef = useRef(canvasWidth);
  const canvasMinHeightRef = useRef(canvasMinHeight);
  const isFullscreenRef = useRef(isFullscreen);
  const toolbarHeightRef = useRef(toolbarHeight);
  const viewportHeightRef = useRef(viewportHeight);

  useEffect(() => {
    layoutResultRef.current = layoutResult;
    canvasWidthRef.current = canvasWidth;
    canvasMinHeightRef.current = canvasMinHeight;
    isFullscreenRef.current = isFullscreen;
    toolbarHeightRef.current = toolbarHeight;
    viewportHeightRef.current = viewportHeight;
  });

  const fitTreeViewport = useCallback(
    (duration = 280) => {
      const currentLayout = layoutResultRef.current;
      if (currentLayout.nodes.length === 0) return;

      if (currentLayout.isRootGrid) {
        void fitView({ padding: 0.06, maxZoom: 1.15, duration });
        return;
      }

      const containerWidth =
        canvasRef.current?.clientWidth || canvasWidthRef.current;
      const containerHeight =
        canvasRef.current?.clientHeight || canvasMinHeightRef.current;
      const visibleHeight = isFullscreenRef.current
        ? viewportHeightRef.current
        : Math.max(
            CANVAS_BASE_MIN_HEIGHT,
            viewportHeightRef.current - toolbarHeightRef.current,
          );

      const nextViewport = computeTopAlignedFitViewport({
        nodes: currentLayout.nodes,
        containerWidth,
        containerHeight,
        visibleHeight,
        padding: 0.08,
        minZoom: 0.08,
        maxZoom: 1.15,
        topPadding: 48,
      });

      if (nextViewport) {
        void setViewport(nextViewport, { duration });
      }
    },
    [fitView, setViewport],
  );

  const handleSnapshot = useCallback(async () => {
    const captureEl = flowCaptureRef.current;
    if (!captureEl || isCapturingSnapshot) return;

    const canvasRect = captureEl.getBoundingClientRect();
    const toolbarBottom = isFullscreen
      ? 0
      : (toolbarRef.current?.getBoundingClientRect().bottom ?? toolbarHeight);
    const crop = computeVisibleCanvasCrop({
      canvasRect,
      viewportWidth: window.innerWidth,
      viewportHeight: window.innerHeight,
      topOcclusionY: toolbarBottom,
    });
    if (!crop) return;

    setIsCapturingSnapshot(true);
    try {
      await captureVisibleCanvasSnapshot({
        element: captureEl,
        crop,
        backgroundColor: theme === 'dark' ? '#020617' : '#f8fafc',
        pixelRatio: 2,
        filename: buildSnapshotFilename(),
      });
    } catch (err) {
      console.error('Failed to capture canvas snapshot:', err);
    } finally {
      setIsCapturingSnapshot(false);
    }
  }, [isCapturingSnapshot, isFullscreen, theme, toolbarHeight]);

  useEffect(() => {
    if (flowNodes.length === 0) return;
    const raf = requestAnimationFrame(() => {
      fitTreeViewport(layoutResultRef.current.isRootGrid ? 260 : 280);
    });
    return () => cancelAnimationFrame(raf);
  }, [fitViewNonce, fitTreeViewport]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (flowNodes.length === 0 || !layoutResult.isRootGrid) return;
    const raf = requestAnimationFrame(() => {
      void fitView({ padding: 0.06, maxZoom: 1.15, duration: 200 });
    });
    return () => cancelAnimationFrame(raf);
  }, [rootGridColumns, layoutResult.isRootGrid, fitView]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!focusNodeRequest) return;
    const raf = requestAnimationFrame(() => {
      const currentLayout = layoutResultRef.current;
      const targetIds = new Set<string>([focusNodeRequest.nodeId]);
      if (focusNodeRequest.includeChildren) {
        for (const e of currentLayout.edges) {
          if (e.source === focusNodeRequest.nodeId) targetIds.add(e.target);
        }
      }
      const targetNodes = currentLayout.nodes.filter((n) =>
        targetIds.has(n.id),
      );
      if (targetNodes.length === 0) return;

      const containerWidth =
        canvasRef.current?.clientWidth || canvasWidthRef.current;
      const containerHeight =
        canvasRef.current?.clientHeight || canvasMinHeightRef.current;
      const visibleHeight = isFullscreenRef.current
        ? viewportHeightRef.current
        : Math.max(
            CANVAS_BASE_MIN_HEIGHT,
            viewportHeightRef.current - toolbarHeightRef.current,
          );

      const nextViewport = computeTopAlignedFitViewport({
        nodes: targetNodes,
        containerWidth,
        containerHeight,
        visibleHeight,
        padding: focusNodeRequest.includeChildren ? 0.16 : 0.35,
        minZoom: 0.08,
        maxZoom: focusNodeRequest.includeChildren ? 1.05 : 1.15,
        topPadding: 48,
      });

      if (nextViewport) {
        void setViewport(nextViewport, {
          duration: focusNodeRequest.includeChildren ? 360 : 420,
        });
      }

      if (!focusNodeRequest.includeChildren) {
        const rect = canvasRef.current?.getBoundingClientRect();
        if (isFullscreenRef.current && fullscreenScrollRef.current) {
          if (fullscreenScrollRef.current.scrollTop > 0) {
            fullscreenScrollRef.current.scrollTo({
              top: 0,
              behavior: 'smooth',
            });
          }
        } else if (rect && rect.top < toolbarHeightRef.current) {
          window.scrollTo({ top: 0, behavior: 'smooth' });
        }
      }
    });
    return () => cancelAnimationFrame(raf);
  }, [focusNodeRequest, setViewport]);

  useEffect(() => {
    isRootGridRef.current = layoutResult.isRootGrid;
  }, [layoutResult.isRootGrid]);

  useEffect(() => {
    if (!isFullscreen) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const handleKeyDown = (e: globalThis.KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented) return;
      if (document.querySelector('[role="dialog"]')) return;
      e.preventDefault();
      setIsFullscreen(false);
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [isFullscreen]);

  useEffect(() => {
    if (wasFullscreenRef.current === isFullscreen) return;
    wasFullscreenRef.current = isFullscreen;

    let focusRaf = 0;
    let fitRaf1 = 0;
    let fitRaf2 = 0;

    if (!isFullscreen) {
      focusRaf = requestAnimationFrame(() => {
        fullscreenTriggerRef.current?.focus();
      });
    }

    fitRaf1 = requestAnimationFrame(() => {
      fitRaf2 = requestAnimationFrame(() => {
        fitTreeViewport(isRootGridRef.current ? 260 : 280);
      });
    });

    return () => {
      cancelAnimationFrame(focusRaf);
      cancelAnimationFrame(fitRaf1);
      cancelAnimationFrame(fitRaf2);
    };
  }, [isFullscreen, fitTreeViewport]);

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
      toggleExpandNode(nodeId);
    }
  };

  if (!dataset || !metrics) return null;

  const totalPositions = metrics.includedNodeIds.size;

  return (
    <div
      ref={fullscreenScrollRef}
      data-org-fullscreen={isFullscreen ? 'true' : undefined}
      className={cn(
        'flex flex-col bg-slate-50 dark:bg-slate-950',
        isFullscreen
          ? 'fixed inset-0 z-40 w-screen h-screen overflow-y-auto overflow-x-clip'
          : 'flex-1 w-full',
      )}
    >
      {/* Dedicated sticky tree toolbar bar above canvas (never overlaps top-row BUM cards) */}
      {!isFullscreen && (
        <div
          ref={toolbarRef}
          data-testid="org-tree-toolbar"
          className="sticky top-0 z-20 shrink-0 flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 dark:border-slate-800 bg-white/95 dark:bg-slate-900/95 backdrop-blur-xs px-4 py-1.5"
        >
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={expandAll}
              className="inline-flex items-center gap-1 h-7 rounded-lg px-2.5 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
            >
              <ChevronsUpDown className="h-3.5 w-3.5" />
              Expand all
            </button>
            <button
              type="button"
              onClick={collapseAll}
              className="inline-flex items-center gap-1 h-7 rounded-lg px-2.5 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
            >
              <ChevronsDownUp className="h-3.5 w-3.5" />
              Collapse all
            </button>
            <button
              type="button"
              onClick={requestFitView}
              className="inline-flex items-center gap-1 h-7 rounded-lg px-2.5 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
            >
              <Scan className="h-3.5 w-3.5" />
              Fit
            </button>
            <button
              ref={fullscreenTriggerRef}
              type="button"
              onClick={() => setIsFullscreen(true)}
              className="inline-flex items-center gap-1 h-7 rounded-lg px-2.5 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
            >
              <Maximize2 className="h-3.5 w-3.5" />
              Fullscreen
            </button>
            <button
              type="button"
              onClick={() => void handleSnapshot()}
              disabled={isCapturingSnapshot || layoutResult.totalVisibleCount === 0}
              title="Download PNG snapshot of the currently visible canvas area"
              className="inline-flex items-center gap-1 h-7 rounded-lg px-2.5 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
            >
              {isCapturingSnapshot ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Camera className="h-3.5 w-3.5" />
              )}
              Snapshot
            </button>

            <div className="h-4 w-px bg-slate-200 dark:bg-slate-700 mx-0.5" />

            <button
              type="button"
              onClick={toggleVacanciesOnly}
              aria-pressed={vacanciesOnly}
              className={cn(
                'inline-flex items-center gap-1.5 h-7 rounded-lg px-2.5 text-xs font-semibold transition-colors cursor-pointer border focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500',
                vacanciesOnly
                  ? 'border-amber-400 dark:border-amber-600 bg-amber-100 dark:bg-amber-950/70 text-amber-900 dark:text-amber-200'
                  : 'border-transparent text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800',
              )}
            >
              <Filter className="h-3.5 w-3.5" />
              Vacancies only
              {vacanciesOnly && (
                <span className="rounded bg-amber-200/80 dark:bg-amber-900 px-1 text-[10px] tabular-nums">
                  {layoutResult.visibleVacantCount}
                </span>
              )}
            </button>
          </div>

          <span className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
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
      )}

      <div
        ref={canvasRef}
        data-testid="org-tree-canvas"
        data-theme={theme}
        onKeyDown={handleCanvasKeyDown}
        style={
          isFullscreen
            ? {
                minHeight: `${canvasMinHeight}px`,
                height: `${canvasMinHeight}px`,
              }
            : { minHeight: `${canvasMinHeight}px` }
        }
        className={cn(
          'relative bg-slate-50 dark:bg-slate-950',
          isFullscreen ? 'shrink-0 w-full' : 'flex-1 w-full',
          theme,
        )}
      >
        {/* React Flow layer: fills 100% of canvasRef via absolute inset-0, captured cleanly by Snapshot without HUD */}
        <div
          ref={flowCaptureRef}
          data-theme={theme}
          className={cn('absolute inset-0', theme)}
        >
          <ReactFlow
            nodes={flowNodes}
            edges={flowEdges}
            nodeTypes={nodeTypes}
            onNodeClick={(_event, node) => selectNode(node.id)}
            onPaneClick={clearHighlight}
            nodesDraggable={false}
            nodesConnectable={false}
            nodesFocusable={true}
            minZoom={0.08}
            maxZoom={1.75}
            onlyRenderVisibleElements
            fitView
            fitViewOptions={{ padding: 0.06, maxZoom: 1.15 }}
            proOptions={{ hideAttribution: true }}
          >
            <Background
              variant={BackgroundVariant.Dots}
              gap={20}
              size={1}
              color={theme === 'dark' ? '#334155' : '#cbd5e1'}
            />
          </ReactFlow>
        </div>

        {/* Sticky HUD overlay: sibling outside .react-flow so overflow:hidden never breaks position:sticky */}
        <div className="org-canvas-hud pointer-events-none absolute inset-0 z-10 flex flex-col justify-between">
          <div
            className="sticky z-10 flex items-start justify-between p-3 pointer-events-none"
            style={{ top: isFullscreen ? 0 : toolbarHeight }}
          >
            <Controls
              showInteractive={false}
              showFitView={false}
              position="top-left"
              className="!static !m-0 pointer-events-auto"
            >
              <ControlButton
                className="react-flow__controls-fitview"
                onClick={() => fitTreeViewport(280)}
                title="Fit view"
                aria-label="fit view"
              >
                <Scan className="h-3.5 w-3.5 !fill-none" />
              </ControlButton>
            </Controls>

            {isFullscreen && (
              <button
                type="button"
                onClick={() => setIsFullscreen(false)}
                aria-label="Exit fullscreen"
                className="pointer-events-auto inline-flex items-center gap-1.5 h-8 rounded-lg border border-slate-200 dark:border-slate-700 bg-white/95 dark:bg-slate-900/95 px-3 text-xs font-medium text-slate-700 dark:text-slate-200 shadow-sm backdrop-blur-xs hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
              >
                <Minimize2 className="h-3.5 w-3.5" />
                <span>Exit fullscreen</span>
                <kbd className="ml-0.5 rounded border border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-800 px-1.5 py-0.5 font-sans text-[10px] font-semibold text-slate-500 dark:text-slate-400">
                  Esc
                </kbd>
              </button>
            )}
          </div>

          <div className="sticky bottom-0 z-10 flex items-end justify-end p-3 pointer-events-none">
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
          <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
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

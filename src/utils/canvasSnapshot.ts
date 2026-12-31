import { toCanvas } from 'html-to-image';

export const SNAPSHOT_MAX_DIMENSION_PX = 4096;
export const SNAPSHOT_MIN_READABLE_SCALE = 0.5;
export const SNAPSHOT_TITLE_BAR_HEIGHT = 48;
export const SNAPSHOT_PADDING = 40;
export const SNAPSHOT_PREFERRED_PIXEL_RATIO = 2;

export interface LayoutNodeRect {
  position: { x: number; y: number };
  width: number;
  height: number;
}

export interface TopAlignedFitViewportParams {
  nodes: ReadonlyArray<LayoutNodeRect>;
  containerWidth: number;
  containerHeight: number;
  visibleHeight?: number;
  anchorNode?: LayoutNodeRect;
  padding?: number;
  minZoom?: number;
  maxZoom?: number;
  topPadding?: number;
}

export interface WholeBranchSnapshotPlanParams {
  nodes: ReadonlyArray<LayoutNodeRect>;
  padding?: number;
  titleBarHeight?: number;
  maxDimensionPx?: number;
  preferredPixelRatio?: number;
  minReadableScale?: number;
}

export interface WholeBranchSnapshotPlan {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
  padding: number;
  titleBarHeight: number;
  contentWidth: number;
  contentHeight: number;
  exportWidth: number;
  exportHeight: number;
  scale: number;
  outputWidthPx: number;
  outputHeightPx: number;
  isTooLargeToStayReadable: boolean;
}

export interface SnapshotTitleMeta {
  breadcrumb: string;
  monthLabel: string;
  filtersLabel: string;
  exportDate: string;
}

export function computeTopAlignedFitViewport(
  params: TopAlignedFitViewportParams,
): { x: number; y: number; zoom: number } | null {
  const {
    nodes,
    containerWidth,
    containerHeight,
    visibleHeight,
    anchorNode,
    padding = 0.08,
    minZoom = 0.8,
    maxZoom = 1.15,
    topPadding = 32,
  } = params;

  const effectiveHeight = visibleHeight ?? containerHeight;
  if (nodes.length === 0 || containerWidth <= 0 || effectiveHeight <= 0) {
    return null;
  }

  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;

  for (const node of nodes) {
    if (node.position.x < minX) minX = node.position.x;
    if (node.position.y < minY) minY = node.position.y;
    const right = node.position.x + node.width;
    const bottom = node.position.y + node.height;
    if (right > maxX) maxX = right;
    if (bottom > maxY) maxY = bottom;
  }

  const boundsW = Math.max(1, maxX - minX);
  const boundsH = Math.max(1, maxY - minY);

  const usableWidth = containerWidth * (1 - 2 * padding);
  const usableHeight = effectiveHeight * (1 - 2 * padding);
  const zoomX = usableWidth / boundsW;
  const zoomY = usableHeight / boundsH;
  const zoom = Math.max(minZoom, Math.min(maxZoom, Math.min(zoomX, zoomY)));

  const scaledW = boundsW * zoom;
  const scaledH = boundsH * zoom;

  // When a team is wider than the viewport at minZoom, center the anchor manager.
  const x =
    scaledW > usableWidth && anchorNode
      ? containerWidth / 2 -
        (anchorNode.position.x + anchorNode.width / 2) * zoom
      : (containerWidth - scaledW) / 2 - minX * zoom;

  // When a team is taller than the viewport at minZoom, keep the anchor manager at the top.
  let y: number;
  if (scaledH > effectiveHeight - topPadding * 2 && anchorNode) {
    y = topPadding - anchorNode.position.y * zoom;
  } else {
    const targetTop =
      scaledH < effectiveHeight
        ? Math.max(topPadding, (effectiveHeight - scaledH) / 2)
        : topPadding;
    y = targetTop - minY * zoom;
  }

  return { x, y, zoom };
}

export function computeWholeBranchSnapshotPlan(
  params: WholeBranchSnapshotPlanParams,
): WholeBranchSnapshotPlan | null {
  const {
    nodes,
    padding = SNAPSHOT_PADDING,
    titleBarHeight = SNAPSHOT_TITLE_BAR_HEIGHT,
    maxDimensionPx = SNAPSHOT_MAX_DIMENSION_PX,
    preferredPixelRatio = SNAPSHOT_PREFERRED_PIXEL_RATIO,
    minReadableScale = SNAPSHOT_MIN_READABLE_SCALE,
  } = params;

  if (nodes.length === 0) return null;

  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;

  for (const node of nodes) {
    if (node.position.x < minX) minX = node.position.x;
    if (node.position.y < minY) minY = node.position.y;
    const right = node.position.x + node.width;
    const bottom = node.position.y + node.height;
    if (right > maxX) maxX = right;
    if (bottom > maxY) maxY = bottom;
  }

  const contentWidth = Math.ceil(maxX - minX + padding * 2);
  const contentHeight = Math.ceil(maxY - minY + padding * 2);
  const exportWidth = Math.max(1, contentWidth);
  const exportHeight = Math.max(1, contentHeight + titleBarHeight);

  const scale = Math.min(
    preferredPixelRatio,
    maxDimensionPx / exportWidth,
    maxDimensionPx / exportHeight,
  );
  const outputWidthPx = Math.min(
    maxDimensionPx,
    Math.max(1, Math.round(exportWidth * scale)),
  );
  const outputHeightPx = Math.min(
    maxDimensionPx,
    Math.max(1, Math.round(exportHeight * scale)),
  );

  return {
    minX,
    minY,
    maxX,
    maxY,
    padding,
    titleBarHeight,
    contentWidth,
    contentHeight,
    exportWidth,
    exportHeight,
    scale,
    outputWidthPx,
    outputHeightPx,
    isTooLargeToStayReadable: scale < minReadableScale,
  };
}

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

export function buildSnapshotFilename(date = new Date()): string {
  const yyyy = date.getFullYear();
  const mm = pad2(date.getMonth() + 1);
  const dd = pad2(date.getDate());
  const hh = pad2(date.getHours());
  const min = pad2(date.getMinutes());
  const ss = pad2(date.getSeconds());
  return `sfu-org-snapshot-${yyyy}-${mm}-${dd}-${hh}${min}${ss}.png`;
}

export async function captureWholeBranchSnapshot(params: {
  viewportElement: HTMLElement;
  plan: WholeBranchSnapshotPlan;
  backgroundColor: string;
  isDark: boolean;
  titleMeta: SnapshotTitleMeta;
  filename?: string;
}): Promise<string> {
  const {
    viewportElement,
    plan,
    backgroundColor,
    isDark,
    titleMeta,
    filename = buildSnapshotFilename(),
  } = params;

  const treeCanvas = await toCanvas(viewportElement, {
    backgroundColor,
    pixelRatio: plan.scale,
    width: plan.contentWidth,
    height: plan.contentHeight,
    cacheBust: true,
    style: {
      width: `${plan.contentWidth}px`,
      height: `${plan.contentHeight}px`,
      transform: `translate(${-plan.minX + plan.padding}px, ${-plan.minY + plan.padding}px) scale(1)`,
      transformOrigin: 'top left',
      overflow: 'visible',
    },
  });

  const finalCanvas = document.createElement('canvas');
  finalCanvas.width = plan.outputWidthPx;
  finalCanvas.height = plan.outputHeightPx;
  const ctx = finalCanvas.getContext('2d');
  if (!ctx) {
    throw new Error('Could not initialize canvas context for snapshot.');
  }

  // Fill overall background
  ctx.fillStyle = backgroundColor;
  ctx.fillRect(0, 0, finalCanvas.width, finalCanvas.height);

  // Title strip at top
  const barH = Math.max(1, Math.round(plan.titleBarHeight * plan.scale));
  ctx.fillStyle = isDark ? '#0f172a' : '#ffffff';
  ctx.fillRect(0, 0, finalCanvas.width, barH);
  ctx.fillStyle = isDark ? '#1e293b' : '#e2e8f0';
  ctx.fillRect(0, barH - Math.max(1, Math.round(plan.scale)), finalCanvas.width, Math.max(1, Math.round(plan.scale)));

  const padX = Math.round(18 * plan.scale);
  const titleFontSize = Math.max(8, Math.round(13 * plan.scale));
  const metaFontSize = Math.max(7, Math.round(11 * plan.scale));
  const midY = barH / 2;

  ctx.textBaseline = 'middle';

  // Right-side metadata: month | filters | export date
  const rightParts = [
    titleMeta.monthLabel,
    titleMeta.filtersLabel,
    titleMeta.exportDate,
  ].filter(Boolean);
  const rightText = rightParts.join('  ·  ');

  ctx.font = `500 ${metaFontSize}px Inter, system-ui, -apple-system, sans-serif`;
  ctx.fillStyle = isDark ? '#94a3b8' : '#475569';
  ctx.textAlign = 'right';
  const rightWidth = ctx.measureText(rightText).width;
  ctx.fillText(rightText, finalCanvas.width - padX, midY);

  // Left-side breadcrumb path (truncated cleanly if space is tight)
  ctx.font = `700 ${titleFontSize}px Inter, system-ui, -apple-system, sans-serif`;
  ctx.fillStyle = isDark ? '#f8fafc' : '#0f172a';
  ctx.textAlign = 'left';
  const maxBreadcrumbW = Math.max(
    40,
    finalCanvas.width - padX * 2 - rightWidth - Math.round(24 * plan.scale),
  );
  let leftText = titleMeta.breadcrumb;
  if (ctx.measureText(leftText).width > maxBreadcrumbW) {
    while (
      leftText.length > 4 &&
      ctx.measureText(`${leftText}…`).width > maxBreadcrumbW
    ) {
      leftText = leftText.slice(0, -1);
    }
    leftText = `${leftText}…`;
  }
  ctx.fillText(leftText, padX, midY);

  // Draw the captured tree canvas beneath the title strip
  ctx.drawImage(
    treeCanvas,
    0,
    barH,
    finalCanvas.width,
    finalCanvas.height - barH,
  );

  const dataUrl = finalCanvas.toDataURL('image/png');
  const link = document.createElement('a');
  link.href = dataUrl;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();

  return dataUrl;
}

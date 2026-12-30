import { toPng } from 'html-to-image';

export const CANVAS_BASE_MIN_HEIGHT = 380;
export const CANVAS_VERTICAL_PADDING = 140;

export interface LayoutNodeYBounds {
  position: { y: number };
  height: number;
}

export interface LayoutNodeRect {
  position: { x: number; y: number };
  width: number;
  height: number;
}

export interface TopAlignedFitViewportParams {
  nodes: ReadonlyArray<LayoutNodeRect>;
  containerWidth: number;
  containerHeight: number;
  visibleHeight: number;
  padding?: number;
  minZoom?: number;
  maxZoom?: number;
  topPadding?: number;
}

export interface VisibleCanvasCropParams {
  canvasRect: Pick<
    DOMRect,
    'left' | 'top' | 'right' | 'bottom' | 'width' | 'height'
  >;
  viewportWidth: number;
  viewportHeight: number;
  topOcclusionY: number;
}

export interface VisibleCanvasCrop {
  cropX: number;
  cropY: number;
  cropWidth: number;
  cropHeight: number;
  fullWidth: number;
  fullHeight: number;
}

export function computeTreeCanvasMinHeight(
  nodes: ReadonlyArray<LayoutNodeYBounds>,
  baseMinHeight = CANVAS_BASE_MIN_HEIGHT,
  verticalPadding = CANVAS_VERTICAL_PADDING,
): number {
  if (nodes.length === 0) return baseMinHeight;

  let minY = Infinity;
  let maxY = -Infinity;
  for (const node of nodes) {
    if (node.position.y < minY) minY = node.position.y;
    const bottom = node.position.y + node.height;
    if (bottom > maxY) maxY = bottom;
  }

  return Math.max(baseMinHeight, Math.ceil(maxY - minY + verticalPadding));
}

export function computeTopAlignedFitViewport(
  params: TopAlignedFitViewportParams,
): { x: number; y: number; zoom: number } | null {
  const {
    nodes,
    containerWidth,
    containerHeight,
    visibleHeight,
    padding = 0.08,
    minZoom = 0.08,
    maxZoom = 1.15,
    topPadding = 48,
  } = params;

  if (nodes.length === 0 || containerWidth <= 0 || containerHeight <= 0) {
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

  const zoomX = (containerWidth * (1 - 2 * padding)) / boundsW;
  const zoomY = (containerHeight * (1 - 2 * padding)) / boundsH;
  const zoom = Math.max(minZoom, Math.min(maxZoom, Math.min(zoomX, zoomY)));

  const x = (containerWidth - boundsW * zoom) / 2 - minX * zoom;
  const scaledH = boundsH * zoom;
  const targetTop =
    scaledH < visibleHeight
      ? Math.max(topPadding, (visibleHeight - scaledH) / 2)
      : topPadding;
  const y = targetTop - minY * zoom;

  return { x, y, zoom };
}

export function computeVisibleCanvasCrop(
  params: VisibleCanvasCropParams,
): VisibleCanvasCrop | null {
  const { canvasRect, viewportWidth, viewportHeight, topOcclusionY } = params;

  const visLeft = Math.max(canvasRect.left, 0);
  const visRight = Math.min(canvasRect.right, viewportWidth);
  const visTop = Math.max(canvasRect.top, topOcclusionY);
  const visBottom = Math.min(canvasRect.bottom, viewportHeight);

  const cropWidth = Math.round(visRight - visLeft);
  const cropHeight = Math.round(visBottom - visTop);
  if (cropWidth <= 0 || cropHeight <= 0) return null;

  const cropX = Math.max(0, visLeft - canvasRect.left);
  const cropY = Math.max(0, visTop - canvasRect.top);

  return {
    cropX,
    cropY,
    cropWidth,
    cropHeight,
    fullWidth: canvasRect.width,
    fullHeight: canvasRect.height,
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

export async function captureVisibleCanvasSnapshot(params: {
  element: HTMLElement;
  crop: VisibleCanvasCrop;
  backgroundColor: string;
  pixelRatio?: number;
  filename?: string;
}): Promise<string> {
  const {
    element,
    crop,
    backgroundColor,
    pixelRatio = 2,
    filename = buildSnapshotFilename(),
  } = params;

  const dataUrl = await toPng(element, {
    backgroundColor,
    pixelRatio,
    width: crop.cropWidth,
    height: crop.cropHeight,
    cacheBust: true,
    style: {
      width: `${crop.fullWidth}px`,
      height: `${crop.fullHeight}px`,
      transform: `translate(${-crop.cropX}px, ${-crop.cropY}px)`,
      transformOrigin: 'top left',
      position: 'static',
      inset: 'auto',
    },
  });

  const link = document.createElement('a');
  link.href = dataUrl;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();

  return dataUrl;
}

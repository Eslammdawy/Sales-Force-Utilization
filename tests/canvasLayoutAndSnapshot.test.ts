import { describe, expect, it } from 'vitest';
import {
  buildSnapshotFilename,
  CANVAS_BASE_MIN_HEIGHT,
  CANVAS_VERTICAL_PADDING,
  computeTopAlignedFitViewport,
  computeTreeCanvasMinHeight,
  computeVisibleCanvasCrop,
} from '../src/utils/canvasSnapshot.ts';

describe('computeTreeCanvasMinHeight', () => {
  it('returns baseMinHeight when there are no nodes', () => {
    expect(computeTreeCanvasMinHeight([])).toBe(CANVAS_BASE_MIN_HEIGHT);
    expect(computeTreeCanvasMinHeight([], 720)).toBe(720);
  });

  it('returns baseMinHeight for a short root grid', () => {
    const nodes = [
      { position: { y: 24 }, height: 160 },
      { position: { y: 24 }, height: 160 },
    ];
    expect(computeTreeCanvasMinHeight(nodes)).toBe(CANVAS_BASE_MIN_HEIGHT);
  });

  it('grows uncapped 1:1 with multi-level expanded tree depth', () => {
    const nodes = [
      { position: { y: 24 }, height: 160 },
      { position: { y: 256 }, height: 160 },
      { position: { y: 2800 }, height: 128 },
    ];
    const expected = Math.ceil(2800 + 128 - 24 + CANVAS_VERTICAL_PADDING);
    expect(computeTreeCanvasMinHeight(nodes)).toBe(expected);
  });
});

describe('computeTopAlignedFitViewport', () => {
  it('returns null for empty nodes or invalid container dimensions', () => {
    expect(
      computeTopAlignedFitViewport({
        nodes: [],
        containerWidth: 1000,
        containerHeight: 800,
        visibleHeight: 700,
      }),
    ).toBeNull();
    expect(
      computeTopAlignedFitViewport({
        nodes: [{ position: { x: 0, y: 0 }, width: 200, height: 100 }],
        containerWidth: 0,
        containerHeight: 800,
        visibleHeight: 700,
      }),
    ).toBeNull();
  });

  it('top-aligns a tall tree near topPadding when scaled height exceeds visibleHeight', () => {
    const vp = computeTopAlignedFitViewport({
      nodes: [
        { position: { x: 0, y: 0 }, width: 276, height: 160 },
        { position: { x: 0, y: 1800 }, width: 256, height: 128 },
      ],
      containerWidth: 1200,
      containerHeight: 2068,
      visibleHeight: 700,
      topPadding: 48,
      padding: 0.08,
      minZoom: 0.08,
      maxZoom: 1.15,
    });
    expect(vp).not.toBeNull();
    // zoomY = 2068 * 0.84 / 1928 ≈ 0.901 -> scaledH ≈ 1737 > visibleHeight (700)
    expect(vp!.zoom).toBeCloseTo((2068 * 0.84) / 1928, 3);
    expect(vp!.y).toBeCloseTo(48, 3);
    // Centered horizontally: (1200 - 276 * zoom) / 2
    expect(vp!.x).toBeCloseTo((1200 - 276 * vp!.zoom) / 2, 3);
  });

  it('keeps a wide, short zoomed-out tree centered in visibleHeight instead of canvas midpoint', () => {
    const vp = computeTopAlignedFitViewport({
      nodes: [
        { position: { x: 0, y: 100 }, width: 276, height: 160 },
        { position: { x: 4000, y: 100 }, width: 276, height: 160 },
      ],
      containerWidth: 1200,
      containerHeight: 2400,
      visibleHeight: 700,
      topPadding: 48,
      padding: 0.08,
    });
    expect(vp).not.toBeNull();
    const scaledH = 160 * vp!.zoom;
    const visualTop = vp!.y + 100 * vp!.zoom;
    expect(visualTop).toBeGreaterThanOrEqual(48);
    expect(visualTop + scaledH).toBeLessThanOrEqual(700);
    expect(visualTop).toBeCloseTo((700 - scaledH) / 2, 3);
  });

  it('respects minZoom and maxZoom bounds', () => {
    const small = computeTopAlignedFitViewport({
      nodes: [{ position: { x: 0, y: 0 }, width: 200, height: 100 }],
      containerWidth: 1200,
      containerHeight: 800,
      visibleHeight: 700,
      maxZoom: 1.15,
    });
    expect(small!.zoom).toBe(1.15);

    const huge = computeTopAlignedFitViewport({
      nodes: [
        { position: { x: 0, y: 0 }, width: 100, height: 100 },
        { position: { x: 50000, y: 0 }, width: 100, height: 100 },
      ],
      containerWidth: 1000,
      containerHeight: 800,
      visibleHeight: 700,
      minZoom: 0.08,
    });
    expect(huge!.zoom).toBe(0.08);
  });
});

describe('computeVisibleCanvasCrop', () => {
  it('crops out occluded header/toolbar above canvas when unscrolled', () => {
    const crop = computeVisibleCanvasCrop({
      canvasRect: {
        left: 0,
        top: 120,
        right: 1280,
        bottom: 1620,
        width: 1280,
        height: 1500,
      },
      viewportWidth: 1280,
      viewportHeight: 800,
      topOcclusionY: 120,
    });
    expect(crop).toEqual({
      cropX: 0,
      cropY: 0,
      cropWidth: 1280,
      cropHeight: 680,
      fullWidth: 1280,
      fullHeight: 1500,
    });
  });

  it('offsets cropY when scrolled partway down beneath sticky toolbar', () => {
    const crop = computeVisibleCanvasCrop({
      canvasRect: {
        left: 0,
        top: -400,
        right: 1280,
        bottom: 1100,
        width: 1280,
        height: 1500,
      },
      viewportWidth: 1280,
      viewportHeight: 800,
      topOcclusionY: 40,
    });
    expect(crop).toEqual({
      cropX: 0,
      cropY: 440,
      cropWidth: 1280,
      cropHeight: 760,
      fullWidth: 1280,
      fullHeight: 1500,
    });
  });

  it('clamps cropHeight at canvas bottom when scrolled to the end', () => {
    const crop = computeVisibleCanvasCrop({
      canvasRect: {
        left: 0,
        top: -1000,
        right: 1280,
        bottom: 500,
        width: 1280,
        height: 1500,
      },
      viewportWidth: 1280,
      viewportHeight: 800,
      topOcclusionY: 40,
    });
    expect(crop).toEqual({
      cropX: 0,
      cropY: 1040,
      cropWidth: 1280,
      cropHeight: 460,
      fullWidth: 1280,
      fullHeight: 1500,
    });
  });

  it('returns null when canvas is completely off-screen', () => {
    const crop = computeVisibleCanvasCrop({
      canvasRect: {
        left: 0,
        top: -2000,
        right: 1280,
        bottom: -100,
        width: 1280,
        height: 1900,
      },
      viewportWidth: 1280,
      viewportHeight: 800,
      topOcclusionY: 40,
    });
    expect(crop).toBeNull();
  });
});

describe('buildSnapshotFilename', () => {
  it('formats a timestamped PNG filename', () => {
    const date = new Date(2026, 11, 30, 16, 5, 9);
    expect(buildSnapshotFilename(date)).toBe(
      'sfu-org-snapshot-2026-12-30-160509.png',
    );
    expect(buildSnapshotFilename()).toMatch(
      /^sfu-org-snapshot-\d{4}-\d{2}-\d{2}-\d{6}\.png$/,
    );
  });
});

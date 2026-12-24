import { describe, expect, it } from "vitest";
import {
  buildDimensionHighlightScrollRequest,
  canUseCompareTool,
  computeAnchoredScroll,
  computeBufferedViewportNorm,
  computeCenterRegionScroll,
  computeContainedScrollTop,
  computeFitZoom,
  computeHighlightAutoZoom,
  computeHighlightUnionRegion,
  computeSafeRenderScale,
  computeVisiblePageCrop,
  computeWheelPanDelta,
  computeWheelTargetZoom,
  detectWheelZoomInputMode,
  findMostVisiblePage,
  isMiddleMouseButton,
  resolveDrawingToolbarCompact,
  resolvePdfViewportCursorClass,
  resolvePreviewKeyAction,
  resolveViewerKeyAction,
  resolveViewerToolShortcut,
  scaleCropToRenderZoom,
  shouldApplyFit,
  shouldApplyScrollToPageRequest,
  shouldBlockWindowClose,
  shouldClearDirtyAfterSave,
  shouldHandleDrawingDimensionShortcut,
  shouldRenderDetailTile,
  shouldUpdateCullWindow,
} from "../viewerState";

describe("viewerState review fixes", () => {
  it("applies Fit-to-View only once per fitRequestKey increment so zooming does not snap back", () => {
    const pageSize = { width: 800, height: 600 };
    // Never fits when key is 0 or pageSize not loaded yet
    expect(shouldApplyFit(0, 0, pageSize)).toBe(false);
    expect(shouldApplyFit(1, 0, null)).toBe(false);

    // Fits once when key advances and pageSize is ready
    expect(shouldApplyFit(1, 0, pageSize)).toBe(true);

    // Does NOT re-trigger fit on subsequent renders/zoom changes with the same key
    expect(shouldApplyFit(1, 1, { width: 800, height: 600 })).toBe(false);

    // Fits again only when user explicitly triggers Fit or opens a new document
    expect(shouldApplyFit(2, 1, pageSize)).toBe(true);
  });

  it("computes clamped Fit-to-View zoom from container and base page dimensions", () => {
    expect(computeFitZoom(1048, 848, 1000, 1000)).toBe(0.8);
    expect(computeFitZoom(4000, 4000, 100, 100)).toBe(4);
    expect(computeFitZoom(200, 200, 5000, 5000)).toBe(0.25);
  });

  it("clears dirty flag after async save only if no concurrent edit occurred", () => {
    expect(shouldClearDirtyAfterSave(3, 3)).toBe(true);
    expect(shouldClearDirtyAfterSave(3, 4)).toBe(false);
  });

  it("blocks window close when project has unsaved changes", () => {
    expect(shouldBlockWindowClose(true)).toBe(true);
    expect(shouldBlockWindowClose(false)).toBe(false);
  });

  it("identifies the most visible page during continuous vertical scrolling", () => {
    const pages = [
      { page: 1, top: 0, height: 800 },
      { page: 2, top: 824, height: 800 },
      { page: 3, top: 1648, height: 800 },
    ];
    expect(findMostVisiblePage(0, 600, pages)).toBe(1);
    expect(findMostVisiblePage(600, 600, pages)).toBe(2);
    expect(findMostVisiblePage(1500, 600, pages)).toBe(3);
  });

  it("computes gentle clamped wheel zoom without excessive jumps", () => {
    const zoomedIn = computeWheelTargetZoom(1.0, -50);
    expect(zoomedIn).toBeGreaterThan(1.0);
    expect(zoomedIn).toBeLessThan(1.15);

    // Even a huge wheel spike is capped to a gentle step
    const capped = computeWheelTargetZoom(1.0, -1000);
    expect(capped).toBeLessThanOrEqual(1.2);

    // Clamps strictly to [0.25, 4]
    expect(computeWheelTargetZoom(4.0, -100)).toBe(4.0);
    expect(computeWheelTargetZoom(0.25, 100)).toBe(0.25);
  });

  it("boosts zoom sensitivity for macOS trackpad pinch and Cmd+trackpad scroll while keeping spikes bounded", () => {
    expect(
      detectWheelZoomInputMode(
        { ctrlKey: true, metaKey: false, deltaMode: 0, deltaY: -4.5 },
        true,
      ),
    ).toBe("mac_trackpad_pinch");
    expect(
      detectWheelZoomInputMode(
        { ctrlKey: false, metaKey: true, deltaMode: 0, deltaY: -12 },
        true,
      ),
    ).toBe("mac_trackpad_scroll");
    expect(
      detectWheelZoomInputMode(
        { ctrlKey: true, metaKey: false, deltaMode: 0, deltaY: -100 },
        false,
      ),
    ).toBe("default");

    const defaultStep = computeWheelTargetZoom(1.0, -10, 0.25, 5, "default");
    const macScrollStep = computeWheelTargetZoom(
      1.0,
      -10,
      0.25,
      5,
      "mac_trackpad_scroll",
    );
    const macPinchStep = computeWheelTargetZoom(
      1.0,
      -10,
      0.25,
      5,
      "mac_trackpad_pinch",
    );

    expect(macScrollStep).toBeGreaterThan(defaultStep);
    expect(macPinchStep).toBeGreaterThan(macScrollStep);

    // Extreme pinch delta spike stays bounded
    const cappedPinch = computeWheelTargetZoom(
      1.0,
      -500,
      0.25,
      5,
      "mac_trackpad_pinch",
    );
    expect(cappedPinch).toBeLessThanOrEqual(1.35);
  });

  it("computes omnidirectional 2D wheel pan deltas for trackpad and mouse wheel", () => {
    // Diagonal trackpad gesture preserves both X and Y pixel deltas simultaneously
    expect(
      computeWheelPanDelta(
        { deltaX: 6.5, deltaY: -4.25, deltaMode: 0, shiftKey: false },
        { width: 1200, height: 800 },
      ),
    ).toEqual({ dx: 6.5, dy: -4.25 });

    // Line-mode mouse wheel converts to pixel deltas
    expect(
      computeWheelPanDelta(
        { deltaX: 0, deltaY: 3, deltaMode: 1, shiftKey: false },
        { width: 1200, height: 800 },
      ),
    ).toEqual({ dx: 0, dy: 96 });

    // Shift + vertical mouse wheel pans horizontally
    expect(
      computeWheelPanDelta(
        { deltaX: 0, deltaY: 40, deltaMode: 0, shiftKey: true },
        { width: 1200, height: 800 },
      ),
    ).toEqual({ dx: 40, dy: 0 });
  });

  it("keeps the cursor-anchored content point stationary during zoom", () => {
    // At zoom 1.0, scroll=100, cursor is at 300px in viewport, content pad=24 -> content coord = 376
    // At zoom 2.0, content coord scales to 752 -> scroll should be 752 + 24 - 300 = 476
    expect(computeAnchoredScroll(100, 300, 24, 1.0, 2.0)).toBeCloseTo(476, 4);
  });

  it("caps PDF canvas render scale so WebKit backing-store limits are never exceeded", () => {
    // Normal letter page at 1x on Retina keeps full 2x backing scale
    expect(computeSafeRenderScale(612, 792, 1.0, 2)).toBeCloseTo(2.0, 4);

    // Giant CAD sheet at 400% zoom on Retina must stay within safe side & pixel budgets
    const safeScale = computeSafeRenderScale(3400, 2200, 4.0, 2);
    const w = Math.floor(3400 * safeScale);
    const h = Math.floor(2200 * safeScale);
    expect(w).toBeLessThanOrEqual(4096);
    expect(h).toBeLessThanOrEqual(4096);
    expect(w * h).toBeLessThanOrEqual(12_000_000);
    expect(safeScale).toBeGreaterThan(0.5);
  });

  it("computes visible viewport crop on a zoomed page for native-vector detail rendering", () => {
    // Page is 10000x6000 positioned at (-3000, -1500) relative to a 1000x800 viewport
    const crop = computeVisiblePageCrop(
      { left: -3000, top: -1500, width: 10000, height: 6000 },
      { left: 0, top: 0, width: 1000, height: 800 },
      100,
    );
    expect(crop).toEqual({
      x: 2900,
      y: 1400,
      width: 1200,
      height: 1000,
    });

    // Clamps cleanly at page edges (0, 0)
    const edgeCrop = computeVisiblePageCrop(
      { left: 50, top: 20, width: 1000, height: 800 },
      { left: 0, top: 0, width: 500, height: 400 },
      100,
    );
    expect(edgeCrop).toEqual({
      x: 0,
      y: 0,
      width: 550,
      height: 480,
    });

    // Returns null when page is completely off-screen
    expect(
      computeVisiblePageCrop(
        { left: 0, top: 2000, width: 1000, height: 800 },
        { left: 0, top: 0, width: 1000, height: 800 },
        100,
      ),
    ).toBeNull();
  });

  it("centers a marked region in the viewport and clamps at scroll boundaries", () => {
    // 1000x800 viewport inside 4000x3000 scrollable content; page starts at (24, 24) and is 3952x2952
    // Region center at (0.5, 0.5) => content center (2000, 1500) => scroll (1500, 1100)
    const centered = computeCenterRegionScroll({
      scrollLeft: 0,
      scrollTop: 0,
      scrollWidth: 4000,
      scrollHeight: 3000,
      viewportLeft: 0,
      viewportTop: 0,
      viewportWidth: 1000,
      viewportHeight: 800,
      pageLeft: 24,
      pageTop: 24,
      pageWidth: 3952,
      pageHeight: 2952,
      markerX: 0.45,
      markerY: 0.45,
      markerWidth: 0.1,
      markerHeight: 0.1,
    });
    expect(centered.left).toBeCloseTo(1500, 4);
    expect(centered.top).toBeCloseTo(1100, 4);

    // Near top-left edge clamps cleanly to 0; near bottom-right clamps cleanly to maxScroll
    const topLeft = computeCenterRegionScroll({
      scrollLeft: 500,
      scrollTop: 500,
      scrollWidth: 4000,
      scrollHeight: 3000,
      viewportLeft: 0,
      viewportTop: 0,
      viewportWidth: 1000,
      viewportHeight: 800,
      pageLeft: -476,
      pageTop: -476,
      pageWidth: 3952,
      pageHeight: 2952,
      markerX: 0.01,
      markerY: 0.01,
      markerWidth: 0.02,
      markerHeight: 0.02,
    });
    expect(topLeft.left).toBe(0);
    expect(topLeft.top).toBe(0);
  });

  it("maps plain c/v keys to hand/text tools while ignoring modifiers and form inputs", () => {
    const base = {
      metaKey: false,
      ctrlKey: false,
      altKey: false,
      isComposing: false,
      targetTagName: "DIV",
      targetIsContentEditable: false,
    };

    expect(resolveViewerToolShortcut({ ...base, key: "c" })).toBe("hand");
    expect(resolveViewerToolShortcut({ ...base, key: "C" })).toBe("hand");
    expect(resolveViewerToolShortcut({ ...base, key: "v" })).toBe("text");
    expect(resolveViewerToolShortcut({ ...base, key: "V" })).toBe("text");
    expect(resolveViewerToolShortcut({ ...base, key: "x" })).toBeNull();

    // Extended key actions: C/V/P/M tools, WASD pan, Q/E zoom
    expect(resolveViewerKeyAction({ ...base, key: "c" })).toEqual({
      type: "tool",
      tool: "hand",
    });
    expect(resolveViewerKeyAction({ ...base, key: "p" })).toEqual({
      type: "points",
    });
    expect(resolveViewerKeyAction({ ...base, key: "m" })).toEqual({
      type: "move",
    });
    expect(resolveViewerKeyAction({ ...base, key: "q" })).toEqual({
      type: "zoom",
      direction: "out",
    });
    expect(resolveViewerKeyAction({ ...base, key: "e" })).toEqual({
      type: "zoom",
      direction: "in",
    });
    expect(resolveViewerKeyAction({ ...base, key: "r" })).toEqual({
      type: "fit",
    });
    expect(resolveViewerKeyAction({ ...base, key: "f" })).toEqual({
      type: "focus",
    });
    expect(resolveViewerKeyAction({ ...base, key: "F" })).toEqual({
      type: "focus",
    });
    expect(resolveViewerKeyAction({ ...base, key: "w" })).toEqual({
      type: "pan",
      key: "w",
    });
    expect(
      resolveViewerKeyAction({ ...base, key: "q", targetTagName: "INPUT" }),
    ).toBeNull();

    // Must not hijack Cmd/Ctrl+C or Cmd/Ctrl+V copy/paste
    expect(
      resolveViewerToolShortcut({ ...base, key: "c", metaKey: true }),
    ).toBeNull();
    expect(
      resolveViewerToolShortcut({ ...base, key: "v", ctrlKey: true }),
    ).toBeNull();
    expect(
      resolveViewerToolShortcut({ ...base, key: "c", altKey: true }),
    ).toBeNull();

    // Must not fire during IME composition or inside editable form fields
    expect(
      resolveViewerToolShortcut({ ...base, key: "c", isComposing: true }),
    ).toBeNull();
    expect(
      resolveViewerToolShortcut({ ...base, key: "v", targetTagName: "INPUT" }),
    ).toBeNull();
    expect(
      resolveViewerToolShortcut({
        ...base,
        key: "c",
        targetTagName: "TEXTAREA",
      }),
    ).toBeNull();
    expect(
      resolveViewerToolShortcut({ ...base, key: "v", targetTagName: "SELECT" }),
    ).toBeNull();
    expect(
      resolveViewerToolShortcut({
        ...base,
        key: "c",
        targetIsContentEditable: true,
      }),
    ).toBeNull();
  });

  it("computes union bounding box for a dimension plus linked points and notes and auto-zooms out when clipped", () => {
    const union = computeHighlightUnionRegion(
      { x: 0.2, y: 0.2, width: 0.1, height: 0.05 },
      [
        { x: 0.7, y: 0.6, width: 0, height: 0 }, // linked Point
        { x: 0.1, y: 0.1, width: 0.3, height: 0.04 }, // linked Note
      ],
    );
    expect(union.x).toBeCloseTo(0.1, 4);
    expect(union.y).toBeCloseTo(0.1, 4);
    expect(union.x + union.width).toBeCloseTo(0.715, 4);
    expect(union.y + union.height).toBeCloseTo(0.6125, 4);

    // At zoom=2.0 on a 1000x800 base page, a 0.6x0.5 union needs 1200x800px which clips in 800x600 viewport -> zooms out
    const zoomedOut = computeHighlightAutoZoom({
      currentZoom: 2.0,
      viewportWidth: 800,
      viewportHeight: 600,
      basePageWidth: 1000,
      basePageHeight: 800,
      regionWidth: 0.6,
      regionHeight: 0.5,
    });
    // usableW=640 / 600 = 1.0667, usableH=480 / 400 = 1.2 -> 1.0667
    expect(zoomedOut).toBeCloseTo(640 / 600, 4);

    // When already zoomed out enough (0.75 < 1.0667), keeps currentZoom unchanged
    const kept = computeHighlightAutoZoom({
      currentZoom: 0.75,
      viewportWidth: 800,
      viewportHeight: 600,
      basePageWidth: 1000,
      basePageHeight: 800,
      regionWidth: 0.6,
      regionHeight: 0.5,
    });
    expect(kept).toBe(0.75);
  });

  it("maps K to Review and L to Compare in resolveViewerKeyAction while respecting input/IME guards", () => {
    const base = {
      metaKey: false,
      ctrlKey: false,
      altKey: false,
      isComposing: false,
      targetTagName: "DIV",
      targetIsContentEditable: false,
    };
    expect(resolveViewerKeyAction({ ...base, key: "k" })).toEqual({
      type: "review",
    });
    expect(resolveViewerKeyAction({ ...base, key: "K" })).toEqual({
      type: "review",
    });
    expect(resolveViewerKeyAction({ ...base, key: "l" })).toEqual({
      type: "compare",
    });
    expect(resolveViewerKeyAction({ ...base, key: "L" })).toEqual({
      type: "compare",
    });
    expect(
      resolveViewerKeyAction({ ...base, key: "k", targetTagName: "INPUT" }),
    ).toBeNull();
    expect(
      resolveViewerKeyAction({ ...base, key: "l", isComposing: true }),
    ).toBeNull();
  });

  it("computes contained scrollTop for start, nearest, center, and end without scrolling outer ancestors", () => {
    const base = {
      scrollTop: 200,
      scrollHeight: 1200,
      clientHeight: 400,
      containerTop: 100,
      marginTop: 8,
      marginBottom: 8,
    };

    // block: "start" aligns element top to container top + marginTop
    // elContentTop = 200 + (350 - 100) = 450 -> target = 442
    expect(
      computeContainedScrollTop({
        ...base,
        elementTop: 350,
        elementHeight: 60,
        block: "start",
      }),
    ).toBe(442);

    // block: "start" clamps to [0, maxScroll]
    expect(
      computeContainedScrollTop({
        ...base,
        scrollTop: 0,
        elementTop: 102,
        elementHeight: 60,
        block: "start",
      }),
    ).toBe(0);
    expect(
      computeContainedScrollTop({
        ...base,
        scrollTop: 700,
        elementTop: 450,
        elementHeight: 60,
        block: "start",
      }),
    ).toBe(800);

    // block: "nearest" returns null when already fully visible inside margins
    expect(
      computeContainedScrollTop({
        ...base,
        elementTop: 150,
        elementHeight: 60,
        block: "nearest",
      }),
    ).toBeNull();

    // block: "nearest" scrolls up when element is above visible top margin
    // elContentTop = 200 + (80 - 100) = 180 -> target = 172
    expect(
      computeContainedScrollTop({
        ...base,
        elementTop: 80,
        elementHeight: 60,
        block: "nearest",
      }),
    ).toBe(172);

    // block: "nearest" scrolls down when element extends past visible bottom margin
    // elContentTop = 200 + (460 - 100) = 560, bottom = 620 -> target = 620 - 400 + 8 = 228
    expect(
      computeContainedScrollTop({
        ...base,
        elementTop: 460,
        elementHeight: 60,
        block: "nearest",
      }),
    ).toBe(228);

    // block: "nearest" aligns top when element is taller than the viewport
    expect(
      computeContainedScrollTop({
        ...base,
        elementTop: 300,
        elementHeight: 500,
        block: "nearest",
      }),
    ).toBe(392);

    // block: "center" centers the element inside the viewport
    // elContentTop = 200 + (350 - 100) = 450 -> 450 - (400 - 60) / 2 = 280
    expect(
      computeContainedScrollTop({
        ...base,
        elementTop: 350,
        elementHeight: 60,
        block: "center",
      }),
    ).toBe(280);

    // block: "end" aligns element bottom to viewport bottom - marginBottom
    // elContentBottom = 450 + 60 = 510 -> 510 - 400 + 8 = 118
    expect(
      computeContainedScrollTop({
        ...base,
        elementTop: 350,
        elementHeight: 60,
        block: "end",
      }),
    ).toBe(118);
  });

  it("gates scrollToPageRequest on active visibility, non-zero viewport, page target, and deduplication key", () => {
    expect(shouldApplyScrollToPageRequest(null, null, true, true, 800, 600)).toBe(
      false,
    );
    expect(shouldApplyScrollToPageRequest(100, 100, true, true, 800, 600)).toBe(
      false,
    );
    expect(shouldApplyScrollToPageRequest(101, 100, false, true, 800, 600)).toBe(
      false,
    );
    expect(shouldApplyScrollToPageRequest(101, 100, true, false, 800, 600)).toBe(
      false,
    );
    expect(shouldApplyScrollToPageRequest(101, 100, true, true, 0, 600)).toBe(
      false,
    );
    expect(shouldApplyScrollToPageRequest(101, 100, true, true, 800, 0)).toBe(
      false,
    );
    expect(shouldApplyScrollToPageRequest(101, 100, true, true, 800, 600)).toBe(
      true,
    );
  });

  it("builds a highlight scroll request from target dimensions including same-page linked points/notes", () => {
    const dims = [
      {
        id: "dim-1",
        marker: {
          drawingId: "drw-2",
          page: 2,
          x: 0.4,
          y: 0.4,
          width: 0.1,
          height: 0.05,
        },
        linkedPointIds: ["pt-1", "pt-other-page"],
        linkedNoteIds: ["note-1"],
      },
      {
        id: "pt-1",
        marker: {
          drawingId: "drw-2",
          page: 2,
          x: 0.3,
          y: 0.3,
          width: 0,
          height: 0,
        },
      },
      {
        id: "pt-other-page",
        marker: {
          drawingId: "drw-2",
          page: 1,
          x: 0.05,
          y: 0.05,
          width: 0,
          height: 0,
        },
      },
      {
        id: "note-1",
        marker: {
          drawingId: "drw-2",
          page: 2,
          x: 0.55,
          y: 0.5,
          width: 0.05,
          height: 0.05,
        },
      },
      {
        id: "dim-no-marker",
        marker: null,
      },
    ];

    expect(buildDimensionHighlightScrollRequest(dims, "missing", undefined, 42)).toBeNull();
    expect(buildDimensionHighlightScrollRequest(dims, "dim-no-marker", undefined, 42)).toBeNull();

    const req = buildDimensionHighlightScrollRequest(dims, "dim-1", undefined, 42);
    expect(req).not.toBeNull();
    expect(req?.page).toBe(2);
    expect(req?.key).toBe(42);
    expect(req?.marker.drawingId).toBe("drw-2");
    expect(req?.marker.x).toBeCloseTo(0.285, 5);
    expect(req?.marker.y).toBeCloseTo(0.2875, 5);
    expect(req?.marker.width).toBeCloseTo(0.315, 5);
    expect(req?.marker.height).toBeCloseTo(0.2625, 5);
  });

  it("resolves sidebar Drawing Preview shortcuts (F, Q, E, R, W/A/S/D) with IME and input guards", () => {
    const base = { metaKey: false, ctrlKey: false, altKey: false };
    expect(resolvePreviewKeyAction({ key: "f", ...base })).toEqual({
      type: "focus",
    });
    expect(resolvePreviewKeyAction({ key: "F", ...base })).toEqual({
      type: "focus",
    });
    expect(resolvePreviewKeyAction({ key: "q", ...base })).toEqual({
      type: "zoom",
      direction: "out",
    });
    expect(resolvePreviewKeyAction({ key: "e", ...base })).toEqual({
      type: "zoom",
      direction: "in",
    });
    expect(resolvePreviewKeyAction({ key: "r", ...base })).toEqual({
      type: "fit",
    });
    expect(resolvePreviewKeyAction({ key: "w", ...base })).toEqual({
      type: "pan",
      key: "w",
    });
    expect(
      resolvePreviewKeyAction({ key: "f", ...base, isComposing: true }),
    ).toBeNull();
    expect(
      resolvePreviewKeyAction({ key: "f", ...base, metaKey: true }),
    ).toBeNull();
    expect(
      resolvePreviewKeyAction({ key: "f", ...base, targetTagName: "INPUT" }),
    ).toBeNull();
  });

  it("enables drawing dimension shortcuts only in annotation mode", () => {
    const base = {
      activeModule: "drawing",
      drawingSidebarView: "dimensions",
      drawingAnnotsetMode: "annotation",
      activeDrawingId: "drw-1",
      editingDimensionId: null,
    };
    expect(shouldHandleDrawingDimensionShortcut(base)).toBe(true);
    expect(
      shouldHandleDrawingDimensionShortcut({
        ...base,
        drawingAnnotsetMode: "grid",
      }),
    ).toBe(false);
    expect(
      shouldHandleDrawingDimensionShortcut({
        ...base,
        drawingAnnotsetMode: "pages",
      }),
    ).toBe(false);
    expect(
      shouldHandleDrawingDimensionShortcut({
        ...base,
        drawingAnnotsetMode: "discussion",
      }),
    ).toBe(false);
    expect(
      shouldHandleDrawingDimensionShortcut({
        ...base,
        drawingSidebarView: "drawings",
      }),
    ).toBe(false);
    expect(
      shouldHandleDrawingDimensionShortcut({
        ...base,
        editingDimensionId: "dim-1",
      }),
    ).toBe(false);
    expect(
      shouldHandleDrawingDimensionShortcut({
        ...base,
        activeDrawingId: null,
      }),
    ).toBe(false);
  });

  it("allows the Compare tool in annotation mode whenever a compare handler is provided (even on locked/read-only drawings)", () => {
    expect(
      canUseCompareTool({ annotsetMode: "annotation", hasStartCompare: true }),
    ).toBe(true);
    expect(
      canUseCompareTool({ annotsetMode: "pages", hasStartCompare: true }),
    ).toBe(false);
    expect(
      canUseCompareTool({ annotsetMode: "grid", hasStartCompare: true }),
    ).toBe(false);
    expect(
      canUseCompareTool({ annotsetMode: "discussion", hasStartCompare: true }),
    ).toBe(false);
    expect(
      canUseCompareTool({ annotsetMode: "annotation", hasStartCompare: false }),
    ).toBe(false);
  });

  it("defers detail-tile rendering while displayZoom and renderZoom diverge mid-zoom", () => {
    expect(shouldRenderDetailTile(1.5, 1.5)).toBe(true);
    expect(shouldRenderDetailTile(1.5005, 1.5)).toBe(true);
    expect(shouldRenderDetailTile(1.8, 1.5)).toBe(false);
    expect(shouldRenderDetailTile(0, 1.5)).toBe(false);
    expect(shouldRenderDetailTile(1.5, 0)).toBe(false);
    expect(shouldRenderDetailTile(Number.NaN, 1.5)).toBe(false);
  });

  it("maps visible page crop from displayZoom pageRect space into renderZoom space and clamps bounds", () => {
    // Identity when pageRect matches base * renderZoom
    expect(
      scaleCropToRenderZoom(
        { x: 100, y: 200, width: 400, height: 300 },
        1000,
        800,
        500,
        400,
        2,
      ),
    ).toEqual({ x: 100, y: 200, width: 400, height: 300 });

    // Scales down when pageRect was rendered at 2x displayZoom but renderZoom is 1x
    expect(
      scaleCropToRenderZoom(
        { x: 200, y: 100, width: 400, height: 300 },
        1000,
        800,
        500,
        400,
        1,
      ),
    ).toEqual({ x: 100, y: 50, width: 200, height: 150 });

    // Clamps to renderZoom page bounds
    expect(
      scaleCropToRenderZoom(
        { x: 900, y: 700, width: 200, height: 200 },
        1000,
        800,
        500,
        400,
        2,
      ),
    ).toEqual({ x: 900, y: 700, width: 100, height: 100 });

    // Invalid inputs return null
    expect(
      scaleCropToRenderZoom(
        { x: 0, y: 0, width: 100, height: 100 },
        0,
        800,
        500,
        400,
        1,
      ),
    ).toBeNull();
    expect(
      scaleCropToRenderZoom(
        { x: 0, y: 0, width: 0, height: 100 },
        1000,
        800,
        500,
        400,
        1,
      ),
    ).toBeNull();
  });

  it("computes buffered viewport norm and applies hysteresis before updating cull window", () => {
    const pageRect = { left: -200, top: -100, width: 1000, height: 1000 };
    const containerRect = { left: 0, top: 0, width: 400, height: 400 };
    // Unbuffered visible norm is [0.2..0.6] x [0.1..0.5], span = 0.4, overscan = 0.45 * 0.4 = 0.18
    const buffered = computeBufferedViewportNorm(pageRect, containerRect, 0.45);
    expect(buffered).not.toBeNull();
    expect(buffered!.minX).toBeCloseTo(0.02, 5);
    expect(buffered!.maxX).toBeCloseTo(0.78, 5);
    expect(buffered!.minY).toBeCloseTo(0, 5);
    expect(buffered!.maxY).toBeCloseTo(0.68, 5);

    // Small pan well inside buffered window does NOT trigger cull window update
    expect(
      shouldUpdateCullWindow(buffered, {
        minX: 0.24,
        minY: 0.12,
        maxX: 0.64,
        maxY: 0.52,
      }),
    ).toBe(false);

    // Panning close to right edge of buffered window DOES trigger update
    expect(
      shouldUpdateCullWindow(buffered, {
        minX: 0.35,
        minY: 0.12,
        maxX: 0.75,
        maxY: 0.52,
      }),
    ).toBe(true);

    // Null current window always updates when visibleNorm is non-null
    expect(
      shouldUpdateCullWindow(null, { minX: 0.2, minY: 0.1, maxX: 0.6, maxY: 0.5 }),
    ).toBe(true);
  });

  it("detects middle mouse button and prioritizes grabbing cursor during temporary pan", () => {
    expect(isMiddleMouseButton(1)).toBe(true);
    expect(isMiddleMouseButton(0)).toBe(false);
    expect(isMiddleMouseButton(2)).toBe(false);

    expect(
      resolvePdfViewportCursorClass({
        isPanning: true,
        isCrosshairMode: true,
        viewerTool: "text",
      }),
    ).toBe("cursor-grabbing select-none");

    expect(
      resolvePdfViewportCursorClass({
        isPanning: false,
        isCrosshairMode: true,
        viewerTool: "hand",
      }),
    ).toBe("cursor-crosshair select-none");

    expect(
      resolvePdfViewportCursorClass({
        isPanning: false,
        isCrosshairMode: false,
        viewerTool: "hand",
      }),
    ).toBe("cursor-grab select-none");

    expect(
      resolvePdfViewportCursorClass({
        isPanning: false,
        isCrosshairMode: false,
        viewerTool: "text",
      }),
    ).toBe("cursor-default");
  });

  it("collapses Drawing top toolbar labels deterministically when space is tight", () => {
    expect(
      resolveDrawingToolbarCompact({
        toolbarWidth: 0,
        visibleToolCount: 6,
        hasFocusPill: false,
      }),
    ).toBe(false);

    // 6 tools => 420 + 6*82 = 912
    expect(
      resolveDrawingToolbarCompact({
        toolbarWidth: 960,
        visibleToolCount: 6,
        hasFocusPill: false,
      }),
    ).toBe(false);
    expect(
      resolveDrawingToolbarCompact({
        toolbarWidth: 880,
        visibleToolCount: 6,
        hasFocusPill: false,
      }),
    ).toBe(true);

    // Focus pill adds 150px => 1062
    expect(
      resolveDrawingToolbarCompact({
        toolbarWidth: 1000,
        visibleToolCount: 6,
        hasFocusPill: true,
      }),
    ).toBe(true);

    // Fewer visible tools require less width (2 tools => 584)
    expect(
      resolveDrawingToolbarCompact({
        toolbarWidth: 620,
        visibleToolCount: 2,
        hasFocusPill: false,
      }),
    ).toBe(false);
  });
});

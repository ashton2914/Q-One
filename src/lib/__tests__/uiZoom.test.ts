import { describe, expect, it } from "vitest";
import {
  DEFAULT_UI_ZOOM,
  MAX_UI_ZOOM,
  MIN_UI_ZOOM,
  UI_ZOOM_PRESETS,
  UI_ZOOM_STEP,
  formatUiZoomPercent,
  normalizeUiZoom,
  resolveUiZoomShortcut,
  stepUiZoom,
} from "../uiZoom";

describe("uiZoom", () => {
  describe("normalizeUiZoom", () => {
    it("defaults to 1 for non-finite or non-number values", () => {
      expect(normalizeUiZoom(undefined)).toBe(DEFAULT_UI_ZOOM);
      expect(normalizeUiZoom(null)).toBe(DEFAULT_UI_ZOOM);
      expect(normalizeUiZoom("1.2")).toBe(DEFAULT_UI_ZOOM);
      expect(normalizeUiZoom(Number.NaN)).toBe(DEFAULT_UI_ZOOM);
      expect(normalizeUiZoom(Number.POSITIVE_INFINITY)).toBe(DEFAULT_UI_ZOOM);
      expect(normalizeUiZoom(Number.NEGATIVE_INFINITY)).toBe(DEFAULT_UI_ZOOM);
    });

    it("clamps values below minimum and above maximum", () => {
      expect(normalizeUiZoom(0.1)).toBe(MIN_UI_ZOOM);
      expect(normalizeUiZoom(-1)).toBe(MIN_UI_ZOOM);
      expect(normalizeUiZoom(3.5)).toBe(MAX_UI_ZOOM);
    });

    it("rounds valid values to 2 decimal places", () => {
      expect(normalizeUiZoom(1.254)).toBe(1.25);
      expect(normalizeUiZoom(1.1000000000000003)).toBe(1.1);
      expect(normalizeUiZoom(0.8)).toBe(0.8);
    });
  });

  describe("stepUiZoom", () => {
    it("steps up and down by 0.1 without floating-point drift", () => {
      expect(UI_ZOOM_STEP).toBe(0.1);
      expect(stepUiZoom(1.0, "in")).toBe(1.1);
      expect(stepUiZoom(1.1, "in")).toBe(1.2);
      expect(stepUiZoom(1.2, "in")).toBe(1.3);
      expect(stepUiZoom(1.0, "out")).toBe(0.9);
      expect(stepUiZoom(0.9, "out")).toBe(0.8);
    });

    it("clamps at MIN_UI_ZOOM and MAX_UI_ZOOM", () => {
      expect(stepUiZoom(MIN_UI_ZOOM, "out")).toBe(MIN_UI_ZOOM);
      expect(stepUiZoom(MAX_UI_ZOOM, "in")).toBe(MAX_UI_ZOOM);
    });
  });

  describe("formatUiZoomPercent", () => {
    it("formats zoom factors as integer percentages", () => {
      expect(formatUiZoomPercent(1)).toBe("100%");
      expect(formatUiZoomPercent(1.25)).toBe("125%");
      expect(formatUiZoomPercent(0.8)).toBe("80%");
      expect(formatUiZoomPercent(Number.NaN)).toBe("100%");
    });
  });

  describe("UI_ZOOM_PRESETS", () => {
    it("contains standard presets within bounds", () => {
      expect(UI_ZOOM_PRESETS).toEqual([0.8, 0.9, 1.0, 1.1, 1.25, 1.5]);
    });
  });

  describe("resolveUiZoomShortcut", () => {
    it("resolves zoom-in shortcuts with Ctrl or Meta", () => {
      expect(
        resolveUiZoomShortcut({
          key: "=",
          code: "Equal",
          ctrlKey: true,
          metaKey: false,
          altKey: false,
        }),
      ).toBe("in");
      expect(
        resolveUiZoomShortcut({
          key: "+",
          code: "Equal",
          ctrlKey: false,
          metaKey: true,
          altKey: false,
        }),
      ).toBe("in");
      expect(
        resolveUiZoomShortcut({
          key: "+",
          code: "NumpadAdd",
          ctrlKey: true,
          metaKey: false,
          altKey: false,
        }),
      ).toBe("in");
    });

    it("resolves zoom-out shortcuts with Ctrl or Meta", () => {
      expect(
        resolveUiZoomShortcut({
          key: "-",
          code: "Minus",
          ctrlKey: true,
          metaKey: false,
          altKey: false,
        }),
      ).toBe("out");
      expect(
        resolveUiZoomShortcut({
          key: "_",
          code: "Minus",
          ctrlKey: false,
          metaKey: true,
          altKey: false,
        }),
      ).toBe("out");
      expect(
        resolveUiZoomShortcut({
          key: "-",
          code: "NumpadSubtract",
          ctrlKey: true,
          metaKey: false,
          altKey: false,
        }),
      ).toBe("out");
    });

    it("resolves zoom-reset shortcuts with Ctrl or Meta", () => {
      expect(
        resolveUiZoomShortcut({
          key: "0",
          code: "Digit0",
          ctrlKey: true,
          metaKey: false,
          altKey: false,
        }),
      ).toBe("reset");
      expect(
        resolveUiZoomShortcut({
          key: "0",
          code: "Numpad0",
          ctrlKey: false,
          metaKey: true,
          altKey: false,
        }),
      ).toBe("reset");
    });

    it("ignores events without Ctrl/Meta, with Alt, or during IME composition", () => {
      expect(
        resolveUiZoomShortcut({
          key: "=",
          code: "Equal",
          ctrlKey: false,
          metaKey: false,
          altKey: false,
        }),
      ).toBeNull();
      expect(
        resolveUiZoomShortcut({
          key: "-",
          code: "Minus",
          ctrlKey: true,
          metaKey: false,
          altKey: true,
        }),
      ).toBeNull();
      expect(
        resolveUiZoomShortcut({
          key: "0",
          code: "Digit0",
          ctrlKey: false,
          metaKey: true,
          altKey: false,
          isComposing: true,
        }),
      ).toBeNull();
    });
  });
});

import { describe, expect, it } from "vitest";
import {
  DRAWING_LEFT_SIDEBAR_CONFIG,
  MEASUREMENT_LEFT_SIDEBAR_CONFIG,
  METROLOGY_LEFT_SIDEBAR_CONFIG,
  clampSidebarWidth,
  computeResizedSidebarWidth,
  loadSidebarWidth,
  parseStoredSidebarWidth,
  resolveKeyboardResizeWidth,
  saveSidebarWidth,
  type SidebarWidthConfig,
} from "../sidebarWidth";

function createMemoryStorage(initial: Record<string, string> = {}): Storage {
  const map = new Map<string, string>(Object.entries(initial));
  return {
    get length() {
      return map.size;
    },
    clear() {
      map.clear();
    },
    getItem(key: string) {
      return map.get(key) ?? null;
    },
    key(index: number) {
      return Array.from(map.keys())[index] ?? null;
    },
    removeItem(key: string) {
      map.delete(key);
    },
    setItem(key: string, value: string) {
      map.set(key, value);
    },
  };
}

describe("sidebarWidth", () => {
  it("clamps width to [minWidth, maxWidth] and rounds fractional pixels", () => {
    expect(clampSidebarWidth(100, 260, 640)).toBe(260);
    expect(clampSidebarWidth(900, 260, 640)).toBe(640);
    expect(clampSidebarWidth(355.6, 260, 640)).toBe(356);
    expect(clampSidebarWidth(355.4, 260, 640)).toBe(355);
  });

  it("computes resized width for right and left edges within bounds", () => {
    // Right edge: dragging right (+deltaX) widens, dragging left (-deltaX) narrows
    expect(computeResizedSidebarWidth(356, 44, "right", 260, 640)).toBe(400);
    expect(computeResizedSidebarWidth(356, -150, "right", 260, 640)).toBe(260);
    expect(computeResizedSidebarWidth(356, 500, "right", 260, 640)).toBe(640);

    // Left edge: dragging left (-deltaX) widens, dragging right (+deltaX) narrows
    expect(computeResizedSidebarWidth(380, -40, "left", 300, 560)).toBe(420);
    expect(computeResizedSidebarWidth(380, 120, "left", 300, 560)).toBe(300);
    expect(computeResizedSidebarWidth(380, -300, "left", 300, 560)).toBe(560);
  });

  it("parses stored width safely and falls back to defaultWidth when invalid", () => {
    const config: SidebarWidthConfig = {
      storageKey: "test.sidebar",
      defaultWidth: 340,
      minWidth: 260,
      maxWidth: 640,
    };
    expect(parseStoredSidebarWidth(null, config)).toBe(340);
    expect(parseStoredSidebarWidth("", config)).toBe(340);
    expect(parseStoredSidebarWidth("   ", config)).toBe(340);
    expect(parseStoredSidebarWidth("abc", config)).toBe(340);
    expect(parseStoredSidebarWidth("NaN", config)).toBe(340);
    expect(parseStoredSidebarWidth("Infinity", config)).toBe(340);
    expect(parseStoredSidebarWidth("412.4", config)).toBe(412);
    expect(parseStoredSidebarWidth("120", config)).toBe(260);
    expect(parseStoredSidebarWidth("999", config)).toBe(640);
  });

  it("loads and saves sidebar width via storage and swallows storage errors", () => {
    const config: SidebarWidthConfig = {
      storageKey: "test.sidebar",
      defaultWidth: 280,
      minWidth: 220,
      maxWidth: 520,
    };
    const storage = createMemoryStorage({ "test.sidebar": "365" });
    expect(loadSidebarWidth(config, storage)).toBe(365);

    saveSidebarWidth(config, 410.7, storage);
    expect(storage.getItem("test.sidebar")).toBe("411");
    expect(loadSidebarWidth(config, storage)).toBe(411);

    const brokenStorage: Storage = {
      get length() {
        return 0;
      },
      clear() {},
      getItem() {
        throw new Error("denied");
      },
      key() {
        return null;
      },
      removeItem() {},
      setItem() {
        throw new Error("quota");
      },
    };
    expect(loadSidebarWidth(config, brokenStorage)).toBe(280);
    expect(() => saveSidebarWidth(config, 300, brokenStorage)).not.toThrow();
  });

  it("resolves keyboard resize arrows for both edges and ignores unrelated keys", () => {
    expect(
      resolveKeyboardResizeWidth("ArrowRight", 356, "right", 260, 640, 16),
    ).toBe(372);
    expect(
      resolveKeyboardResizeWidth("ArrowLeft", 356, "right", 260, 640, 16),
    ).toBe(340);
    expect(
      resolveKeyboardResizeWidth("ArrowLeft", 265, "right", 260, 640, 16),
    ).toBe(260);

    expect(
      resolveKeyboardResizeWidth("ArrowLeft", 380, "left", 300, 560, 40),
    ).toBe(420);
    expect(
      resolveKeyboardResizeWidth("ArrowRight", 380, "left", 300, 560, 40),
    ).toBe(340);

    expect(
      resolveKeyboardResizeWidth("Enter", 356, "right", 260, 640, 16),
    ).toBeNull();
  });

  it("defines distinct storage keys and valid bounds for all 3 left sidebars", () => {
    const configs = [
      DRAWING_LEFT_SIDEBAR_CONFIG,
      METROLOGY_LEFT_SIDEBAR_CONFIG,
      MEASUREMENT_LEFT_SIDEBAR_CONFIG,
    ];
    const keys = new Set(configs.map((c) => c.storageKey));
    expect(keys.size).toBe(3);

    for (const cfg of configs) {
      expect(cfg.minWidth).toBeLessThanOrEqual(cfg.defaultWidth);
      expect(cfg.defaultWidth).toBeLessThanOrEqual(cfg.maxWidth);
    }
  });
});

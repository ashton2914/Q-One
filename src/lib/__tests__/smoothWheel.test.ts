import { describe, expect, it } from "vitest";
import {
  isWindowsPlatform,
  normalizeWheelScrollDelta,
  shouldSmoothWindowsWheel,
  stepSmoothScroll,
} from "../smoothWheel";

describe("isWindowsPlatform", () => {
  it("returns true for Windows platform and userAgent strings", () => {
    expect(isWindowsPlatform("Win32", "")).toBe(true);
    expect(isWindowsPlatform("Win64", "")).toBe(true);
    expect(isWindowsPlatform("Windows", "")).toBe(true);
    expect(
      isWindowsPlatform(
        "",
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36",
      ),
    ).toBe(true);
  });

  it("returns false for macOS and Linux platforms", () => {
    expect(
      isWindowsPlatform(
        "MacIntel",
        "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)",
      ),
    ).toBe(false);
    expect(
      isWindowsPlatform("Linux x86_64", "Mozilla/5.0 (X11; Linux x86_64)"),
    ).toBe(false);
    expect(isWindowsPlatform("Darwin", "")).toBe(false);
  });
});

describe("shouldSmoothWindowsWheel", () => {
  it("returns false when not on Windows", () => {
    expect(
      shouldSmoothWindowsWheel(
        { ctrlKey: false, metaKey: false, deltaMode: 0, deltaX: 0, deltaY: 120 },
        false,
      ),
    ).toBe(false);
  });

  it("returns false when ctrlKey or metaKey is pressed (zoom gesture)", () => {
    expect(
      shouldSmoothWindowsWheel(
        { ctrlKey: true, metaKey: false, deltaMode: 0, deltaX: 0, deltaY: 120 },
        true,
      ),
    ).toBe(false);
    expect(
      shouldSmoothWindowsWheel(
        { ctrlKey: false, metaKey: true, deltaMode: 0, deltaX: 0, deltaY: 120 },
        true,
      ),
    ).toBe(false);
  });

  it("returns true for discrete mouse-wheel notches (line/page mode or coarse integer px)", () => {
    expect(
      shouldSmoothWindowsWheel(
        { ctrlKey: false, metaKey: false, deltaMode: 1, deltaX: 0, deltaY: 3 },
        true,
      ),
    ).toBe(true);
    expect(
      shouldSmoothWindowsWheel(
        { ctrlKey: false, metaKey: false, deltaMode: 2, deltaX: 0, deltaY: 1 },
        true,
      ),
    ).toBe(true);
    expect(
      shouldSmoothWindowsWheel(
        { ctrlKey: false, metaKey: false, deltaMode: 0, deltaX: 0, deltaY: 100 },
        true,
      ),
    ).toBe(true);
    expect(
      shouldSmoothWindowsWheel(
        { ctrlKey: false, metaKey: false, deltaMode: 0, deltaX: -120, deltaY: 0 },
        true,
      ),
    ).toBe(true);
  });

  it("returns false for fine/fractional Windows precision touchpad events", () => {
    expect(
      shouldSmoothWindowsWheel(
        { ctrlKey: false, metaKey: false, deltaMode: 0, deltaX: 0, deltaY: 12 },
        true,
      ),
    ).toBe(false);
    expect(
      shouldSmoothWindowsWheel(
        { ctrlKey: false, metaKey: false, deltaMode: 0, deltaX: 4.5, deltaY: 42.5 },
        true,
      ),
    ).toBe(false);
    expect(
      shouldSmoothWindowsWheel(
        { ctrlKey: false, metaKey: false, deltaMode: 0, deltaX: 0, deltaY: 0 },
        true,
      ),
    ).toBe(false);
  });
});

describe("normalizeWheelScrollDelta", () => {
  it("normalizes pixel, line, and page deltaModes", () => {
    expect(
      normalizeWheelScrollDelta(
        { deltaX: 20, deltaY: -100, deltaMode: 0, shiftKey: false },
        1000,
        800,
      ),
    ).toEqual({ dx: 20, dy: -100 });

    expect(
      normalizeWheelScrollDelta(
        { deltaX: 1, deltaY: 3, deltaMode: 1, shiftKey: false },
        1000,
        800,
      ),
    ).toEqual({ dx: 32, dy: 96 });

    expect(
      normalizeWheelScrollDelta(
        { deltaX: 0, deltaY: 1, deltaMode: 2, shiftKey: false },
        1000,
        800,
      ),
    ).toEqual({ dx: 0, dy: 680 });
  });

  it("maps Shift + vertical wheel to horizontal delta", () => {
    expect(
      normalizeWheelScrollDelta(
        { deltaX: 0, deltaY: 120, deltaMode: 0, shiftKey: true },
        1000,
        800,
      ),
    ).toEqual({ dx: 120, dy: 0 });
  });
});

describe("stepSmoothScroll", () => {
  it("moves halfway to target after one half-life", () => {
    const next = stepSmoothScroll(0, 100, 55, 55);
    expect(next).toBeCloseTo(50, 5);
  });

  it("snaps to target when remaining distance is < 0.5px", () => {
    expect(stepSmoothScroll(99.6, 100, 16, 55)).toBe(100);
    expect(stepSmoothScroll(100.4, 100, 16, 55)).toBe(100);
  });

  it("is frame-rate independent across 1x16ms vs 2x8ms steps", () => {
    const oneStep = stepSmoothScroll(0, 200, 16, 55);
    const halfStep = stepSmoothScroll(0, 200, 8, 55);
    const twoSteps = stepSmoothScroll(halfStep, 200, 8, 55);
    expect(twoSteps).toBeCloseTo(oneStep, 5);
  });
});

import { describe, expect, it } from "vitest";
import {
  clamp01,
  computeActiveBeatIndex,
  computeSectionProgress,
  computeStickyBeatScrollTarget,
  computeStickyTrackState,
  computeWheelChapterTransition,
  shouldAbsorbMomentumWheel,
} from "../scrollPhysics";

const ANCHORS = [0, 844, 2400, 5200, 6044]; // chapter 3 (5200..6044) is single-screen (844px)

describe("scrollPhysics", () => {
  it("clamps numbers to [0, 1]", () => {
    expect(clamp01(-0.5)).toBe(0);
    expect(clamp01(0)).toBe(0);
    expect(clamp01(0.42)).toBe(0.42);
    expect(clamp01(1.8)).toBe(1);
    expect(clamp01(Number.NaN)).toBe(0);
  });

  it("computes entry, inner, and overall section progress", () => {
    const top = 900;
    const height = 1800;
    const vh = 900;

    const before = computeSectionProgress(0, top, height, vh);
    expect(before.entryProgress).toBe(0);
    expect(before.innerProgress).toBe(0);
    expect(before.isInView).toBe(false);

    const atTop = computeSectionProgress(900, top, height, vh);
    expect(atTop.entryProgress).toBe(1);
    expect(atTop.innerProgress).toBe(0);
    expect(atTop.isInView).toBe(true);

    const mid = computeSectionProgress(1350, top, height, vh);
    expect(mid.innerProgress).toBe(0.5);
    expect(mid.isInView).toBe(true);

    const atEnd = computeSectionProgress(1800, top, height, vh);
    expect(atEnd.innerProgress).toBe(1);
  });

  it("triggers immediate transition from Hero down to Chapter 1 on wheel down", () => {
    const target = computeWheelChapterTransition({
      scrollY: 0,
      deltaY: 40,
      anchors: ANCHORS,
      viewportHeight: 900,
      navHeight: 56,
    });
    expect(target).toBe(844);
  });

  it("returns to Hero when scrolling up at Chapter 1 top", () => {
    const target = computeWheelChapterTransition({
      scrollY: 844,
      deltaY: -40,
      anchors: ANCHORS,
      viewportHeight: 900,
      navHeight: 56,
    });
    expect(target).toBe(0);
  });

  it("keeps scrolling stepless everywhere below Chapter 1", () => {
    expect(
      computeWheelChapterTransition({
        scrollY: 844,
        deltaY: 45,
        anchors: ANCHORS,
        viewportHeight: 900,
        navHeight: 56,
      }),
    ).toBeNull();

    expect(
      computeWheelChapterTransition({
        scrollY: 2260,
        deltaY: 40,
        anchors: ANCHORS,
        viewportHeight: 900,
        navHeight: 56,
      }),
    ).toBeNull();

    expect(
      computeWheelChapterTransition({
        scrollY: 5200,
        deltaY: 40,
        anchors: ANCHORS,
        viewportHeight: 900,
        navHeight: 56,
      }),
    ).toBeNull();
  });

  it("ignores tiny wheel jitter and residual trackpad drift (< 12)", () => {
    const target = computeWheelChapterTransition({
      scrollY: 0,
      deltaY: 9,
      anchors: ANCHORS,
      viewportHeight: 900,
      navHeight: 56,
    });
    expect(target).toBeNull();
  });

  it("absorbs decaying trackpad momentum tail but releases on pause, reverse, or sharp flick", () => {
    // Still animating
    expect(
      shouldAbsorbMomentumWheel({
        now: 1200,
        animationEndAt: 1560,
        lastWheelAt: 1180,
        lastAbsDelta: 30,
        currentAbsDelta: 24,
        isOppositeDirection: false,
      }),
    ).toBe(true);

    // Decaying momentum tail (< 140ms gap) after animation finishes
    expect(
      shouldAbsorbMomentumWheel({
        now: 1620,
        animationEndAt: 1560,
        lastWheelAt: 1590,
        lastAbsDelta: 18,
        currentAbsDelta: 12,
        isOppositeDirection: false,
      }),
    ).toBe(true);

    // Opposite direction immediately releases
    expect(
      shouldAbsorbMomentumWheel({
        now: 1300,
        animationEndAt: 1560,
        lastWheelAt: 1280,
        lastAbsDelta: 25,
        currentAbsDelta: 20,
        isOppositeDirection: true,
      }),
    ).toBe(false);

    // Pause >= 140ms ends cooldown
    expect(
      shouldAbsorbMomentumWheel({
        now: 1750,
        animationEndAt: 1560,
        lastWheelAt: 1580,
        lastAbsDelta: 15,
        currentAbsDelta: 20,
        isOppositeDirection: false,
      }),
    ).toBe(false);

    // Sharp new intentional flick breaks cooldown
    expect(
      shouldAbsorbMomentumWheel({
        now: 1620,
        animationEndAt: 1560,
        lastWheelAt: 1590,
        lastAbsDelta: 10,
        currentAbsDelta: 45,
        isOppositeDirection: false,
      }),
    ).toBe(false);
  });

  it("progresses evenly through a 3-beat walkthrough at the bottom of the page without skipping index 1", () => {
    const base = {
      containerTop: 3200,
      containerHeight: 460,
      viewportHeight: 900,
      maxScroll: 3100,
      beatCount: 3,
    };

    expect(computeActiveBeatIndex({ ...base, scrollY: 2800 })).toBe(0);
    expect(computeActiveBeatIndex({ ...base, scrollY: 2960 })).toBe(1);
    expect(computeActiveBeatIndex({ ...base, scrollY: 3100 })).toBe(2);
  });

  it("computes Apple-style sticky track progress and beat targets cleanly", () => {
    const track = {
      trackTop: 1056,
      trackHeight: 1980, // e.g. 220vh at 900px vh
      viewportHeight: 900,
      navHeight: 56,
      beatCount: 3,
    };

    // Start of pin (pinStart = 1000, pinSpan = 1080 -> 360px per beat)
    const s0 = computeStickyTrackState({ ...track, scrollY: 1000 });
    expect(s0.activeIndex).toBe(0);
    expect(s0.beatProgress).toBe(0);

    // Clicking beat 1 -> lands inside beat 1
    const target1 = computeStickyBeatScrollTarget({ ...track, index: 1 });
    const s1 = computeStickyTrackState({ ...track, scrollY: target1 });
    expect(s1.activeIndex).toBe(1);
    expect(s1.beatProgress).toBeCloseTo(0.25, 1);

    // Clicking beat 2 -> lands inside beat 2
    const target2 = computeStickyBeatScrollTarget({ ...track, index: 2 });
    const s2 = computeStickyTrackState({ ...track, scrollY: target2 });
    expect(s2.activeIndex).toBe(2);
    expect(s2.beatProgress).toBeCloseTo(0.25, 1);
  });
});

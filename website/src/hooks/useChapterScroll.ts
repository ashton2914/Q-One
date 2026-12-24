import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  clamp01,
  computeSectionProgress,
  computeStickyBeatScrollTarget,
  computeStickyTrackState,
  computeWheelChapterTransition,
  shouldAbsorbMomentumWheel,
  type SectionProgress,
} from "../lib/scrollPhysics";

export type SectionKey = string;

const NAV_HEIGHT = 56;
const TRANSITION_DURATION_MS = 500;
const SCROLL_IDLE_HIDE_MS = 1400;

export const DEFAULT_SECTION_PROGRESS: SectionProgress = {
  entryProgress: 0,
  innerProgress: 0,
  overallProgress: 0,
  isInView: false,
};

export interface ChapterScrollState {
  scrollY: number;
  globalProgress: number;
  activeSection: SectionKey;
  isScrolling: boolean;
  reducedMotion: boolean;
  progressByChapter: Record<string, SectionProgress>;
  activeBeatByChapter: Record<string, number>;
  beatProgressByChapter: Record<string, number>;
}

interface ManualBeatOverride {
  chapterId: string;
  index: number;
  anchorScrollY: number;
}

export function useChapterScroll(
  enabled: boolean,
  chapterIds: string[],
) {
  const chapterIdsRef = useRef<string[]>(chapterIds);
  chapterIdsRef.current = chapterIds;

  const sectionRefs = useRef<Record<string, HTMLElement | null>>({});
  const walkthroughRefs = useRef<Record<string, HTMLElement | null>>({});
  const beatRefs = useRef<Record<string, Array<HTMLElement | null>>>({});

  const inCooldownRef = useRef(false);
  const animationEndAtRef = useRef(0);
  const lastWheelAtRef = useRef(0);
  const lastWheelAbsDeltaRef = useRef(0);
  const transitionDirRef = useRef<1 | -1 | 0>(0);
  const animRafRef = useRef<number | null>(null);
  const measureRafRef = useRef<number | null>(null);
  const idleTimerRef = useRef<number | null>(null);
  const manualBeatOverrideRef = useRef<ManualBeatOverride | null>(null);

  const chapterKey = useMemo(() => chapterIds.join("|"), [chapterIds]);

  const [state, setState] = useState<ChapterScrollState>(() => ({
    scrollY: 0,
    globalProgress: 0,
    activeSection: "hero",
    isScrolling: false,
    reducedMotion:
      typeof window !== "undefined" &&
      window.matchMedia?.("(prefers-reduced-motion: reduce)").matches,
    progressByChapter: {},
    activeBeatByChapter: {},
    beatProgressByChapter: {},
  }));

  const registerSection = useCallback(
    (key: SectionKey) => (el: HTMLElement | null) => {
      sectionRefs.current[key] = el;
    },
    [],
  );

  const registerWalkthrough = useCallback(
    (chapterId: string) => (el: HTMLElement | null) => {
      walkthroughRefs.current[chapterId] = el;
    },
    [],
  );

  const registerBeat = useCallback(
    (chapterId: string, index: number) => (el: HTMLElement | null) => {
      if (!beatRefs.current[chapterId]) {
        beatRefs.current[chapterId] = [];
      }
      beatRefs.current[chapterId][index] = el;
    },
    [],
  );

  const getAnchors = useCallback((): number[] => {
    const scrollY = window.scrollY;
    const keys = ["hero", ...chapterIdsRef.current];
    return keys.map((key) => {
      if (key === "hero") return 0;
      const el = sectionRefs.current[key];
      if (!el) return 0;
      const rect = el.getBoundingClientRect();
      return Math.max(0, Math.round(rect.top + scrollY - NAV_HEIGHT));
    });
  }, []);

  const stopAnimation = useCallback(() => {
    if (animRafRef.current !== null) {
      window.cancelAnimationFrame(animRafRef.current);
      animRafRef.current = null;
    }
    transitionDirRef.current = 0;
  }, []);

  const animateScrollTo = useCallback(
    (targetY: number, durationMs = TRANSITION_DURATION_MS) => {
      stopAnimation();
      const reduced =
        window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;
      if (reduced) {
        window.scrollTo(0, targetY);
        return;
      }

      const startY = window.scrollY;
      const delta = targetY - startY;
      if (Math.abs(delta) <= 1) {
        window.scrollTo(0, targetY);
        return;
      }

      transitionDirRef.current = delta > 0 ? 1 : -1;
      const startTime = performance.now();
      const step = (now: number) => {
        const elapsed = now - startTime;
        const t = Math.min(1, elapsed / durationMs);
        const eased = 1 - Math.pow(1 - t, 3);
        window.scrollTo(0, Math.round(startY + delta * eased));
        if (t < 1) {
          animRafRef.current = window.requestAnimationFrame(step);
        } else {
          animRafRef.current = null;
          transitionDirRef.current = 0;
        }
      };

      animRafRef.current = window.requestAnimationFrame(step);
    },
    [stopAnimation],
  );

  const measure = useCallback(() => {
    if (!enabled) return;

    const ids = chapterIdsRef.current;
    const scrollY = window.scrollY;
    const viewportHeight = window.innerHeight || 900;
    const docHeight = document.documentElement.scrollHeight;
    const maxScroll = Math.max(1, docHeight - viewportHeight);
    const globalProgress = clamp01(scrollY / maxScroll);

    if (
      manualBeatOverrideRef.current &&
      Math.abs(scrollY - manualBeatOverrideRef.current.anchorScrollY) > 60
    ) {
      manualBeatOverrideRef.current = null;
    }

    const progressByChapter: Record<string, SectionProgress> = {};
    const activeBeatByChapter: Record<string, number> = {};
    const beatProgressByChapter: Record<string, number> = {};

    let activeSection: SectionKey = "hero";
    const activationLine = scrollY + NAV_HEIGHT + viewportHeight * 0.28;
    const isDesktop =
      typeof window !== "undefined" && window.innerWidth >= 1024;

    for (const id of ids) {
      progressByChapter[id] = DEFAULT_SECTION_PROGRESS;
      activeBeatByChapter[id] = 0;
      beatProgressByChapter[id] = 0;

      const el = sectionRefs.current[id];
      if (!el) continue;

      const rect = el.getBoundingClientRect();
      const top = rect.top + scrollY - NAV_HEIGHT;
      const height = rect.height;

      progressByChapter[id] = computeSectionProgress(
        scrollY,
        top,
        height,
        viewportHeight,
      );

      if (activationLine >= top + NAV_HEIGHT) {
        activeSection = id;
      }

      const beats = beatRefs.current[id] ?? [];
      if (beats.length > 0) {
        if (
          manualBeatOverrideRef.current &&
          manualBeatOverrideRef.current.chapterId === id
        ) {
          activeBeatByChapter[id] = manualBeatOverrideRef.current.index;
          beatProgressByChapter[id] = 1;
        } else if (isDesktop && beats.length >= 2) {
          const wtEl = walkthroughRefs.current[id];
          if (wtEl) {
            const wtRect = wtEl.getBoundingClientRect();
            const trackState = computeStickyTrackState({
              scrollY,
              trackTop: wtRect.top + scrollY,
              trackHeight: wtRect.height,
              viewportHeight,
              navHeight: NAV_HEIGHT,
              beatCount: beats.length,
            });
            activeBeatByChapter[id] = trackState.activeIndex;
            beatProgressByChapter[id] = trackState.beatProgress;
          }
        } else {
          activeBeatByChapter[id] = 0;
          beatProgressByChapter[id] = 1;
        }
      }
    }

    setState((prev) => ({
      ...prev,
      scrollY,
      globalProgress,
      activeSection,
      progressByChapter,
      activeBeatByChapter,
      beatProgressByChapter,
    }));
  }, [enabled]);

  const bumpScrollingActivity = useCallback(() => {
    setState((prev) => (prev.isScrolling ? prev : { ...prev, isScrolling: true }));
    if (idleTimerRef.current !== null) {
      window.clearTimeout(idleTimerRef.current);
    }
    idleTimerRef.current = window.setTimeout(() => {
      idleTimerRef.current = null;
      setState((prev) =>
        prev.isScrolling ? { ...prev, isScrolling: false } : prev,
      );
    }, SCROLL_IDLE_HIDE_MS);
  }, []);

  useEffect(() => {
    manualBeatOverrideRef.current = null;
    inCooldownRef.current = false;
    animationEndAtRef.current = 0;
    if (!enabled) return;

    const mediaQuery = window.matchMedia?.("(prefers-reduced-motion: reduce)");
    const handleMotionChange = () => {
      setState((prev) => ({
        ...prev,
        reducedMotion: Boolean(mediaQuery?.matches),
      }));
    };
    mediaQuery?.addEventListener?.("change", handleMotionChange);

    const onScroll = () => {
      bumpScrollingActivity();
      if (measureRafRef.current === null) {
        measureRafRef.current = window.requestAnimationFrame(() => {
          measureRafRef.current = null;
          measure();
        });
      }
    };

    const onWheel = (event: WheelEvent) => {
      if (mediaQuery?.matches) return;

      const now = Date.now();
      const absDelta = Math.abs(event.deltaY);
      const wheelDir: 1 | -1 | 0 =
        event.deltaY > 4 ? 1 : event.deltaY < -4 ? -1 : 0;

      if (inCooldownRef.current) {
        const isOpposite =
          wheelDir !== 0 &&
          transitionDirRef.current !== 0 &&
          wheelDir !== transitionDirRef.current;

        if (
          shouldAbsorbMomentumWheel({
            now,
            animationEndAt: animationEndAtRef.current,
            lastWheelAt: lastWheelAtRef.current,
            lastAbsDelta: lastWheelAbsDeltaRef.current,
            currentAbsDelta: absDelta,
            isOppositeDirection: isOpposite,
          })
        ) {
          event.preventDefault();
          lastWheelAtRef.current = now;
          lastWheelAbsDeltaRef.current = absDelta;
          return;
        }

        inCooldownRef.current = false;
        if (isOpposite && animRafRef.current !== null) {
          stopAnimation();
        }
      }

      const anchors = getAnchors();
      const target = computeWheelChapterTransition({
        scrollY: window.scrollY,
        deltaY: event.deltaY,
        anchors,
        viewportHeight: window.innerHeight || 900,
        navHeight: NAV_HEIGHT,
      });

      if (target !== null) {
        event.preventDefault();
        inCooldownRef.current = true;
        animationEndAtRef.current = now + TRANSITION_DURATION_MS + 60;
        lastWheelAtRef.current = now;
        lastWheelAbsDeltaRef.current = absDelta;
        bumpScrollingActivity();
        animateScrollTo(target, TRANSITION_DURATION_MS);
      }
    };

    const onResize = () => measure();

    const initRaf = window.requestAnimationFrame(() => measure());
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("wheel", onWheel, { passive: false });
    window.addEventListener("resize", onResize, { passive: true });

    return () => {
      window.cancelAnimationFrame(initRaf);
      stopAnimation();
      if (measureRafRef.current !== null) {
        window.cancelAnimationFrame(measureRafRef.current);
      }
      if (idleTimerRef.current !== null) {
        window.clearTimeout(idleTimerRef.current);
      }
      mediaQuery?.removeEventListener?.("change", handleMotionChange);
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("wheel", onWheel);
      window.removeEventListener("resize", onResize);
    };
  }, [
    animateScrollTo,
    bumpScrollingActivity,
    chapterKey,
    enabled,
    getAnchors,
    measure,
    stopAnimation,
  ]);

  const jumpToSection = useCallback(
    (key: SectionKey) => {
      const now = Date.now();
      inCooldownRef.current = true;
      animationEndAtRef.current = now + TRANSITION_DURATION_MS + 60;
      lastWheelAtRef.current = now;
      lastWheelAbsDeltaRef.current = 0;
      bumpScrollingActivity();

      if (key === "hero") {
        animateScrollTo(0, TRANSITION_DURATION_MS);
        return;
      }

      const el = sectionRefs.current[key];
      if (!el) return;
      const top = Math.max(
        0,
        Math.round(el.getBoundingClientRect().top + window.scrollY - NAV_HEIGHT),
      );
      animateScrollTo(top, TRANSITION_DURATION_MS);
    },
    [animateScrollTo, bumpScrollingActivity],
  );

  const selectBeat = useCallback(
    (chapterId: string, index: number) => {
      const beats = beatRefs.current[chapterId] ?? [];
      const wtEl = walkthroughRefs.current[chapterId];
      const isDesktop =
        typeof window !== "undefined" && window.innerWidth >= 1024;

      if (isDesktop && wtEl && beats.length >= 2) {
        manualBeatOverrideRef.current = null;
        const wtRect = wtEl.getBoundingClientRect();
        const targetY = computeStickyBeatScrollTarget({
          trackTop: wtRect.top + window.scrollY,
          trackHeight: wtRect.height,
          viewportHeight: window.innerHeight || 900,
          navHeight: NAV_HEIGHT,
          beatCount: beats.length,
          index,
        });
        setState((prev) => ({
          ...prev,
          activeBeatByChapter: {
            ...prev.activeBeatByChapter,
            [chapterId]: index,
          },
        }));
        animateScrollTo(targetY, 420);
        return;
      }

      manualBeatOverrideRef.current = {
        chapterId,
        index,
        anchorScrollY: window.scrollY,
      };
      setState((prev) => ({
        ...prev,
        activeBeatByChapter: {
          ...prev.activeBeatByChapter,
          [chapterId]: index,
        },
      }));
    },
    [animateScrollTo],
  );

  return {
    state,
    registerSection,
    registerWalkthrough,
    registerBeat,
    jumpToSection,
    selectBeat,
  };
}

export interface SectionProgress {
  /** 0 before section top enters viewport bottom, 1 once section top reaches nav line */
  entryProgress: number;
  /** 0 at section top, 1 at section bottom-minus-viewport (stepless inner progress) */
  innerProgress: number;
  /** 0 when entering viewport, 1 when leaving viewport */
  overallProgress: number;
  /** Whether the section overlaps the visible viewport */
  isInView: boolean;
}

export interface WheelChapterTransitionParams {
  scrollY: number;
  deltaY: number;
  /** Ordered scrollY anchors: [0 (hero), chapter1Top, chapter2Top, ...] */
  anchors: number[];
  viewportHeight: number;
  navHeight: number;
}

export function clamp01(value: number): number {
  if (!Number.isFinite(value)) return 0;
  if (value <= 0) return 0;
  if (value >= 1) return 1;
  return value;
}

export function computeSectionProgress(
  scrollY: number,
  sectionTop: number,
  sectionHeight: number,
  viewportHeight: number,
): SectionProgress {
  const safeViewport = Math.max(1, viewportHeight);
  const safeHeight = Math.max(1, sectionHeight);

  const sectionBottom = sectionTop + safeHeight;
  const viewportBottom = scrollY + safeViewport;
  const isInView = sectionBottom > scrollY && sectionTop < viewportBottom;

  const entryProgress = clamp01(
    (scrollY + safeViewport - sectionTop) / safeViewport,
  );

  const scrollableSpan = Math.max(1, safeHeight - safeViewport);
  const innerProgress = clamp01((scrollY - sectionTop) / scrollableSpan);

  const overallProgress = clamp01(
    (scrollY + safeViewport - sectionTop) / (safeHeight + safeViewport),
  );

  return {
    entryProgress,
    innerProgress,
    overallProgress,
    isInView,
  };
}

export interface MomentumWheelParams {
  now: number;
  animationEndAt: number;
  lastWheelAt: number;
  lastAbsDelta: number;
  currentAbsDelta: number;
  isOppositeDirection: boolean;
}

/**
 * Absorbs trailing macOS trackpad momentum events from the same flick so a
 * single swipe never double-jumps across two chapters, while immediately
 * releasing on opposite-direction input, a brief pause, or a sharp new flick.
 */
export function shouldAbsorbMomentumWheel(
  params: MomentumWheelParams,
): boolean {
  const {
    now,
    animationEndAt,
    lastWheelAt,
    lastAbsDelta,
    currentAbsDelta,
    isOppositeDirection,
  } = params;

  if (isOppositeDirection) return false;
  if (now < animationEndAt) return true;

  const isContinuousStream = now - lastWheelAt < 140;
  const isSharpNewImpulse =
    currentAbsDelta >= 22 && currentAbsDelta > lastAbsDelta * 1.6;

  return isContinuousStream && !isSharpNewImpulse;
}

export interface ActiveBeatParams {
  scrollY: number;
  containerTop: number;
  containerHeight: number;
  viewportHeight: number;
  maxScroll: number;
  beatCount: number;
}

/**
 * Distributes beat activation evenly across the actual reachable scroll range
 * of a walkthrough container so short or bottom-of-page chapters never skip
 * intermediate beats.
 */
export function computeActiveBeatIndex(params: ActiveBeatParams): number {
  const {
    scrollY,
    containerTop,
    containerHeight,
    viewportHeight,
    maxScroll,
    beatCount,
  } = params;

  if (beatCount <= 1) return 0;

  let startY = Math.max(0, containerTop - viewportHeight * 0.36);
  const naturalEndY = containerTop + containerHeight - viewportHeight * 0.68;
  let endY = Math.min(maxScroll, Math.max(startY + 1, naturalEndY));

  if (endY <= startY + 24) {
    endY = maxScroll;
    startY = Math.max(0, maxScroll - Math.max(180, containerHeight * 0.6));
  }

  const t = clamp01((scrollY - startY) / Math.max(1, endY - startY));
  return Math.min(beatCount - 1, Math.floor(t * beatCount));
}

export interface StickyTrackParams {
  scrollY: number;
  trackTop: number;
  trackHeight: number;
  viewportHeight: number;
  navHeight: number;
  beatCount: number;
}

export interface StickyTrackState {
  trackProgress: number;
  activeIndex: number;
  beatProgress: number;
}

/**
 * Computes continuous scroll progress across an Apple-style pinned scroll
 * track, dividing the pin span into equal slices per beat.
 */
export function computeStickyTrackState(
  params: StickyTrackParams,
): StickyTrackState {
  const {
    scrollY,
    trackTop,
    trackHeight,
    viewportHeight,
    navHeight,
    beatCount,
  } = params;

  const pinStart = Math.max(0, trackTop - navHeight);
  const pinSpan = Math.max(1, trackHeight - viewportHeight);
  const trackProgress = clamp01((scrollY - pinStart) / pinSpan);

  if (beatCount <= 1) {
    return {
      trackProgress,
      activeIndex: 0,
      beatProgress: trackProgress,
    };
  }

  const scaled = trackProgress * beatCount;
  const activeIndex = Math.min(beatCount - 1, Math.floor(scaled));
  const beatProgress =
    activeIndex === beatCount - 1 && trackProgress >= 1
      ? 1
      : clamp01(scaled - activeIndex);

  return {
    trackProgress,
    activeIndex,
    beatProgress,
  };
}

export interface StickyBeatScrollTargetParams {
  trackTop: number;
  trackHeight: number;
  viewportHeight: number;
  navHeight: number;
  beatCount: number;
  index: number;
}

/**
 * Maps clicking beat card `index` to the exact scrollY inside the sticky track
 * so click selection and scroll position stay synchronized.
 */
export function computeStickyBeatScrollTarget(
  params: StickyBeatScrollTargetParams,
): number {
  const {
    trackTop,
    trackHeight,
    viewportHeight,
    navHeight,
    beatCount,
    index,
  } = params;

  const pinStart = Math.max(0, trackTop - navHeight);
  const pinSpan = Math.max(1, trackHeight - viewportHeight);
  const safeCount = Math.max(1, beatCount);
  const clampedIndex = Math.max(0, Math.min(safeCount - 1, index));

  return Math.round(pinStart + ((clampedIndex + 0.25) / safeCount) * pinSpan);
}

/**
 * Determines whether a wheel event should immediately trigger a smooth chapter
 * transition animation, or return `null` so scrolling inside chapters stays
 * 100% stepless with zero snap-back resistance.
 */
export function computeWheelChapterTransition(
  params: WheelChapterTransitionParams,
): number | null {
  const { scrollY, deltaY, anchors } = params;
  if (Math.abs(deltaY) < 12 || anchors.length < 2) return null;

  const firstChapterTop = anchors[1];
  if (firstChapterTop <= 0) return null;

  // 1. Hero -> Chapter 1 (down)
  if (scrollY <= 24 && deltaY > 0) {
    return firstChapterTop;
  }

  // 2. Chapter 1 top -> Hero (up)
  if (scrollY > 0 && scrollY <= firstChapterTop + 16 && deltaY < 0) {
    return 0;
  }

  // 3. Everywhere below Chapter 1: 100% native stepless scrolling
  return null;
}

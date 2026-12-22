export interface SmoothWheelEventLike {
  ctrlKey?: boolean;
  metaKey?: boolean;
  deltaMode: number;
  deltaX: number;
  deltaY: number;
}

export interface WheelScrollDelta {
  dx: number;
  dy: number;
}

interface ActiveSmoothScroll {
  targetLeft: number;
  targetTop: number;
  rafId: number | null;
  lastTime: number;
}

/**
 * Returns true when running on a Windows platform, false on macOS/Linux.
 */
export function isWindowsPlatform(
  platform?: string,
  userAgent?: string,
): boolean {
  const resolvedPlatform =
    platform ?? (typeof navigator !== "undefined" ? navigator.platform ?? "" : "");
  const resolvedUserAgent =
    userAgent ??
    (typeof navigator !== "undefined" ? navigator.userAgent ?? "" : "");

  return (
    /^win/i.test(resolvedPlatform) ||
    /\b(?:windows|win64|wow64)\b/i.test(resolvedUserAgent)
  );
}

/**
 * Returns true only for discrete mouse-wheel notches on Windows so precision
 * touchpads (which emit small or fractional pixel deltas) are not double-smoothed.
 */
export function shouldSmoothWindowsWheel(
  event: SmoothWheelEventLike,
  isWindows: boolean,
): boolean {
  if (!isWindows || event.ctrlKey || event.metaKey) return false;
  if (event.deltaX === 0 && event.deltaY === 0) return false;
  if (event.deltaMode !== 0) return true;

  return (
    Number.isInteger(event.deltaX) &&
    Number.isInteger(event.deltaY) &&
    (Math.abs(event.deltaX) >= 40 || Math.abs(event.deltaY) >= 40)
  );
}

/**
 * Normalizes wheel delta across pixel/line/page deltaModes and maps
 * Shift + vertical wheel to horizontal scroll.
 */
export function normalizeWheelScrollDelta(
  event: {
    deltaX: number;
    deltaY: number;
    deltaMode: number;
    shiftKey: boolean;
  },
  viewportWidth: number,
  viewportHeight: number,
): WheelScrollDelta {
  const linePx = 32;
  const scaleX =
    event.deltaMode === 1
      ? linePx
      : event.deltaMode === 2
        ? Math.max(100, viewportWidth * 0.85)
        : 1;
  const scaleY =
    event.deltaMode === 1
      ? linePx
      : event.deltaMode === 2
        ? Math.max(100, viewportHeight * 0.85)
        : 1;

  let dx = event.deltaX * scaleX;
  let dy = event.deltaY * scaleY;

  if (event.shiftKey && dx === 0 && dy !== 0) {
    dx = dy;
    dy = 0;
  }

  return { dx, dy };
}

/**
 * Frame-rate-independent exponential smoothing step.
 * Snaps to target when remaining distance is < 0.5px.
 */
export function stepSmoothScroll(
  current: number,
  target: number,
  dtMs: number,
  halfLifeMs = 55,
): number {
  const diff = target - current;
  if (Math.abs(diff) < 0.5) return target;
  const dt = Math.max(0, dtMs);
  if (dt === 0) return current;
  const alpha = 1 - Math.pow(0.5, dt / halfLifeMs);
  const next = current + diff * alpha;
  return Math.abs(target - next) < 0.5 ? target : next;
}

const SCROLLABLE_OVERFLOW = new Set(["auto", "scroll", "overlay"]);

function isRootScrollingElement(el: HTMLElement): boolean {
  return (
    el === document.scrollingElement ||
    el === document.documentElement ||
    el === document.body
  );
}

/**
 * Installs a global bubble-phase non-passive wheel listener on `window` for
 * Windows discrete mouse wheels, smoothly animating native scrollable containers.
 */
export function installWindowsSmoothWheel(): () => void {
  if (typeof window === "undefined" || !isWindowsPlatform()) {
    return () => {};
  }

  const activeTargets = new Map<HTMLElement, ActiveSmoothScroll>();

  const cancelElement = (el: HTMLElement) => {
    const state = activeTargets.get(el);
    if (!state) return;
    if (state.rafId !== null) {
      window.cancelAnimationFrame(state.rafId);
    }
    activeTargets.delete(el);
  };

  const cancelAll = () => {
    for (const el of Array.from(activeTargets.keys())) {
      cancelElement(el);
    }
  };

  const getEffectiveScrollPos = (el: HTMLElement) => {
    const active = activeTargets.get(el);
    return {
      left: active ? active.targetLeft : el.scrollLeft,
      top: active ? active.targetTop : el.scrollTop,
    };
  };

  const canScrollAxis = (
    el: HTMLElement,
    axis: "x" | "y",
    delta: number,
    style: CSSStyleDeclaration,
  ): boolean => {
    if (delta === 0) return false;
    const isRoot = isRootScrollingElement(el);
    const overflow = axis === "x" ? style.overflowX : style.overflowY;
    if (!isRoot && !SCROLLABLE_OVERFLOW.has(overflow)) {
      return false;
    }

    const maxScroll =
      axis === "x"
        ? el.scrollWidth - el.clientWidth
        : el.scrollHeight - el.clientHeight;
    if (maxScroll <= 0.5) return false;

    const pos = getEffectiveScrollPos(el);
    const current = axis === "x" ? pos.left : pos.top;
    return delta < 0 ? current > 0.5 : current < maxScroll - 0.5;
  };

  const findScrollTarget = (
    startEl: HTMLElement | null,
    dx: number,
    dy: number,
  ): { el: HTMLElement; applyDx: number; applyDy: number } | null => {
    let cur: HTMLElement | null = startEl;
    while (cur) {
      const style = window.getComputedStyle(cur);
      const canX = canScrollAxis(cur, "x", dx, style);
      const canY = canScrollAxis(cur, "y", dy, style);
      if (canX || canY) {
        return {
          el: cur,
          applyDx: canX ? dx : 0,
          applyDy: canY ? dy : 0,
        };
      }

      // Vertical-to-horizontal fallback when a container only scrolls horizontally
      if (dx === 0 && dy !== 0) {
        const isVerticallyScrollable =
          (isRootScrollingElement(cur) ||
            SCROLLABLE_OVERFLOW.has(style.overflowY)) &&
          cur.scrollHeight - cur.clientHeight > 0.5;
        if (!isVerticallyScrollable && canScrollAxis(cur, "x", dy, style)) {
          return { el: cur, applyDx: dy, applyDy: 0 };
        }
      }

      cur = cur.parentElement;
    }
    return null;
  };

  const startLoop = (el: HTMLElement, state: ActiveSmoothScroll) => {
    if (state.rafId !== null) return;
    state.lastTime = performance.now();
    const tick = (now: number) => {
      state.rafId = null;
      if (!el.isConnected) {
        activeTargets.delete(el);
        return;
      }

      const dtMs = Math.min(64, Math.max(0, now - state.lastTime));
      state.lastTime = now;

      const nextLeft = stepSmoothScroll(el.scrollLeft, state.targetLeft, dtMs);
      const nextTop = stepSmoothScroll(el.scrollTop, state.targetTop, dtMs);

      el.scrollLeft = nextLeft;
      el.scrollTop = nextTop;

      if (nextLeft === state.targetLeft && nextTop === state.targetTop) {
        activeTargets.delete(el);
        return;
      }

      state.rafId = window.requestAnimationFrame(tick);
    };
    state.rafId = window.requestAnimationFrame(tick);
  };

  const onWheel = (e: WheelEvent) => {
    if (e.defaultPrevented) return;
    if (!shouldSmoothWindowsWheel(e, true)) return;

    const { dx, dy } = normalizeWheelScrollDelta(
      e,
      window.innerWidth,
      window.innerHeight,
    );
    if (dx === 0 && dy === 0) return;

    const startEl =
      e.target instanceof HTMLElement
        ? e.target
        : e.target instanceof Element
          ? e.target.parentElement
          : document.documentElement;

    const match = findScrollTarget(startEl, dx, dy);
    if (!match) return;

    e.preventDefault();

    const { el, applyDx, applyDy } = match;
    const maxLeft = Math.max(0, el.scrollWidth - el.clientWidth);
    const maxTop = Math.max(0, el.scrollHeight - el.clientHeight);
    const existing = activeTargets.get(el);
    const baseLeft = existing ? existing.targetLeft : el.scrollLeft;
    const baseTop = existing ? existing.targetTop : el.scrollTop;

    const targetLeft = Math.max(0, Math.min(maxLeft, baseLeft + applyDx));
    const targetTop = Math.max(0, Math.min(maxTop, baseTop + applyDy));

    if (existing) {
      existing.targetLeft = targetLeft;
      existing.targetTop = targetTop;
      startLoop(el, existing);
    } else {
      const state: ActiveSmoothScroll = {
        targetLeft,
        targetTop,
        rafId: null,
        lastTime: performance.now(),
      };
      activeTargets.set(el, state);
      startLoop(el, state);
    }
  };

  window.addEventListener("wheel", onWheel, { passive: false });
  window.addEventListener("pointerdown", cancelAll, {
    capture: true,
    passive: true,
  });
  window.addEventListener("keydown", cancelAll, {
    capture: true,
    passive: true,
  });

  return () => {
    window.removeEventListener("wheel", onWheel);
    window.removeEventListener("pointerdown", cancelAll, { capture: true });
    window.removeEventListener("keydown", cancelAll, { capture: true });
    cancelAll();
  };
}

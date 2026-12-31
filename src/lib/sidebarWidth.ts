export type SidebarResizeEdge = "left" | "right";

export interface SidebarWidthConfig {
  storageKey: string;
  defaultWidth: number;
  minWidth: number;
  maxWidth: number;
}

export const DRAWING_LEFT_SIDEBAR_CONFIG: SidebarWidthConfig = {
  storageKey: "qone.drawing.leftSidebarWidth",
  defaultWidth: 356,
  minWidth: 260,
  maxWidth: 640,
};

export const METROLOGY_LEFT_SIDEBAR_CONFIG: SidebarWidthConfig = {
  storageKey: "qone.metrology.leftSidebarWidth",
  defaultWidth: 340,
  minWidth: 260,
  maxWidth: 640,
};

export const MEASUREMENT_LEFT_SIDEBAR_CONFIG: SidebarWidthConfig = {
  storageKey: "qone.measurement.leftSidebarWidth",
  defaultWidth: 280,
  minWidth: 220,
  maxWidth: 520,
};

export const SIMULATION_LEFT_SIDEBAR_CONFIG: SidebarWidthConfig = {
  storageKey: "qone.simulation.leftSidebarWidth",
  defaultWidth: 296,
  minWidth: 230,
  maxWidth: 520,
};

/**
 * Clamp a sidebar width to `[minWidth, maxWidth]` and round to integer pixels.
 */
export function clampSidebarWidth(
  width: number,
  minWidth: number,
  maxWidth: number,
): number {
  return Math.max(minWidth, Math.min(maxWidth, Math.round(width)));
}

/**
 * Compute the next sidebar width from a pointer drag delta (`clientX - startX`).
 */
export function computeResizedSidebarWidth(
  startWidth: number,
  deltaX: number,
  edge: SidebarResizeEdge,
  minWidth: number,
  maxWidth: number,
): number {
  const signedDelta = edge === "right" ? deltaX : -deltaX;
  return clampSidebarWidth(startWidth + signedDelta, minWidth, maxWidth);
}

/**
 * Parse a persisted sidebar width string, returning `config.defaultWidth` if invalid.
 */
export function parseStoredSidebarWidth(
  raw: string | null,
  config: SidebarWidthConfig,
): number {
  if (!raw || !raw.trim()) return config.defaultWidth;
  const parsed = Number(raw);
  if (!Number.isFinite(parsed)) return config.defaultWidth;
  return clampSidebarWidth(parsed, config.minWidth, config.maxWidth);
}

function getDefaultStorage(): Storage | null {
  try {
    return typeof window !== "undefined" ? window.localStorage : null;
  } catch {
    return null;
  }
}

/**
 * Load a persisted sidebar width from `localStorage` (or an injected `Storage`).
 */
export function loadSidebarWidth(
  config: SidebarWidthConfig,
  storage: Storage | null = getDefaultStorage(),
): number {
  try {
    if (!storage) return config.defaultWidth;
    return parseStoredSidebarWidth(storage.getItem(config.storageKey), config);
  } catch {
    return config.defaultWidth;
  }
}

/**
 * Persist a sidebar width to `localStorage` (or an injected `Storage`).
 */
export function saveSidebarWidth(
  config: SidebarWidthConfig,
  width: number,
  storage: Storage | null = getDefaultStorage(),
): void {
  try {
    if (!storage) return;
    const clamped = clampSidebarWidth(width, config.minWidth, config.maxWidth);
    storage.setItem(config.storageKey, String(clamped));
  } catch {
    // Ignore storage quota or sandbox errors
  }
}

/**
 * Resolve keyboard arrow resize adjustments for an accessible separator handle.
 * Returns `null` when the key is unrelated to horizontal resizing.
 */
export function resolveKeyboardResizeWidth(
  key: string,
  currentWidth: number,
  edge: SidebarResizeEdge,
  minWidth: number,
  maxWidth: number,
  step = 16,
): number | null {
  if (key !== "ArrowLeft" && key !== "ArrowRight") return null;
  const deltaX = key === "ArrowRight" ? step : -step;
  return computeResizedSidebarWidth(
    currentWidth,
    deltaX,
    edge,
    minWidth,
    maxWidth,
  );
}

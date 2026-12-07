export const DEFAULT_UI_ZOOM = 1;
export const MIN_UI_ZOOM = 0.5;
export const MAX_UI_ZOOM = 2.0;
export const UI_ZOOM_STEP = 0.1;
export const UI_ZOOM_PRESETS = [0.8, 0.9, 1.0, 1.1, 1.25, 1.5] as const;

export type UiZoomShortcutAction = "in" | "out" | "reset";

/**
 * Clamp and round a UI zoom scale factor to 2 decimal places within [0.5, 2.0].
 */
export function normalizeUiZoom(value: unknown): number {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    return DEFAULT_UI_ZOOM;
  }
  const clamped = Math.max(MIN_UI_ZOOM, Math.min(MAX_UI_ZOOM, value));
  return Math.round(clamped * 100) / 100;
}

/**
 * Step UI zoom up or down by 10% using integer percentage math to avoid float drift.
 */
export function stepUiZoom(current: number, direction: "in" | "out"): number {
  const normalizedPercent = Math.round(normalizeUiZoom(current) * 100);
  const stepPercent = Math.round(UI_ZOOM_STEP * 100);
  const nextPercent =
    direction === "in"
      ? normalizedPercent + stepPercent
      : normalizedPercent - stepPercent;
  return normalizeUiZoom(nextPercent / 100);
}

/**
 * Format a UI zoom scale factor as a percentage label (e.g. "100%").
 */
export function formatUiZoomPercent(zoom: number): string {
  return `${Math.round(normalizeUiZoom(zoom) * 100)}%`;
}

/**
 * Resolve global Ctrl/Command + (+/- / 0) UI zoom keyboard shortcuts.
 */
export function resolveUiZoomShortcut(event: {
  key: string;
  code?: string;
  ctrlKey: boolean;
  metaKey: boolean;
  altKey: boolean;
  isComposing?: boolean;
}): UiZoomShortcutAction | null {
  if (event.isComposing || event.altKey) {
    return null;
  }
  if (!event.ctrlKey && !event.metaKey) {
    return null;
  }

  const { key, code } = event;
  if (
    key === "+" ||
    key === "=" ||
    code === "Equal" ||
    code === "NumpadAdd"
  ) {
    return "in";
  }
  if (
    key === "-" ||
    key === "_" ||
    code === "Minus" ||
    code === "NumpadSubtract"
  ) {
    return "out";
  }
  if (key === "0" || code === "Digit0" || code === "Numpad0") {
    return "reset";
  }
  return null;
}

import type { MetrologyFigure } from "../types/project";

export interface CopiedMetrologyFigureEntry {
  figure: MetrologyFigure;
  includeAnnotations: boolean;
  sourceMode: "lab" | "gage";
}

let copiedMetrologyFigure: CopiedMetrologyFigureEntry | null = null;
const listeners = new Set<() => void>();

export function getCopiedMetrologyFigure(): CopiedMetrologyFigureEntry | null {
  return copiedMetrologyFigure;
}

export function setCopiedMetrologyFigure(
  entry: CopiedMetrologyFigureEntry | null,
): void {
  copiedMetrologyFigure = entry
    ? {
        ...entry,
        figure: structuredClone(entry.figure),
      }
    : null;
  for (const listener of listeners) {
    listener();
  }
}

export function subscribeMetrologyFigureClipboard(
  listener: () => void,
): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

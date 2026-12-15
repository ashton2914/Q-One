import type {
  ActiveModule,
  DrawingAnnotsetMode,
  MetrologySubModule,
  ProjectData,
} from "../types/project";
import type { MeasurementViewTab } from "./measurements";

export type TabbedModule =
  | "drawing"
  | "metrology"
  | "measurement";

export const TABBED_MODULES: readonly TabbedModule[] = [
  "drawing",
  "metrology",
  "measurement",
] as const;

export function isTabbedModule(
  value: ActiveModule | string | null | undefined,
): value is TabbedModule {
  return (
    value === "drawing" ||
    value === "metrology" ||
    value === "measurement"
  );
}

export interface WorkspaceTabViewport {
  pdfZoom?: number | null;
  pdfScrollLeft?: number | null;
  pdfScrollTop?: number | null;
  pdfCurrentPage?: number | null;
  dimensionSidebarScrollTop?: number | null;
  annotationsMode?: "view" | "edit";
  annotationsCategory?: string;
  annotationsScrollTop?: number | null;
  measurementScrollLeft?: number | null;
  measurementScrollTop?: number | null;
}

export function createDefaultTabViewport(): WorkspaceTabViewport {
  return {
    pdfZoom: null,
    pdfScrollLeft: 0,
    pdfScrollTop: 0,
    pdfCurrentPage: 1,
    dimensionSidebarScrollTop: 0,
    annotationsMode: "view",
    annotationsCategory: "all",
    annotationsScrollTop: 0,
    measurementScrollLeft: 0,
    measurementScrollTop: 0,
  };
}

export function cloneTabViewport(
  vp?: WorkspaceTabViewport | null,
): WorkspaceTabViewport {
  if (!vp) return createDefaultTabViewport();
  return { ...vp };
}

export interface WorkspaceTab {
  id: string;
  module: TabbedModule;
  partId: string | null;
  drawingId: string | null;
  annotsetId: string | null;
  currentPage: number;
  selectedDimensionId: string | null;
  drawingSidebarView: "drawings" | "dimensions";
  drawingAnnotsetMode: DrawingAnnotsetMode;
  annotationsOverlayOpen?: boolean;
  metrologyDesignId: string | null;
  metrologySubModule: MetrologySubModule;
  metrologyDimensionId: string | null;
  measurementDatasetId: string | null;
  measurementKindTab: MeasurementViewTab;
  detachedWindowLabel?: string | null;
  viewport?: WorkspaceTabViewport;
}

export type TabsByModule = Record<TabbedModule, WorkspaceTab[]>;
export type ActiveTabIdByModule = Record<TabbedModule, string>;

let nextTabSeq = 1;

export function generateWorkspaceTabId(module: TabbedModule): string {
  const id = nextTabSeq++;
  return `${module}-tab-${id}`;
}

export function createWorkspaceTab(
  module: TabbedModule,
  seed?: Partial<Omit<WorkspaceTab, "id" | "module">>,
): WorkspaceTab {
  return {
    id: generateWorkspaceTabId(module),
    module,
    partId: seed?.partId ?? null,
    drawingId: seed?.drawingId ?? null,
    annotsetId: seed?.annotsetId ?? null,
    currentPage: seed?.currentPage ?? 1,
    selectedDimensionId: seed?.selectedDimensionId ?? null,
    drawingSidebarView: seed?.drawingSidebarView ?? "drawings",
    drawingAnnotsetMode: seed?.drawingAnnotsetMode ?? "annotation",
    annotationsOverlayOpen: seed?.annotationsOverlayOpen ?? false,
    metrologyDesignId: seed?.metrologyDesignId ?? null,
    metrologySubModule: seed?.metrologySubModule ?? "design",
    metrologyDimensionId: seed?.metrologyDimensionId ?? null,
    measurementDatasetId: seed?.measurementDatasetId ?? null,
    measurementKindTab: seed?.measurementKindTab ?? "dimensions",
    detachedWindowLabel: seed?.detachedWindowLabel ?? null,
    viewport: seed?.viewport ? cloneTabViewport(seed.viewport) : undefined,
  };
}

export function createInitialTabsState(
  seed?: Partial<Omit<WorkspaceTab, "id" | "module">>,
): { tabsByModule: TabsByModule; activeTabIdByModule: ActiveTabIdByModule } {
  const drawingTab = createWorkspaceTab("drawing", seed);
  const metrologyTab = createWorkspaceTab("metrology", seed);
  const measurementTab = createWorkspaceTab("measurement", seed);
  return {
    tabsByModule: {
      drawing: [drawingTab],
      metrology: [metrologyTab],
      measurement: [measurementTab],
    },
    activeTabIdByModule: {
      drawing: drawingTab.id,
      metrology: metrologyTab.id,
      measurement: measurementTab.id,
    },
  };
}

export function addWorkspaceTab(
  tabs: WorkspaceTab[],
  newTab: WorkspaceTab,
  insertAfterId?: string | null,
): WorkspaceTab[] {
  if (!insertAfterId) {
    return [...tabs, newTab];
  }
  const idx = tabs.findIndex((t) => t.id === insertAfterId);
  if (idx === -1) {
    return [...tabs, newTab];
  }
  const next = [...tabs];
  next.splice(idx + 1, 0, newTab);
  return next;
}

export function closeWorkspaceTab(
  tabs: WorkspaceTab[],
  tabId: string,
  activeTabId: string,
): { tabs: WorkspaceTab[]; activeTabId: string } {
  const dockedTabs = tabs.filter((t) => !t.detachedWindowLabel);
  const target = tabs.find((t) => t.id === tabId);
  if (!target) {
    return { tabs, activeTabId };
  }
  // Keep at least 1 docked tab in the host workspace
  if (!target.detachedWindowLabel && dockedTabs.length <= 1) {
    return { tabs, activeTabId };
  }
  const nextTabs = tabs.filter((t) => t.id !== tabId);
  if (activeTabId !== tabId) {
    return { tabs: nextTabs, activeTabId };
  }
  const nextDocked = nextTabs.filter((t) => !t.detachedWindowLabel);
  const closedDockedIdx = dockedTabs.findIndex((t) => t.id === tabId);
  const fallback =
    nextDocked[Math.min(Math.max(closedDockedIdx, 0), nextDocked.length - 1)] ??
    nextTabs[0];
  return {
    tabs: nextTabs,
    activeTabId: fallback ? fallback.id : "",
  };
}

export function reorderWorkspaceTabs(
  tabs: WorkspaceTab[],
  fromId: string,
  toId: string,
): WorkspaceTab[] {
  if (fromId === toId) return tabs;
  const fromIdx = tabs.findIndex((t) => t.id === fromId);
  const toIdx = tabs.findIndex((t) => t.id === toId);
  if (fromIdx === -1 || toIdx === -1) return tabs;
  const next = [...tabs];
  const [moved] = next.splice(fromIdx, 1);
  next.splice(toIdx, 0, moved);
  return next;
}

export function formatWorkspaceTabTitle(
  tab: WorkspaceTab,
  project: ProjectData | null,
  fallbackModuleLabel: string,
): { title: string; subtitle?: string } {
  if (!project) {
    return { title: fallbackModuleLabel };
  }
  if (tab.module === "drawing") {
    const drawing = tab.drawingId
      ? project.drawings.find((d) => d.id === tab.drawingId)
      : null;
    if (!drawing) {
      return { title: fallbackModuleLabel };
    }
    const baseName = drawing.version?.trim()
      ? `${drawing.filename} (${drawing.version.trim()})`
      : drawing.filename;
    const annotset = tab.annotsetId
      ? (drawing.annotsets ?? []).find((a) => a.id === tab.annotsetId)
      : null;
    return {
      title: baseName,
      subtitle: annotset?.name ? `${annotset.name} · P${tab.currentPage}` : `P${tab.currentPage}`,
    };
  }
  if (tab.module === "metrology") {
    const design = tab.metrologyDesignId
      ? (project.metrologyDesigns ?? []).find((d) => d.id === tab.metrologyDesignId)
      : null;
    return {
      title: design?.name?.trim() || fallbackModuleLabel,
      subtitle: design ? tab.metrologySubModule.toUpperCase() : undefined,
    };
  }
  const dataset = tab.measurementDatasetId
    ? (project.measurements ?? []).find((m) => m.id === tab.measurementDatasetId)
    : null;
  return {
    title: dataset?.name?.trim() || fallbackModuleLabel,
    subtitle: dataset ? tab.measurementKindTab : undefined,
  };
}

export interface TabJumpTarget {
  drawingId?: string | null;
  annotsetId?: string | null;
  metrologyDesignId?: string | null;
  measurementDatasetId?: string | null;
}

/**
 * Finds the best existing tab matching a cross-module jump target.
 * Exact matches (e.g. drawingId + annotsetId) take precedence over drawing-only matches,
 * and already-detached window tabs take precedence over docked tabs so jumps focus
 * the popped-out window instead of duplicating navigation in the host.
 */
export function findMatchingTabForJump(
  tabs: WorkspaceTab[],
  target: TabJumpTarget,
  activeDockedTabId?: string | null,
): WorkspaceTab | null {
  if (tabs.length === 0) return null;

  const scoreTab = (tab: WorkspaceTab): number => {
    let score = 0;
    if (target.measurementDatasetId) {
      if (tab.measurementDatasetId !== target.measurementDatasetId) return 0;
      score += 100;
    } else if (target.metrologyDesignId) {
      if (tab.metrologyDesignId !== target.metrologyDesignId) return 0;
      score += 100;
    } else if (target.drawingId) {
      if (tab.drawingId !== target.drawingId) return 0;
      score += 50;
      if (target.annotsetId) {
        if (tab.annotsetId === target.annotsetId) {
          score += 50;
        } else if (tab.annotsetId !== null) {
          score -= 10;
        }
      }
    } else {
      return 0;
    }

    if (tab.detachedWindowLabel) score += 10;
    if (activeDockedTabId && tab.id === activeDockedTabId) score += 5;
    return score;
  };

  let best: WorkspaceTab | null = null;
  let bestScore = 0;
  for (const tab of tabs) {
    const s = scoreTab(tab);
    if (s > bestScore) {
      bestScore = s;
      best = tab;
    }
  }
  return best;
}

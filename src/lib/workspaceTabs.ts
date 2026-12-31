import type {
  ActiveModule,
  DrawingAnnotsetMode,
  MetrologySubModule,
  ProjectData,
} from "../types/project";
import type { MeasurementViewTab } from "./measurements";

export type TabbedModule =
  | "drawing"
  | "simulation"
  | "metrology"
  | "measurement";

export const TABBED_MODULES: readonly TabbedModule[] = [
  "drawing",
  "simulation",
  "metrology",
  "measurement",
] as const;

export function isTabbedModule(
  value: ActiveModule | string | null | undefined,
): value is TabbedModule {
  return (
    value === "drawing" ||
    value === "simulation" ||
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
  annotationsSearchQuery?: string;
  annotationsEditScrollLeft?: number | null;
  annotationsEditScrollTop?: number | null;
  annotationsColWidths?: Record<string, number>;
  measurementScrollLeft?: number | null;
  measurementScrollTop?: number | null;
}

export interface AnnotationsRestoreState {
  key: number;
  mode: "view" | "edit";
  category: string;
  scrollTop: number;
  searchQuery: string;
  editScrollLeft: number;
  editScrollTop: number;
  colWidths: Record<string, number>;
}

export function buildAnnotationsRestoreState(
  vp: Partial<WorkspaceTabViewport> | null | undefined,
  key: number,
): AnnotationsRestoreState {
  return {
    key,
    mode: vp?.annotationsMode === "edit" ? "edit" : "view",
    category: vp?.annotationsCategory || "all",
    scrollTop: Math.max(0, vp?.annotationsScrollTop ?? 0),
    searchQuery: vp?.annotationsSearchQuery ?? "",
    editScrollLeft: Math.max(0, vp?.annotationsEditScrollLeft ?? 0),
    editScrollTop: Math.max(0, vp?.annotationsEditScrollTop ?? 0),
    colWidths: vp?.annotationsColWidths ? { ...vp.annotationsColWidths } : {},
  };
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
    annotationsSearchQuery: "",
    annotationsEditScrollLeft: 0,
    annotationsEditScrollTop: 0,
    measurementScrollLeft: 0,
    measurementScrollTop: 0,
  };
}

export function cloneTabViewport(
  vp?: WorkspaceTabViewport | null,
): WorkspaceTabViewport {
  if (!vp) return createDefaultTabViewport();
  return {
    ...vp,
    ...(vp.annotationsColWidths
      ? { annotationsColWidths: { ...vp.annotationsColWidths } }
      : {}),
  };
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
  metrologySidebarView: "designs" | "detail";
  measurementDatasetId: string | null;
  measurementKindTab: MeasurementViewTab;
  simulationAnalysisId?: string | null;
  simulationCaseId?: string | null;
  simulationSidebarView?: "studies" | "cases";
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
    metrologySidebarView: seed?.metrologySidebarView ?? "designs",
    measurementDatasetId: seed?.measurementDatasetId ?? null,
    measurementKindTab: seed?.measurementKindTab ?? "dimensions",
    simulationAnalysisId: seed?.simulationAnalysisId ?? null,
    simulationCaseId: seed?.simulationCaseId ?? null,
    simulationSidebarView: seed?.simulationSidebarView ?? "studies",
    detachedWindowLabel: seed?.detachedWindowLabel ?? null,
    viewport: seed?.viewport ? cloneTabViewport(seed.viewport) : undefined,
  };
}

export function createInitialTabsState(
  seed?: Partial<Omit<WorkspaceTab, "id" | "module">>,
): { tabsByModule: TabsByModule; activeTabIdByModule: ActiveTabIdByModule } {
  const drawingTab = createWorkspaceTab("drawing", seed);
  const simulationTab = createWorkspaceTab("simulation", seed);
  const metrologyTab = createWorkspaceTab("metrology", seed);
  const measurementTab = createWorkspaceTab("measurement", seed);
  return {
    tabsByModule: {
      drawing: [drawingTab],
      simulation: [simulationTab],
      metrology: [metrologyTab],
      measurement: [measurementTab],
    },
    activeTabIdByModule: {
      drawing: drawingTab.id,
      simulation: simulationTab.id,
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
): { title: string; subtitle?: string; tooltip?: string } {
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
    const drawingLabel = drawing.version?.trim()
      ? `${drawing.filename} (${drawing.version.trim()})`
      : drawing.filename;
    const annotset = tab.annotsetId
      ? (drawing.annotsets ?? []).find((a) => a.id === tab.annotsetId)
      : null;
    if (!annotset) {
      const versionLabel = drawing.version?.trim()
        ? `Version: ${drawing.version.trim()}`
        : drawing.filename?.trim() || fallbackModuleLabel;
      return {
        title: versionLabel,
        tooltip: drawingLabel || versionLabel,
      };
    }
    const annotsetName = annotset.name?.trim() || "Annotset 1";
    return {
      title: annotsetName,
      tooltip: `${drawingLabel} · ${annotsetName} · P${tab.currentPage}`,
    };
  }
  if (tab.module === "simulation") {
    const analysis = tab.simulationAnalysisId
      ? (project.toleranceAnalyses ?? []).find((a) => a.id === tab.simulationAnalysisId)
      : null;
    return {
      title: analysis?.name?.trim() || fallbackModuleLabel,
      subtitle: analysis ? "TA" : undefined,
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

/**
 * Restores persisted tabs for a project while validating all referenced IDs against
 * the current project, clearing stale detached labels, and guaranteeing >= 1 docked tab per module.
 */
export function restorePersistedTabsState(params: {
  persistedTabsByModule?: Record<string, unknown[]> | null;
  persistedActiveTabIdByModule?: Record<string, string> | null;
  project: ProjectData;
  fallbackSeed?: Partial<Omit<WorkspaceTab, "id" | "module">>;
}): { tabsByModule: TabsByModule; activeTabIdByModule: ActiveTabIdByModule } {
  const {
    persistedTabsByModule,
    persistedActiveTabIdByModule,
    project,
    fallbackSeed,
  } = params;
  const fallback = createInitialTabsState(fallbackSeed);
  if (!persistedTabsByModule) {
    return fallback;
  }

  const validPartIds = new Set(project.parts.map((p) => p.id));
  const validDrawings = new Map(project.drawings.map((d) => [d.id, d]));
  const validSimIds = new Set((project.toleranceAnalyses ?? []).map((a) => a.id));
  const validMtdIds = new Set((project.metrologyDesigns ?? []).map((d) => d.id));
  const validMeasIds = new Set((project.measurements ?? []).map((m) => m.id));

  const nextTabsByModule: TabsByModule = {
    drawing: [],
    simulation: [],
    metrology: [],
    measurement: [],
  };
  const nextActiveTabIdByModule: ActiveTabIdByModule = {
    drawing: fallback.activeTabIdByModule.drawing,
    simulation: fallback.activeTabIdByModule.simulation,
    metrology: fallback.activeTabIdByModule.metrology,
    measurement: fallback.activeTabIdByModule.measurement,
  };

  const seenIds = new Set<string>();
  for (const mod of TABBED_MODULES) {
    const rawList = Array.isArray(persistedTabsByModule[mod])
      ? persistedTabsByModule[mod]
      : [];
    const sanitized: WorkspaceTab[] = [];
    for (const entry of rawList) {
      if (!entry || typeof entry !== "object") continue;
      const raw = entry as Partial<WorkspaceTab>;
      const id = typeof raw.id === "string" ? raw.id.trim() : "";
      if (!id || seenIds.has(id)) continue;
      seenIds.add(id);

      const partId =
        typeof raw.partId === "string" && validPartIds.has(raw.partId)
          ? raw.partId
          : (fallbackSeed?.partId ?? null);
      const drawingId =
        typeof raw.drawingId === "string" && validDrawings.has(raw.drawingId)
          ? raw.drawingId
          : null;
      const drawing = drawingId ? validDrawings.get(drawingId) ?? null : null;
      const annotsetId =
        drawing &&
        typeof raw.annotsetId === "string" &&
        (drawing.annotsets ?? []).some((a) => a.id === raw.annotsetId)
          ? raw.annotsetId
          : (drawing?.latestAnnotsetId ?? drawing?.annotsets?.[0]?.id ?? null);
      const simulationAnalysisId =
        typeof raw.simulationAnalysisId === "string" &&
        validSimIds.has(raw.simulationAnalysisId)
          ? raw.simulationAnalysisId
          : null;
      const metrologyDesignId =
        typeof raw.metrologyDesignId === "string" &&
        validMtdIds.has(raw.metrologyDesignId)
          ? raw.metrologyDesignId
          : null;
      const measurementDatasetId =
        typeof raw.measurementDatasetId === "string" &&
        validMeasIds.has(raw.measurementDatasetId)
          ? raw.measurementDatasetId
          : null;

      sanitized.push({
        id,
        module: mod,
        partId,
        drawingId,
        annotsetId,
        currentPage:
          typeof raw.currentPage === "number" &&
          Number.isFinite(raw.currentPage) &&
          raw.currentPage >= 1
            ? Math.floor(raw.currentPage)
            : 1,
        selectedDimensionId:
          typeof raw.selectedDimensionId === "string"
            ? raw.selectedDimensionId
            : null,
        drawingSidebarView:
          raw.drawingSidebarView === "dimensions" && drawingId
            ? "dimensions"
            : "drawings",
        drawingAnnotsetMode:
          raw.drawingAnnotsetMode === "geometry" ||
          raw.drawingAnnotsetMode === "pages" ||
          raw.drawingAnnotsetMode === "grid" ||
          raw.drawingAnnotsetMode === "annotation" ||
          raw.drawingAnnotsetMode === "discussion"
            ? raw.drawingAnnotsetMode
            : "annotation",
        annotationsOverlayOpen: Boolean(raw.annotationsOverlayOpen),
        metrologyDesignId,
        metrologySubModule:
          raw.metrologySubModule === "design" ||
          raw.metrologySubModule === "verify" ||
          raw.metrologySubModule === "analyze"
            ? raw.metrologySubModule
            : "design",
        metrologyDimensionId:
          typeof raw.metrologyDimensionId === "string"
            ? raw.metrologyDimensionId
            : null,
        metrologySidebarView:
          raw.metrologySidebarView === "detail" && metrologyDesignId
            ? "detail"
            : "designs",
        measurementDatasetId,
        measurementKindTab:
          typeof raw.measurementKindTab === "string" && raw.measurementKindTab
            ? raw.measurementKindTab
            : "dimensions",
        simulationAnalysisId,
        simulationCaseId:
          typeof raw.simulationCaseId === "string"
            ? raw.simulationCaseId
            : null,
        simulationSidebarView:
          raw.simulationSidebarView === "cases" && simulationAnalysisId
            ? "cases"
            : "studies",
        detachedWindowLabel: null,
        viewport: raw.viewport ? cloneTabViewport(raw.viewport) : undefined,
      });
    }

    if (sanitized.length === 0) {
      sanitized.push(...fallback.tabsByModule[mod]);
    }
    nextTabsByModule[mod] = sanitized;
    const desiredActive = persistedActiveTabIdByModule?.[mod];
    nextActiveTabIdByModule[mod] =
      desiredActive && sanitized.some((t) => t.id === desiredActive)
        ? desiredActive
        : sanitized[0].id;
  }

  return {
    tabsByModule: nextTabsByModule,
    activeTabIdByModule: nextActiveTabIdByModule,
  };
}

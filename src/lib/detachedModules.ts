import type { ActiveModule, DrawingAnnotsetMode, ProjectData } from "../types/project";
import type { MeasurementViewTab } from "./measurements";
import type { WorkspaceTab } from "./workspaceTabs";

export type DetachableModule =
  | "project"
  | "drawing"
  | "simulation"
  | "metrology"
  | "measurement";

export const DETACHABLE_MODULES: readonly DetachableModule[] = [
  "project",
  "drawing",
  "simulation",
  "metrology",
  "measurement",
] as const;

export const DETACHED_MODULE_CLOSED_EVENT = "qone://detached-module-closed";
export const MODULE_SYNC_REQUEST_EVENT = "qone://module-sync-request";
export const MODULE_SYNC_STATE_EVENT = "qone://module-sync-state";
export const MODULE_SYNC_PATCH_EVENT = "qone://module-sync-patch";
export const MODULE_TAB_META_EVENT = "qone://module-tab-meta";

export interface DetachedWindowContext {
  module: DetachableModule;
  hostWindowLabel: string;
  tabId: string | null;
}

export interface DetachedTabMetaPayload {
  tabId: string;
  module: DetachableModule;
  tab: WorkspaceTab;
}

export interface ModuleSyncScrollToPageRequest {
  page: number;
  key: number;
  highlight?: { x: number; y: number; width: number; height: number };
}

export interface ModuleSyncScrollSidebarRequest {
  id: string;
  key: number;
  block?: ScrollLogicalPosition;
}

export interface ModuleSyncLocateRequest {
  id: string;
  key: number;
}

export interface ModuleSyncStatePayload {
  revision: number;
  targetTabId?: string | null;
  initialTab?: WorkspaceTab | null;
  project: ProjectData | null;
  projectFilePath: string | null;
  isDirty: boolean;
  isProjectEncrypted: boolean;
  activePartId: string | null;
  selectedPartId: string | null;
  activeDrawingId: string | null;
  activeAnnotsetId: string | null;
  selectedDimensionId: string | null;
  selectedDimensionIds: string[];
  currentPage: number;
  drawingSidebarView: "drawings" | "dimensions";
  drawingAnnotsetMode: DrawingAnnotsetMode;
  scrollToPageRequest: ModuleSyncScrollToPageRequest | null;
  scrollSidebarRequest: ModuleSyncScrollSidebarRequest | null;
  annotationsLocateRequest: ModuleSyncLocateRequest | null;
  activeMeasurementDatasetId: string | null;
  activeMeasurementTab: MeasurementViewTab;
  activeMetrologyDesignId: string | null;
  activeMetrologyTab: "design" | "verify" | "analyze";
  activeMetrologyDimensionId: string | null;
  activeSimulationAnalysisId?: string | null;
  partWindowLocate?: {
    drawingId: string;
    annotsetId: string;
    dimensionId: string;
  } | null;
}

export type ModuleSyncPatchPayload =
  | {
      kind: "state";
      sourceWindow: string;
      sourceModule: DetachableModule;
      revision: number;
      markDirty: boolean;
      state: Partial<Omit<ModuleSyncStatePayload, "revision">>;
    }
  | {
      kind: "save";
      sourceWindow: string;
      sourceModule: DetachableModule;
    }
  | {
      kind: "navigate";
      sourceWindow: string;
      sourceModule: DetachableModule;
      targetModule: ActiveModule;
      focusHost?: boolean;
      state?: Partial<Omit<ModuleSyncStatePayload, "revision">>;
    };

export type ModuleNavigationTarget =
  | "noop"
  | "switch_local"
  | "focus_detached"
  | "relay_to_host";

export function resolveModuleNavigationTarget(params: {
  currentWindow: "host" | "detached";
  detachedModule?: DetachableModule | null;
  targetModule: ActiveModule;
  hostDetachedModules: ReadonlySet<DetachableModule>;
}): ModuleNavigationTarget {
  if (params.currentWindow === "detached") {
    if (params.detachedModule === params.targetModule) {
      return "noop";
    }
    return "relay_to_host";
  }
  if (params.hostDetachedModules.has(params.targetModule)) {
    return "focus_detached";
  }
  return "switch_local";
}

export function isDetachableModule(
  value: string | null | undefined,
): value is DetachableModule {
  return (
    value === "project" ||
    value === "drawing" ||
    value === "metrology" ||
    value === "measurement"
  );
}

export function buildDetachedWindowLabel(
  hostLabel: string,
  module: DetachableModule,
): string {
  return `panel-${hostLabel}-${module}`;
}

export function parseDetachedWindowContext(
  search: string,
): DetachedWindowContext | null {
  const params = new URLSearchParams(
    search.startsWith("?") ? search.slice(1) : search,
  );
  const mod = params.get("detachedModule");
  const host = params.get("hostWindow")?.trim();
  const tabId = params.get("tabId")?.trim() || null;
  if (!isDetachableModule(mod) || !host) {
    return null;
  }
  return {
    module: mod,
    hostWindowLabel: host,
    tabId,
  };
}

export interface PartWindowContext {
  hostWindowLabel: string;
  partId: string;
}

export function buildPartWindowLabel(
  hostLabel: string,
  partId: string,
): string {
  const safePartId = partId.replace(/[^a-zA-Z0-9_-]/g, "_");
  return `part-${hostLabel}-${safePartId}`;
}

export function parsePartWindowContext(
  search: string,
): PartWindowContext | null {
  const params = new URLSearchParams(
    search.startsWith("?") ? search.slice(1) : search,
  );
  if (params.get("partWindow") !== "1") return null;
  const host = params.get("hostWindow")?.trim();
  const partId = params.get("partId")?.trim();
  if (!host || !partId) return null;
  return {
    hostWindowLabel: host,
    partId,
  };
}

import type { ActiveModule } from "../types/project";

export interface MenuBarBreadcrumbInput {
  activeModule: ActiveModule;
  activeDrawing: { version?: string | null; filename: string } | null | undefined;
  activeAnnotset: { name?: string | null } | null | undefined;
  activeMetrologyDesign: { name?: string | null } | null | undefined;
  activeMeasurementDataset: { name?: string | null } | null | undefined;
  activeSimulationAnalysis?: { name?: string | null } | null | undefined;
}

export interface MenuBarBreadcrumb {
  drawingLabel: string | null;
  reviewLabel: string | null;
}

/**
 * Resolves the module-specific breadcrumb labels displayed in the top MenuBar.
 */
export function resolveMenuBarBreadcrumb({
  activeModule,
  activeDrawing,
  activeAnnotset,
  activeMetrologyDesign,
  activeMeasurementDataset,
  activeSimulationAnalysis,
}: MenuBarBreadcrumbInput): MenuBarBreadcrumb {
  switch (activeModule) {
    case "drawing": {
      if (!activeDrawing) {
        return { drawingLabel: null, reviewLabel: null };
      }
      const trimmedVersion = activeDrawing.version?.trim();
      return {
        drawingLabel: trimmedVersion
          ? `Version ${trimmedVersion}`
          : activeDrawing.filename.trim() || null,
        reviewLabel: activeAnnotset?.name?.trim() || null,
      };
    }
    case "metrology":
      return {
        drawingLabel: activeMetrologyDesign?.name?.trim() || null,
        reviewLabel: null,
      };
    case "measurement":
      return {
        drawingLabel: activeMeasurementDataset?.name?.trim() || null,
        reviewLabel: null,
      };
    case "simulation":
      return {
        drawingLabel: activeSimulationAnalysis?.name?.trim() || null,
        reviewLabel: null,
      };
    case "project":
      return { drawingLabel: null, reviewLabel: null };
  }
}

import { describe, expect, it } from "vitest";
import type { ProjectData } from "../../types/project";
import {
  addWorkspaceTab,
  buildAnnotationsRestoreState,
  cloneTabViewport,
  closeWorkspaceTab,
  createDefaultTabViewport,
  createInitialTabsState,
  createWorkspaceTab,
  findMatchingTabForJump,
  formatWorkspaceTabTitle,
  isTabbedModule,
  reorderWorkspaceTabs,
  restorePersistedTabsState,
} from "../workspaceTabs";

describe("workspaceTabs", () => {
  it("recognizes tabbed modules and excludes project", () => {
    expect(isTabbedModule("drawing")).toBe(true);
    expect(isTabbedModule("annotations")).toBe(false);
    expect(isTabbedModule("metrology")).toBe(true);
    expect(isTabbedModule("measurement")).toBe(true);
    expect(isTabbedModule("project")).toBe(false);
  });

  it("creates, duplicates, reorders, and closes tabs while keeping at least one docked tab", () => {
    const { tabsByModule, activeTabIdByModule } = createInitialTabsState({
      drawingId: "drw-1",
    });
    const first = tabsByModule.measurement[0];
    const second = createWorkspaceTab("measurement", {
      measurementDatasetId: "ds-1",
      measurementKindTab: "summary",
    });
    const third = createWorkspaceTab("measurement", {
      measurementDatasetId: "ds-1",
      measurementKindTab: "dimensions",
    });

    let list = addWorkspaceTab(tabsByModule.measurement, second, first.id);
    list = addWorkspaceTab(list, third, second.id);
    expect(list.map((t) => t.id)).toEqual([first.id, second.id, third.id]);

    list = reorderWorkspaceTabs(list, third.id, first.id);
    expect(list.map((t) => t.id)).toEqual([third.id, first.id, second.id]);

    const afterClose = closeWorkspaceTab(list, third.id, third.id);
    expect(afterClose.tabs).toHaveLength(2);
    expect(afterClose.activeTabId).toBe(first.id);

    // Cannot close the last docked tab
    const single = [first];
    const keepOne = closeWorkspaceTab(single, first.id, first.id);
    expect(keepOne.tabs).toHaveLength(1);
    expect(keepOne.activeTabId).toBe(activeTabIdByModule.measurement);
  });

  it("formats tab titles for drawings, metrology designs, and measurement datasets", () => {
    const project = {
      schemaVersion: 1,
      projectId: "p1",
      name: "Demo",
      createdAt: "",
      updatedAt: "",
      parts: [],
      drawings: [
        {
          id: "drw-1",
          version: "Rev A",
          filename: "bracket.pdf",
          archivePath: "drawings/drw-1.pdf",
          pageCount: 3,
          annotsets: [
            {
              id: "rev-1",
              name: "Annotset 1",
              createdAt: "",
              locked: false,
            },
          ],
          latestAnnotsetId: "rev-1",
        },
      ],
      dimensions: [],
      pointGroups: [],
      measurements: [
        {
          id: "ds-1",
          partId: "part-1",
          drawingId: "drw-1",
          annotsetId: "rev-1",
          name: "FAI Run 1",
          type: "fai",
          createdAt: "",
          updatedAt: "",
          rows: [],
        },
      ],
      metrologyDesigns: [
        {
          id: "mtd-1",
          partId: "part-1",
          drawingId: "drw-1",
          annotsetId: "rev-1",
          name: "CMM Plan A",
          createdAt: "",
          updatedAt: "",
          entries: [],
        },
      ],
    } as unknown as ProjectData;

    const drwTab = createWorkspaceTab("drawing", {
      drawingId: "drw-1",
      annotsetId: "rev-1",
      currentPage: 2,
    });
    expect(formatWorkspaceTabTitle(drwTab, project, "Drawing")).toEqual({
      title: "Annotset 1",
      tooltip: "bracket.pdf (Rev A) · Annotset 1 · P2",
    });
    expect(formatWorkspaceTabTitle(drwTab, project, "Drawing").subtitle).toBeUndefined();

    const drwTabNoAnnotset = createWorkspaceTab("drawing", {
      drawingId: "drw-1",
      annotsetId: null,
      currentPage: 1,
    });
    expect(formatWorkspaceTabTitle(drwTabNoAnnotset, project, "Drawing")).toEqual({
      title: "Annotset 1",
      tooltip: "bracket.pdf (Rev A) · Annotset 1 · P1",
    });

    const drwTabMissingDrawing = createWorkspaceTab("drawing", {
      drawingId: "missing-drw",
      annotsetId: "rev-1",
      currentPage: 1,
    });
    expect(formatWorkspaceTabTitle(drwTabMissingDrawing, project, "Drawing")).toEqual({
      title: "Drawing",
    });

    const measTab = createWorkspaceTab("measurement", {
      measurementDatasetId: "ds-1",
      measurementKindTab: "summary",
    });
    expect(formatWorkspaceTabTitle(measTab, project, "Meas.")).toEqual({
      title: "FAI Run 1",
      subtitle: "summary",
    });

    const mtdTab = createWorkspaceTab("metrology", {
      metrologyDesignId: "mtd-1",
      metrologySubModule: "verify",
    });
    expect(formatWorkspaceTabTitle(mtdTab, project, "MTD")).toEqual({
      title: "CMM Plan A",
      subtitle: "VERIFY",
    });
  });

  it("finds matching tab for cross-module jumps and prefers exact detached match", () => {
    const dockedOther = createWorkspaceTab("drawing", {
      drawingId: "drw-1",
      annotsetId: "rev-old",
    });
    const dockedExact = createWorkspaceTab("drawing", {
      drawingId: "drw-2",
      annotsetId: "rev-2",
    });
    const detachedExact = createWorkspaceTab("drawing", {
      drawingId: "drw-2",
      annotsetId: "rev-2",
      detachedWindowLabel: "panel-main-drawing-tab-3",
    });

    const found = findMatchingTabForJump(
      [dockedOther, dockedExact, detachedExact],
      { drawingId: "drw-2", annotsetId: "rev-2" },
      dockedExact.id,
    );
    expect(found?.id).toBe(detachedExact.id);

    const noMatch = findMatchingTabForJump([dockedOther], {
      drawingId: "drw-99",
    });
    expect(noMatch).toBeNull();
  });

  it("isolates default and cloned tab viewports without shared references", () => {
    const def = createDefaultTabViewport();
    expect(def.pdfScrollTop).toBe(0);
    expect(def.dimensionSidebarScrollTop).toBe(0);
    expect(def.annotationsScrollTop).toBe(0);
    expect(def.measurementScrollTop).toBe(0);

    const cloned = cloneTabViewport({ ...def, pdfScrollTop: 420, pdfZoom: 1.5 });
    expect(cloned.pdfScrollTop).toBe(420);
    expect(cloned.pdfZoom).toBe(1.5);
    cloned.pdfScrollTop = 999;
    expect(def.pdfScrollTop).toBe(0);
  });

  it("restores persisted tabs while pruning deleted IDs and clearing stale detached labels", () => {
    const project = {
      schemaVersion: 1,
      projectId: "p1",
      name: "Demo",
      createdAt: "",
      updatedAt: "",
      parts: [{ id: "part-1", name: "P1", notes: "", parentId: null, drawingIds: ["drw-1"] }],
      drawings: [
        {
          id: "drw-1",
          version: "Rev A",
          filename: "a.pdf",
          archivePath: "drawings/drw-1.pdf",
          pageCount: 2,
          annotsets: [{ id: "rev-1", name: "Annotset 1", createdAt: "", locked: false }],
          latestAnnotsetId: "rev-1",
        },
      ],
      dimensions: [],
      pointGroups: [],
      measurements: [],
      metrologyDesigns: [],
    } as unknown as ProjectData;

    const restored = restorePersistedTabsState({
      project,
      persistedTabsByModule: {
        drawing: [
          {
            id: "drawing-tab-10",
            module: "drawing",
            partId: "part-1",
            drawingId: "drw-1",
            annotsetId: "rev-1",
            currentPage: 2,
            drawingSidebarView: "dimensions",
            annotationsOverlayOpen: true,
            detachedWindowLabel: "panel-main-drawing-tab-10",
            viewport: { pdfScrollTop: 320, pdfZoom: 1.25 },
          },
          {
            id: "drawing-tab-11",
            module: "drawing",
            partId: "deleted-part",
            drawingId: "deleted-drw",
            currentPage: 5,
          },
        ],
      },
      persistedActiveTabIdByModule: {
        drawing: "drawing-tab-10",
        metrology: "missing-id",
      },
    });

    expect(restored.tabsByModule.drawing).toHaveLength(2);
    expect(restored.tabsByModule.drawing[0].detachedWindowLabel).toBeNull();
    expect(restored.tabsByModule.drawing[0].annotationsOverlayOpen).toBe(true);
    expect(restored.tabsByModule.drawing[0].viewport?.pdfScrollTop).toBe(320);
    expect(restored.tabsByModule.drawing[1].drawingId).toBeNull();
    expect(restored.tabsByModule.drawing[1].drawingSidebarView).toBe("drawings");
    expect(restored.activeTabIdByModule.drawing).toBe("drawing-tab-10");
    expect(restored.tabsByModule.metrology).toHaveLength(1);
    expect(restored.activeTabIdByModule.metrology).toBe(restored.tabsByModule.metrology[0].id);
  });

  it("builds annotations restore state with defaults, clamping, and cloned colWidths", () => {
    const defaults = buildAnnotationsRestoreState(null, 101);
    expect(defaults).toEqual({
      key: 101,
      mode: "view",
      category: "all",
      scrollTop: 0,
      searchQuery: "",
      editScrollLeft: 0,
      editScrollTop: 0,
      colWidths: {},
    });

    const sourceWidths = { name: 140, nominal: 120 };
    const restored = buildAnnotationsRestoreState(
      {
        annotationsMode: "edit",
        annotationsCategory: "gdt",
        annotationsScrollTop: -25,
        annotationsSearchQuery: "Ø12",
        annotationsEditScrollLeft: 48,
        annotationsEditScrollTop: 310,
        annotationsColWidths: sourceWidths,
      },
      202,
    );
    expect(restored).toEqual({
      key: 202,
      mode: "edit",
      category: "gdt",
      scrollTop: 0,
      searchQuery: "Ø12",
      editScrollLeft: 48,
      editScrollTop: 310,
      colWidths: { name: 140, nominal: 120 },
    });
    restored.colWidths.name = 999;
    expect(sourceWidths.name).toBe(140);

    const clonedVp = cloneTabViewport({
      annotationsColWidths: sourceWidths,
    });
    expect(clonedVp.annotationsColWidths).toEqual({ name: 140, nominal: 120 });
    clonedVp.annotationsColWidths!.name = 500;
    expect(sourceWidths.name).toBe(140);
  });

  it("preserves metrologySidebarView when metrologyDesignId exists and resets to designs when missing", () => {
    const project = {
      schemaVersion: 1,
      projectId: "p1",
      name: "Demo",
      createdAt: "",
      updatedAt: "",
      parts: [{ id: "part-1", name: "P1", notes: "", parentId: null, drawingIds: [] }],
      drawings: [],
      dimensions: [],
      pointGroups: [],
      measurements: [],
      metrologyDesigns: [
        {
          id: "mtd-1",
          partId: "part-1",
          drawingId: "drw-1",
          annotsetId: "rev-1",
          name: "Metrology-01",
          createdAt: "",
          updatedAt: "",
          includedDimensionIds: [],
          figures: [],
          stepsByDimensionId: {},
        },
      ],
    } as unknown as ProjectData;

    const restored = restorePersistedTabsState({
      project,
      persistedTabsByModule: {
        metrology: [
          {
            id: "metrology-tab-1",
            module: "metrology",
            partId: "part-1",
            metrologyDesignId: "mtd-1",
            metrologySidebarView: "detail",
          },
          {
            id: "metrology-tab-2",
            module: "metrology",
            partId: "part-1",
            metrologyDesignId: "deleted-mtd",
            metrologySidebarView: "detail",
          },
        ],
      },
      persistedActiveTabIdByModule: {
        metrology: "metrology-tab-1",
      },
    });

    expect(restored.tabsByModule.metrology[0].metrologySidebarView).toBe("detail");
    expect(restored.tabsByModule.metrology[1].metrologyDesignId).toBeNull();
    expect(restored.tabsByModule.metrology[1].metrologySidebarView).toBe("designs");
  });
});

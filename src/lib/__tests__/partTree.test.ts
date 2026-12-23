import { describe, expect, it } from "vitest";
import {
  canReparentPart,
  createEmptyProject,
  createPart,
  deletePart,
  layoutPartTree,
  normalizeLoadedProject,
  reorderDrawingIds,
  sortDrawings,
  reparentPart,
  resolveLatestDrawingId,
  shouldStartCanvasPan,
} from "../partTree";
import type { Part, ProjectData } from "../../types/project";

describe("partTree", () => {
  const sampleParts: Part[] = [
    {
      id: "root-a",
      parentId: null,
      name: "Assembly A",
      partNumber: "A-001",
      notes: "",
      drawingIds: ["d-1"],
    },
    {
      id: "child-1",
      parentId: "root-a",
      name: "Sub-part 1",
      partNumber: "A-101",
      notes: "",
      drawingIds: ["d-2"],
    },
    {
      id: "grandchild-1",
      parentId: "child-1",
      name: "Leaf Part",
      partNumber: "",
      notes: "",
      drawingIds: ["d-3"],
    },
    {
      id: "root-b",
      parentId: null,
      name: "Assembly B",
      partNumber: "B-001",
      notes: "",
      drawingIds: [],
    },
  ];

  it("prevents cyclic reparenting onto self or transitive descendants", () => {
    expect(canReparentPart(sampleParts, "root-a", "root-a")).toBe(false);
    expect(canReparentPart(sampleParts, "root-a", "child-1")).toBe(false);
    expect(canReparentPart(sampleParts, "root-a", "grandchild-1")).toBe(false);
    expect(canReparentPart(sampleParts, "child-1", "grandchild-1")).toBe(false);

    // Valid reparenting: moving root-a under root-b, or promoting grandchild-1 to root (null)
    expect(canReparentPart(sampleParts, "root-a", "root-b")).toBe(true);
    expect(canReparentPart(sampleParts, "grandchild-1", null)).toBe(true);
    expect(canReparentPart(sampleParts, "grandchild-1", "root-b")).toBe(true);

    const reparented = reparentPart(sampleParts, "root-a", "root-b");
    expect(reparented.find((p) => p.id === "root-a")?.parentId).toBe("root-b");

    // Attempting an invalid cyclic reparent returns original array unchanged
    const unchanged = reparentPart(sampleParts, "root-a", "grandchild-1");
    expect(unchanged.find((p) => p.id === "root-a")?.parentId).toBeNull();
  });

  it("deletes only the target part and detaches its direct children as root parts", () => {
    const result = deletePart(sampleParts, "child-1");
    expect(result.removedPartIds).toEqual(["child-1"]);
    expect(result.removedDrawingIds).toEqual(["d-2"]);
    expect(result.detachedChildIds).toEqual(["grandchild-1"]);
    expect(result.remainingParts.map((p) => p.id)).toEqual([
      "root-a",
      "grandchild-1",
      "root-b",
    ]);
    expect(
      result.remainingParts.find((p) => p.id === "grandchild-1")?.parentId,
    ).toBeNull();
  });

  it("detaches multiple direct children of a deleted root while preserving deeper subtrees", () => {
    const multiChildParts: Part[] = [
      ...sampleParts,
      {
        id: "child-2",
        parentId: "root-a",
        name: "Sub-part 2",
        partNumber: "A-102",
        notes: "",
        drawingIds: ["d-4"],
      },
    ];
    const result = deletePart(multiChildParts, "root-a");
    expect(result.removedPartIds).toEqual(["root-a"]);
    expect(result.removedDrawingIds).toEqual(["d-1"]);
    expect(result.detachedChildIds).toEqual(["child-1", "child-2"]);
    expect(
      result.remainingParts.find((p) => p.id === "child-1")?.parentId,
    ).toBeNull();
    expect(
      result.remainingParts.find((p) => p.id === "child-2")?.parentId,
    ).toBeNull();
    // Grandchild keeps its connection to child-1
    expect(
      result.remainingParts.find((p) => p.id === "grandchild-1")?.parentId,
    ).toBe("child-1");
  });

  it("deletes a leaf part cleanly with no detached children", () => {
    const result = deletePart(sampleParts, "grandchild-1");
    expect(result.removedPartIds).toEqual(["grandchild-1"]);
    expect(result.removedDrawingIds).toEqual(["d-3"]);
    expect(result.detachedChildIds).toEqual([]);
    expect(result.remainingParts.map((p) => p.id)).toEqual([
      "root-a",
      "child-1",
      "root-b",
    ]);
  });

  it("returns unchanged parts when deleting a non-existent part ID", () => {
    const result = deletePart(sampleParts, "missing-id");
    expect(result.removedPartIds).toEqual([]);
    expect(result.removedDrawingIds).toEqual([]);
    expect(result.detachedChildIds).toEqual([]);
    expect(result.remainingParts).toEqual(sampleParts);
  });

  it("computes deterministic non-overlapping left-to-right tree layout and respects collapsed subtrees", () => {
    const full = layoutPartTree(sampleParts, new Set());
    expect(full.nodes).toHaveLength(4);
    expect(full.edges).toHaveLength(2);

    const byId = new Map(full.nodes.map((n) => [n.part.id, n]));
    // Depth strictly increases x from parent -> child -> grandchild
    expect(byId.get("child-1")!.x).toBeGreaterThan(byId.get("root-a")!.x);
    expect(byId.get("grandchild-1")!.x).toBeGreaterThan(byId.get("child-1")!.x);
    // Sibling roots do not overlap vertically
    expect(byId.get("root-b")!.y).toBeGreaterThan(byId.get("root-a")!.y);

    // Collapsing root-a hides child-1 and grandchild-1
    const collapsed = layoutPartTree(sampleParts, new Set(["root-a"]));
    expect(collapsed.nodes.map((n) => n.part.id)).toEqual(["root-a", "root-b"]);
    expect(collapsed.edges).toHaveLength(0);
  });

  it("migrates legacy Milestone 1 projects without parts or dimension.drawingId cleanly", () => {
    const legacy: ProjectData = {
      schemaVersion: 1,
      projectId: "p-legacy",
      name: "Housing-RevB",
      createdAt: "2026-11-25T00:00:00Z",
      updatedAt: "2026-11-25T00:00:00Z",
      parts: [],
      drawings: [
        {
          id: "drw-1",
          filename: "housing.pdf",
          archivePath: "drawings/drw-1.pdf",
          pageCount: 2,
        },
      ],
      dimensions: [
        {
          id: "dim-1",
          drawingId: null,
          balloonNumber: 1,
          dimensionType: "CTF",
          name: "101",
          quantity: 1,
          nominal: "10.00",
          upperTol: "0.05",
          lowerTol: "0.05",
          unit: "mm",
          notes: "",
          marker: {
            drawingId: "drw-1",
            page: 1,
            x: 0.2,
            y: 0.3,
            width: 0.05,
            height: 0.03,
          },
        },
        {
          id: "dim-unplaced",
          drawingId: null,
          balloonNumber: 2,
          dimensionType: "",
          name: "102",
          quantity: 1,
          nominal: "5.00",
          upperTol: "",
          lowerTol: "",
          unit: "mm",
          notes: "",
          marker: null,
        },
      ],
    };

    const normalized = normalizeLoadedProject(legacy);
    expect(normalized.parts).toHaveLength(1);
    expect(normalized.parts[0].parentId).toBeNull();
    expect(normalized.parts[0].name).toBe("Housing-RevB");
    expect(normalized.parts[0].drawingIds).toEqual(["drw-1"]);
    expect(normalized.dimensions[0].drawingId).toBe("drw-1");
    expect(normalized.dimensions[1].drawingId).toBe("drw-1");
  });

  it("creates an empty project and new parts cleanly", () => {
    const empty = createEmptyProject("New Assembly");
    expect(empty.schemaVersion).toBe(1);
    expect(empty.name).toBe("New Assembly");
    expect(empty.parts).toEqual([]);
    expect(empty.drawings).toEqual([]);

    const root = createPart(null, "Top Cover");
    expect(root.parentId).toBeNull();
    expect(root.name).toBe("Top Cover");
    expect(root.drawingIds).toEqual([]);
  });

  it("resolves latest drawing to explicit latestDrawingId or falls back to most recently uploaded", () => {
    const base = createPart(null, "C Cover");
    expect(resolveLatestDrawingId(base)).toBeNull();

    const twoDrawings: Part = { ...base, drawingIds: ["d-1", "d-2"] };
    expect(resolveLatestDrawingId(twoDrawings)).toBe("d-2");

    const explicit: Part = { ...twoDrawings, latestDrawingId: "d-1" };
    expect(resolveLatestDrawingId(explicit)).toBe("d-1");

    const staleExplicit: Part = { ...twoDrawings, latestDrawingId: "d-deleted" };
    expect(resolveLatestDrawingId(staleExplicit)).toBe("d-2");
  });

  it("sorts drawings by custom order, alphabetical ascending, and descending", () => {
    const drawings = [
      {
        id: "d-b",
        filename: "part_revB.pdf",
        archivePath: "drawings/d-b.pdf",
        pageCount: 2,
        version: "B",
      },
      {
        id: "d-a",
        filename: "part_revA.pdf",
        archivePath: "drawings/d-a.pdf",
        pageCount: 2,
        version: "A",
      },
      {
        id: "d-c",
        filename: "part_revC.pdf",
        archivePath: "drawings/d-c.pdf",
        pageCount: 2,
        version: "C",
      },
    ];

    expect(sortDrawings(drawings, "custom").map((d) => d.id)).toEqual([
      "d-b",
      "d-a",
      "d-c",
    ]);
    expect(sortDrawings(drawings, "alpha_asc").map((d) => d.id)).toEqual([
      "d-a",
      "d-b",
      "d-c",
    ]);
    expect(sortDrawings(drawings, "alpha_desc").map((d) => d.id)).toEqual([
      "d-c",
      "d-b",
      "d-a",
    ]);
  });

  it("reorders drawing IDs accurately for pointer drag-and-drop slots", () => {
    expect(reorderDrawingIds(["d-1", "d-2", "d-3"], "d-3", 0)).toEqual([
      "d-3",
      "d-1",
      "d-2",
    ]);
    expect(reorderDrawingIds(["d-1", "d-2", "d-3"], "d-1", 3)).toEqual([
      "d-2",
      "d-3",
      "d-1",
    ]);
    // Dropping into the item's own adjacent slot is a no-op
    expect(reorderDrawingIds(["d-1", "d-2", "d-3"], "d-2", 1)).toEqual([
      "d-1",
      "d-2",
      "d-3",
    ]);
    expect(reorderDrawingIds(["d-1", "d-2", "d-3"], "d-2", 2)).toEqual([
      "d-1",
      "d-2",
      "d-3",
    ]);
  });

  it("migrates legacy non_dimensional kind and nonDim* fields to requirement on load", () => {
    const legacy = {
      schemaVersion: 1,
      projectId: "proj-legacy-nd",
      name: "Legacy Req",
      createdAt: "2026-12-01T00:00:00Z",
      updatedAt: "2026-12-01T00:00:00Z",
      parts: [],
      drawings: [
        {
          id: "drw-1",
          filename: "d1.pdf",
          archivePath: "drawings/d1.pdf",
          pageCount: 1,
        },
      ],
      dimensions: [
        {
          id: "dim-legacy-1",
          drawingId: "drw-1",
          kind: "non_dimensional",
          balloonNumber: 1,
          dimensionType: "",
          name: "101",
          quantity: 1,
          nominal: "",
          upperTol: "",
          lowerTol: "",
          unit: "mm",
          notes: "Torque 5 Nm",
          nonDimInputMode: "boolean",
          marker: null,
        },
      ],
      measurements: [
        {
          id: "meas-1",
          partId: "part-1",
          drawingId: "drw-1",
          annotationRevisionId: "rev-1",
          type: "fai",
          name: "FAI 1",
          createdAt: "2026-12-01T00:00:00Z",
          attributeColumns: [],
          rows: [],
          nonDimColumnModes: { "dim-legacy-1": "text" },
        },
      ],
      workspaceState: {
        annotationsCategory: "non_dimensional",
        measurementKindTab: "non_dimensional",
      },
    } as unknown as ProjectData;

    const normalized = normalizeLoadedProject(legacy);
    expect(normalized.dimensions[0].kind).toBe("requirement");
    expect(normalized.dimensions[0].requirementInputMode).toBe("boolean");
    expect(
      (normalized.dimensions[0] as unknown as Record<string, unknown>)
        .nonDimInputMode,
    ).toBeUndefined();
    expect(normalized.measurements?.[0].requirementColumnModes).toEqual({
      "dim-legacy-1": "text",
    });
    expect(
      (normalized.measurements?.[0] as unknown as Record<string, unknown>)
        .nonDimColumnModes,
    ).toBeUndefined();
    expect(normalized.workspaceState?.annotationsCategory).toBe("requirement");
    expect(normalized.workspaceState?.measurementKindTab).toBe("requirement");
  });
});

describe("shouldStartCanvasPan", () => {
  const makeTarget = (matchedSelectors: string[]) => ({
    closest: (selector: string) => {
      const selectors = selector.split(",").map((s) => s.trim());
      return selectors.some((s) => matchedSelectors.includes(s))
        ? {}
        : null;
    },
  });

  it("returns false when the canvas has no parts", () => {
    expect(shouldStartCanvasPan(makeTarget([]), 0)).toBe(false);
    expect(shouldStartCanvasPan(makeTarget(["button"]), 0)).toBe(false);
  });

  it("returns false when target is null or undefined", () => {
    expect(shouldStartCanvasPan(null, 2)).toBe(false);
    expect(shouldStartCanvasPan(undefined, 2)).toBe(false);
  });

  it("returns false when target is inside an interactive or no-pan element", () => {
    for (const sel of [
      "[data-part-card-id]",
      '[data-no-pan="true"]',
      "button",
      "a",
      "input",
      "textarea",
      "select",
      '[role="button"]',
    ]) {
      expect(shouldStartCanvasPan(makeTarget([sel]), 3)).toBe(false);
    }
  });

  it("returns true when parts exist and target is the open canvas background", () => {
    expect(shouldStartCanvasPan(makeTarget([]), 1)).toBe(true);
  });

  it("creates parts without revision and strips legacy revision on normalizeLoadedProject", () => {
    const created = createPart(null, "Bracket");
    expect("revision" in created).toBe(false);

    const legacyProject = createEmptyProject("Legacy");
    legacyProject.parts = [
      {
        ...(created as Part),
        revision: "Rev B",
      } as unknown as Part,
    ];
    const normalized = normalizeLoadedProject(legacyProject);
    expect(normalized.parts).toHaveLength(1);
    expect("revision" in normalized.parts[0]).toBe(false);
    expect(normalized.parts[0].name).toBe("Bracket");
  });
});

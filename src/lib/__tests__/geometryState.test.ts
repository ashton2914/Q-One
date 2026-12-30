import { describe, expect, it } from "vitest";
import {
  classifyModel3dFormat,
  computeExplodeOffsets,
  computeIsolatedHiddenNodeIds,
  computeNormalToFaceCamera,
  createSavedViewSnapshot,
  filterModelTreeNodeIds,
  isInScreenRollZone,
  rollCameraAroundViewAxis,
  rotateCameraAroundPivot,
  rotateCameraAroundWorldAxis,
  findNearestEdgeSegment,
  findNearestVertex,
  upsertOrientConstraint,
  computeOrientedViewCamera,
  constrainTranslationToDominantAxis,
  updateMultiSelection,
  computeIsolatedHiddenNodeIdsMulti,
  DEFAULT_GEOMETRY_DISPLAY_SETTINGS,
  normalizeGeometryDisplaySettings,
  hasCustomGeometryDisplaySettings,
  GEOMETRY_BACKGROUND_PRESETS,
  buildGeometryBackdropStyle,
  collectAncestorNodeIds,
  collectDefaultCollapsedNodeIds,
  expandNodeIdsWithDescendants,
  type OrientConstraint,
} from "../geometryState";
import type { ParsedModelNode } from "../qmeshParser";

const SAMPLE_NODES: ParsedModelNode[] = [
  {
    id: "n1",
    parentId: null,
    name: "TopAssembly",
    isAssembly: true,
    color: [0.7, 0.7, 0.7],
    meshIndex: -1,
  },
  {
    id: "n2",
    parentId: "n1",
    name: "Housing_Cover",
    isAssembly: false,
    color: [0.6, 0.6, 0.6],
    meshIndex: 0,
  },
  {
    id: "n3",
    parentId: "n1",
    name: "Bracket_Left",
    isAssembly: false,
    color: [0.6, 0.6, 0.6],
    meshIndex: 1,
  },
];

describe("geometryState", () => {
  it("classifies CAD B-Rep and Three.js mesh formats", () => {
    expect(classifyModel3dFormat("housing.STEP")).toBe("occt-qmesh");
    expect(classifyModel3dFormat("part.stp")).toBe("occt-qmesh");
    expect(classifyModel3dFormat("assy.iges")).toBe("occt-qmesh");
    expect(classifyModel3dFormat("shape.brep")).toBe("occt-qmesh");
    expect(classifyModel3dFormat("scan.glb")).toBe("three-mesh");
    expect(classifyModel3dFormat("mesh.stl")).toBe("three-mesh");
    expect(classifyModel3dFormat("print.3mf")).toBe("three-mesh");
    expect(() => classifyModel3dFormat("doc.pdf")).toThrow(/Unsupported/);
  });

  it("filters model tree preserving ancestors and descendants", () => {
    const visible = filterModelTreeNodeIds(SAMPLE_NODES, "housing");
    expect(visible).not.toBeNull();
    expect(visible!.has("n1")).toBe(true);
    expect(visible!.has("n2")).toBe(true);
    expect(visible!.has("n3")).toBe(false);
  });

  it("computes isolated hidden nodes keeping target and ancestors", () => {
    const hidden = computeIsolatedHiddenNodeIds(SAMPLE_NODES, "n2");
    expect(hidden).toEqual(["n3"]);
  });

  it("computes radial explode offsets from assembly center", () => {
    const centers = new Map<string, [number, number, number]>([
      ["n2", [10, 0, 0]],
      ["n3", [-10, 0, 0]],
    ]);
    const offsets = computeExplodeOffsets(centers, [0, 0, 0], 10, 1.0);
    expect(offsets.get("n2")![0]).toBeGreaterThan(0);
    expect(offsets.get("n3")![0]).toBeLessThan(0);
    const zero = computeExplodeOffsets(centers, [0, 0, 0], 10, 0);
    expect(zero.get("n2")).toEqual([0, 0, 0]);
  });

  it("frames camera normal to face without gimbal lock on Z-up/Y-up faces", () => {
    const cam = computeNormalToFaceCamera([0, 10, 0], [0, 1, 0], 50);
    expect(cam.target).toEqual([0, 10, 0]);
    expect(cam.position).toEqual([0, 60, 0]);
    const upLen = Math.hypot(cam.up[0], cam.up[1], cam.up[2]);
    expect(upLen).toBeCloseTo(1, 5);
    const dot =
      cam.up[0] * 0 + cam.up[1] * 1 + cam.up[2] * 0;
    expect(Math.abs(dot)).toBeLessThan(1e-4);
  });

  it("creates complete SavedView snapshots", () => {
    const view = createSavedViewSnapshot(
      "v1",
      "Section X",
      {
        camera: { position: [1, 2, 3], target: [0, 0, 0], up: [0, 1, 0] },
        hiddenNodeIds: ["n3"],
        explodeFactor: 0.5,
        partTransforms: {
          n2: { position: [5, 0, 0], quaternion: [0, 0, 0, 1] },
        },
        sectionPlane: {
          enabled: true,
          axis: "x",
          normal: [1, 0, 0],
          offset: 2,
          flipped: false,
        },
      },
      "2026-12-28T00:00:00Z",
    );
    expect(view.name).toBe("Section X");
    expect(view.explodeFactor).toBe(0.5);
    expect(view.sectionPlane?.enabled).toBe(true);
  });

  it("detects UG NX outer-ring screen roll zone vs inner orbit zone", () => {
    expect(isInScreenRollZone(500, 400, 1000, 800)).toBe(false);
    expect(isInScreenRollZone(200, 400, 1000, 800)).toBe(false);
    expect(isInScreenRollZone(800, 400, 1000, 800)).toBe(false);
    expect(isInScreenRollZone(970, 400, 1000, 800)).toBe(true);
    expect(isInScreenRollZone(500, 20, 1000, 800)).toBe(true);
  });

  it("rotates camera around custom 3D pivot preserving distance to pivot", () => {
    const cam = {
      position: [0, 0, 100] as [number, number, number],
      target: [0, 0, 0] as [number, number, number],
      up: [0, 1, 0] as [number, number, number],
    };
    const pivot: [number, number, number] = [25, 10, 0];
    const distBefore = Math.hypot(
      cam.position[0] - pivot[0],
      cam.position[1] - pivot[1],
      cam.position[2] - pivot[2],
    );
    const next = rotateCameraAroundPivot(cam, pivot, 0.5, -0.3);
    const distAfter = Math.hypot(
      next.position[0] - pivot[0],
      next.position[1] - pivot[1],
      next.position[2] - pivot[2],
    );
    expect(distAfter).toBeCloseTo(distBefore, 5);
    const viewDir = [
      next.target[0] - next.position[0],
      next.target[1] - next.position[1],
      next.target[2] - next.position[2],
    ];
    const dot =
      viewDir[0] * next.up[0] +
      viewDir[1] * next.up[1] +
      viewDir[2] * next.up[2];
    expect(Math.abs(dot)).toBeLessThan(1e-4);
  });

  it("rolls camera parallel to screen around view axis through pivot", () => {
    const cam = {
      position: [0, 0, 100] as [number, number, number],
      target: [0, 0, 0] as [number, number, number],
      up: [0, 1, 0] as [number, number, number],
    };
    const next = rollCameraAroundViewAxis(cam, [0, 0, 0], Math.PI / 2);
    expect(next.position[2]).toBeCloseTo(100, 5);
    expect(next.up[0]).toBeCloseTo(1, 5);
    expect(next.up[1]).toBeCloseTo(0, 5);
  });

  it("rotates camera around world X/Y/Z axis by signed degrees", () => {
    const cam = {
      position: [0, 0, 100] as [number, number, number],
      target: [0, 0, 0] as [number, number, number],
      up: [0, 1, 0] as [number, number, number],
    };
    const posY90 = rotateCameraAroundWorldAxis(cam, [0, 0, 0], "y", 90);
    expect(posY90.position[0]).toBeCloseTo(100, 4);
    expect(posY90.position[2]).toBeCloseTo(0, 4);

    const negX45 = rotateCameraAroundWorldAxis(cam, [0, 0, 0], "x", -45);
    const dist = Math.hypot(...negX45.position);
    expect(dist).toBeCloseTo(100, 4);
    expect(negX45.position[1]).toBeGreaterThan(0);
  });

  it("finds the nearest edge segment to a hit point", () => {
    const edges = new Float32Array([
      0, 0, 0, 10, 0, 0,
      0, 0, 0, 0, 10, 0,
    ]);
    const match = findNearestEdgeSegment(edges, [4, 0.5, 0]);
    expect(match).not.toBeNull();
    expect(match?.start).toEqual([0, 0, 0]);
    expect(match?.end).toEqual([10, 0, 0]);
    expect(match?.length).toBeCloseTo(10, 5);
    expect(match?.distance).toBeCloseTo(0.5, 5);

    const tooFar = findNearestEdgeSegment(edges, [4, 5, 0], 1);
    expect(tooFar).toBeNull();
  });

  it("finds the nearest vertex to a hit point", () => {
    const verts = new Float32Array([0, 0, 0, 10, 0, 0, 0, 10, 0]);
    const match = findNearestVertex(verts, [9.6, 0.2, 0]);
    expect(match).not.toBeNull();
    expect(match?.position).toEqual([10, 0, 0]);
    expect(match?.distance).toBeCloseTo(Math.hypot(0.4, 0.2), 5);

    const tooFar = findNearestVertex(verts, [5, 5, 0], 1);
    expect(tooFar).toBeNull();
  });

  it("replaces same-axis orient constraints and accumulates orthogonal axes", () => {
    const cFront: OrientConstraint = {
      direction: "front",
      vector: [1, 0, 0],
      kind: "face",
      nodeId: "n1",
      faceIndex: 0,
    };
    const cBack: OrientConstraint = {
      direction: "back",
      vector: [0, 0, 1],
      kind: "face",
      nodeId: "n1",
      faceIndex: 1,
    };
    const cTop: OrientConstraint = {
      direction: "top",
      vector: [0, 1, 0],
      kind: "face",
      nodeId: "n1",
      faceIndex: 2,
    };

    const list1 = upsertOrientConstraint([], cFront);
    expect(list1).toHaveLength(1);
    const list2 = upsertOrientConstraint(list1, cTop);
    expect(list2).toHaveLength(2);
    const list3 = upsertOrientConstraint(list2, cBack);
    expect(list3).toHaveLength(2);
    expect(list3[0].direction).toBe("back");
    expect(list3[1].direction).toBe("top");
  });

  it("computes oriented view camera for 1 and 2 constraints", () => {
    const cam = {
      position: [0, 0, 100] as [number, number, number],
      target: [0, 0, 0] as [number, number, number],
      up: [0, 1, 0] as [number, number, number],
    };

    const single = computeOrientedViewCamera(
      [
        {
          direction: "front",
          vector: [1, 0, 0],
          kind: "face",
          nodeId: "n1",
        },
      ],
      cam,
    );
    expect(single).not.toBeNull();
    expect(single!.position[0]).toBeCloseTo(100, 4);
    expect(single!.position[1]).toBeCloseTo(0, 4);
    expect(single!.position[2]).toBeCloseTo(0, 4);

    const twoAxes = computeOrientedViewCamera(
      [
        {
          direction: "front",
          vector: [1, 0, 0],
          kind: "face",
          nodeId: "n1",
        },
        {
          direction: "top",
          vector: [0, 0, 1],
          kind: "face",
          nodeId: "n1",
        },
      ],
      cam,
    );
    expect(twoAxes).not.toBeNull();
    expect(twoAxes!.position[0]).toBeCloseTo(100, 4);
    expect(twoAxes!.up[2]).toBeCloseTo(1, 4);

    const leftBack = computeOrientedViewCamera(
      [
        {
          direction: "left",
          vector: [0, 1, 0],
          kind: "face",
          nodeId: "n1",
        },
        {
          direction: "back",
          vector: [0, 0, 1],
          kind: "face",
          nodeId: "n1",
        },
      ],
      cam,
    );
    expect(leftBack).not.toBeNull();
    expect(leftBack!.position[2]).toBeCloseTo(-100, 4);

    // Non-orthogonal second constraint is Gram-Schmidt orthonormalized
    const nonOrtho = computeOrientedViewCamera(
      [
        {
          direction: "front",
          vector: [0, 0, 1],
          kind: "face",
          nodeId: "n1",
        },
        {
          direction: "top",
          vector: [0, 1, 0.5],
          kind: "face",
          nodeId: "n1",
        },
      ],
      cam,
    );
    expect(nonOrtho).not.toBeNull();
    expect(nonOrtho!.position[2]).toBeCloseTo(100, 4);
    expect(nonOrtho!.up[1]).toBeCloseTo(1, 4);
    expect(nonOrtho!.up[2]).toBeCloseTo(0, 4);
  });

  it("constrains translation to dominant world axis when Shift-locked", () => {
    const start: [number, number, number] = [10, 20, 30];
    const lockX = constrainTranslationToDominantAxis(start, [25, 22, 31]);
    expect(lockX).toEqual({ position: [25, 20, 30], axis: "x" });

    const lockY = constrainTranslationToDominantAxis(start, [11, 5, 28]);
    expect(lockY).toEqual({ position: [10, 5, 30], axis: "y" });

    const lockZ = constrainTranslationToDominantAxis(start, [12, 21, 50]);
    expect(lockZ).toEqual({ position: [10, 20, 50], axis: "z" });
  });

  it("updates multi-selection with single and additive clicks", () => {
    expect(updateMultiSelection(["a"], "b", false)).toEqual(["b"]);
    expect(updateMultiSelection(["a"], "b", true)).toEqual(["a", "b"]);
    expect(updateMultiSelection(["a", "b"], "a", true)).toEqual(["b"]);
    expect(updateMultiSelection(["a", "b"], null, true)).toEqual(["a", "b"]);
    expect(updateMultiSelection(["a", "b"], null, false)).toEqual([]);
  });

  it("isolates multiple selected nodes while keeping their ancestors and descendants", () => {
    const hidden = computeIsolatedHiddenNodeIdsMulti(SAMPLE_NODES, ["n2"]);
    expect(hidden).toEqual(computeIsolatedHiddenNodeIds(SAMPLE_NODES, "n2"));
    const keepAll = computeIsolatedHiddenNodeIdsMulti(SAMPLE_NODES, [
      "n2",
      "n3",
    ]);
    expect(keepAll).toEqual([]);
  });

  it("normalizes and builds 3D display backdrop styles for dark and light themes", () => {
    expect(normalizeGeometryDisplaySettings(null)).toEqual(
      DEFAULT_GEOMETRY_DISPLAY_SETTINGS,
    );
    expect(
      hasCustomGeometryDisplaySettings(DEFAULT_GEOMETRY_DISPLAY_SETTINGS),
    ).toBe(false);
    expect(
      hasCustomGeometryDisplaySettings({
        theme: "light",
        backgroundStyle: "grid",
      }),
    ).toBe(true);

    const darkGrad = buildGeometryBackdropStyle({
      theme: "dark",
      backgroundStyle: "gradient",
    });
    expect(darkGrad.backgroundColor).toBe("#0d0f12");
    expect(darkGrad.backgroundImage).toContain("linear-gradient");

    const lightGrid = buildGeometryBackdropStyle({
      theme: "light",
      backgroundStyle: "grid",
    });
    expect(lightGrid.backgroundColor).toBe("#f1f5f9");
    expect(lightGrid.backgroundSize).toContain("120px 120px");

    const lightDots = buildGeometryBackdropStyle({
      theme: "light",
      backgroundStyle: "dots",
    });
    expect(lightDots.backgroundImage).toContain("radial-gradient");
    expect(lightDots.backgroundSize).toBe("22px 22px");

    const darkSolid = buildGeometryBackdropStyle({
      theme: "dark",
      backgroundStyle: "solid",
    });
    expect(darkSolid.backgroundColor).toBe("#0d0f12");
    expect(darkSolid.backgroundImage).toBe("none");

    const lightSolid = buildGeometryBackdropStyle({
      theme: "light",
      backgroundStyle: "solid",
    });
    expect(lightSolid.backgroundColor).toBe("#f1f5f9");
    expect(lightSolid.backgroundImage).toBe("none");

    for (const preset of GEOMETRY_BACKGROUND_PRESETS) {
      for (const bgStyle of ["solid", "gradient", "grid", "dots"] as const) {
        const style = buildGeometryBackdropStyle({
          theme: preset.id,
          backgroundStyle: bgStyle,
        });
        expect(style.backgroundColor).toBe(preset.solidColor);
        if (bgStyle === "solid") {
          expect(style.backgroundImage).toBe("none");
        } else {
          expect(style.backgroundImage).not.toBe("none");
        }
      }
    }
  });

  it("collects default collapsed parents, ancestors, and descendants (#406)", () => {
    const tree = [
      { id: "root", parentId: null, name: "Root", isAssembly: true, color: [1, 1, 1] as [number, number, number], meshIndex: -1 },
      { id: "sub", parentId: "root", name: "Sub", isAssembly: true, color: [1, 1, 1] as [number, number, number], meshIndex: -1 },
      { id: "p1", parentId: "sub", name: "P1", isAssembly: false, color: [1, 1, 1] as [number, number, number], meshIndex: 0 },
      { id: "p2", parentId: "sub", name: "P2", isAssembly: false, color: [1, 1, 1] as [number, number, number], meshIndex: 1 },
    ];
    expect(collectDefaultCollapsedNodeIds(tree).sort()).toEqual(["root", "sub"]);
    expect(collectAncestorNodeIds(tree, ["p1"]).sort()).toEqual(["root", "sub"]);
    expect(expandNodeIdsWithDescendants(tree, ["sub"]).sort()).toEqual(["p1", "p2", "sub"]);
  });
});

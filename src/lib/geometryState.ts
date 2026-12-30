import type {
  Model3dCameraState,
  Model3dPartTransform,
  Model3dSavedView,
  Model3dSectionPlane,
} from "../types/project";
import type { ParsedModelNode } from "./qmeshParser";

export const CAD_BREP_FORMATS = new Set([
  "step",
  "stp",
  "iges",
  "igs",
  "brep",
]);

export const MESH_WORKER_FORMATS = new Set([
  "glb",
  "gltf",
  "obj",
  "stl",
  "3mf",
]);

export const SUPPORTED_MODEL3D_EXTENSIONS = [
  "step",
  "stp",
  "iges",
  "igs",
  "brep",
  "glb",
  "gltf",
  "obj",
  "stl",
  "3mf",
] as const;

export type Model3dLoaderKind = "occt-qmesh" | "three-mesh";

export type GeometryToolMode =
  | "navigate"
  | "normal-to-face"
  | "orient-view"
  | "move-part";

export type GeometryDisplayMode =
  | "shaded-edges"
  | "shaded"
  | "wireframe"
  | "translucent";

export type StandardViewPreset =
  | "iso"
  | "front"
  | "back"
  | "left"
  | "right"
  | "top"
  | "bottom";

export function classifyModel3dFormat(filenameOrExt: string): Model3dLoaderKind {
  const clean = filenameOrExt.trim().toLowerCase();
  const ext = clean.includes(".") ? clean.split(".").pop() ?? "" : clean;
  if (CAD_BREP_FORMATS.has(ext)) return "occt-qmesh";
  if (MESH_WORKER_FORMATS.has(ext)) return "three-mesh";
  throw new Error(`Unsupported 3D model format: '.${ext}'.`);
}

export function collectDescendantNodeIds(
  nodes: readonly ParsedModelNode[],
  rootId: string,
): string[] {
  const childrenByParent = new Map<string, string[]>();
  for (const node of nodes) {
    if (node.parentId) {
      const list = childrenByParent.get(node.parentId) ?? [];
      list.push(node.id);
      childrenByParent.set(node.parentId, list);
    }
  }
  const result: string[] = [];
  const stack = [rootId];
  while (stack.length > 0) {
    const id = stack.pop()!;
    result.push(id);
    const children = childrenByParent.get(id);
    if (children) {
      for (const childId of children) {
        stack.push(childId);
      }
    }
  }
  return result;
}

export function filterModelTreeNodeIds(
  nodes: readonly ParsedModelNode[],
  query: string,
): Set<string> | null {
  const q = query.trim().toLowerCase();
  if (!q) return null;

  const byId = new Map(nodes.map((n) => [n.id, n]));
  const visible = new Set<string>();

  for (const node of nodes) {
    if (node.name.toLowerCase().includes(q)) {
      let cur: ParsedModelNode | undefined = node;
      while (cur) {
        visible.add(cur.id);
        cur = cur.parentId ? byId.get(cur.parentId) : undefined;
      }
      for (const descId of collectDescendantNodeIds(nodes, node.id)) {
        visible.add(descId);
      }
    }
  }

  return visible;
}

export function computeIsolatedHiddenNodeIds(
  nodes: readonly ParsedModelNode[],
  targetNodeId: string,
): string[] {
  const keep = new Set(collectDescendantNodeIds(nodes, targetNodeId));
  const byId = new Map(nodes.map((n) => [n.id, n]));
  let cur = byId.get(targetNodeId);
  while (cur?.parentId) {
    keep.add(cur.parentId);
    cur = byId.get(cur.parentId);
  }
  return nodes.filter((n) => !keep.has(n.id)).map((n) => n.id);
}

/**
 * Computes deterministic radial explosion offset vectors relative to the assembly center.
 */
export function computeExplodeOffsets(
  partCenters: ReadonlyMap<string, [number, number, number]>,
  assemblyCenter: [number, number, number],
  assemblyRadius: number,
  explodeFactor: number,
): Map<string, [number, number, number]> {
  const offsets = new Map<string, [number, number, number]>();
  const factor = Math.max(0, explodeFactor);
  const scale = Math.max(assemblyRadius, 1e-3) * 0.65 * factor;

  for (const [id, center] of partCenters.entries()) {
    const dx = center[0] - assemblyCenter[0];
    const dy = center[1] - assemblyCenter[1];
    const dz = center[2] - assemblyCenter[2];
    const len = Math.hypot(dx, dy, dz);
    if (len < 1e-5 || factor === 0) {
      offsets.set(id, [0, 0, 0]);
    } else {
      const ratio = (len / Math.max(assemblyRadius, 1e-3)) * scale;
      offsets.set(id, [(dx / len) * ratio, (dy / len) * ratio, (dz / len) * ratio]);
    }
  }
  return offsets;
}

/**
 * Computes a gimbal-safe camera pose looking straight along `-normal` at `hitPoint`.
 */
export function computeNormalToFaceCamera(
  hitPoint: [number, number, number],
  normal: [number, number, number],
  distance: number,
  preferredUp: [number, number, number] = [0, 1, 0],
): Model3dCameraState {
  const nLen = Math.hypot(normal[0], normal[1], normal[2]) || 1;
  const nx = normal[0] / nLen;
  const ny = normal[1] / nLen;
  const nz = normal[2] / nLen;

  const safeDist = Math.max(distance, 1e-2);
  const position: [number, number, number] = [
    hitPoint[0] + nx * safeDist,
    hitPoint[1] + ny * safeDist,
    hitPoint[2] + nz * safeDist,
  ];

  // Choose an up vector not collinear with the view normal
  const pLen = Math.hypot(preferredUp[0], preferredUp[1], preferredUp[2]) || 1;
  let ux = preferredUp[0] / pLen;
  let uy = preferredUp[1] / pLen;
  let uz = preferredUp[2] / pLen;
  const dot = Math.abs(nx * ux + ny * uy + nz * uz);
  if (dot > 0.96) {
    ux = 0;
    uy = 0;
    uz = Math.abs(nz) < 0.9 ? 1 : 0;
    if (uz === 0) {
      ux = 1;
    }
  }

  // Orthonormalize up against normal: up' = normalize(up - (up·n)*n)
  const proj = ux * nx + uy * ny + uz * nz;
  let ox = ux - proj * nx;
  let oy = uy - proj * ny;
  let oz = uz - proj * nz;
  const oLen = Math.hypot(ox, oy, oz) || 1;
  ox /= oLen;
  oy /= oLen;
  oz /= oLen;

  return {
    position,
    target: [hitPoint[0], hitPoint[1], hitPoint[2]],
    up: [ox, oy, oz],
  };
}

export function createSavedViewSnapshot(
  id: string,
  name: string,
  state: {
    camera: Model3dCameraState;
    hiddenNodeIds: string[];
    explodeFactor: number;
    partTransforms: Record<string, Model3dPartTransform>;
    sectionPlane: Model3dSectionPlane | null;
    displayMode?: GeometryDisplayMode;
  },
  nowIso: string = new Date().toISOString(),
): Model3dSavedView {
  return {
    id,
    name: name.trim() || "View",
    createdAt: nowIso,
    camera: state.camera,
    hiddenNodeIds: [...state.hiddenNodeIds],
    explodeFactor: state.explodeFactor,
    partTransforms: { ...state.partTransforms },
    sectionPlane: state.sectionPlane ? { ...state.sectionPlane } : null,
    ...(state.displayMode ? { displayMode: state.displayMode } : {}),
  };
}

function rotateVecAroundAxis(
  v: [number, number, number],
  axis: [number, number, number],
  angle: number,
): [number, number, number] {
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  const [kx, ky, kz] = axis;
  const [vx, vy, vz] = v;
  const dot = kx * vx + ky * vy + kz * vz;
  const cx = ky * vz - kz * vy;
  const cy = kz * vx - kx * vz;
  const cz = kx * vy - ky * vx;
  return [
    vx * c + cx * s + kx * dot * (1 - c),
    vy * c + cy * s + ky * dot * (1 - c),
    vz * c + cz * s + kz * dot * (1 - c),
  ];
}

function normalizeVec(v: [number, number, number]): [number, number, number] {
  const len = Math.hypot(v[0], v[1], v[2]) || 1;
  return [v[0] / len, v[1] / len, v[2] / len];
}

/**
 * Returns true when pointer (x, y) lies in the outer screen-plane roll ring
 * (UG NX style: >= 75% of half-min-dimension from viewport center).
 */
export function isInScreenRollZone(
  x: number,
  y: number,
  width: number,
  height: number,
  threshold = 0.9,
): boolean {
  const halfW = Math.max(width * 0.5, 1);
  const halfH = Math.max(height * 0.5, 1);
  const dx = (x - halfW) / halfW;
  const dy = (y - halfH) / halfH;
  return Math.hypot(dx, dy) >= threshold;
}

/**
 * Free CAD trackball rotation around an arbitrary 3D pivot (mouse-down hit point)
 * without Y-up gimbal lock.
 */
export function rotateCameraAroundPivot(
  camera: {
    position: [number, number, number];
    target: [number, number, number];
    up: [number, number, number];
  },
  pivot: [number, number, number],
  yawDeltaRad: number,
  pitchDeltaRad: number,
): {
  position: [number, number, number];
  target: [number, number, number];
  up: [number, number, number];
} {
  const viewDir = normalizeVec([
    camera.target[0] - camera.position[0],
    camera.target[1] - camera.position[1],
    camera.target[2] - camera.position[2],
  ]);
  const up0 = normalizeVec(camera.up);
  // right = normalize(viewDir x up)
  const right0 = normalizeVec([
    viewDir[1] * up0[2] - viewDir[2] * up0[1],
    viewDir[2] * up0[0] - viewDir[0] * up0[2],
    viewDir[0] * up0[1] - viewDir[1] * up0[0],
  ]);
  const orthoUp = normalizeVec([
    right0[1] * viewDir[2] - right0[2] * viewDir[1],
    right0[2] * viewDir[0] - right0[0] * viewDir[2],
    right0[0] * viewDir[1] - right0[1] * viewDir[0],
  ]);

  const applyRot = (pt: [number, number, number]): [number, number, number] => {
    const rel: [number, number, number] = [
      pt[0] - pivot[0],
      pt[1] - pivot[1],
      pt[2] - pivot[2],
    ];
    const r1 = rotateVecAroundAxis(rel, orthoUp, yawDeltaRad);
    const r2 = rotateVecAroundAxis(r1, right0, pitchDeltaRad);
    return [pivot[0] + r2[0], pivot[1] + r2[1], pivot[2] + r2[2]];
  };

  const nextPos = applyRot(camera.position);
  const nextTarget = applyRot(camera.target);
  const up1 = rotateVecAroundAxis(orthoUp, orthoUp, yawDeltaRad);
  const nextUp = normalizeVec(rotateVecAroundAxis(up1, right0, pitchDeltaRad));

  return { position: nextPos, target: nextTarget, up: nextUp };
}

/**
 * UG NX style screen-plane roll: rotates camera position, target, and up
 * around the view axis passing through `pivot`.
 */
export function rollCameraAroundViewAxis(
  camera: {
    position: [number, number, number];
    target: [number, number, number];
    up: [number, number, number];
  },
  pivot: [number, number, number],
  deltaAngleRad: number,
): {
  position: [number, number, number];
  target: [number, number, number];
  up: [number, number, number];
} {
  const viewAxis = normalizeVec([
    camera.target[0] - camera.position[0],
    camera.target[1] - camera.position[1],
    camera.target[2] - camera.position[2],
  ]);
  const relPos: [number, number, number] = [
    camera.position[0] - pivot[0],
    camera.position[1] - pivot[1],
    camera.position[2] - pivot[2],
  ];
  const relTarget: [number, number, number] = [
    camera.target[0] - pivot[0],
    camera.target[1] - pivot[1],
    camera.target[2] - pivot[2],
  ];
  const rPos = rotateVecAroundAxis(relPos, viewAxis, deltaAngleRad);
  const rTarget = rotateVecAroundAxis(relTarget, viewAxis, deltaAngleRad);
  const nextUp = normalizeVec(
    rotateVecAroundAxis(normalizeVec(camera.up), viewAxis, deltaAngleRad),
  );

  return {
    position: [pivot[0] + rPos[0], pivot[1] + rPos[1], pivot[2] + rPos[2]],
    target: [pivot[0] + rTarget[0], pivot[1] + rTarget[1], pivot[2] + rTarget[2]],
    up: nextUp,
  };
}

/**
 * Rotates camera position, target, and up around a world coordinate axis (X/Y/Z)
 * passing through `pivot` by `angleDeg` (positive or negative degrees).
 */
export function rotateCameraAroundWorldAxis(
  camera: {
    position: [number, number, number];
    target: [number, number, number];
    up: [number, number, number];
  },
  pivot: [number, number, number],
  axis: "x" | "y" | "z",
  angleDeg: number,
): {
  position: [number, number, number];
  target: [number, number, number];
  up: [number, number, number];
} {
  const rad = (angleDeg * Math.PI) / 180;
  const worldAxis: [number, number, number] =
    axis === "x" ? [1, 0, 0] : axis === "y" ? [0, 1, 0] : [0, 0, 1];
  const relPos: [number, number, number] = [
    camera.position[0] - pivot[0],
    camera.position[1] - pivot[1],
    camera.position[2] - pivot[2],
  ];
  const relTarget: [number, number, number] = [
    camera.target[0] - pivot[0],
    camera.target[1] - pivot[1],
    camera.target[2] - pivot[2],
  ];
  const rPos = rotateVecAroundAxis(relPos, worldAxis, rad);
  const rTarget = rotateVecAroundAxis(relTarget, worldAxis, rad);
  const nextUp = normalizeVec(
    rotateVecAroundAxis(normalizeVec(camera.up), worldAxis, rad),
  );
  return {
    position: [pivot[0] + rPos[0], pivot[1] + rPos[1], pivot[2] + rPos[2]],
    target: [pivot[0] + rTarget[0], pivot[1] + rTarget[1], pivot[2] + rTarget[2]],
    up: nextUp,
  };
}

export type GeometrySelectionFilter =
  | "auto"
  | "body"
  | "face"
  | "edge"
  | "vertex";

export type GeometryPickedEntity =
  | {
      kind: "face";
      nodeId: string;
      faceIndex: number;
      triangleCount: number;
    }
  | {
      kind: "edge";
      nodeId: string;
      start: [number, number, number];
      end: [number, number, number];
      length: number;
    }
  | {
      kind: "vertex";
      nodeId: string;
      position: [number, number, number];
    };

export interface NearestEdgeMatch {
  start: [number, number, number];
  end: [number, number, number];
  length: number;
  distance: number;
}

export interface NearestVertexMatch {
  position: [number, number, number];
  distance: number;
}

export function findNearestEdgeSegment(
  edgePositions: Float32Array,
  point: [number, number, number],
  maxDistance?: number,
): NearestEdgeMatch | null {
  if (edgePositions.length < 6) return null;
  let bestDistSq =
    maxDistance !== undefined ? maxDistance * maxDistance : Infinity;
  let bestIndex = -1;

  const px = point[0];
  const py = point[1];
  const pz = point[2];

  for (let i = 0; i + 5 < edgePositions.length; i += 6) {
    const ax = edgePositions[i];
    const ay = edgePositions[i + 1];
    const az = edgePositions[i + 2];
    const bx = edgePositions[i + 3];
    const by = edgePositions[i + 4];
    const bz = edgePositions[i + 5];

    const abx = bx - ax;
    const aby = by - ay;
    const abz = bz - az;
    const lenSq = abx * abx + aby * aby + abz * abz;
    let t = 0;
    if (lenSq > 1e-12) {
      t = ((px - ax) * abx + (py - ay) * aby + (pz - az) * abz) / lenSq;
      if (t < 0) t = 0;
      else if (t > 1) t = 1;
    }

    const cx = ax + t * abx;
    const cy = ay + t * aby;
    const cz = az + t * abz;
    const dx = px - cx;
    const dy = py - cy;
    const dz = pz - cz;
    const distSq = dx * dx + dy * dy + dz * dz;
    if (distSq <= bestDistSq) {
      bestDistSq = distSq;
      bestIndex = i;
    }
  }

  if (bestIndex < 0) return null;
  const start: [number, number, number] = [
    edgePositions[bestIndex],
    edgePositions[bestIndex + 1],
    edgePositions[bestIndex + 2],
  ];
  const end: [number, number, number] = [
    edgePositions[bestIndex + 3],
    edgePositions[bestIndex + 4],
    edgePositions[bestIndex + 5],
  ];
  const length = Math.hypot(
    end[0] - start[0],
    end[1] - start[1],
    end[2] - start[2],
  );
  return {
    start,
    end,
    length,
    distance: Math.sqrt(bestDistSq),
  };
}

export function findNearestVertex(
  positions: Float32Array,
  point: [number, number, number],
  maxDistance?: number,
): NearestVertexMatch | null {
  if (positions.length < 3) return null;
  let bestDistSq =
    maxDistance !== undefined ? maxDistance * maxDistance : Infinity;
  let bestIndex = -1;

  const px = point[0];
  const py = point[1];
  const pz = point[2];

  for (let i = 0; i + 2 < positions.length; i += 3) {
    const dx = px - positions[i];
    const dy = py - positions[i + 1];
    const dz = pz - positions[i + 2];
    const distSq = dx * dx + dy * dy + dz * dz;
    if (distSq <= bestDistSq) {
      bestDistSq = distSq;
      bestIndex = i;
    }
  }

  if (bestIndex < 0) return null;
  return {
    position: [
      positions[bestIndex],
      positions[bestIndex + 1],
      positions[bestIndex + 2],
    ],
    distance: Math.sqrt(bestDistSq),
  };
}

export type OrientDirection =
  | "front"
  | "back"
  | "left"
  | "right"
  | "top"
  | "bottom";

export interface OrientConstraint {
  direction: OrientDirection;
  /** World-space unit vector (face normal or edge tangent) */
  vector: [number, number, number];
  kind: "face" | "edge";
  nodeId: string;
  faceIndex?: number;
}

export function orientDirectionAxis(dir: OrientDirection): "x" | "y" | "z" {
  if (dir === "left" || dir === "right") return "x";
  if (dir === "top" || dir === "bottom") return "y";
  return "z";
}

export function upsertOrientConstraint(
  existing: readonly OrientConstraint[],
  next: OrientConstraint,
): OrientConstraint[] {
  const nextAxis = orientDirectionAxis(next.direction);
  const idx = existing.findIndex(
    (c) => orientDirectionAxis(c.direction) === nextAxis,
  );
  if (idx >= 0) {
    const copy = [...existing];
    copy[idx] = next;
    return copy;
  }
  return [...existing, next];
}

function dotVec3(
  a: [number, number, number],
  b: [number, number, number],
): number {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
}

function crossVec3(
  a: [number, number, number],
  b: [number, number, number],
): [number, number, number] {
  return [
    a[1] * b[2] - a[2] * b[1],
    a[2] * b[0] - a[0] * b[2],
    a[0] * b[1] - a[1] * b[0],
  ];
}

function projectOrthogonal(
  v: [number, number, number],
  normal: [number, number, number],
  fallbacks: readonly [number, number, number][],
): [number, number, number] {
  const tryProject = (
    cand: [number, number, number],
  ): [number, number, number] | null => {
    const d = dotVec3(cand, normal);
    const p: [number, number, number] = [
      cand[0] - d * normal[0],
      cand[1] - d * normal[1],
      cand[2] - d * normal[2],
    ];
    const len = Math.hypot(p[0], p[1], p[2]);
    if (len < 1e-4) return null;
    return [p[0] / len, p[1] / len, p[2] / len];
  };
  const direct = tryProject(v);
  if (direct) return direct;
  for (const fb of fallbacks) {
    const res = tryProject(fb);
    if (res) return res;
  }
  return [0, 1, 0];
}

function signedConstraintVector(c: OrientConstraint): {
  axis: "x" | "y" | "z";
  vec: [number, number, number];
} {
  const v = normalizeVec(c.vector);
  const sign =
    c.direction === "back" || c.direction === "left" || c.direction === "bottom"
      ? -1
      : 1;
  return {
    axis: orientDirectionAxis(c.direction),
    vec: [v[0] * sign, v[1] * sign, v[2] * sign],
  };
}

export function computeOrientedViewCamera(
  constraints: readonly OrientConstraint[],
  currentCamera: {
    position: [number, number, number];
    target: [number, number, number];
    up: [number, number, number];
  },
): Model3dCameraState | null {
  if (constraints.length === 0) return null;

  const dx = currentCamera.position[0] - currentCamera.target[0];
  const dy = currentCamera.position[1] - currentCamera.target[1];
  const dz = currentCamera.position[2] - currentCamera.target[2];
  const dist = Math.max(Math.hypot(dx, dy, dz), 1e-3);
  const curFront: [number, number, number] = [dx / dist, dy / dist, dz / dist];
  const curUp = normalizeVec(currentCamera.up);

  const primary = signedConstraintVector(constraints[0]);
  const secondaryRaw = constraints
    .slice(1)
    .map(signedConstraintVector)
    .find(
      (s) =>
        s.axis !== primary.axis &&
        Math.abs(dotVec3(primary.vec, s.vec)) < 0.999,
    );

  const axes: Partial<Record<"x" | "y" | "z", [number, number, number]>> = {
    [primary.axis]: primary.vec,
  };

  if (secondaryRaw) {
    const d = dotVec3(secondaryRaw.vec, primary.vec);
    axes[secondaryRaw.axis] = normalizeVec([
      secondaryRaw.vec[0] - d * primary.vec[0],
      secondaryRaw.vec[1] - d * primary.vec[1],
      secondaryRaw.vec[2] - d * primary.vec[2],
    ]);
    if (!axes.x && axes.y && axes.z) {
      axes.x = normalizeVec(crossVec3(axes.y, axes.z));
    } else if (!axes.y && axes.z && axes.x) {
      axes.y = normalizeVec(crossVec3(axes.z, axes.x));
    } else if (!axes.z && axes.x && axes.y) {
      axes.z = normalizeVec(crossVec3(axes.x, axes.y));
    }
  } else if (primary.axis === "z") {
    const F = primary.vec;
    const U = projectOrthogonal(curUp, F, [
      [0, 1, 0],
      [1, 0, 0],
      [0, 0, 1],
    ]);
    axes.z = F;
    axes.y = U;
  } else if (primary.axis === "y") {
    const U = primary.vec;
    const F = projectOrthogonal(curFront, U, [
      [0, 0, 1],
      [1, 0, 0],
      [0, 1, 0],
    ]);
    axes.y = U;
    axes.z = F;
  } else {
    const R = primary.vec;
    const U = projectOrthogonal(curUp, R, [
      [0, 1, 0],
      [0, 0, 1],
      [1, 0, 0],
    ]);
    axes.x = R;
    axes.y = U;
    axes.z = normalizeVec(crossVec3(R, U));
  }

  const finalFront = axes.z ?? curFront;
  const finalUp = axes.y ?? curUp;

  return {
    position: [
      currentCamera.target[0] + finalFront[0] * dist,
      currentCamera.target[1] + finalFront[1] * dist,
      currentCamera.target[2] + finalFront[2] * dist,
    ],
    target: [...currentCamera.target],
    up: finalUp,
  };
}

export function constrainTranslationToDominantAxis(
  start: [number, number, number],
  current: [number, number, number],
): { position: [number, number, number]; axis: "x" | "y" | "z" } {
  const dx = current[0] - start[0];
  const dy = current[1] - start[1];
  const dz = current[2] - start[2];
  const ax = Math.abs(dx);
  const ay = Math.abs(dy);
  const az = Math.abs(dz);

  if (ax >= ay && ax >= az) {
    return { position: [current[0], start[1], start[2]], axis: "x" };
  }
  if (ay >= ax && ay >= az) {
    return { position: [start[0], current[1], start[2]], axis: "y" };
  }
  return { position: [start[0], start[1], current[2]], axis: "z" };
}

export function updateMultiSelection(
  current: readonly string[],
  clickedId: string | null,
  additive: boolean,
): string[] {
  if (!clickedId) {
    return additive ? [...current] : [];
  }
  if (!additive) {
    return [clickedId];
  }
  if (current.includes(clickedId)) {
    return current.filter((id) => id !== clickedId);
  }
  return [...current, clickedId];
}

export function computeIsolatedHiddenNodeIdsMulti(
  nodes: readonly ParsedModelNode[],
  targetNodeIds: readonly string[],
): string[] {
  if (targetNodeIds.length === 0) return [];
  const keep = new Set<string>();
  const byId = new Map(nodes.map((n) => [n.id, n]));
  for (const targetId of targetNodeIds) {
    for (const id of collectDescendantNodeIds(nodes, targetId)) {
      keep.add(id);
    }
    let cur = byId.get(targetId);
    while (cur?.parentId) {
      keep.add(cur.parentId);
      cur = byId.get(cur.parentId);
    }
  }
  return nodes.filter((n) => !keep.has(n.id)).map((n) => n.id);
}

export function collectDefaultCollapsedNodeIds(
  nodes: readonly ParsedModelNode[],
): string[] {
  const parents = new Set<string>();
  for (const node of nodes) {
    if (node.parentId) {
      parents.add(node.parentId);
    }
  }
  return Array.from(parents);
}

export function collectAncestorNodeIds(
  nodes: readonly ParsedModelNode[],
  targetIds: readonly string[],
): string[] {
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const ancestors = new Set<string>();
  for (const targetId of targetIds) {
    let cur = byId.get(targetId);
    while (cur?.parentId) {
      ancestors.add(cur.parentId);
      cur = byId.get(cur.parentId);
    }
  }
  return Array.from(ancestors);
}

export function expandNodeIdsWithDescendants(
  nodes: readonly ParsedModelNode[],
  targetIds: readonly string[],
): string[] {
  const expanded = new Set<string>();
  for (const id of targetIds) {
    for (const desc of collectDescendantNodeIds(nodes, id)) {
      expanded.add(desc);
    }
  }
  return Array.from(expanded);
}

export type GeometryBackgroundTheme =
  | "dark"
  | "light"
  | "slate"
  | "steel"
  | "midnight"
  | "warm";
export type GeometryBackgroundStyle = "gradient" | "solid" | "grid" | "dots";

export interface GeometryBackgroundPreset {
  id: GeometryBackgroundTheme;
  swatch: string;
  solidColor: string;
  gradientImage: string;
  isLight: boolean;
}

export const GEOMETRY_BACKGROUND_PRESETS: readonly GeometryBackgroundPreset[] = [
  {
    id: "dark",
    swatch: "#0d0f12",
    solidColor: "#0d0f12",
    gradientImage:
      "linear-gradient(180deg, #171b22 0%, #0d0f12 62%, #090b0e 100%)",
    isLight: false,
  },
  {
    id: "slate",
    swatch: "#1e293b",
    solidColor: "#1e293b",
    gradientImage:
      "linear-gradient(180deg, #334155 0%, #1e293b 58%, #0f172a 100%)",
    isLight: false,
  },
  {
    id: "steel",
    swatch: "#475569",
    solidColor: "#475569",
    gradientImage:
      "linear-gradient(180deg, #64748b 0%, #475569 55%, #334155 100%)",
    isLight: false,
  },
  {
    id: "midnight",
    swatch: "#0f172a",
    solidColor: "#0f172a",
    gradientImage:
      "linear-gradient(180deg, #1e3a5f 0%, #0f172a 60%, #020617 100%)",
    isLight: false,
  },
  {
    id: "light",
    swatch: "#f1f5f9",
    solidColor: "#f1f5f9",
    gradientImage:
      "linear-gradient(180deg, #dde4ee 0%, #f1f5f9 55%, #e2e8f0 100%)",
    isLight: true,
  },
  {
    id: "warm",
    swatch: "#ebe6dc",
    solidColor: "#ebe6dc",
    gradientImage:
      "linear-gradient(180deg, #f5f2eb 0%, #ebe6dc 58%, #dcd4c6 100%)",
    isLight: true,
  },
];

const BACKGROUND_PRESET_MAP = new Map<
  GeometryBackgroundTheme,
  GeometryBackgroundPreset
>(GEOMETRY_BACKGROUND_PRESETS.map((p) => [p.id, p]));

export interface GeometryDisplaySettings {
  theme: GeometryBackgroundTheme;
  backgroundStyle: GeometryBackgroundStyle;
}

export const DEFAULT_GEOMETRY_DISPLAY_SETTINGS: GeometryDisplaySettings = {
  theme: "dark",
  backgroundStyle: "solid",
};

export function normalizeGeometryDisplaySettings(
  raw?: Partial<GeometryDisplaySettings> | null,
): GeometryDisplaySettings {
  const theme: GeometryBackgroundTheme =
    raw?.theme && BACKGROUND_PRESET_MAP.has(raw.theme) ? raw.theme : "dark";
  const backgroundStyle: GeometryBackgroundStyle =
    raw?.backgroundStyle === "gradient" ||
    raw?.backgroundStyle === "grid" ||
    raw?.backgroundStyle === "dots"
      ? raw.backgroundStyle
      : "solid";
  return { theme, backgroundStyle };
}

export function hasCustomGeometryDisplaySettings(
  settings: GeometryDisplaySettings,
): boolean {
  return (
    settings.theme !== DEFAULT_GEOMETRY_DISPLAY_SETTINGS.theme ||
    settings.backgroundStyle !==
      DEFAULT_GEOMETRY_DISPLAY_SETTINGS.backgroundStyle
  );
}

export function buildGeometryBackdropStyle(
  settings: GeometryDisplaySettings,
): {
  backgroundColor: string;
  backgroundImage: string;
  backgroundSize?: string;
} {
  const normalized = normalizeGeometryDisplaySettings(settings);
  const preset =
    BACKGROUND_PRESET_MAP.get(normalized.theme) ??
    GEOMETRY_BACKGROUND_PRESETS[0];

  if (normalized.backgroundStyle === "solid") {
    return {
      backgroundColor: preset.solidColor,
      backgroundImage: "none",
    };
  }

  if (normalized.backgroundStyle === "gradient") {
    return {
      backgroundColor: preset.solidColor,
      backgroundImage: preset.gradientImage,
    };
  }

  const majorLine = preset.isLight
    ? "rgba(15, 23, 42, 0.11)"
    : "rgba(255, 255, 255, 0.085)";
  const minorLine = preset.isLight
    ? "rgba(15, 23, 42, 0.055)"
    : "rgba(255, 255, 255, 0.038)";
  const dotColor = preset.isLight
    ? "rgba(15, 23, 42, 0.18)"
    : "rgba(255, 255, 255, 0.15)";

  if (normalized.backgroundStyle === "grid") {
    return {
      backgroundColor: preset.solidColor,
      backgroundImage: `linear-gradient(to right, ${majorLine} 1px, transparent 1px), linear-gradient(to bottom, ${majorLine} 1px, transparent 1px), linear-gradient(to right, ${minorLine} 1px, transparent 1px), linear-gradient(to bottom, ${minorLine} 1px, transparent 1px)`,
      backgroundSize: "120px 120px, 120px 120px, 24px 24px, 24px 24px",
    };
  }

  return {
    backgroundColor: preset.solidColor,
    backgroundImage: `radial-gradient(circle, ${dotColor} 1px, transparent 1px)`,
    backgroundSize: "22px 22px",
  };
}

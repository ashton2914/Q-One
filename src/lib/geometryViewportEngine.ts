import * as THREE from "three";
import { TransformControls } from "three/examples/jsm/controls/TransformControls.js";
import type {
  Model3dCameraState,
  Model3dPartTransform,
  Model3dSavedView,
  Model3dSectionPlane,
} from "../types/project";
import {
  computeExplodeOffsets,
  computeNormalToFaceCamera,
  computeOrientedViewCamera,
  constrainTranslationToDominantAxis,
  findNearestEdgeSegment,
  findNearestVertex,
  isInScreenRollZone,
  rollCameraAroundViewAxis,
  rotateCameraAroundPivot,
  rotateCameraAroundWorldAxis,
  updateMultiSelection,
  type GeometryDisplayMode,
  type GeometryPickedEntity,
  type GeometrySelectionFilter,
  type GeometryToolMode,
  type OrientConstraint,
  type StandardViewPreset,
} from "./geometryState";
import type { ParsedBrepFace, ParsedModel3D } from "./qmeshParser";

export interface GeometryViewportCallbacks {
  onSelectNodes?: (nodeIds: string[]) => void;
  onPickEntity?: (entity: GeometryPickedEntity | null) => void;
  onOrientPick?: (pick: Omit<OrientConstraint, "direction">) => void;
  onToolModeAutoReset?: (nextMode: GeometryToolMode) => void;
  onPartTransformChange?: (
    nodeId: string,
    transform: Model3dPartTransform,
  ) => void;
  onSectionPlaneChange?: (plane: Model3dSectionPlane | null) => void;
}

interface PartEntry {
  nodeId: string;
  group: THREE.Group;
  mesh: THREE.Mesh;
  material: THREE.MeshStandardMaterial;
  baseColor: THREE.Color;
  hasVertexColors: boolean;
  isSolid: boolean;
  stencilGroup: THREE.Group | null;
  stencilBackMat: THREE.MeshBasicMaterial | null;
  stencilFrontMat: THREE.MeshBasicMaterial | null;
  capMesh: THREE.Mesh | null;
  capMaterial: THREE.MeshStandardMaterial | null;
  edges: THREE.LineSegments | null;
  edgeMaterial: THREE.LineBasicMaterial | null;
  edgePositions: Float32Array;
  localCenter: THREE.Vector3;
  brepFaces: ParsedBrepFace[];
  manualOffset: THREE.Vector3;
  manualQuat: THREE.Quaternion;
  explodeOffset: THREE.Vector3;
}

type DragAction = "none" | "orbit" | "roll" | "pan";

export class GeometryViewportEngine {
  private container: HTMLElement;
  private callbacks: GeometryViewportCallbacks;
  private scene: THREE.Scene;
  private perspectiveCamera: THREE.PerspectiveCamera;
  private orthoCamera: THREE.OrthographicCamera;
  private projection: "orthographic" | "perspective" = "orthographic";
  private target = new THREE.Vector3(0, 0, 0);
  private renderer: THREE.WebGLRenderer;
  private transformControls: TransformControls;
  private transformHelper: THREE.Object3D;
  private rootGroup: THREE.Group;
  private sectionPlane = new THREE.Plane(new THREE.Vector3(1, 0, 0), 0);
  private sectionHelperMesh: THREE.Mesh;
  private sectionState: Model3dSectionPlane | null = null;
  private pivotMarker: THREE.Mesh;
  private faceHighlightMesh: THREE.Mesh;
  private edgeHighlightLine: THREE.LineSegments;
  private vertexHighlightMesh: THREE.Mesh;
  private pickedEntity: GeometryPickedEntity | null = null;

  private partsByNodeId = new Map<string, PartEntry>();
  private pickableMeshes: THREE.Mesh[] = [];
  private assemblyCenter = new THREE.Vector3(0, 0, 0);
  private assemblyRadius = 50;
  private bboxMin = new THREE.Vector3(-10, -10, -10);
  private bboxMax = new THREE.Vector3(10, 10, 10);

  private selectedNodeIds: string[] = [];
  private multiTransformPivot = new THREE.Group();
  private hiddenNodeIds = new Set<string>();
  private explodeFactor = 0;
  private displayMode: GeometryDisplayMode = "shaded-edges";
  private partColorOverrides: Record<string, string> = {};
  private initialHiddenNodeIds: string[] = [];
  private embeddedViews: Model3dSavedView[] = [];
  private capPlaneGeometry = new THREE.PlaneGeometry(1, 1);
  private toolMode: GeometryToolMode = "navigate";
  private selectionFilter: GeometrySelectionFilter = "auto";
  private gizmoMode: "translate" | "rotate" = "translate";

  private raycaster = new THREE.Raycaster();
  private dragAction: DragAction = "none";
  private baseDragAction: DragAction = "none";
  private dragButton: number | null = null;
  private activePivot = new THREE.Vector3(0, 0, 0);
  private pointerDownPos: { x: number; y: number } | null = null;
  private lastPointerPos: { x: number; y: number } | null = null;
  private activePointerId: number | null = null;
  private isDraggingGizmo = false;
  private shiftKeyDown = false;
  private gizmoDragStartPos: THREE.Vector3 | null = null;
  private gizmoDragStartQuat: THREE.Quaternion | null = null;
  private multiDragSnapshots: Array<{
    part: PartEntry;
    startPos: THREE.Vector3;
    startQuat: THREE.Quaternion;
  }> = [];
  private rafId: number | null = null;
  private resizeObserver: ResizeObserver;
  private animCancel: (() => void) | null = null;
  private orientationListeners = new Set<
    (quat: [number, number, number, number]) => void
  >();
  private disposed = false;

  constructor(
    container: HTMLElement,
    callbacks: GeometryViewportCallbacks = {},
  ) {
    this.container = container;
    this.callbacks = callbacks;

    this.scene = new THREE.Scene();
    this.scene.background = null;

    const width = Math.max(container.clientWidth, 1);
    const height = Math.max(container.clientHeight, 1);
    const aspect = width / height;
    this.perspectiveCamera = new THREE.PerspectiveCamera(42, aspect, 0.1, 100000);
    this.perspectiveCamera.position.set(120, 90, 120);

    const halfH = 60;
    this.orthoCamera = new THREE.OrthographicCamera(
      -halfH * aspect,
      halfH * aspect,
      halfH,
      -halfH,
      -100000,
      100000,
    );
    this.orthoCamera.position.set(120, 90, 120);

    this.renderer = new THREE.WebGLRenderer({
      antialias: true,
      alpha: true,
      stencil: true,
      powerPreference: "high-performance",
    });
    this.renderer.setClearColor(0x000000, 0);
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.setSize(width, height);
    this.renderer.localClippingEnabled = true;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05;
    container.appendChild(this.renderer.domElement);

    // CAD Studio 3-point + hemisphere lighting
    const hemi = new THREE.HemisphereLight(0xf1f5f9, 0x334155, 0.85);
    this.scene.add(hemi);

    const keyLight = new THREE.DirectionalLight(0xffffff, 1.15);
    keyLight.position.set(1.5, 2.2, 1.8);
    this.scene.add(keyLight);

    const fillLight = new THREE.DirectionalLight(0xdbeafe, 0.55);
    fillLight.position.set(-2.0, 0.8, -1.2);
    this.scene.add(fillLight);

    const rimLight = new THREE.DirectionalLight(0xe2e8f0, 0.45);
    rimLight.position.set(0.0, -1.8, -1.5);
    this.scene.add(rimLight);

    this.rootGroup = new THREE.Group();
    this.rootGroup.add(this.multiTransformPivot);
    this.scene.add(this.rootGroup);

    // Translucent section plane visualizer
    const planeGeom = new THREE.PlaneGeometry(1, 1);
    const planeMat = new THREE.MeshBasicMaterial({
      color: 0x3b82f6,
      transparent: true,
      opacity: 0.12,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    this.sectionHelperMesh = new THREE.Mesh(planeGeom, planeMat);
    this.sectionHelperMesh.visible = false;
    this.scene.add(this.sectionHelperMesh);

    // Subtle 3D rotation pivot marker shown while orbiting/rolling
    const pivotGeom = new THREE.SphereGeometry(1, 16, 12);
    const pivotMat = new THREE.MeshBasicMaterial({
      color: 0x60a5fa,
      depthTest: false,
      transparent: true,
      opacity: 0.9,
    });
    this.pivotMarker = new THREE.Mesh(pivotGeom, pivotMat);
    this.pivotMarker.visible = false;
    this.pivotMarker.renderOrder = 999;
    this.scene.add(this.pivotMarker);

    // Selection filter highlight overlays (Face, Edge, Vertex)
    this.faceHighlightMesh = new THREE.Mesh(
      new THREE.BufferGeometry(),
      new THREE.MeshBasicMaterial({
        color: 0x38bdf8,
        transparent: true,
        opacity: 0.52,
        side: THREE.DoubleSide,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -4,
        polygonOffsetUnits: -4,
      }),
    );
    this.faceHighlightMesh.visible = false;
    this.faceHighlightMesh.renderOrder = 10;
    this.scene.add(this.faceHighlightMesh);

    this.edgeHighlightLine = new THREE.LineSegments(
      new THREE.BufferGeometry(),
      new THREE.LineBasicMaterial({
        color: 0xf59e0b,
        depthTest: false,
        transparent: true,
        opacity: 0.95,
      }),
    );
    this.edgeHighlightLine.visible = false;
    this.edgeHighlightLine.renderOrder = 998;
    this.scene.add(this.edgeHighlightLine);

    this.vertexHighlightMesh = new THREE.Mesh(
      new THREE.SphereGeometry(1, 14, 10),
      new THREE.MeshBasicMaterial({
        color: 0x10b981,
        depthTest: false,
        transparent: true,
        opacity: 0.95,
      }),
    );
    this.vertexHighlightMesh.visible = false;
    this.vertexHighlightMesh.renderOrder = 999;
    this.scene.add(this.vertexHighlightMesh);

    this.transformControls = new TransformControls(
      this.camera,
      this.renderer.domElement,
    );
    this.transformControls.setSize(0.85);
    this.transformHelper = this.transformControls.getHelper();
    this.transformHelper.visible = false;
    this.scene.add(this.transformHelper);

    this.transformControls.addEventListener("dragging-changed", (ev) => {
      this.isDraggingGizmo = Boolean((ev as { value?: boolean }).value);
      if (this.isDraggingGizmo) {
        this.resetDragState();
        const obj = this.transformControls.object;
        this.gizmoDragStartPos = obj ? obj.position.clone() : null;
        this.gizmoDragStartQuat = obj ? obj.quaternion.clone() : null;
        this.multiDragSnapshots =
          obj === this.multiTransformPivot
            ? this.getActiveTransformParts().map((p) => ({
                part: p,
                startPos: p.group.position.clone(),
                startQuat: p.group.quaternion.clone(),
              }))
            : [];
      } else {
        this.gizmoDragStartPos = null;
        this.gizmoDragStartQuat = null;
        this.multiDragSnapshots = [];
        for (const p of this.getActiveTransformParts()) {
          this.syncPartTransformFromGroup(p);
        }
        this.updateTransformAttachment();
      }
    });

    this.transformControls.addEventListener("objectChange", () => {
      const obj = this.transformControls.object;
      if (!obj) return;

      if (
        this.isDraggingGizmo &&
        this.gizmoMode === "translate" &&
        this.shiftKeyDown &&
        this.gizmoDragStartPos
      ) {
        const constrained = constrainTranslationToDominantAxis(
          [
            this.gizmoDragStartPos.x,
            this.gizmoDragStartPos.y,
            this.gizmoDragStartPos.z,
          ],
          [obj.position.x, obj.position.y, obj.position.z],
        );
        obj.position.set(...constrained.position);
      }

      if (
        obj === this.multiTransformPivot &&
        this.gizmoDragStartPos &&
        this.gizmoDragStartQuat
      ) {
        const deltaPos = new THREE.Vector3().subVectors(
          obj.position,
          this.gizmoDragStartPos,
        );
        const deltaQuat = obj.quaternion
          .clone()
          .multiply(this.gizmoDragStartQuat.clone().invert());
        for (const snap of this.multiDragSnapshots) {
          const rel = snap.startPos
            .clone()
            .sub(this.gizmoDragStartPos)
            .applyQuaternion(deltaQuat);
          snap.part.group.position
            .copy(this.gizmoDragStartPos)
            .add(rel)
            .add(deltaPos);
          snap.part.group.quaternion
            .copy(deltaQuat)
            .multiply(snap.startQuat);
          this.syncPartTransformFromGroup(snap.part);
        }
      } else {
        const active = this.getActiveTransformParts();
        if (active.length === 1 && active[0].group === obj) {
          this.syncPartTransformFromGroup(active[0]);
        }
      }
    });

    const dom = this.renderer.domElement;
    dom.addEventListener("pointerdown", this.handlePointerDown);
    dom.addEventListener("pointermove", this.handlePointerMove);
    dom.addEventListener("pointerup", this.handlePointerUp);
    dom.addEventListener("pointercancel", this.handlePointerCancel);
    dom.addEventListener("wheel", this.handleWheel, { passive: false });
    dom.addEventListener("contextmenu", this.handleContextMenu);
    window.addEventListener("keydown", this.handleKeyDown);
    window.addEventListener("keyup", this.handleKeyUp);
    window.addEventListener("blur", this.handleWindowBlur);

    this.resizeObserver = new ResizeObserver(() => this.handleResize());
    this.resizeObserver.observe(container);

    this.syncCameraLookAt();
    this.startLoop();
  }

  private get camera(): THREE.PerspectiveCamera | THREE.OrthographicCamera {
    return this.projection === "orthographic"
      ? this.orthoCamera
      : this.perspectiveCamera;
  }

  private syncCameraLookAt() {
    this.perspectiveCamera.lookAt(this.target);
    this.orthoCamera.lookAt(this.target);
    this.updateVertexHighlightScale();
    if (this.orientationListeners.size > 0) {
      const q = this.camera.quaternion;
      const tuple: [number, number, number, number] = [q.x, q.y, q.z, q.w];
      for (const listener of this.orientationListeners) {
        listener(tuple);
      }
    }
  }

  subscribeOrientation(
    listener: (quat: [number, number, number, number]) => void,
  ): () => void {
    this.orientationListeners.add(listener);
    const q = this.camera.quaternion;
    listener([q.x, q.y, q.z, q.w]);
    return () => {
      this.orientationListeners.delete(listener);
    };
  }

  rotateByAxisAngle(axis: "x" | "y" | "z", angleDeg: number) {
    if (!Number.isFinite(angleDeg) || angleDeg === 0) return;
    const cam = this.camera;
    const next = rotateCameraAroundWorldAxis(
      {
        position: [cam.position.x, cam.position.y, cam.position.z],
        target: [this.target.x, this.target.y, this.target.z],
        up: [cam.up.x, cam.up.y, cam.up.z],
      },
      [this.target.x, this.target.y, this.target.z],
      axis,
      angleDeg,
    );
    this.animateCamera({
      position: next.position,
      target: next.target,
      up: next.up,
      zoom: cam.zoom,
    });
  }

  rollByAngle(angleDeg: number) {
    if (!Number.isFinite(angleDeg) || angleDeg === 0) return;
    const cam = this.camera;
    const next = rollCameraAroundViewAxis(
      {
        position: [cam.position.x, cam.position.y, cam.position.z],
        target: [this.target.x, this.target.y, this.target.z],
        up: [cam.up.x, cam.up.y, cam.up.z],
      },
      [this.target.x, this.target.y, this.target.z],
      (angleDeg * Math.PI) / 180,
    );
    this.animateCamera({
      position: next.position,
      target: next.target,
      up: next.up,
      zoom: cam.zoom,
    });
  }

  private startLoop = () => {
    if (this.disposed) return;
    this.rafId = requestAnimationFrame(this.startLoop);
    this.renderer.render(this.scene, this.camera);
  };

  setProjection(mode: "orthographic" | "perspective") {
    if (this.projection === mode) return;
    const prevCam = this.camera;
    const dir = new THREE.Vector3()
      .subVectors(prevCam.position, this.target)
      .normalize();
    if (dir.lengthSq() < 1e-6) dir.set(1, 0.75, 1).normalize();
    const dist = Math.max(prevCam.position.distanceTo(this.target), 1e-3);
    const fovRad = THREE.MathUtils.degToRad(this.perspectiveCamera.fov / 2);

    if (mode === "perspective") {
      const visibleHalfH =
        this.orthoCamera.top / Math.max(this.orthoCamera.zoom, 1e-4);
      const nextDist = visibleHalfH / Math.tan(fovRad);
      this.perspectiveCamera.position
        .copy(this.target)
        .addScaledVector(dir, nextDist);
      this.perspectiveCamera.up.copy(this.orthoCamera.up);
      this.perspectiveCamera.zoom = 1;
      this.perspectiveCamera.near = Math.max(nextDist * 0.001, 0.01);
      this.perspectiveCamera.far = Math.max(nextDist * 100, 10000);
      this.perspectiveCamera.updateProjectionMatrix();
    } else {
      const visibleHalfH =
        (dist * Math.tan(fovRad)) / Math.max(this.perspectiveCamera.zoom, 1e-4);
      this.orthoCamera.position.copy(this.perspectiveCamera.position);
      this.orthoCamera.up.copy(this.perspectiveCamera.up);
      this.orthoCamera.zoom =
        this.orthoCamera.top / Math.max(visibleHalfH, 1e-4);
      this.orthoCamera.updateProjectionMatrix();
    }

    this.projection = mode;
    this.transformControls.camera = this.camera;
    this.syncCameraLookAt();
  }

  private handleResize() {
    if (this.disposed) return;
    const width = Math.max(this.container.clientWidth, 1);
    const height = Math.max(this.container.clientHeight, 1);
    const aspect = width / height;
    this.perspectiveCamera.aspect = aspect;
    this.perspectiveCamera.updateProjectionMatrix();

    const halfH = Math.max(this.assemblyRadius * 1.15, 1);
    this.orthoCamera.left = -halfH * aspect;
    this.orthoCamera.right = halfH * aspect;
    this.orthoCamera.top = halfH;
    this.orthoCamera.bottom = -halfH;
    this.orthoCamera.updateProjectionMatrix();

    this.renderer.setSize(width, height);
  }

  private handleContextMenu = (e: MouseEvent) => {
    e.preventDefault();
  };

  private resetDragState = () => {
    this.dragAction = "none";
    this.baseDragAction = "none";
    this.dragButton = null;
    this.pointerDownPos = null;
    this.lastPointerPos = null;
    this.pivotMarker.visible = false;
    if (this.activePointerId !== null) {
      try {
        this.renderer.domElement.releasePointerCapture(this.activePointerId);
      } catch {
        // Ignore if already released
      }
      this.activePointerId = null;
    }
    this.renderer.domElement.style.cursor =
      this.toolMode === "normal-to-face" ? "crosshair" : "default";
  };

  private raycastAtClientPoint(
    clientX: number,
    clientY: number,
  ): THREE.Intersection | null {
    const rect = this.renderer.domElement.getBoundingClientRect();
    const ndc = new THREE.Vector2(
      ((clientX - rect.left) / rect.width) * 2 - 1,
      -((clientY - rect.top) / rect.height) * 2 + 1,
    );
    this.camera.updateMatrixWorld();
    this.rootGroup.updateMatrixWorld(true);
    this.raycaster.setFromCamera(ndc, this.camera);
    const visibleMeshes = this.pickableMeshes.filter(
      (m) => m.visible && (m.parent?.visible ?? true),
    );
    const hits = this.raycaster.intersectObjects(visibleMeshes, false);
    if (this.sectionState?.enabled) {
      for (const hit of hits) {
        if (this.sectionPlane.distanceToPoint(hit.point) >= -1e-4) {
          return hit;
        }
      }
      return null;
    }
    return hits.length > 0 ? hits[0] : null;
  }

  private resolveOrbitPivot(clientX: number, clientY: number): THREE.Vector3 {
    const hit = this.raycastAtClientPoint(clientX, clientY);
    if (hit) {
      return hit.point.clone();
    }
    // Empty space: orbit around the current view focus target, not the mouse canvas position
    return this.target.clone();
  }

  private resolveZoomAnchor(clientX: number, clientY: number): THREE.Vector3 {
    const hit = this.raycastAtClientPoint(clientX, clientY);
    if (hit) {
      return hit.point.clone();
    }
    const rect = this.renderer.domElement.getBoundingClientRect();
    const ndc = new THREE.Vector2(
      ((clientX - rect.left) / rect.width) * 2 - 1,
      -((clientY - rect.top) / rect.height) * 2 + 1,
    );
    this.camera.updateMatrixWorld();
    this.raycaster.setFromCamera(ndc, this.camera);
    const viewNormal = new THREE.Vector3()
      .subVectors(this.target, this.camera.position)
      .normalize();
    const plane = new THREE.Plane().setFromNormalAndCoplanarPoint(
      viewNormal,
      this.target,
    );
    const out = new THREE.Vector3();
    if (this.raycaster.ray.intersectPlane(plane, out)) {
      return out;
    }
    return this.target.clone();
  }

  private computeScreenSpaceRadius(
    worldPoint: THREE.Vector3,
    factor: number,
  ): number {
    if (this.projection === "orthographic") {
      const visibleH =
        (this.orthoCamera.top - this.orthoCamera.bottom) /
        Math.max(this.orthoCamera.zoom, 1e-4);
      return Math.max(visibleH * factor, 1e-3);
    }
    const d = Math.max(this.camera.position.distanceTo(worldPoint), 1e-2);
    return d * factor;
  }

  private updatePivotMarkerScale() {
    const r = this.computeScreenSpaceRadius(this.activePivot, 0.006);
    this.pivotMarker.scale.setScalar(r);
  }

  private updateVertexHighlightScale() {
    if (!this.vertexHighlightMesh.visible) return;
    const r = this.computeScreenSpaceRadius(
      this.vertexHighlightMesh.position,
      0.009,
    );
    this.vertexHighlightMesh.scale.setScalar(r);
  }

  private handlePointerDown = (e: PointerEvent) => {
    if (this.isDraggingGizmo) return;
    // If TransformControls has an active hovered axis, let it handle the drag
    if (
      this.toolMode === "move-part" &&
      (this.transformControls as unknown as { axis?: string | null }).axis
    ) {
      return;
    }

    this.animCancel?.();
    this.pointerDownPos = { x: e.clientX, y: e.clientY };
    this.lastPointerPos = { x: e.clientX, y: e.clientY };
    this.activePointerId = e.pointerId;
    try {
      this.renderer.domElement.setPointerCapture(e.pointerId);
    } catch {
      // Ignore synthetic events
    }

    const isPan = e.button === 2 || ((e.button === 0 || e.button === 1) && e.shiftKey);
    const isOrbitOrRoll =
      (e.button === 0 || e.button === 1) && !e.shiftKey;

    this.dragButton = e.button;

    if (isPan) {
      this.dragAction = "pan";
      this.baseDragAction = "orbit";
      this.activePivot.copy(this.resolveOrbitPivot(e.clientX, e.clientY));
      this.pivotMarker.visible = false;
      this.renderer.domElement.style.cursor = "grabbing";
      return;
    }

    if (isOrbitOrRoll) {
      const hit = this.raycastAtClientPoint(e.clientX, e.clientY);
      this.activePivot.copy(
        hit ? hit.point : this.resolveOrbitPivot(e.clientX, e.clientY),
      );
      this.pivotMarker.position.copy(this.activePivot);
      this.updatePivotMarkerScale();
      this.pivotMarker.visible = true;

      const rect = this.renderer.domElement.getBoundingClientRect();
      const localX = e.clientX - rect.left;
      const localY = e.clientY - rect.top;
      // Clicking on the model always orbits around the hit point unless Alt is held;
      // empty outer border (or Alt+drag anywhere) performs UG NX screen-plane roll.
      const inRollZone =
        e.altKey ||
        (!hit && isInScreenRollZone(localX, localY, rect.width, rect.height));
      this.dragAction = inRollZone ? "roll" : "orbit";
      this.baseDragAction = this.dragAction;
      this.renderer.domElement.style.cursor = inRollZone
        ? "alias"
        : "grabbing";
    }
  };

  private handlePointerMove = (e: PointerEvent) => {
    if (
      this.isDraggingGizmo ||
      this.dragAction === "none" ||
      !this.lastPointerPos
    ) {
      return;
    }

    // Allow holding/releasing Shift mid-drag (Left or Middle button) to toggle Pan smoothly
    if (this.dragButton === 0 || this.dragButton === 1) {
      const nextAction = e.shiftKey ? "pan" : this.baseDragAction;
      if (nextAction !== this.dragAction) {
        this.dragAction = nextAction;
        this.pivotMarker.visible = nextAction !== "pan";
        this.renderer.domElement.style.cursor =
          nextAction === "roll" ? "alias" : "grabbing";
      }
    }

    const dx = e.clientX - this.lastPointerPos.x;
    const dy = e.clientY - this.lastPointerPos.y;
    const prevPos = this.lastPointerPos;
    this.lastPointerPos = { x: e.clientX, y: e.clientY };

    if (dx === 0 && dy === 0) return;

    const rect = this.renderer.domElement.getBoundingClientRect();

    if (this.dragAction === "pan") {
      const cam = this.camera;
      const viewDir = new THREE.Vector3()
        .subVectors(this.target, cam.position)
        .normalize();
      const up = cam.up.clone().normalize();
      const right = new THREE.Vector3().crossVectors(viewDir, up).normalize();
      const orthoUp = new THREE.Vector3().crossVectors(right, viewDir).normalize();

      let worldPerPx: number;
      if (this.projection === "orthographic") {
        const visibleH =
          (this.orthoCamera.top - this.orthoCamera.bottom) /
          Math.max(this.orthoCamera.zoom, 1e-4);
        worldPerPx = visibleH / Math.max(rect.height, 1);
      } else {
        const dist = Math.max(cam.position.distanceTo(this.target), 1e-3);
        const visibleH =
          2 *
          dist *
          Math.tan(THREE.MathUtils.degToRad(this.perspectiveCamera.fov * 0.5));
        worldPerPx =
          visibleH / Math.max(rect.height * this.perspectiveCamera.zoom, 1);
      }

      const panOffset = new THREE.Vector3()
        .addScaledVector(right, -dx * worldPerPx)
        .addScaledVector(orthoUp, dy * worldPerPx);
      cam.position.add(panOffset);
      this.target.add(panOffset);
      this.syncCameraLookAt();
      return;
    }

    if (this.dragAction === "roll") {
      const cx = rect.left + rect.width * 0.5;
      const cy = rect.top + rect.height * 0.5;
      const a0 = Math.atan2(prevPos.y - cy, prevPos.x - cx);
      const a1 = Math.atan2(e.clientY - cy, e.clientX - cx);
      let deltaAngle = a1 - a0;
      if (deltaAngle > Math.PI) deltaAngle -= 2 * Math.PI;
      if (deltaAngle < -Math.PI) deltaAngle += 2 * Math.PI;

      const cam = this.camera;
      const next = rollCameraAroundViewAxis(
        {
          position: [cam.position.x, cam.position.y, cam.position.z],
          target: [this.target.x, this.target.y, this.target.z],
          up: [cam.up.x, cam.up.y, cam.up.z],
        },
        [this.activePivot.x, this.activePivot.y, this.activePivot.z],
        deltaAngle,
      );
      cam.position.set(...next.position);
      this.target.set(...next.target);
      cam.up.set(...next.up);
      this.syncCameraLookAt();
      this.updatePivotMarkerScale();
      return;
    }

    if (this.dragAction === "orbit") {
      const scale = (2 * Math.PI) / Math.max(Math.min(rect.width, rect.height), 1);
      const yawDelta = -dx * scale;
      const pitchDelta = -dy * scale;
      const cam = this.camera;
      const next = rotateCameraAroundPivot(
        {
          position: [cam.position.x, cam.position.y, cam.position.z],
          target: [this.target.x, this.target.y, this.target.z],
          up: [cam.up.x, cam.up.y, cam.up.z],
        },
        [this.activePivot.x, this.activePivot.y, this.activePivot.z],
        yawDelta,
        pitchDelta,
      );
      cam.position.set(...next.position);
      this.target.set(...next.target);
      cam.up.set(...next.up);
      this.syncCameraLookAt();
      this.updatePivotMarkerScale();
    }
  };

  private handlePointerUp = (e: PointerEvent) => {
    const downPos = this.pointerDownPos;
    const wasDraggingGizmo = this.isDraggingGizmo;
    this.resetDragState();

    if (!downPos || wasDraggingGizmo) return;
    const dist = Math.hypot(e.clientX - downPos.x, e.clientY - downPos.y);
    if (dist > 6 || e.button !== 0) return;

    const additive = e.metaKey || e.ctrlKey;
    const hit = this.raycastAtClientPoint(e.clientX, e.clientY);
    if (!hit) {
      if (
        !additive &&
        (this.toolMode === "navigate" || this.toolMode === "move-part")
      ) {
        this.clearEntityHighlight();
        this.selectNodes([]);
      }
      return;
    }

    const nodeId = hit.object.userData.nodeId as string | undefined;
    if (!nodeId) return;

    if (this.toolMode === "normal-to-face") {
      const part = this.partsByNodeId.get(nodeId);
      const normal = this.resolveHitNormal(hit, part);
      const currentDist = this.camera.position.distanceTo(this.target);
      const camState = computeNormalToFaceCamera(
        [hit.point.x, hit.point.y, hit.point.z],
        [normal.x, normal.y, normal.z],
        currentDist,
        [this.camera.up.x, this.camera.up.y, this.camera.up.z],
      );
      this.animateCamera(camState);
      this.setToolMode("navigate");
      this.callbacks.onToolModeAutoReset?.("navigate");
      return;
    }

    if (this.toolMode === "orient-view") {
      const part = this.partsByNodeId.get(nodeId);
      if (part) {
        this.handleOrientPick(part, hit);
      }
      return;
    }

    if (
      this.toolMode === "move-part" ||
      this.selectionFilter === "auto" ||
      this.selectionFilter === "body"
    ) {
      this.clearEntityHighlight();
      this.selectNodes(
        updateMultiSelection(this.selectedNodeIds, nodeId, additive),
      );
      return;
    }

    const part = this.partsByNodeId.get(nodeId);
    if (!part) {
      this.clearEntityHighlight();
      this.selectNodes(
        updateMultiSelection(this.selectedNodeIds, nodeId, additive),
      );
      return;
    }

    this.pickSubEntity(part, hit);
  };

  private handlePointerCancel = () => {
    this.resetDragState();
  };

  private handleWheel = (e: WheelEvent) => {
    e.preventDefault();
    this.animCancel?.();
    const zoomFactor = Math.exp(-e.deltaY * 0.0012);

    const anchor = this.resolveZoomAnchor(e.clientX, e.clientY);
    const viewNormal = new THREE.Vector3()
      .subVectors(this.target, this.camera.position)
      .normalize();
    const anchorPlane = new THREE.Plane().setFromNormalAndCoplanarPoint(
      viewNormal,
      anchor,
    );

    if (this.projection === "orthographic") {
      const nextZoom = THREE.MathUtils.clamp(
        this.orthoCamera.zoom * zoomFactor,
        0.02,
        200,
      );
      this.orthoCamera.zoom = nextZoom;
      this.orthoCamera.updateProjectionMatrix();
    } else {
      const offset = new THREE.Vector3().subVectors(
        this.perspectiveCamera.position,
        this.target,
      );
      const dist = offset.length();
      const nextDist = THREE.MathUtils.clamp(
        dist / zoomFactor,
        Math.max(this.assemblyRadius * 0.02, 0.05),
        this.assemblyRadius * 50,
      );
      offset.setLength(nextDist);
      this.perspectiveCamera.position.copy(this.target).add(offset);
      this.perspectiveCamera.near = Math.max(nextDist * 0.001, 0.01);
      this.perspectiveCamera.far = Math.max(nextDist * 100, 10000);
      this.perspectiveCamera.updateProjectionMatrix();
    }

    this.syncCameraLookAt();
    this.camera.updateMatrixWorld(true);

    // Keep the 3D point under the cursor anchored to the same screen pixel
    const rect = this.renderer.domElement.getBoundingClientRect();
    const ndc = new THREE.Vector2(
      ((e.clientX - rect.left) / rect.width) * 2 - 1,
      -((e.clientY - rect.top) / rect.height) * 2 + 1,
    );
    this.raycaster.setFromCamera(ndc, this.camera);
    const afterPoint = new THREE.Vector3();
    if (this.raycaster.ray.intersectPlane(anchorPlane, afterPoint)) {
      const shift = new THREE.Vector3().subVectors(anchor, afterPoint);
      this.camera.position.add(shift);
      this.target.add(shift);
      this.syncCameraLookAt();
    }
  };

  private resolveHitNormal(
    hit: THREE.Intersection,
    part?: PartEntry,
  ): THREE.Vector3 {
    const fallback = hit.face
      ? hit.face.normal
          .clone()
          .transformDirection(hit.object.matrixWorld)
          .normalize()
      : new THREE.Vector3(0, 0, 1);

    if (
      !part ||
      part.brepFaces.length === 0 ||
      hit.faceIndex === undefined ||
      hit.faceIndex === null
    ) {
      return fallback;
    }

    const triIdx = hit.faceIndex;
    const brepFace = part.brepFaces.find(
      (bf) =>
        triIdx >= bf.firstTriangle &&
        triIdx < bf.firstTriangle + bf.triangleCount,
    );
    if (!brepFace) return fallback;

    const geom = part.mesh.geometry;
    const index = geom.getIndex();
    const pos = geom.getAttribute("position");
    if (!index || !pos) return fallback;

    const avg = new THREE.Vector3();
    const v0 = new THREE.Vector3();
    const v1 = new THREE.Vector3();
    const v2 = new THREE.Vector3();
    const e1 = new THREE.Vector3();
    const e2 = new THREE.Vector3();
    const fn = new THREE.Vector3();

    const endTri = brepFace.firstTriangle + brepFace.triangleCount;
    for (let t = brepFace.firstTriangle; t < endTri; t++) {
      const i0 = index.getX(t * 3);
      const i1 = index.getX(t * 3 + 1);
      const i2 = index.getX(t * 3 + 2);
      v0.fromBufferAttribute(pos, i0);
      v1.fromBufferAttribute(pos, i1);
      v2.fromBufferAttribute(pos, i2);
      e1.subVectors(v1, v0);
      e2.subVectors(v2, v0);
      fn.crossVectors(e1, e2);
      avg.add(fn);
    }
    if (avg.lengthSq() < 1e-10) return fallback;
    return avg.transformDirection(hit.object.matrixWorld).normalize();
  }

  loadModel(model: ParsedModel3D) {
    this.clearModel();

    this.bboxMin.set(model.bbox.min[0], model.bbox.min[1], model.bbox.min[2]);
    this.bboxMax.set(model.bbox.max[0], model.bbox.max[1], model.bbox.max[2]);
    this.assemblyCenter
      .addVectors(this.bboxMin, this.bboxMax)
      .multiplyScalar(0.5);
    const size = new THREE.Vector3().subVectors(this.bboxMax, this.bboxMin);
    this.assemblyRadius = Math.max(size.length() * 0.5, 1);

    this.initialHiddenNodeIds = model.nodes
      .filter((n) => n.visible === false)
      .map((n) => n.id);

    const allNodeIds = model.nodes.map((n) => n.id);
    this.embeddedViews = (model.embeddedViews ?? []).map((ev, idx) => {
      const dist = this.assemblyRadius * 2.4;
      const vd = new THREE.Vector3(
        ev.viewDirection[0],
        ev.viewDirection[1],
        ev.viewDirection[2],
      );
      if (vd.lengthSq() < 1e-8) vd.set(1, 0.75, 1);
      vd.normalize();
      const up = new THREE.Vector3(
        ev.upDirection[0],
        ev.upDirection[1],
        ev.upDirection[2],
      );
      if (up.lengthSq() < 1e-8) up.set(0, 1, 0);
      up.normalize();
      const targetPt = this.assemblyCenter.clone();
      const posPt = targetPt.clone().addScaledVector(vd, dist);
      let hiddenIds: string[] | undefined;
      if (ev.visibleNodeIds && ev.visibleNodeIds.length > 0) {
        const visSet = new Set(ev.visibleNodeIds);
        hiddenIds = allNodeIds.filter((id) => !visSet.has(id));
      }
      let sectionPlane: Model3dSectionPlane | null = null;
      if (ev.clippingPlane) {
        const cn = new THREE.Vector3(...ev.clippingPlane.normal).normalize();
        const cp = new THREE.Vector3(...ev.clippingPlane.point);
        const offset = cp.clone().sub(this.assemblyCenter).dot(cn);
        sectionPlane = {
          enabled: true,
          axis: "face",
          normal: [cn.x, cn.y, cn.z],
          offset,
          flipped: false,
        };
      }
      return {
        id: `step-view-${idx}`,
        name: ev.name || `STEP View ${idx + 1}`,
        createdAt: "",
        source: "step",
        camera: {
          position: [posPt.x, posPt.y, posPt.z],
          target: [targetPt.x, targetPt.y, targetPt.z],
          up: [up.x, up.y, up.z],
          projection: ev.projection,
          zoom: ev.zoomFactor && ev.zoomFactor > 0 ? ev.zoomFactor : 1,
        },
        ...(hiddenIds ? { hiddenNodeIds: hiddenIds } : {}),
        sectionPlane,
      };
    });

    let stencilOrder = 10;
    for (const m of model.meshes) {
      const geom = new THREE.BufferGeometry();
      geom.setAttribute("position", new THREE.BufferAttribute(m.positions, 3));
      geom.setAttribute("normal", new THREE.BufferAttribute(m.normals, 3));
      geom.setIndex(new THREE.BufferAttribute(m.indices, 1));
      geom.computeBoundingBox();

      const hasFaceColorOverrides = m.brepFaces.some(
        (bf) =>
          bf.color &&
          (Math.abs(bf.color[0] - m.color[0]) > 1e-3 ||
            Math.abs(bf.color[1] - m.color[1]) > 1e-3 ||
            Math.abs(bf.color[2] - m.color[2]) > 1e-3),
      );
      if (hasFaceColorOverrides && m.positions.length > 0) {
        const vertColors = new Float32Array(m.positions.length);
        for (let i = 0; i < vertColors.length; i += 3) {
          vertColors[i] = m.color[0];
          vertColors[i + 1] = m.color[1];
          vertColors[i + 2] = m.color[2];
        }
        for (const bf of m.brepFaces) {
          if (!bf.color) continue;
          const endTri = bf.firstTriangle + bf.triangleCount;
          for (let t = bf.firstTriangle; t < endTri; t++) {
            for (let k = 0; k < 3; k++) {
              const vIdx = m.indices[t * 3 + k];
              if (vIdx !== undefined && vIdx * 3 + 2 < vertColors.length) {
                vertColors[vIdx * 3] = bf.color[0];
                vertColors[vIdx * 3 + 1] = bf.color[1];
                vertColors[vIdx * 3 + 2] = bf.color[2];
              }
            }
          }
        }
        geom.setAttribute("color", new THREE.BufferAttribute(vertColors, 3));
      }

      const localCenter = new THREE.Vector3();
      geom.boundingBox?.getCenter(localCenter);

      geom.translate(-localCenter.x, -localCenter.y, -localCenter.z);

      const baseColor = new THREE.Color(m.color[0], m.color[1], m.color[2]);
      const mat = new THREE.MeshStandardMaterial({
        color: hasFaceColorOverrides ? new THREE.Color(0xffffff) : baseColor.clone(),
        vertexColors: hasFaceColorOverrides,
        roughness: 0.42,
        metalness: 0.18,
        side: THREE.DoubleSide,
        clippingPlanes: this.sectionState?.enabled ? [this.sectionPlane] : [],
        clipShadows: true,
      });

      const mesh = new THREE.Mesh(geom, mat);
      mesh.userData.nodeId = m.nodeId;

      const isSolid = m.isSolid ?? true;
      let stencilGroup: THREE.Group | null = null;
      let stencilBackMat: THREE.MeshBasicMaterial | null = null;
      let stencilFrontMat: THREE.MeshBasicMaterial | null = null;
      let capMesh: THREE.Mesh | null = null;
      let capMaterial: THREE.MeshStandardMaterial | null = null;

      if (isSolid) {
        stencilGroup = new THREE.Group();
        stencilBackMat = new THREE.MeshBasicMaterial({
          depthWrite: false,
          depthTest: false,
          colorWrite: false,
          stencilWrite: true,
          stencilFunc: THREE.AlwaysStencilFunc,
          side: THREE.BackSide,
          stencilFail: THREE.IncrementWrapStencilOp,
          stencilZFail: THREE.IncrementWrapStencilOp,
          stencilZPass: THREE.IncrementWrapStencilOp,
          clippingPlanes: [this.sectionPlane],
        });
        stencilFrontMat = new THREE.MeshBasicMaterial({
          depthWrite: false,
          depthTest: false,
          colorWrite: false,
          stencilWrite: true,
          stencilFunc: THREE.AlwaysStencilFunc,
          side: THREE.FrontSide,
          stencilFail: THREE.DecrementWrapStencilOp,
          stencilZFail: THREE.DecrementWrapStencilOp,
          stencilZPass: THREE.DecrementWrapStencilOp,
          clippingPlanes: [this.sectionPlane],
        });
        const backMesh = new THREE.Mesh(geom, stencilBackMat);
        const frontMesh = new THREE.Mesh(geom, stencilFrontMat);
        backMesh.renderOrder = stencilOrder;
        frontMesh.renderOrder = stencilOrder;
        stencilGroup.add(backMesh, frontMesh);
        stencilGroup.visible = Boolean(this.sectionState?.enabled);

        capMaterial = new THREE.MeshStandardMaterial({
          color: baseColor.clone().multiplyScalar(0.85),
          roughness: 0.65,
          metalness: 0.1,
          side: THREE.DoubleSide,
          stencilWrite: true,
          stencilRef: 0,
          stencilFunc: THREE.NotEqualStencilFunc,
          stencilFail: THREE.ZeroStencilOp,
          stencilZFail: THREE.ZeroStencilOp,
          stencilZPass: THREE.ZeroStencilOp,
        });
        capMesh = new THREE.Mesh(this.capPlaneGeometry, capMaterial);
        capMesh.renderOrder = stencilOrder + 1;
        capMesh.visible = Boolean(this.sectionState?.enabled);
        stencilOrder += 2;
        this.scene.add(capMesh);
      }

      let edges: THREE.LineSegments | null = null;
      let edgeMaterial: THREE.LineBasicMaterial | null = null;
      let edgePositions = new Float32Array(0);
      if (m.edgePositions.length > 0) {
        const edgeGeom = new THREE.BufferGeometry();
        edgeGeom.setAttribute(
          "position",
          new THREE.BufferAttribute(m.edgePositions, 3),
        );
        edgeGeom.translate(-localCenter.x, -localCenter.y, -localCenter.z);
        edgePositions = edgeGeom.getAttribute("position")
          .array as Float32Array<ArrayBuffer>;
        edgeMaterial = new THREE.LineBasicMaterial({
          color: 0x111827,
          transparent: true,
          opacity: 0.65,
          clippingPlanes: this.sectionState?.enabled
            ? [this.sectionPlane]
            : [],
        });
        edges = new THREE.LineSegments(edgeGeom, edgeMaterial);
        mesh.add(edges);
      }

      const group = new THREE.Group();
      group.position.copy(localCenter);
      group.add(mesh);
      if (stencilGroup) {
        group.add(stencilGroup);
      }
      this.rootGroup.add(group);

      this.pickableMeshes.push(mesh);
      this.partsByNodeId.set(m.nodeId, {
        nodeId: m.nodeId,
        group,
        mesh,
        material: mat,
        baseColor,
        hasVertexColors: hasFaceColorOverrides,
        isSolid,
        stencilGroup,
        stencilBackMat,
        stencilFrontMat,
        capMesh,
        capMaterial,
        edges,
        edgeMaterial,
        edgePositions,
        localCenter,
        brepFaces: m.brepFaces,
        manualOffset: new THREE.Vector3(),
        manualQuat: new THREE.Quaternion(),
        explodeOffset: new THREE.Vector3(),
      });
    }

    this.applyPartColorOverrides();
    this.applyDisplayMode();
    this.fitToScreen(false);
  }

  private clearModel() {
    this.transformControls.detach();
    this.transformHelper.visible = false;
    this.resetDragState();
    this.clearEntityHighlight();
    this.selectedNodeIds = [];
    this.multiDragSnapshots = [];
    this.hiddenNodeIds.clear();
    this.explodeFactor = 0;
    this.pickableMeshes = [];

    this.initialHiddenNodeIds = [];
    this.embeddedViews = [];

    for (const part of this.partsByNodeId.values()) {
      part.mesh.geometry.dispose();
      part.material.dispose();
      part.stencilBackMat?.dispose();
      part.stencilFrontMat?.dispose();
      if (part.capMesh) {
        this.scene.remove(part.capMesh);
      }
      part.capMaterial?.dispose();
      if (part.edges) {
        part.edges.geometry.dispose();
      }
      part.edgeMaterial?.dispose();
      this.rootGroup.remove(part.group);
    }
    this.partsByNodeId.clear();
  }

  getInitialHiddenNodeIds(): string[] {
    return [...this.initialHiddenNodeIds];
  }

  getEmbeddedViews(): Model3dSavedView[] {
    return this.embeddedViews.map((v) => ({ ...v }));
  }

  setPartColorOverrides(overrides: Record<string, string>) {
    this.partColorOverrides = { ...overrides };
    this.applyPartColorOverrides();
  }

  private applyPartColorOverrides() {
    for (const [id, part] of this.partsByNodeId.entries()) {
      const hex = this.partColorOverrides[id];
      if (hex) {
        part.material.vertexColors = false;
        part.material.color.set(hex);
        part.material.needsUpdate = true;
        if (part.capMaterial) {
          part.capMaterial.color.set(hex).multiplyScalar(0.85);
        }
      } else {
        part.material.vertexColors = part.hasVertexColors;
        if (part.hasVertexColors) {
          part.material.color.setHex(0xffffff);
        } else {
          part.material.color.copy(part.baseColor);
        }
        part.material.needsUpdate = true;
        if (part.capMaterial) {
          part.capMaterial.color.copy(part.baseColor).multiplyScalar(0.85);
        }
      }
    }
  }

  setDisplayMode(mode: GeometryDisplayMode) {
    this.displayMode = mode;
    this.applyDisplayMode();
  }

  private applyDisplayMode() {
    const shouldShowCaps =
      Boolean(this.sectionState?.enabled) &&
      this.displayMode !== "wireframe" &&
      this.displayMode !== "translucent";
    for (const part of this.partsByNodeId.values()) {
      const mat = part.material;
      if (part.stencilGroup) {
        part.stencilGroup.visible = shouldShowCaps && part.group.visible;
      }
      if (part.capMesh) {
        part.capMesh.visible = shouldShowCaps && part.group.visible;
      }
      if (this.displayMode === "wireframe") {
        mat.wireframe = true;
        mat.transparent = false;
        mat.opacity = 1;
        mat.depthWrite = true;
        if (part.edges) part.edges.visible = false;
      } else if (this.displayMode === "translucent") {
        mat.wireframe = false;
        mat.transparent = true;
        mat.opacity = 0.35;
        mat.depthWrite = false;
        if (part.edges) part.edges.visible = true;
      } else if (this.displayMode === "shaded") {
        mat.wireframe = false;
        mat.transparent = false;
        mat.opacity = 1;
        mat.depthWrite = true;
        if (part.edges) part.edges.visible = false;
      } else {
        mat.wireframe = false;
        mat.transparent = false;
        mat.opacity = 1;
        mat.depthWrite = true;
        if (part.edges) part.edges.visible = true;
      }
      mat.needsUpdate = true;
    }
  }

  setToolMode(mode: GeometryToolMode) {
    this.toolMode = mode;
    this.resetDragState();
    this.updateTransformAttachment();
  }

  setSelectionFilter(filter: GeometrySelectionFilter) {
    this.selectionFilter = filter;
    if (filter === "auto" || filter === "body") {
      this.clearEntityHighlight();
    }
  }

  private clearEntityHighlight() {
    this.faceHighlightMesh.visible = false;
    this.edgeHighlightLine.visible = false;
    this.vertexHighlightMesh.visible = false;
    if (this.pickedEntity !== null) {
      this.pickedEntity = null;
      this.callbacks.onPickEntity?.(null);
    }
  }

  orientCameraByConstraints(constraints: readonly OrientConstraint[]) {
    const camState = computeOrientedViewCamera(constraints, {
      position: [
        this.camera.position.x,
        this.camera.position.y,
        this.camera.position.z,
      ],
      target: [this.target.x, this.target.y, this.target.z],
      up: [this.camera.up.x, this.camera.up.y, this.camera.up.z],
    });
    if (camState) {
      this.animateCamera(camState);
    }
  }

  private highlightHitFace(
    part: PartEntry,
    hit: THREE.Intersection,
  ): { faceIndex: number; triangleCount: number } | null {
    part.mesh.updateWorldMatrix(true, false);
    const worldPos = new THREE.Vector3();
    const worldQuat = new THREE.Quaternion();
    const worldScale = new THREE.Vector3();
    part.mesh.matrixWorld.decompose(worldPos, worldQuat, worldScale);

    const triIndex = hit.faceIndex ?? -1;
    const brepFace =
      triIndex >= 0
        ? part.brepFaces.find(
            (f) =>
              triIndex >= f.firstTriangle &&
              triIndex < f.firstTriangle + f.triangleCount,
          )
        : undefined;
    const firstTri = brepFace ? brepFace.firstTriangle : Math.max(triIndex, 0);
    const triCount = brepFace ? brepFace.triangleCount : triIndex >= 0 ? 1 : 0;
    const faceIdx = brepFace ? brepFace.faceIndex : Math.max(triIndex, 0);
    if (triCount <= 0) return null;

    const srcPos = part.mesh.geometry.getAttribute("position");
    const srcIndex = part.mesh.geometry.getIndex();
    const out = new Float32Array(triCount * 9);
    for (let t = 0; t < triCount; t++) {
      const tri = firstTri + t;
      const v0 = srcIndex ? srcIndex.getX(tri * 3) : tri * 3;
      const v1 = srcIndex ? srcIndex.getX(tri * 3 + 1) : tri * 3 + 1;
      const v2 = srcIndex ? srcIndex.getX(tri * 3 + 2) : tri * 3 + 2;
      const o = t * 9;
      out[o] = srcPos.getX(v0);
      out[o + 1] = srcPos.getY(v0);
      out[o + 2] = srcPos.getZ(v0);
      out[o + 3] = srcPos.getX(v1);
      out[o + 4] = srcPos.getY(v1);
      out[o + 5] = srcPos.getZ(v1);
      out[o + 6] = srcPos.getX(v2);
      out[o + 7] = srcPos.getY(v2);
      out[o + 8] = srcPos.getZ(v2);
    }
    this.faceHighlightMesh.geometry.dispose();
    const fg = new THREE.BufferGeometry();
    fg.setAttribute("position", new THREE.BufferAttribute(out, 3));
    this.faceHighlightMesh.geometry = fg;
    this.faceHighlightMesh.position.copy(worldPos);
    this.faceHighlightMesh.quaternion.copy(worldQuat);
    this.faceHighlightMesh.scale.copy(worldScale);
    this.faceHighlightMesh.visible = true;
    this.edgeHighlightLine.visible = false;
    this.vertexHighlightMesh.visible = false;
    return { faceIndex: faceIdx, triangleCount: triCount };
  }

  private handleOrientPick(part: PartEntry, hit: THREE.Intersection) {
    part.mesh.updateWorldMatrix(true, false);
    if (this.selectionFilter === "edge" && part.edgePositions.length >= 6) {
      const invWorld = new THREE.Matrix4().copy(part.mesh.matrixWorld).invert();
      const localHit = hit.point.clone().applyMatrix4(invWorld);
      const match = findNearestEdgeSegment(part.edgePositions, [
        localHit.x,
        localHit.y,
        localHit.z,
      ]);
      if (match) {
        const worldPos = new THREE.Vector3();
        const worldQuat = new THREE.Quaternion();
        const worldScale = new THREE.Vector3();
        part.mesh.matrixWorld.decompose(worldPos, worldQuat, worldScale);

        this.edgeHighlightLine.geometry.dispose();
        const eg = new THREE.BufferGeometry();
        eg.setAttribute(
          "position",
          new THREE.BufferAttribute(
            new Float32Array([...match.start, ...match.end]),
            3,
          ),
        );
        this.edgeHighlightLine.geometry = eg;
        this.edgeHighlightLine.position.copy(worldPos);
        this.edgeHighlightLine.quaternion.copy(worldQuat);
        this.edgeHighlightLine.scale.copy(worldScale);
        this.edgeHighlightLine.visible = true;
        this.faceHighlightMesh.visible = false;
        this.vertexHighlightMesh.visible = false;

        const wStart = new THREE.Vector3(...match.start).applyMatrix4(
          part.mesh.matrixWorld,
        );
        const wEnd = new THREE.Vector3(...match.end).applyMatrix4(
          part.mesh.matrixWorld,
        );
        const dir = wEnd.sub(wStart).normalize();
        if (dir.lengthSq() > 1e-8) {
          this.callbacks.onOrientPick?.({
            kind: "edge",
            nodeId: part.nodeId,
            vector: [dir.x, dir.y, dir.z],
          });
          return;
        }
      }
    }

    const normal = this.resolveHitNormal(hit, part);
    const faceInfo = this.highlightHitFace(part, hit);
    this.callbacks.onOrientPick?.({
      kind: "face",
      nodeId: part.nodeId,
      faceIndex: faceInfo?.faceIndex,
      vector: [normal.x, normal.y, normal.z],
    });
  }

  private pickSubEntity(part: PartEntry, hit: THREE.Intersection) {
    part.mesh.updateWorldMatrix(true, false);
    const invWorld = new THREE.Matrix4().copy(part.mesh.matrixWorld).invert();
    const localHit = hit.point.clone().applyMatrix4(invWorld);
    const worldPos = new THREE.Vector3();
    const worldQuat = new THREE.Quaternion();
    const worldScale = new THREE.Vector3();
    part.mesh.matrixWorld.decompose(worldPos, worldQuat, worldScale);

    if (this.selectionFilter === "face") {
      const faceInfo = this.highlightHitFace(part, hit);
      if (faceInfo) {
        this.pickedEntity = {
          kind: "face",
          nodeId: part.nodeId,
          faceIndex: faceInfo.faceIndex,
          triangleCount: faceInfo.triangleCount,
        };
        this.callbacks.onPickEntity?.(this.pickedEntity);
        this.selectNodes([part.nodeId], false);
        return;
      }
    }

    if (this.selectionFilter === "edge") {
      const match = findNearestEdgeSegment(part.edgePositions, [
        localHit.x,
        localHit.y,
        localHit.z,
      ]);
      if (match) {
        this.edgeHighlightLine.geometry.dispose();
        const eg = new THREE.BufferGeometry();
        eg.setAttribute(
          "position",
          new THREE.BufferAttribute(
            new Float32Array([...match.start, ...match.end]),
            3,
          ),
        );
        this.edgeHighlightLine.geometry = eg;
        this.edgeHighlightLine.position.copy(worldPos);
        this.edgeHighlightLine.quaternion.copy(worldQuat);
        this.edgeHighlightLine.scale.copy(worldScale);
        this.edgeHighlightLine.visible = true;
        this.faceHighlightMesh.visible = false;
        this.vertexHighlightMesh.visible = false;

        this.pickedEntity = {
          kind: "edge",
          nodeId: part.nodeId,
          start: match.start,
          end: match.end,
          length: match.length,
        };
        this.callbacks.onPickEntity?.(this.pickedEntity);
        this.selectNodes([part.nodeId], false);
        return;
      }
    }

    if (this.selectionFilter === "vertex") {
      const posAttr = part.mesh.geometry.getAttribute("position");
      const candidates =
        part.edgePositions.length >= 3
          ? part.edgePositions
          : posAttr
            ? (posAttr.array as Float32Array)
            : null;
      const match = candidates
        ? findNearestVertex(candidates, [localHit.x, localHit.y, localHit.z])
        : null;
      if (match) {
        const worldVert = new THREE.Vector3(...match.position).applyMatrix4(
          part.mesh.matrixWorld,
        );
        this.vertexHighlightMesh.position.copy(worldVert);
        this.vertexHighlightMesh.visible = true;
        this.updateVertexHighlightScale();
        this.faceHighlightMesh.visible = false;
        this.edgeHighlightLine.visible = false;

        this.pickedEntity = {
          kind: "vertex",
          nodeId: part.nodeId,
          position: [worldVert.x, worldVert.y, worldVert.z],
        };
        this.callbacks.onPickEntity?.(this.pickedEntity);
        this.selectNodes([part.nodeId], false);
        return;
      }
    }

    this.clearEntityHighlight();
    this.selectNodes([part.nodeId]);
  }

  setGizmoMode(mode: "translate" | "rotate") {
    this.gizmoMode = mode;
    this.transformControls.setMode(mode);
  }

  selectNodes(
    nodeIds: readonly string[],
    highlightBody?: boolean,
    notify = true,
  ) {
    this.selectedNodeIds = Array.from(new Set(nodeIds));
    const selectedSet = new Set(this.selectedNodeIds);
    const isSubEntityActiveOnSelection =
      this.selectedNodeIds.length === 1 &&
      this.pickedEntity !== null &&
      this.pickedEntity.nodeId === this.selectedNodeIds[0] &&
      this.selectionFilter !== "auto" &&
      this.selectionFilter !== "body";
    const shouldHighlightBody = highlightBody ?? !isSubEntityActiveOnSelection;

    if (
      shouldHighlightBody &&
      this.pickedEntity &&
      !selectedSet.has(this.pickedEntity.nodeId)
    ) {
      this.clearEntityHighlight();
    }

    for (const [id, part] of this.partsByNodeId.entries()) {
      if (selectedSet.has(id) && shouldHighlightBody) {
        part.material.emissive.setHex(0x1d4ed8);
        part.material.emissiveIntensity = 0.38;
      } else {
        part.material.emissive.setHex(0x000000);
        part.material.emissiveIntensity = 0;
      }
    }
    this.updateTransformAttachment();
    if (notify) {
      this.callbacks.onSelectNodes?.([...this.selectedNodeIds]);
    }
  }

  private getActiveTransformParts(): PartEntry[] {
    const parts: PartEntry[] = [];
    for (const id of this.selectedNodeIds) {
      const part = this.partsByNodeId.get(id);
      if (part && part.group.visible) {
        parts.push(part);
      }
    }
    return parts;
  }

  private updateTransformAttachment() {
    const activeParts = this.getActiveTransformParts();
    if (this.toolMode !== "move-part" || activeParts.length === 0) {
      this.transformControls.detach();
      this.transformHelper.visible = false;
      return;
    }

    this.transformControls.camera = this.camera;
    this.transformControls.setMode(this.gizmoMode);
    if (activeParts.length === 1) {
      this.transformControls.attach(activeParts[0].group);
    } else {
      const centroid = new THREE.Vector3();
      for (const p of activeParts) {
        centroid.add(p.group.position);
      }
      centroid.divideScalar(activeParts.length);
      this.multiTransformPivot.position.copy(centroid);
      this.multiTransformPivot.quaternion.identity();
      this.multiTransformPivot.scale.set(1, 1, 1);
      this.transformControls.attach(this.multiTransformPivot);
    }
    this.transformHelper.visible = true;
  }

  private syncPartTransformFromGroup(part: PartEntry) {
    part.manualOffset
      .copy(part.group.position)
      .sub(part.localCenter)
      .sub(part.explodeOffset);
    part.manualQuat.copy(part.group.quaternion);
    this.callbacks.onPartTransformChange?.(part.nodeId, {
      position: [part.manualOffset.x, part.manualOffset.y, part.manualOffset.z],
      quaternion: [
        part.manualQuat.x,
        part.manualQuat.y,
        part.manualQuat.z,
        part.manualQuat.w,
      ],
    });
  }

  setHiddenNodeIds(hiddenIds: Iterable<string>) {
    this.hiddenNodeIds = new Set(hiddenIds);
    const shouldShowCaps =
      Boolean(this.sectionState?.enabled) &&
      this.displayMode !== "wireframe" &&
      this.displayMode !== "translucent";
    for (const [id, part] of this.partsByNodeId.entries()) {
      const visible = !this.hiddenNodeIds.has(id);
      part.group.visible = visible;
      if (part.stencilGroup) {
        part.stencilGroup.visible = shouldShowCaps && visible;
      }
      if (part.capMesh) {
        part.capMesh.visible = shouldShowCaps && visible;
      }
    }
    this.updateTransformAttachment();
  }

  setExplodeFactor(factor: number) {
    this.explodeFactor = Math.max(0, factor);
    const centers = new Map<string, [number, number, number]>();
    for (const [id, part] of this.partsByNodeId.entries()) {
      centers.set(id, [
        part.localCenter.x,
        part.localCenter.y,
        part.localCenter.z,
      ]);
    }
    const offsets = computeExplodeOffsets(
      centers,
      [
        this.assemblyCenter.x,
        this.assemblyCenter.y,
        this.assemblyCenter.z,
      ],
      this.assemblyRadius,
      this.explodeFactor,
    );
    for (const [id, part] of this.partsByNodeId.entries()) {
      const off = offsets.get(id) ?? [0, 0, 0];
      part.explodeOffset.set(off[0], off[1], off[2]);
      this.applyPartGroupTransform(part);
    }
  }

  private applyPartGroupTransform(part: PartEntry) {
    part.group.position
      .copy(part.localCenter)
      .add(part.explodeOffset)
      .add(part.manualOffset);
    part.group.quaternion.copy(part.manualQuat);
  }

  resetPartTransform(nodeId: string) {
    const part = this.partsByNodeId.get(nodeId);
    if (!part) return;
    part.manualOffset.set(0, 0, 0);
    part.manualQuat.identity();
    this.applyPartGroupTransform(part);
    this.callbacks.onPartTransformChange?.(nodeId, {
      position: [0, 0, 0],
      quaternion: [0, 0, 0, 1],
    });
  }

  resetAllPartTransforms() {
    for (const part of this.partsByNodeId.values()) {
      part.manualOffset.set(0, 0, 0);
      part.manualQuat.identity();
      this.applyPartGroupTransform(part);
    }
  }

  setSectionPlane(plane: Model3dSectionPlane | null) {
    this.sectionState = plane ? { ...plane } : null;
    if (!plane || !plane.enabled) {
      this.sectionHelperMesh.visible = false;
      for (const part of this.partsByNodeId.values()) {
        part.material.clippingPlanes = [];
        part.material.needsUpdate = true;
        if (part.stencilGroup) part.stencilGroup.visible = false;
        if (part.capMesh) part.capMesh.visible = false;
        if (part.edgeMaterial) {
          part.edgeMaterial.clippingPlanes = [];
          part.edgeMaterial.needsUpdate = true;
        }
      }
      this.callbacks.onSectionPlaneChange?.(this.sectionState);
      return;
    }

    const n = new THREE.Vector3(
      plane.normal[0],
      plane.normal[1],
      plane.normal[2],
    ).normalize();
    if (plane.flipped) n.negate();

    const pointOnPlane = this.assemblyCenter
      .clone()
      .addScaledVector(
        new THREE.Vector3(
          plane.normal[0],
          plane.normal[1],
          plane.normal[2],
        ).normalize(),
        plane.offset,
      );
    this.sectionPlane.setFromNormalAndCoplanarPoint(n, pointOnPlane);

    const planeSize = this.assemblyRadius * 2.2;
    const lookTarget = pointOnPlane.clone().add(n);
    const shouldShowCaps =
      this.displayMode !== "wireframe" && this.displayMode !== "translucent";

    for (const part of this.partsByNodeId.values()) {
      part.material.clippingPlanes = [this.sectionPlane];
      part.material.needsUpdate = true;
      const isPartVisible = part.group.visible && part.mesh.visible;
      if (part.stencilGroup) {
        part.stencilGroup.visible = shouldShowCaps && isPartVisible;
      }
      if (part.capMesh) {
        part.capMesh.scale.set(planeSize, planeSize, 1);
        part.capMesh.position.copy(pointOnPlane);
        part.capMesh.lookAt(lookTarget);
        part.capMesh.visible = shouldShowCaps && isPartVisible;
      }
      if (part.edgeMaterial) {
        part.edgeMaterial.clippingPlanes = [this.sectionPlane];
        part.edgeMaterial.needsUpdate = true;
      }
    }

    this.sectionHelperMesh.scale.set(planeSize, planeSize, 1);
    this.sectionHelperMesh.position.copy(pointOnPlane);
    this.sectionHelperMesh.lookAt(lookTarget);
    this.sectionHelperMesh.visible = true;

    this.callbacks.onSectionPlaneChange?.(this.sectionState);
  }

  getSectionOffsetRange(): { min: number; max: number } {
    const r = Math.max(this.assemblyRadius, 1);
    return { min: -r, max: r };
  }

  focusNode(nodeId: string) {
    const part = this.partsByNodeId.get(nodeId);
    if (!part) return;
    const box = new THREE.Box3().setFromObject(part.group);
    const center = new THREE.Vector3();
    const size = new THREE.Vector3();
    box.getCenter(center);
    box.getSize(size);
    const radius = Math.max(size.length() * 0.5, 1);
    const fovRad = THREE.MathUtils.degToRad(this.perspectiveCamera.fov);
    const dist = (radius / Math.sin(fovRad / 2)) * 1.15;
    const dir = new THREE.Vector3()
      .subVectors(this.camera.position, this.target)
      .normalize();
    if (dir.lengthSq() < 1e-6) dir.set(1, 1, 1).normalize();
    const nextPos = center.clone().addScaledVector(dir, dist);
    const targetZoom =
      this.projection === "orthographic"
        ? this.orthoCamera.top / Math.max(radius * 1.25, 1e-3)
        : 1;
    this.animateCamera({
      position: [nextPos.x, nextPos.y, nextPos.z],
      target: [center.x, center.y, center.z],
      up: [this.camera.up.x, this.camera.up.y, this.camera.up.z],
      zoom: targetZoom,
    });
  }

  fitToScreen(animate = true) {
    const r = Math.max(this.assemblyRadius, 1);
    const width = Math.max(this.container.clientWidth, 1);
    const height = Math.max(this.container.clientHeight, 1);
    const aspect = width / height;
    const halfH = r * 1.15;
    this.orthoCamera.left = -halfH * aspect;
    this.orthoCamera.right = halfH * aspect;
    this.orthoCamera.top = halfH;
    this.orthoCamera.bottom = -halfH;
    this.orthoCamera.near = -r * 100;
    this.orthoCamera.far = r * 100;
    this.orthoCamera.updateProjectionMatrix();

    const fovRad = THREE.MathUtils.degToRad(this.perspectiveCamera.fov);
    const dist = (r / Math.sin(fovRad / 2)) * 1.1;
    const dir = new THREE.Vector3()
      .subVectors(this.camera.position, this.target)
      .normalize();
    if (dir.lengthSq() < 1e-6) dir.set(1, 0.75, 1).normalize();
    const target = this.assemblyCenter.clone();
    const pos = target.clone().addScaledVector(dir, dist);
    this.perspectiveCamera.near = Math.max(dist * 0.001, 0.01);
    this.perspectiveCamera.far = Math.max(dist * 100, 10000);
    this.perspectiveCamera.updateProjectionMatrix();

    if (animate) {
      this.animateCamera({
        position: [pos.x, pos.y, pos.z],
        target: [target.x, target.y, target.z],
        up: [this.camera.up.x, this.camera.up.y, this.camera.up.z],
        zoom: 1,
      });
    } else {
      this.camera.position.copy(pos);
      this.camera.zoom = 1;
      this.camera.updateProjectionMatrix();
      this.target.copy(target);
      this.syncCameraLookAt();
    }
  }

  setStandardView(preset: StandardViewPreset) {
    const r = Math.max(this.assemblyRadius, 1);
    const fovRad = THREE.MathUtils.degToRad(this.perspectiveCamera.fov);
    const dist = (r / Math.sin(fovRad / 2)) * 1.15;
    const c = this.assemblyCenter;

    let dir = new THREE.Vector3(1, 0.75, 1).normalize();
    let up = new THREE.Vector3(0, 1, 0);

    switch (preset) {
      case "front":
        dir = new THREE.Vector3(0, 0, 1);
        up = new THREE.Vector3(0, 1, 0);
        break;
      case "back":
        dir = new THREE.Vector3(0, 0, -1);
        up = new THREE.Vector3(0, 1, 0);
        break;
      case "left":
        dir = new THREE.Vector3(-1, 0, 0);
        up = new THREE.Vector3(0, 1, 0);
        break;
      case "right":
        dir = new THREE.Vector3(1, 0, 0);
        up = new THREE.Vector3(0, 1, 0);
        break;
      case "top":
        dir = new THREE.Vector3(0, 1, 0);
        up = new THREE.Vector3(0, 0, -1);
        break;
      case "bottom":
        dir = new THREE.Vector3(0, -1, 0);
        up = new THREE.Vector3(0, 0, 1);
        break;
      case "iso":
      default:
        dir = new THREE.Vector3(1, 0.75, 1).normalize();
        up = new THREE.Vector3(0, 1, 0);
        break;
    }

    const pos = c.clone().addScaledVector(dir, dist);
    this.animateCamera({
      position: [pos.x, pos.y, pos.z],
      target: [c.x, c.y, c.z],
      up: [up.x, up.y, up.z],
      zoom: 1,
    });
  }

  private animateCamera(targetState: Model3dCameraState) {
    this.animCancel?.();
    const startPos = this.camera.position.clone();
    const startTarget = this.target.clone();
    const startUp = this.camera.up.clone();
    const startZoom = this.camera.zoom;

    const endPos = new THREE.Vector3(...targetState.position);
    const endTarget = new THREE.Vector3(...targetState.target);
    const endUp = new THREE.Vector3(...targetState.up).normalize();
    const endZoom = targetState.zoom ?? startZoom;

    const startTime = performance.now();
    const duration = 220;
    let cancelled = false;

    const step = (now: number) => {
      if (cancelled || this.disposed) return;
      const t = Math.min((now - startTime) / duration, 1);
      const ease = 1 - Math.pow(1 - t, 3);
      this.camera.position.lerpVectors(startPos, endPos, ease);
      this.target.lerpVectors(startTarget, endTarget, ease);
      this.camera.up.lerpVectors(startUp, endUp, ease).normalize();
      this.camera.zoom = startZoom + (endZoom - startZoom) * ease;
      this.camera.updateProjectionMatrix();
      this.syncCameraLookAt();
      if (t < 1) {
        requestAnimationFrame(step);
      }
    };
    requestAnimationFrame(step);
    this.animCancel = () => {
      cancelled = true;
    };
  }

  captureViewState(): {
    camera: Model3dCameraState;
    hiddenNodeIds: string[];
    explodeFactor: number;
    partTransforms: Record<string, Model3dPartTransform>;
    sectionPlane: Model3dSectionPlane | null;
    displayMode: GeometryDisplayMode;
  } {
    const partTransforms: Record<string, Model3dPartTransform> = {};
    for (const [id, part] of this.partsByNodeId.entries()) {
      const moved =
        part.manualOffset.lengthSq() > 1e-8 ||
        Math.abs(part.manualQuat.w - 1) > 1e-6;
      if (moved) {
        partTransforms[id] = {
          position: [
            part.manualOffset.x,
            part.manualOffset.y,
            part.manualOffset.z,
          ],
          quaternion: [
            part.manualQuat.x,
            part.manualQuat.y,
            part.manualQuat.z,
            part.manualQuat.w,
          ],
        };
      }
    }

    return {
      camera: {
        position: [
          this.camera.position.x,
          this.camera.position.y,
          this.camera.position.z,
        ],
        target: [this.target.x, this.target.y, this.target.z],
        up: [this.camera.up.x, this.camera.up.y, this.camera.up.z],
        fov: this.perspectiveCamera.fov,
        zoom: this.camera.zoom,
        projection: this.projection,
      },
      hiddenNodeIds: Array.from(this.hiddenNodeIds),
      explodeFactor: this.explodeFactor,
      partTransforms,
      sectionPlane: this.sectionState ? { ...this.sectionState } : null,
      displayMode: this.displayMode,
    };
  }

  applySavedView(view: Model3dSavedView) {
    this.setHiddenNodeIds(view.hiddenNodeIds ?? []);

    if (view.displayMode) {
      this.setDisplayMode(view.displayMode);
    }

    const transforms = view.partTransforms ?? {};
    for (const [id, part] of this.partsByNodeId.entries()) {
      const tf = transforms[id];
      if (tf) {
        part.manualOffset.set(tf.position[0], tf.position[1], tf.position[2]);
        part.manualQuat.set(
          tf.quaternion[0],
          tf.quaternion[1],
          tf.quaternion[2],
          tf.quaternion[3],
        );
      } else {
        part.manualOffset.set(0, 0, 0);
        part.manualQuat.identity();
      }
    }

    this.setExplodeFactor(view.explodeFactor ?? 0);
    this.setSectionPlane(view.sectionPlane ?? null);
    if (view.camera.projection) {
      this.setProjection(view.camera.projection);
    }
    this.animateCamera(view.camera);
  }

  private handleKeyDown = (e: KeyboardEvent) => {
    if (e.key === "Shift") this.shiftKeyDown = true;
  };

  private handleKeyUp = (e: KeyboardEvent) => {
    if (e.key === "Shift") this.shiftKeyDown = false;
  };

  private handleWindowBlur = () => {
    this.shiftKeyDown = false;
    this.resetDragState();
  };

  capturePngBase64(): { pngBase64: string; width: number; height: number } | null {
    const dom = this.renderer.domElement;
    if (!dom || dom.width === 0 || dom.height === 0) return null;
    this.renderer.render(this.scene, this.camera);
    const dataUrl = dom.toDataURL("image/png");
    const prefix = "data:image/png;base64,";
    const pngBase64 = dataUrl.startsWith(prefix)
      ? dataUrl.slice(prefix.length)
      : dataUrl;
    return {
      pngBase64,
      width: dom.width,
      height: dom.height,
    };
  }

  dispose() {
    this.disposed = true;
    this.animCancel?.();
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    this.resizeObserver.disconnect();
    const dom = this.renderer.domElement;
    dom.removeEventListener("pointerdown", this.handlePointerDown);
    dom.removeEventListener("pointermove", this.handlePointerMove);
    dom.removeEventListener("pointerup", this.handlePointerUp);
    dom.removeEventListener("pointercancel", this.handlePointerCancel);
    dom.removeEventListener("wheel", this.handleWheel);
    dom.removeEventListener("contextmenu", this.handleContextMenu);
    window.removeEventListener("keydown", this.handleKeyDown);
    window.removeEventListener("keyup", this.handleKeyUp);
    window.removeEventListener("blur", this.handleWindowBlur);
    this.clearModel();
    this.capPlaneGeometry.dispose();
    this.sectionHelperMesh.geometry.dispose();
    (this.sectionHelperMesh.material as THREE.Material).dispose();
    this.pivotMarker.geometry.dispose();
    (this.pivotMarker.material as THREE.Material).dispose();
    this.faceHighlightMesh.geometry.dispose();
    (this.faceHighlightMesh.material as THREE.Material).dispose();
    this.edgeHighlightLine.geometry.dispose();
    (this.edgeHighlightLine.material as THREE.Material).dispose();
    this.vertexHighlightMesh.geometry.dispose();
    (this.vertexHighlightMesh.material as THREE.Material).dispose();
    this.transformControls.dispose();
    this.renderer.dispose();
    if (dom.parentElement === this.container) {
      this.container.removeChild(dom);
    }
  }
}

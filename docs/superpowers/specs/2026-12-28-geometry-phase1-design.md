# Geometry Phase 1 Design Specification (Issue #284)

**Date**: 2026-12-28  
**Branch**: `feat/284-geometry-phase1`  
**Issue**: [#284](https://github.com/ashton2914/Q-One/issues/284) (Parent: [#42](https://github.com/ashton2914/Q-One/issues/42))  
**Server Version Series**: `1.0.0` (separated from Desktop `0.3.x`)

---

## 1. Intent & Scope

Deliver a unified, production-grade 3D CAD & Mesh **Geometry** workspace as the first mode in `AnnotsetModeMenu` (above `Pages`), capable of handling **400 MB+ / 100+ part STEP assemblies** smoothly without OOM or UI blocking, while preserving B-Rep topology for Phase 2 (face picking & coloring) and Phase 3 (3D surface annotations).

### In Scope (Phase 1)
1. **3D Injection & Persistence**:
   - Attach / Replace / Remove 3D models from `DrawingListSidebar` context menu or the `Geometry` EmptyState.
   - Supported formats:
     - **CAD B-Rep** (64-bit OCCT Sidecar): `.step`, `.stp`, `.iges`, `.igs`, `.brep`
     - **Mesh** (Three.js Web Worker): `.glb`, `.gltf`, `.obj`, `.stl`, `.3mf`
   - Lossless persistence in `.qone` under `models/<drawingId>.<ext>` using ZIP `CompressionMethod::Stored` (zero re-compression overhead on save).
   - Server blob sync (`put_blob` / `get_blob`) for `models/` with RBAC matching `drawings/`.
   - Server/Core version bump to `1.0.0` (`crates/qone-core`, `crates/qone-server`, `webui`, `REQUIRED_SERVER_VERSION`).
2. **Model Tree (`GeometrySidebar`)**:
   - Auto-extracted hierarchical assembly/part tree with search, expand/collapse, visibility toggles, isolate/show-all, selection highlight, and double-click focus.
3. **Creo / UG NX Style 3D Interaction (`GeometryViewport`)**:
   - Navigation: Middle-drag Orbit, Shift+Middle Pan, Wheel Zoom (plus Left-drag Orbit in Navigate mode for trackpad ergonomics), standard views (Front/Back/Left/Right/Top/Bottom/Iso), Fit (`F`).
   - Display modes: Shaded with Edges (default), Shaded, Wireframe, Translucent.
   - **Normal To Face**: Click any surface to align camera perpendicular to the B-Rep face / triangle normal.
   - **Exploded View**: Radial centroid-based assembly explosion (`0%–200%`) with reset.
   - **Free Component Dragging (Move Component)**: 3D Triad Gizmo (`TransformControls`) for translate/rotate of selected parts, with single-part reset and reset-all.
   - **Section Plane**: X / Y / Z / Face-aligned clipping plane with offset slider, flip normal, and solid cap visualization.
4. **Saved Views (Option A)**:
   - Stored on `DrawingEntry.model3d.savedViews` (shared across annotsets of the drawing version).
   - Each view snapshots: camera (`position`, `target`, `up`, `fov`, `zoom`), `hiddenNodeIds`, `explodeFactor`, `partTransforms`, and `sectionPlane`.

### Out of Scope (Deferred to Phase 2 / Phase 3)
- Persistent B-Rep face selection & custom face coloring (Phase 2).
- 3D surface callouts / leader balloons linked to 2D Dimensions (Phase 3).

---

## 2. Approaches Considered

1. **Pure Frontend WASM (`occt-import-js`)**: Fails on 400 MB STEP assemblies due to 32-bit WASM memory ceiling (~1.5–2 GB in WKWebView) and single-threaded parse times.
2. **64-bit Native OCCT Sidecar + `.qmesh` Binary Cache + Raw Binary IPC + Native Three.js (Selected)**:
   - Native C++17 `qone-cad-engine` dynamically linked against 64-bit OpenCASCADE (LGPL exception, invoked as an external CLI process — MIT compatible).
   - Multi-threaded `BRepMesh_IncrementalMesh` (`isParallel = true`), XCAF assembly tree & color extraction, `brepFaces` triangle ranges, and OCCT edge polylines.
   - Binary `.qmesh` v1 cache keyed by SHA-256 in app cache dir, transferred to frontend via Tauri `ipc::Response` (zero JSON serialization).
   - Unified `ParsedModel3D` contract shared with the Three.js Web Worker for `.glb/.gltf/.obj/.stl/.3mf`.

---

## 3. Architecture & Data Contracts

- **`.qmesh` v1 Binary Format**: `QMSH` magic (4B) + `version=1` (u32 LE) + `headerJsonLen` (u32 LE) + UTF-8 JSON header (`nodes`, `meshes`, `bbox`, `brepFaces`) + 4-byte aligned raw `Float32Array` / `Uint32Array` buffers.
- **Tauri Commands**: `attach_drawing_model3d`, `remove_drawing_model3d`, `load_drawing_model3d_qmesh` (raw binary `Response`), `load_drawing_model3d_raw` (raw binary `Response`), plus `geometry:parse-progress` events.
- **WebGL Lifecycle**: Strict `dispose()` of all geometries, materials, textures, controls, and renderer on unmount or drawing switch.

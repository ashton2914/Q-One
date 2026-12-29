# Draft Drawings & Q-One Plugin Design Specification (Issue #378)

**Date**: 2026-12-28  
**Issue**: [#378](https://github.com/ashton2914/Q-One/issues/378) (Parent: [#42](https://github.com/ashton2914/Q-One/issues/42))  
**Target Branch**: `feat/378-draft-drawings` (PR → `dev`)  
**Companion Repository**: `ashton2914/Q-One-Plugin` (MIT License)  
**Core / Server Version Bump**: `1.0.0` → `1.1.0`

---

## 1. Intent, Goals, Non-Goals & Anti-Goals

### Intent
Extend Q-One from a read/annotate quality workstation into a live AI-assisted engineering authoring loop: engineers can create **Draft** drawings inside Q-One, delegate 100% of 3D CAD and 2D drawing creation/modification to an AI coding client via `Q-One-Plugin` + MCP, inspect live 3D/2D updates in Q-One Desktop, and perform a one-way promotion to an **Official** drawing when ready for quality ballooning (`Annotset`).

### Goals
1. **Draft Drawing Lifecycle in Q-One**:
   - Create blank Draft drawings (no initial PDF or 3D file required) or seeded Draft drawings.
   - Clone an existing Official drawing into a new Draft copy (preserving 2D PDF, 3D model, and `draftWorkspace` if any, while excluding `annotsets`).
   - Block `Annotset` creation and AI annotation/discussion mutations on Draft drawings (enforced in both UI and MCP).
   - One-way, irreversible promotion from Draft → Official, gated by content validation (`pageCount >= 1`, optionally accompanied by `model3d`).
2. **Live AI Authoring Loop**:
   - In Draft mode, 3D model and 2D drawing modifications are driven 100% by AI via MCP; Q-One Desktop acts as the real-time interactive 3D/2D viewport and visual verification surface.
   - Persist parametric source files, build metadata, and revision snapshots inside `.qone` (`draftWorkspace`) so AI agents can incrementally refine designs across sessions, machines, and AI clients.
3. **Standalone `Q-One-Plugin` Repository (MIT)**:
   - Provide a full-stack, modular engineering toolchain framework covering five capability domains:
     - **MCAD Open-Source** (Build123d, CadQuery, FreeCAD, OpenSCAD, `ezdxf` + 2D orthographic PDF generation)
     - **MCAD Commercial Bridges** (unified adapter contracts for desktop/cloud MCAD suites)
     - **ECAD** (unified adapter contracts for PCB/schematic/SPICE workflows)
     - **CAE / Simulation** (unified adapter contracts for FEA/CFD/multiphysics/motion)
     - **COTS** (parametric ISO/DIN standard fasteners/bearings + local STEP library import)
   - In #378, ship the complete core platform, unified adapter registry, **full MCAD Open-Source + 2D DXF/PDF closed loop**, **basic parametric COTS**, and **Q-One Bridge** (pushing models/drawings directly to Q-One Drafts), while commercial MCAD bridges, ECAD, and CAE/Simulation ship with clean adapter interfaces, environment probing, routing metadata, and skill stubs for incremental follow-up issues.
   - Package and distribute cleanly for **GitHub Copilot, Codex, Antigravity, and Claude Code** from a single source of truth.
4. **Official Documentation**:
   - Add user-facing documentation in `docs/guide/` and `website/` covering Draft workflows and `Q-One-Plugin` installation/verification across all four AI clients.

### Non-Goals (Deferred to Follow-Up Issues)
- Manual interactive CAD modeling tools (sketching, extrude, Boolean UI) inside Q-One Desktop.
- Full execution backends for commercial desktop CAD suites, ECAD tools, and FEA/CFD solvers (only unified adapter interfaces, discovery, routing, and skill stubs ship in #378).
- Persistent B-Rep face coloring and 3D surface callouts (deferred to Geometry Phase 2/3).

### Anti-Goals
- Bundling Python, OpenCASCADE Python bindings, FreeCAD, or solver runtimes into the Q-One Desktop Tauri binary.
- Introducing copyleft license contamination into `Q-One` or `Q-One-Plugin`.
- Writing directly to `.qone` ZIP archives on disk from external plugins (bypassing Q-One's single-writer lock, encryption, dirty state, and server sync).
- Allowing `Annotset` creation on Draft drawings or reverting an Official drawing back to Draft.

---

## 2. Approaches Considered

| Approach | Summary | Trade-offs | Decision |
| :--- | :--- | :--- | :--- |
| **1. Dual-Layer Cooperative Architecture** | Q-One Desktop (`127.0.0.1:47891/mcp`) remains the `.qone` data authority & live 3D/2D viewport; `Q-One-Plugin` (MIT Python MCP server + 4-client bundle) runs engineering kernels and pushes artifacts to Q-One Drafts via HTTP MCP. | Clean license & runtime isolation; Q-One binary stays lean; users install `Q-One-Plugin` in their AI client (documented with copy-paste/one-line setup). | **Selected** |
| **2. All-in-One Embedded Runtime in Q-One Desktop** | Embed all Python/CAD/FEA adapters inside Q-One Desktop's Rust backend and expose everything on `47891/mcp`. | Single endpoint, but bloats desktop installers, couples release cycles to external CAD runtimes, and complicates licensing. | Rejected |
| **3. Direct `.qone` Disk Mutation + File Watcher** | `Q-One-Plugin` writes directly to `.qone` on disk and relies on Q-One Desktop hot-reloading. | Breaks `project_lock`, E2EE/server sync, dirty-state tracking, and risks archive corruption. | Rejected |

---

## 3. Constraints & License Boundaries

1. **Server/Desktop `major.minor` Version Contract**:
   - Adding `status` and `draftWorkspace` to `DrawingEntry` and `drafts/` entries to `.qone` archives alters project data integrity.
   - Bump version from `1.0.0` → `1.1.0` across:
     - `crates/qone-core/Cargo.toml`
     - `crates/qone-server/Cargo.toml`
     - `webui/package.json`
     - `src/lib/serverClient.ts` (`REQUIRED_SERVER_VERSION`)
2. **Backward Compatibility**:
   - Existing `.qone` archives without `DrawingEntry.status` MUST deserialize as `"official"`.
   - `draftWorkspace` is omitted when `None` / empty (`skip_serializing_if = "Option::is_none"`).
3. **License Isolation**:
   - `Q-One-Plugin` is licensed under **MIT** (`LICENSE` at repo root).
   - External open-source tools (Build123d, CadQuery, OpenCASCADE, FreeCAD, OpenSCAD, `ezdxf`, KiCad, Ngspice, CalculiX, Gmsh, Blender, MuJoCo) are invoked strictly as optional external CLIs/packages/subprocesses via clean-room adapter code; none are vendored into `Q-One-Plugin` or `Q-One`.

---

## 4. Part A — Q-One Desktop: Draft Drawings Data Model, Persistence & UI

### 4.1 Data Model (`src/types/project.ts` & `crates/qone-core/src/model.rs`)

```ts
export type DrawingStatus = "official" | "draft";

export interface DraftSourceFile {
  /** Relative path within the draft workspace, e.g. "src/bracket.py" or "2d/bracket.dxf" */
  path: string;
  /** Language or format tag: "python-build123d" | "python-cadquery" | "openscad" | "dxf" | "json" | "markdown" | "other" */
  kind: string;
  /** Archive path inside .qone: "drafts/<drawingId>/<path>" */
  archivePath: string;
  sha256?: string;
  updatedAt: string;
}

export interface DraftRevisionSnapshot {
  id: string;
  createdAt: string;
  summary: string;
  actor: "ai" | "user";
  model3dSha256?: string | null;
  drawing2dSha256?: string | null;
}

export interface DraftWorkspace {
  /** Active engineering adapter id, e.g. "mcad_opensource" */
  adapterId?: string;
  /** Primary entry script/file path, e.g. "src/part.py" */
  entryPath?: string;
  /** Parametric source files persisted inside .qone */
  sources: DraftSourceFile[];
  /** Optional build/execution metadata (units, kernel version, last build status) */
  buildMetadata?: Record<string, string>;
  /** Bounded revision log (latest 50 entries) */
  revisions: DraftRevisionSnapshot[];
  /** Frozen read-only after Draft -> Official promotion */
  readOnly?: boolean;
}
```

`DrawingEntry` additions:
- `status?: DrawingStatus` (Rust: `#[serde(default)] pub status: DrawingStatus` where `Default` is `Official`, serialized as `"official"` / `"draft"`).
- `draftWorkspace?: DraftWorkspace | null` (Rust: `#[serde(default, skip_serializing_if = "Option::is_none")]`).
- **Blank Draft Rule**: `filename: ""`, `archivePath: ""`, `pageCount: 0` is valid **if and only if** `status === "draft"`. Official drawings continue to require a non-empty `archivePath` and `pageCount >= 1` (or valid PDF).

### 4.2 `.qone` Archive & Server Sync (`crates/qone-core/src/archive.rs`, `sync.rs`)

- Archive path validation in `archive.rs`:
  - Permit `drafts/<drawingId>/<relativePath>` entries (rejecting `..`, leading `/`, or empty `<relativePath>`).
  - Store source text/data with `CompressionMethod::Deflated`; store binary `models/<drawingId>.*` with `CompressionMethod::Stored` (existing rule).
- Server blob sync:
  - `drafts/` blobs use the existing `put_blob` / `get_blob` pipeline with RBAC permissions matching `drawings/`.
  - `SyncUnitKind::Drawing(id)` carries `status` and `draftWorkspace` metadata inside the drawing unit JSON.
  - **RBAC & `latestDrawingId` (Builder-Check Calls)**:
    - Creating, editing, and promoting Drafts reuse the existing `EditDrawingFiles` (`is_part_drawing_admin`) permission in `crates/qone-core/src/permissions.rs` so no new RBAC schema/UI is required in #378.
    - Creating a Draft or cloning Official → Draft does **not** overwrite `Part.latestDrawingId`; `latestDrawingId` remains on the latest Official drawing and updates only upon `Promote Draft → Official`.

### 4.3 Lifecycle Transitions & Validation Matrix

| Operation | Source State | Target State | Rules & Side Effects |
| :--- | :--- | :--- | :--- |
| **Create Blank/Seeded Draft** | — | `draft` | `annotsets: []`, `latestAnnotsetId: null`. Optional initial PDF and/or 3D model. |
| **Clone Official → Draft** | `official` | `draft` | Copies PDF (`drawings/<newId>.pdf`), 3D model (`models/<newId>.*` + `.qmesh`), and `draftWorkspace` sources if present. **Excludes** `annotsets`, `latestAnnotsetId`, `discussions`, `reviewResults`. |
| **Create / Mutate Annotset** | `draft` | *Blocked* | Rejected in UI (disabled/hidden with tooltip) and in Rust MCP (`create_annotset`, `add_annotset_discussions` return structured error). |
| **Promote Draft → Official** | `draft` | `official` | **One-way, irreversible**. Requires `pageCount >= 1` (valid 2D PDF, optionally accompanied by `model3d`) so Official drawings always satisfy Section 4.1 invariants and support Annotsets. Sets `status = "official"`, marks `draftWorkspace.readOnly = true` (preserving source provenance), updates `Part.latestDrawingId` to this drawing, and initializes default `Annotset 1`. Requires `confirmAction()` in UI. |
| **Revert Official → Draft** | `official` | *Forbidden* | Not supported; users must use **Clone Official → Draft**. |

### 4.4 UI/UX Contract (`docs/standards/ui-design-system.md`)

1. **Single Canonical Entry Points**:
   - `DrawingListSidebar` add-drawing menu: `New Drawing (Official)` and `New Draft Drawing` (allows blank Draft or file upload).
   - `DrawingListSidebar` item context menu:
     - For `draft`: `Promote to Official...` (triggers `confirmAction()`), `Rename Version`, `Delete`.
     - For `official`: `Create Draft Copy` (creates a `draft` clone under the same part/drawing group), plus existing actions.
2. **Visual Distinction**:
   - `DRAFT` badge using `amber` semantic accent + `font-mono` in `DrawingListSidebar` and `MenuBar` breadcrumb.
   - Annotset selector / creation controls are disabled on Draft drawings with clear status copy (`Draft — promote to Official to create Annotsets`).
3. **Blank Draft Empty State (`GeometryViewport` & `PdfViewer`)**:
   - Displays a clean monochrome empty state with the copyable `drawingId` (`font-mono`), `DRAFT` badge, and live MCP connection indicator (`127.0.0.1:47891/mcp`), explaining that AI clients can push 3D models and 2D drawings directly to this Draft.
4. **Live Viewport Hot-Reload**:
   - Backend emits Tauri event `mcp://draft-updated` with `{ drawingId, updatedKind: "model3d" | "drawing2d" | "source" | "created", projectId }`.
   - Frontend updates the in-memory `ProjectData`, marks the project dirty (`markDirty()`), and:
     - On `model3d` update: re-fetches cached `.qmesh` / raw mesh and reloads `GeometryViewport` while preserving current camera/section state when possible.
     - On `drawing2d` update: refreshes `PdfViewer` blob/page count while preserving current page number (clamped to new `pageCount`).

---

## 5. Part B — Q-One Desktop Built-in MCP Extensions (`src-tauri/src/mcp/`)

All new tools are registered in `src-tauri/src/mcp/tools.rs` and respect existing Bearer auth and loopback/host binding settings.

| Tool Name | Mode | Behavior & Guardrails |
| :--- | :--- | :--- |
| `list_drafts` | Read | Lists all drawings with `status == "draft"` across open projects (includes `drawingId`, `version`, `hasModel3d`, `pageCount`, `sourceCount`, `updatedAt`). |
| `get_draft_workspace` | Read | Returns `DraftWorkspace` (sources list, `entryPath`, `adapterId`, `buildMetadata`, recent revisions) for a Draft drawing. |
| `create_draft_drawing` | Write | Creates a new blank (or seeded) Draft drawing under a specified `partId` (or project root), emits `mcp://draft-updated`, returns `drawingId`. |
| `read_draft_source` | Read | Reads UTF-8 content of a `DraftSourceFile` by `drawingId` + `path`. |
| `write_draft_source` | Write | Creates or updates a `DraftSourceFile` (`path`, `kind`, `content`) in a Draft drawing (`status == "draft"` required; rejects `official`). Marks project dirty and emits `mcp://draft-updated`. |
| `delete_draft_source` | Write | Deletes a `DraftSourceFile` from a Draft drawing (`status == "draft"` required). |
| `update_draft_model3d` | Write | Ingests a local 3D file path (`.step/.stp/.iges/.igs/.brep/.glb/.gltf/.obj/.stl/.3mf`) into a Draft drawing. For B-Rep formats, invokes `qone-cad-engine` to generate `.qmesh` before updating state; appends a `DraftRevisionSnapshot`, emits `mcp://draft-updated`, and returns bbox/node summary. |
| `update_draft_drawing2d` | Write | Ingests a local 2D `.pdf` file path (and optional `.dxf` source path to store in `draftWorkspace`), updates `archivePath`/`pageCount`, appends a `DraftRevisionSnapshot`, emits `mcp://draft-updated`. |
| `capture_draft_viewport` | Read | Requests the active Q-One Desktop window to capture a PNG screenshot of the live `3d` (`GeometryViewport`) or `2d` (`PdfViewer`) canvas via a frontend event hook (`mcp://capture-draft-viewport-request` → oneshot response, mirroring `render_drawing_page`), returning base64 PNG + dimensions for AI visual self-check. |

**Existing Tool Guardrails**:
- `create_annotset` and `add_annotset_discussions` MUST check `drawing.status != DrawingStatus::Draft` and return a clear error if targeted at a Draft drawing.

---

## 6. Part C — `Q-One-Plugin` Repository Architecture (MIT)

### 6.1 Repository Layout

```text
Q-One-Plugin/
├── LICENSE                         # MIT License
├── README.md
├── pyproject.toml                  # Python >= 3.10, mcp SDK, core deps + optional extras
├── src/
│   └── qone_plugin/
│       ├── __init__.py
│       ├── server.py               # FastMCP / stdio + streamable-http server entrypoint
│       ├── core/
│       │   ├── registry.py         # Adapter registry & tool routing
│       │   ├── discovery.py        # Environment, CLI, package & Q-One Desktop probe
│       │   ├── qone_bridge.py      # HTTP MCP client -> Q-One Desktop (127.0.0.1:47891/mcp)
│       │   ├── model_db.py         # Read-only SQLite B-Rep/assembly/bbox/parameter DB + diff
│       │   ├── step_checker.py     # Neutral STEP validity, interference, DFM & baseline diff
│       │   └── secrets.py          # OS keychain / env-var secret lookup (never plaintext in config)
│       └── adapters/
│           ├── base.py             # EngineeringAdapter ABC + CapabilityTier + HealthStatus
│           ├── mcad_opensource/    # [Full #378] Build123d, CadQuery, FreeCAD, OpenSCAD, ezdxf->PDF
│           ├── cots/               # [#378 Core] Parametric ISO/DIN fasteners/bearings + local STEP import
│           ├── mcad_commercial/    # [Stub/Contract #378] SolidWorks, NX, Creo, Inventor/Fusion, Onshape, CATIA
│           ├── ecad/               # [Stub/Contract #378] KiCad, Ngspice, commercial ECAD bridges
│           └── cae_simulation/     # [Stub/Contract #378] CalculiX/Gmsh, MuJoCo, commercial FEA/CFD/SI
├── skills/                         # Single source of truth for agent skills & workflows
│   ├── qone-draft-authoring/SKILL.md
│   ├── qone-mcad-opensource/SKILL.md
│   ├── qone-cots/SKILL.md
│   ├── qone-mcad-commercial/SKILL.md
│   ├── qone-ecad/SKILL.md
│   └── qone-simulation/SKILL.md
├── clients/                        # Client-specific manifests & templates
│   ├── claude-code/                # .claude-plugin/plugin.json + .mcp.json
│   ├── antigravity/                # Antigravity plugin manifest + mcp config
│   ├── copilot/                    # VS Code / GitHub Copilot mcp.json + copilot-instructions
│   └── codex/                      # Codex config.toml MCP stanza + skills installer
├── scripts/
│   ├── install.sh                  # macOS/Linux installer (--client claude|antigravity|copilot|codex|all)
│   └── install.ps1                 # Windows PowerShell installer
└── tests/                          # pytest unit & integration tests (mocked bridge + real STEP/DXF checks)
```

### 6.2 Core Layer (`src/qone_plugin/core/`)

1. **`discovery.py` & `registry.py`**:
   - Probes installed Python packages (`build123d`, `cadquery`, `OCP`, `ezdxf`, `trimesh`), CLI binaries (`freecadcmd`, `openscad`, `kicad-cli`, `ngspice`, `ccx`, `gmsh`, `blender`), and live Q-One Desktop MCP reachability (`QONE_MCP_URL`, default `http://127.0.0.1:47891/mcp`).
   - Exposes `qone_discover_capabilities` and `qone_status` tools.
2. **`qone_bridge.py`**:
   - JSON-RPC 2.0 over HTTP client talking to Q-One Desktop's `/mcp` endpoint (supporting optional `QONE_MCP_API_KEY` Bearer token).
   - Provides high-level helpers: `list_projects()`, `list_drafts()`, `create_draft()`, `sync_sources_and_push_model(drawing_id, sources, step_path, pdf_path, dxf_path)`, and `capture_viewport(drawing_id, mode)`.
3. **`model_db.py`**:
   - Builds an ephemeral/cached read-only SQLite database from STEP/B-Rep files (tables: `meta`, `components`, `bodies`, `faces`, `parameters`, `bbox_index`) so AI can query part counts, volumes, bounding boxes, and face radii via SQL without writing ad-hoc scripts.
   - Supports `pin_baseline` and `diff` against a declared scope of changed parts.
4. **`step_checker.py`**:
   - Runs headless B-Rep validation on `.step` files: watertightness/solid validity, minimum wall/feature checks, bounding box, assembly clearance/overlap checks, and baseline comparison.
5. **`secrets.py`**:
   - Reads tokens/credentials from OS keyring or environment variables (`QONE_MCP_API_KEY`); never stores or echoes secrets in MCP tool outputs.

### 6.3 Adapter Layer (`src/qone_plugin/adapters/`)

- **`base.py`**: Defines `EngineeringAdapter` (`id`, `domain`, `tier`, `probe()`, `health()`, `register_tools(mcp)`), ensuring all 5 domains share uniform error envelopes, capability reporting, and health checks.
- **`mcad_opensource/` (Full #378 Implementation)**:
  - `exec_cad_script`: Executes Build123d, CadQuery, FreeCAD (`freecadcmd`), or OpenSCAD scripts in a bounded working directory, exports `.step` (AP214/AP242) + optional `.stl`/`.glb`, automatically indexes into `model_db`, runs `step_checker`, and optionally pushes directly to a Q-One Draft via `qone_bridge`.
  - `generate_2d_drawing`: Generates multi-view orthographic projections (Front, Top, Right, Iso + hidden lines + title block + overall bounding dimensions) from a `.step` file into both `.dxf` (`ezdxf`) and vector `.pdf` (via `OCP`/`matplotlib`/ReportLab), then pushes to Q-One Draft via `update_draft_drawing2d`.
  - `setup_opensource_env`: Guided/automated check and `pip` install helper for zero-license open-source CAD packages.
- **`cots/` (#378 Core)**:
  - `cots_generate_or_fetch`: Parametric generation of standard ISO/DIN fasteners (hex bolts, socket head cap screws, nuts, washers), bearings, and aluminum extrusions in Build123d/STEP, plus local STEP library indexing/import.
- **`mcad_commercial/`, `ecad/`, `cae_simulation/` (#378 Unified Contracts & Stubs)**:
  - Implement `EngineeringAdapter` with `probe()` / `health()` / capability metadata and placeholder/diagnostic tools returning structured `not_configured` / `pending_adapter` guidance so the full 5-domain plugin architecture is testable and extensible without breaking changes.

### 6.4 Four-Client Packaging (`clients/` + `scripts/`)

**Repository & Distribution (Builder-Check Call)**: `ashton2914/Q-One-Plugin` already exists on GitHub (`https://github.com/ashton2914/Q-One-Plugin.git`, currently empty; #378 initializes it with an MIT `LICENSE`). All 4 client manifests and installer scripts default to zero-install Git-backed `uvx` invocation (`uvx --from git+https://github.com/ashton2914/Q-One-Plugin qone-plugin`), with a documented local-clone + `pip install -e .` fallback for offline/development environments.

All 4 clients launch the same `qone-plugin` MCP server and consume the same `skills/` markdown definitions:
1. **Claude Code**: `.claude-plugin/plugin.json` + `.mcp.json` + `skills/` (installable via `/plugin` or `install.sh --client claude`).
2. **Antigravity**: Plugin manifest + MCP server entry + `skills/` (installable into `~/.gemini/config/plugins/qone-plugin` or via `install.sh --client antigravity`).
3. **GitHub Copilot**: VS Code `.vscode/mcp.json` / user `mcp.json` + `.github/copilot-instructions.md` / skills bundle (`install.sh --client copilot`).
4. **Codex**: `~/.codex/config.toml` `[mcp_servers.qone_plugin]` stanza + `~/.codex/skills/` copy/symlink (`install.sh --client codex`).

---

## 7. Part D — Documentation Updates (`docs/guide/` & `website/`)

- Add `docs/guide/desktop/draft-and-plugin.md` (and update `docs/guide/README.md` + `website/` guide routes) covering:
  - Creating and promoting Draft drawings in Q-One Desktop.
  - Enabling Q-One Desktop's built-in MCP server (`127.0.0.1:47891/mcp`).
  - Installing and verifying `Q-One-Plugin` across **Claude Code, Antigravity, GitHub Copilot, and Codex** (with copyable config snippets and `install.sh` / `install.ps1` commands).
  - End-to-end AI Draft authoring workflow (Create Draft → AI models 3D + 2D → Live preview in Q-One → Promote to Official → Annotate).

---

## 8. Decisions Left to the Builder

- Internal Rust module decomposition inside `src-tauri/src/mcp/` (e.g., whether `draft_*` handlers live in `src-tauri/src/mcp/drafts.rs` or `tools.rs`).
- Exact SQLite column types and index names inside `qone_plugin/core/model_db.py`.
- Exact Tailwind utility classes for the `DRAFT` badge and blank Draft empty state, provided they follow `docs/standards/ui-design-system.md` (`amber` accent, `font-mono`, monochrome primary CTA).
- Exact Python packaging build backend in `pyproject.toml` (`hatchling` or `setuptools`).

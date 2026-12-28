# Draft Drawings & Q-One Plugin Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Implement Draft Drawings with live AI authoring via MCP in Q-One Desktop and build the standalone MIT-licensed `Q-One-Plugin` engineering MCP server and four-client bundle (`Claude Code`, `Antigravity`, `GitHub Copilot`, `Codex`), plus official user documentation.

**Architecture:** Dual-layer cooperative architecture. Q-One Desktop (`127.0.0.1:47891/mcp`) remains the `.qone` archive authority and live 3D/2D viewport (`qone-core` / `qone-server` / `webui` bumped to `1.1.0`), while `ashton2914/Q-One-Plugin` runs engineering kernels externally in Python and pushes parametric sources, 3D STEP/meshes, and 2D PDF/DXF drawings to Q-One Drafts over HTTP MCP.

**Tech Stack:** Rust (`qone-core`, `qone-server`, `src-tauri` + Tauri v2), TypeScript 5.8 + React 19 + Tailwind CSS v4 + Three.js + Vitest, Python >= 3.10 (`mcp`, `sqlite3`, `httpx`, `pytest`, optional `build123d` / `cadquery` / `OCP` / `ezdxf` / `freecadcmd` / `openscad`).

**Spec:** [2026-12-28-draft-drawings-and-plugin-design.md](../specs/2026-12-28-draft-drawings-and-plugin-design.md)

## Global Constraints

- Bump `major.minor` from `1.0.0` → `1.1.0` across `crates/qone-core/Cargo.toml`, `crates/qone-server/Cargo.toml`, `webui/package.json`, `crates/qone-core/src/transport.rs` (`REQUIRED_SERVER_VERSION`), and `src/lib/serverClient.ts` (`REQUIRED_SERVER_VERSION`).
- Preserve backward compatibility: legacy `.qone` archives without `DrawingEntry.status` MUST deserialize as `"official"` and omit `draftWorkspace` when absent.
- `Q-One-Plugin` is licensed under MIT; external open-source CAD/ECAD/CAE tools are invoked strictly as optional external CLIs/packages/subprocesses with clean-room adapter code.
- UI follows `docs/standards/ui-design-system.md`: `DRAFT` badge uses `amber` semantic accent + `font-mono`, single canonical entry points, `confirmAction()` for irreversible Draft → Official promotion.
- Maintain strict neutrality across all code, docs, skills, and commits (no external plugin names or reference sources).

## Review Focus

1. **Legacy `.qone` backward compatibility**: A v1.0.0 archive without `DrawingEntry.status` deserializes as `"official"` and still rejects an empty `archivePath` or `pageCount == 0` (pinned in Task 1).
2. **3D-only Draft promotion rejection**: Attempting `Promote Draft → Official` when `model3d != null` and `pageCount == 0` is rejected with a clear validation error (pinned in Task 2 & Task 3).
3. **Draft workspace path traversal**: Passing `../secret.py` or `/etc/passwd` to `validate_draft_archive_path` or `write_draft_source` fails before mutating memory or `.qone` state (pinned in Task 1 & Task 3).
4. **Status-gated MCP mutations**: Calling `create_annotset` or `add_annotset_discussions` on a Draft drawing, or calling `write_draft_source` / `update_draft_model3d` / `update_draft_drawing2d` on an Official drawing, returns a structured error without mutating state (pinned in Task 3).
5. **Offline / missing-kernel resilience in `Q-One-Plugin`**: Calling `qone_discover_capabilities`, `qone_status`, or `exec_cad_script` when Q-One Desktop MCP (`127.0.0.1:47891/mcp`) is unreachable or optional CAD kernels (`build123d`, `OCP`) are absent returns structured, actionable diagnostics without crashing the MCP server (pinned in Task 5 & Task 6).

---

### Task 1: Core/Server `1.1.0` Version Bump, Draft Schema & Archive/Blob Support

**Files:**
- Modify: `crates/qone-core/Cargo.toml`, `crates/qone-server/Cargo.toml`, `webui/package.json`
- Modify: `crates/qone-core/src/transport.rs`, `src/lib/serverClient.ts`, `src/lib/__tests__/serverSync.test.ts`
- Modify: `crates/qone-core/src/model.rs`, `crates/qone-core/src/archive.rs`, `crates/qone-server/src/project_store.rs`
- Modify: `src/types/project.ts`

**Interfaces:**
- Consumes: Existing `DrawingEntry`, `Model3dAttachment`, `validate_archive_path`, `validate_model_archive_path`, `put_blob`/`get_blob` RBAC.
- Produces:
  - Rust: `DrawingStatus` (`Official` | `Draft`), `DraftSourceFile`, `DraftRevisionSnapshot`, `DraftWorkspace`, `DrawingEntry.status`, `DrawingEntry.draft_workspace`, `validate_draft_archive_path(archive_path: &str) -> Result<(), String>`.
  - TypeScript: `DrawingStatus`, `DraftSourceFile`, `DraftRevisionSnapshot`, `DraftWorkspace` on `src/types/project.ts`.
  - Version `1.1.0` across core, server, webui, and `REQUIRED_SERVER_VERSION`.

- [ ] **Step 1: Write failing Rust & Vitest tests for `1.1.0`, Draft serde defaults, blank Draft vs Official validation, and `drafts/` archive path validation**

In `crates/qone-core/src/model.rs` (`mod tests`), `crates/qone-core/src/archive.rs` (`mod tests`), `crates/qone-server/src/project_store.rs` (`mod tests`), and `src/lib/__tests__/serverSync.test.ts`:
- `legacy_drawing_entry_without_status_defaults_to_official`
- `blank_draft_drawing_round_trips_and_official_rejects_empty_archive_path`
- `validate_draft_archive_path_accepts_nested_paths_and_rejects_traversal`
- `server_blob_rbac_permits_drafts_prefix_for_part_drawing_admin`
- Update `serverSync.test.ts` assertions from `"1.0.0"` to `"1.1.0"`.

- [ ] **Step 2: Run tests to verify they fail**

Run: `cargo test --manifest-path crates/qone-core/Cargo.toml && npm test -- src/lib/__tests__/serverSync.test.ts`
Expected: FAIL (missing `DrawingStatus`, `DraftWorkspace`, `validate_draft_archive_path`, and `1.1.0` mismatch).

- [ ] **Step 3: Implement schema, archive validation, server blob prefix, and `1.1.0` bump**

- Bump `version` / `REQUIRED_SERVER_VERSION` to `"1.1.0"` in `crates/qone-core/Cargo.toml`, `crates/qone-server/Cargo.toml`, `webui/package.json`, `crates/qone-core/src/transport.rs`, and `src/lib/serverClient.ts`.
- Add `DrawingStatus`, `DraftSourceFile`, `DraftRevisionSnapshot`, `DraftWorkspace`, and `DrawingEntry.{status, draft_workspace}` in `crates/qone-core/src/model.rs` and `src/types/project.ts`.
- Add `validate_draft_archive_path(archive_path: &str) -> Result<(), String>` in `crates/qone-core/src/archive.rs` (must start with `"drafts/"`, reject `..`, `\`, empty segments, or leading `/`), and allow blank `filename`/`archivePath`/`pageCount == 0` when `status == DrawingStatus::Draft` while preserving strict non-empty PDF validation for `Official`.
- Allow `drafts/` prefix alongside `drawings/` and `models/` in `crates/qone-server/src/project_store.rs` `put_blob`/`get_blob` RBAC.

- [ ] **Step 4: Run tests to verify they pass**

Run: `cargo test --manifest-path crates/qone-core/Cargo.toml && cargo test --manifest-path crates/qone-server/Cargo.toml && npm test -- src/lib/__tests__/serverSync.test.ts`
Expected: PASS across all tests.

- [ ] **Step 5: Commit**

```bash
git add crates/ webui/package.json src/types/project.ts src/lib/serverClient.ts src/lib/__tests__/serverSync.test.ts
git commit -m "feat(core): bump server/core to 1.1.0 and add Draft drawing schema and archive support"
```

---

### Task 2: Pure Draft Lifecycle Domain Logic (`src/lib/draftDrawings.ts`)

**Files:**
- Create: `src/lib/draftDrawings.ts`
- Test: `src/lib/__tests__/draftDrawings.test.ts`

**Interfaces:**
- Consumes: `DrawingEntry`, `DrawingStatus`, `DraftWorkspace`, `Part` from `src/types/project.ts`.
- Produces:
  - `isDraftDrawing(drawing: Pick<DrawingEntry, "status"> | null | undefined): boolean`
  - `canCreateAnnotsetOnDrawing(drawing: Pick<DrawingEntry, "status"> | null | undefined): boolean`
  - `canPromoteDraftToOfficial(drawing: DrawingEntry): { ok: true } | { ok: false; reason: string }`
  - `createBlankDraftDrawing(params: { id: string; version: string; createdBy?: string; nowIso: string }): DrawingEntry`
  - `cloneOfficialToDraft(params: { source: DrawingEntry; newId: string; version: string; createdBy?: string; nowIso: string }): DrawingEntry`
  - `promoteDraftToOfficial(params: { drawing: DrawingEntry; nowIso: string; updatedBy?: string }): DrawingEntry`

- [ ] **Step 1: Write failing Vitest unit tests**

In `src/lib/__tests__/draftDrawings.test.ts`:
- `isDraftDrawing_returns_false_when_status_missing_or_official`
- `canCreateAnnotsetOnDrawing_blocks_draft_and_allows_official`
- `canPromoteDraftToOfficial_rejects_blank_and_3d_only_drafts_requiring_pageCount_gte_1`
- `cloneOfficialToDraft_copies_pdf_model3d_and_sources_but_strips_annotsets`
- `promoteDraftToOfficial_sets_official_freezes_draftWorkspace_and_initializes_annotset_1`

- [ ] **Step 2: Run test to verify it fails**

Run: `npm test -- src/lib/__tests__/draftDrawings.test.ts`
Expected: FAIL (`Cannot find module '../draftDrawings'`).

- [ ] **Step 3: Implement `src/lib/draftDrawings.ts`**

Implement the pure functions matching the signatures above, ensuring `cloneOfficialToDraft` resets `annotsets: []`, `latestAnnotsetId: null`, and remaps `archivePath`/`model3d.archivePath` under the caller-provided or new drawing IDs as needed, and `promoteDraftToOfficial` throws if `!canPromoteDraftToOfficial(drawing).ok` and sets `draftWorkspace.readOnly = true`.

- [ ] **Step 4: Run test to verify it passes**

Run: `npm test -- src/lib/__tests__/draftDrawings.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/lib/draftDrawings.ts src/lib/__tests__/draftDrawings.test.ts
git commit -m "feat(drawings): add pure Draft lifecycle domain helpers and unit tests"
```

---

### Task 3: Q-One Desktop Built-in MCP Draft Tools, Guardrails & Tauri Commands

**Files:**
- Create: `src-tauri/src/mcp/drafts.rs`
- Modify: `src-tauri/src/mcp/mod.rs`, `src-tauri/src/mcp/tools.rs`, `src-tauri/src/mcp/server.rs`
- Modify: `src-tauri/src/project.rs`, `src-tauri/src/geometry.rs`, `src-tauri/src/lib.rs`

**Interfaces:**
- Consumes: `DrawingEntry`, `DrawingStatus`, `DraftWorkspace`, `validate_draft_archive_path`, `validate_pdf_bytes` from `qone-core`; `qone-cad-engine` invocation in `geometry.rs`; `McpState` pending request pattern in `mcp/mod.rs`.
- Produces:
  - MCP tools: `list_drafts`, `get_draft_workspace`, `create_draft_drawing`, `read_draft_source`, `write_draft_source`, `delete_draft_source`, `update_draft_model3d`, `update_draft_drawing2d`, `capture_draft_viewport`.
  - Tauri events: `mcp://draft-updated` (`{ projectId, drawingId, updatedKind }`), `mcp://capture-draft-viewport-request`.
  - Tauri commands: `create_blank_draft_drawing`, `clone_drawing_to_draft`, `promote_draft_to_official`, `ack_capture_draft_viewport`.

- [ ] **Step 1: Write failing Rust tests for Draft MCP tools, path traversal, and status guardrails**

In `src-tauri/src/mcp/drafts.rs` (`mod tests`) and `src-tauri/src/mcp/tools.rs` (`mod tests`):
- `create_annotset_and_add_discussions_reject_draft_drawing`
- `write_draft_source_rejects_official_drawing_and_path_traversal`
- `create_draft_drawing_and_read_write_delete_source_round_trip`
- `update_draft_drawing2d_validates_pdf_and_appends_revision`

- [ ] **Step 2: Run tests to verify they fail**

Run: `cargo test --manifest-path src-tauri/Cargo.toml mcp::`
Expected: FAIL (missing `drafts` module and new tool definitions).

- [ ] **Step 3: Implement `src-tauri/src/mcp/drafts.rs`, wire `tools.rs`/`mod.rs`/`server.rs`, and add Tauri commands**

- Implement `draft_*` tool schemas and handlers in `src-tauri/src/mcp/drafts.rs` and register them in `tools.rs` (`tool_definitions` + `execute_tool`).
- Enforce `drawing.status != DrawingStatus::Draft` guard in `create_annotset` and `add_annotset_discussions`.
- Enforce `drawing.status == DrawingStatus::Draft` and `validate_draft_archive_path` in all mutating `draft_*` tools.
- Wire `update_draft_model3d` to reuse `geometry.rs` format classification + `qone-cad-engine` `.qmesh` generation.
- Wire `capture_draft_viewport` using the same oneshot-channel + Tauri event pattern as `render_drawing_page` (`mcp://capture-draft-viewport-request` → `ack_capture_draft_viewport`).
- Expose `create_blank_draft_drawing`, `clone_drawing_to_draft`, `promote_draft_to_official` Tauri commands in `project.rs` / `lib.rs` (reusing `EditDrawingFiles` RBAC for server-synced projects and updating `Part.latest_drawing_id` only on promotion).

- [ ] **Step 4: Run tests to verify they pass**

Run: `cargo test --manifest-path src-tauri/Cargo.toml`
Expected: PASS (all existing + new Rust tests).

- [ ] **Step 5: Commit**

```bash
git add src-tauri/src/
git commit -m "feat(mcp): add Draft drawing MCP tools, annotset guardrails, and viewport capture"
```

---

### Task 4: Q-One Desktop Draft UI, Blank Empty States & Live Viewport Hot-Reload

**Files:**
- Modify: `src/lib/tauriApi.ts`, `src/App.tsx`
- Modify: `src/components/DrawingListSidebar.tsx`, `src/components/MenuBar.tsx`
- Modify: `src/components/GeometryViewport.tsx`, `src/components/PdfViewer.tsx`
- Modify: `src/locales/*.json` (9 locale files)

**Interfaces:**
- Consumes: `src/lib/draftDrawings.ts`, Tauri commands (`create_blank_draft_drawing`, `clone_drawing_to_draft`, `promote_draft_to_official`, `ack_capture_draft_viewport`), Tauri events (`mcp://draft-updated`, `mcp://capture-draft-viewport-request`).
- Produces: Complete Draft UI lifecycle in Desktop app + live 3D/2D canvas hot-reload and viewport screenshot responder.

- [ ] **Step 1: Write failing Vitest tests for Draft UI helpers & breadcrumb/sidebar state**

In `src/lib/__tests__/draftDrawings.test.ts` (or `menuBreadcrumb.test.ts`):
- `draft_drawing_displays_draft_badge_and_disables_annotset_creation`
- `draft_updated_event_clamps_current_page_within_new_page_count`

- [ ] **Step 2: Run tests to verify they fail**

Run: `npm test -- src/lib/__tests__/draftDrawings.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implement UI components, Tauri bridge, and hot-reload listeners**

- Add `tauriApi.ts` wrappers for `createBlankDraftDrawing`, `cloneDrawingToDraft`, `promoteDraftToOfficial`, `ackCaptureDraftViewport`.
- In `DrawingListSidebar.tsx`: add `New Draft Drawing` option in the add-drawing menu, `DRAFT` badge (`amber` + `font-mono`), `Promote to Official...` (using `confirmAction()`) on Draft context menu, `Create Draft Copy` on Official context menu, and disable Annotset `+` button on Drafts.
- In `MenuBar.tsx`: render `DRAFT` badge in breadcrumb when viewing a Draft drawing.
- In `GeometryViewport.tsx` and `PdfViewer.tsx`: render Blank Draft empty state (with copyable `drawingId` in `font-mono`, `DRAFT` badge, and live MCP URL indicator) when `model3d == null` / `pageCount == 0`; register `mcp://capture-draft-viewport-request` handler to capture WebGL/PDF canvas PNG.
- In `App.tsx`: listen to `mcp://draft-updated`, sync updated project state, call `markDirty()`, and preserve camera/page state across hot-reloads.
- Add i18n keys across `src/locales/*.json`.

- [ ] **Step 4: Run frontend tests and production build**

Run: `npm test && npm run build`
Expected: PASS (`tsc` + `vite build` + all Vitest suites green).

- [ ] **Step 5: Commit**

```bash
git add src/
git commit -m "feat(ui): add Draft drawing lifecycle UI, blank empty states, and live MCP hot-reload"
```

---

### Task 5: `Q-One-Plugin` Repository Bootstrap (MIT), Core Registry, Discovery & `qone_bridge.py`

**Files (in `/Users/ashton/git/ashton2914/Q-One-Plugin`):**
- Create: `LICENSE` (MIT), `README.md`, `pyproject.toml`
- Create: `src/qone_plugin/__init__.py`, `src/qone_plugin/server.py`
- Create: `src/qone_plugin/adapters/__init__.py`, `src/qone_plugin/adapters/base.py`
- Create: `src/qone_plugin/core/__init__.py`, `core/registry.py`, `core/discovery.py`, `core/qone_bridge.py`, `core/secrets.py`
- Test: `tests/test_discovery_and_bridge.py`

**Interfaces:**
- Consumes: Q-One Desktop HTTP MCP (`/mcp` JSON-RPC 2.0 on `QONE_MCP_URL`, default `http://127.0.0.1:47891/mcp`).
- Produces:
  - `EngineeringAdapter` ABC (`id`, `domain`, `tier`, `probe()`, `health()`, `register_tools(mcp)`).
  - `QOneBridge` (`list_projects`, `list_drafts`, `create_draft`, `sync_sources_and_push_model`, `capture_viewport`).
  - MCP tools: `qone_discover_capabilities`, `qone_status`.

- [ ] **Step 1: Initialize `Q-One-Plugin` local clone/repo with MIT `LICENSE` and write failing `pytest` tests**

In `tests/test_discovery_and_bridge.py`:
- `test_discover_capabilities_handles_offline_qone_desktop_gracefully`
- `test_qone_bridge_sends_jsonrpc_with_optional_bearer_token`
- `test_registry_reports_adapter_health_and_tiers`

- [ ] **Step 2: Run `pytest` to verify it fails**

Run: `pytest tests/test_discovery_and_bridge.py -v`
Expected: FAIL (`ModuleNotFoundError: No module named 'qone_plugin'`).

- [ ] **Step 3: Implement `pyproject.toml`, `base.py`, `registry.py`, `discovery.py`, `qone_bridge.py`, `secrets.py`, and `server.py`**

Implement clean-room MIT Python package (`hatchling` backend, `qone-plugin` console script entrypoint), HTTP JSON-RPC 2.0 client in `qone_bridge.py` with clear offline error payloads, and `secrets.py` reading `QONE_MCP_API_KEY` from env/OS keyring without ever echoing secrets.

- [ ] **Step 4: Run `pytest` to verify it passes**

Run: `pytest tests/test_discovery_and_bridge.py -v`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add LICENSE README.md pyproject.toml src/ tests/
git commit -m "feat: bootstrap Q-One-Plugin core, adapter registry, discovery, and Q-One MCP bridge"
```

---

### Task 6: `Q-One-Plugin` Read-Only B-Rep `model_db.py` & Neutral `step_checker.py`

**Files (in `/Users/ashton/git/ashton2914/Q-One-Plugin`):**
- Create: `src/qone_plugin/core/model_db.py`, `src/qone_plugin/core/step_checker.py`
- Test: `tests/test_model_db.py`, `tests/test_step_checker.py`

**Interfaces:**
- Consumes: `server.py` MCP registration, optional `OCP` / `build123d` / `cadquery` packages (with graceful fallback when absent).
- Produces:
  - `ModelDbManager`: SQLite snapshot (`meta`, `components`, `bodies`, `faces`, `parameters`, `bbox_index`), `query(sql)`, `pin_baseline()`, `diff(declared_scope)`.
  - `check_step_file(step_path, baseline_step_path=None) -> StepCheckResult`.
  - MCP tools: `qone_query_model_db`, `qone_check_step`.

- [ ] **Step 1: Write failing `pytest` tests**

In `tests/test_model_db.py` and `tests/test_step_checker.py`:
- `test_model_db_rejects_non_select_sql_and_queries_seeded_snapshot`
- `test_model_db_baseline_diff_flags_out_of_scope_volume_or_bbox_shift`
- `test_step_checker_reports_missing_kernel_gracefully_when_ocp_unavailable`
- `test_step_checker_validates_step_header_and_geometry_when_kernel_available`

- [ ] **Step 2: Run `pytest` to verify it fails**

Run: `pytest tests/test_model_db.py tests/test_step_checker.py -v`
Expected: FAIL.

- [ ] **Step 3: Implement `model_db.py` and `step_checker.py`**

Enforce strict read-only `SELECT`-only SQL execution (`PRAGMA query_only = ON` + statement check), implement baseline pinning & scope-aware diffing, and register `qone_query_model_db` and `qone_check_step` on the MCP server.

- [ ] **Step 4: Run `pytest` to verify it passes**

Run: `pytest tests/test_model_db.py tests/test_step_checker.py -v`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/qone_plugin/core/ tests/
git commit -m "feat(core): add read-only SQLite model_db and neutral STEP checker"
```

---

### Task 7: `Q-One-Plugin` Adapters — Full `mcad_opensource/` & `cots/` + Unified Contracts

**Files (in `/Users/ashton/git/ashton2914/Q-One-Plugin`):**
- Create: `src/qone_plugin/adapters/mcad_opensource/__init__.py`, `runner.py`, `drawing2d.py`
- Create: `src/qone_plugin/adapters/cots/__init__.py`, `parametric.py`
- Create: `src/qone_plugin/adapters/mcad_commercial/__init__.py`
- Create: `src/qone_plugin/adapters/ecad/__init__.py`
- Create: `src/qone_plugin/adapters/cae_simulation/__init__.py`
- Test: `tests/test_adapters.py`

**Interfaces:**
- Consumes: `EngineeringAdapter`, `QOneBridge`, `ModelDbManager`, `check_step_file`.
- Produces:
  - `mcad_opensource` tools: `exec_cad_script`, `generate_2d_drawing`, `setup_opensource_env`.
  - `cots` tool: `cots_generate_or_fetch`.
  - `mcad_commercial`, `ecad`, `cae_simulation` adapters implementing `probe()`, `health()`, and structured `not_configured` / `pending_adapter` contract tools.

- [ ] **Step 1: Write failing `pytest` tests**

In `tests/test_adapters.py`:
- `test_mcad_opensource_exec_cad_script_validates_engine_and_pushes_to_bridge_mock`
- `test_generate_2d_drawing_produces_valid_dxf_and_pdf_bytes`
- `test_cots_parametric_generates_iso_bolt_spec_and_step_when_kernel_present`
- `test_stub_adapters_report_consistent_probe_and_pending_status`

- [ ] **Step 2: Run `pytest` to verify it fails**

Run: `pytest tests/test_adapters.py -v`
Expected: FAIL.

- [ ] **Step 3: Implement all 5 adapter packages and register them in `server.py`**

Implement bounded subprocess/script execution for `build123d` / `cadquery` / `freecadcmd` / `openscad`, `ezdxf` + vector `.pdf` orthographic projection export in `drawing2d.py`, parametric ISO/DIN fastener/bearing generator in `cots/parametric.py`, and uniform `EngineeringAdapter` contracts for `mcad_commercial`, `ecad`, and `cae_simulation`.

- [ ] **Step 4: Run `pytest` to verify it passes**

Run: `pytest tests/test_adapters.py -v`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/qone_plugin/adapters/ src/qone_plugin/server.py tests/test_adapters.py
git commit -m "feat(adapters): implement open-source MCAD/2D, parametric COTS, and 5-domain contracts"
```

---

### Task 8: `Q-One-Plugin` Single-Source Skills, Four-Client Packaging & Installers

**Files (in `/Users/ashton/git/ashton2914/Q-One-Plugin`):**
- Create: `skills/qone-draft-authoring/SKILL.md`, `skills/qone-mcad-opensource/SKILL.md`, `skills/qone-cots/SKILL.md`, `skills/qone-mcad-commercial/SKILL.md`, `skills/qone-ecad/SKILL.md`, `skills/qone-simulation/SKILL.md`
- Create: `clients/claude-code/.claude-plugin/plugin.json`, `clients/claude-code/.mcp.json`
- Create: `clients/antigravity/plugin.json`, `clients/antigravity/mcp.json`
- Create: `clients/copilot/mcp.json`, `clients/copilot/copilot-instructions.md`
- Create: `clients/codex/config.toml`, `clients/codex/README.md`
- Create: `scripts/install.sh`, `scripts/install.ps1`
- Test: `tests/test_clients.py`

**Interfaces:**
- Consumes: `qone-plugin` CLI entrypoint (`uvx --from git+https://github.com/ashton2914/Q-One-Plugin qone-plugin`).
- Produces: Validated manifests for Claude Code, Antigravity, GitHub Copilot, and Codex + cross-platform installers.

- [ ] **Step 1: Write failing `pytest` validation test for all 4 client manifests & skills**

In `tests/test_clients.py`:
- `test_all_client_manifests_parse_cleanly_and_reference_qone_plugin`
- `test_all_skill_files_have_valid_frontmatter_and_neutral_content`

- [ ] **Step 2: Run `pytest` to verify it fails**

Run: `pytest tests/test_clients.py -v`
Expected: FAIL.

- [ ] **Step 3: Author `skills/`, `clients/*`, `scripts/install.sh`, and `scripts/install.ps1`**

Write the 6 single-source skills, all 4 client manifests using `uvx --from git+https://github.com/ashton2914/Q-One-Plugin qone-plugin` (plus local fallback documented in `README.md`), and idempotent `--client claude|antigravity|copilot|codex|all` installers.

- [ ] **Step 4: Run full `Q-One-Plugin` test suite**

Run: `pytest -v`
Expected: PASS across all tests.

- [ ] **Step 5: Commit & Push `Q-One-Plugin`**

```bash
git add skills/ clients/ scripts/ tests/test_clients.py README.md
git commit -m "feat(clients): add single-source skills, 4-client manifests, and installers"
```

---

### Task 9: Official Q-One Documentation & Website Guide

**Files (in Q-One worktree):**
- Create: `docs/guide/desktop/draft-and-plugin.md`
- Modify: `docs/guide/README.md`
- Modify: `website/src/lib/docs.ts` (if curated slug list requires registration)
- Test: `website/src/lib/__tests__/docs.test.ts`

**Interfaces:**
- Consumes: `Q-One-Plugin` installation commands, Q-One Desktop MCP endpoint (`127.0.0.1:47891/mcp`), Draft → Official UI workflow.
- Produces: Public user guide explaining Draft mode + installing `Q-One-Plugin` on GitHub Copilot, Codex, Antigravity, and Claude Code.

- [ ] **Step 1: Write failing test in `website/src/lib/__tests__/docs.test.ts`**

Add assertion verifying `"desktop/draft-and-plugin.md"` is included in the website guide catalog/navigation list.

- [ ] **Step 2: Run website test to verify it fails**

Run: `npm --prefix website test`
Expected: FAIL.

- [ ] **Step 3: Write `docs/guide/desktop/draft-and-plugin.md` and link it in `docs/guide/README.md` & `website/src/lib/docs.ts`**

Document:
1. Creating Drafts, cloning Official → Draft, and promoting Draft → Official in Q-One Desktop.
2. Enabling Q-One Desktop built-in MCP (`127.0.0.1:47891/mcp`).
3. Installing & verifying `Q-One-Plugin` for **Claude Code**, **Antigravity**, **GitHub Copilot**, and **Codex**.

- [ ] **Step 4: Run website tests & build + full Q-One verification**

Run: `npm --prefix website test && npm --prefix website run build && npm test && npm run build && cargo test --manifest-path src-tauri/Cargo.toml`
Expected: PASS across all suites and builds.

- [ ] **Step 5: Commit**

```bash
git add docs/ website/
git commit -m "docs(guide): add Draft drawing and Q-One-Plugin 4-client installation guide"
```

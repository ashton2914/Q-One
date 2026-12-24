# Q-One Built-in MCP Server Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Embed a standard Streamable HTTP MCP server in Q-One's Rust backend with Preferences UI configuration, live React project state sync, read-only project/review inspection tools, and an append-only `create_review` tool enforcing the `AI Generate - ` prefix.

**Architecture:** Rust (`src-tauri/src/mcp/`) runs an `axum` + `tokio` HTTP server (`POST /mcp`) backed by an in-memory `Arc<RwLock<Option<ProjectData>>>` mirror synced from `src/App.tsx`. Read tools query the mirror directly; `create_review` validates atomically, appends to the mirror without touching existing reviews or `latestAnnotationRevisionId`, and emits `mcp://review-created` so `App.tsx` merges the delta via a pure helper and calls `markDirty()`.

**Tech Stack:** Rust 2021, Tauri v2, `axum` 0.8, `tokio` 1 (rt/net/sync), `serde` / `serde_json`, `uuid`, React 19, TypeScript 5.8 (strict), Tailwind CSS v4, `lucide-react`, Vitest.

**Spec:** `docs/superpowers/specs/2026-11-30-mcp-server-design.md`

## Global Constraints

- Work strictly inside `../Q-One.worktrees/3-mcp-server` on branch `feat/3-mcp-server` (cut from `origin/dev`); never touch primary checkout or `main`/`dev`.
- MCP server defaults: `enabled: true`, `host: "127.0.0.1"`, `port: 47891`, `apiKey: ""`.
- Persist `mcp` inside `~/.config/qone/settings.json` with Unix `0600` file permissions and backward-compatible `#[serde(default)]` loading.
- Zero update/delete/rename/select-official MCP tools; `create_review` must never modify existing `AnnotationRevision`, `Dimension`, `PointGroup`, or `latestAnnotationRevisionId`.
- Enforce `"AI Generate - "` title prefix (no double-prefixing) and case-insensitive unique review names per drawing.
- Enforce MCP `2025-03-26` localhost `Origin` validation (allow missing `Origin` and loopback origins `localhost`/`127.0.0.1`/`[::1]`; reject others with `403`) and constant-time `Bearer`/`X-API-Key` auth (`401`) when `apiKey` is non-empty.
- UI uses Q-One `@theme` tokens, `src/components/ui/` primitives (`Switch`, `Input`, `Button`, `Badge`), `lucide-react` icons, `font-mono` for technical values, and English UI copy/comments.
- Mandatory verification before completion: `cargo test --manifest-path src-tauri/Cargo.toml`, `npm test`, `npm run build`.

## Review Focus

1. **Legacy drawings with empty `annotationRevisions`**: `list_reviews` / `get_review` handle legacy drawings cleanly and `create_review` appends without corrupting unnormalized drawings (pinned in Task 2 tests).
2. **Malformed JSON / bad `Origin` / bad auth on `POST /mcp`**: returns clean JSON-RPC `-32700`, `403`, or `401` without panicking the async worker (pinned in Task 3 tests).
3. **Port conflict (`EADDRINUSE`) on startup or hot-restart**: never panics Q-One; records `lastError`, sets `running: false`, and allows recovery on a new port (pinned in Task 3 tests).
4. **Concurrent user edits vs. `create_review` delta merge**: `mergeMcpCreatedReview` appends only new `(revision, dimensions, pointGroups)`, ignores duplicate `revision.id`, and preserves concurrent edits + `latestAnnotationRevisionId` (pinned in Task 4 tests).
5. **Invalid `tempId` cross-references in `create_review`**: wrong kind (`linkedPointRefs` referencing a `note`), cross-page point group refs, or duplicate `tempId`s fail atomically before mutating state with field-path errors (pinned in Task 2 tests).

---

### Task 1: Rust `McpSettings` Persistence & Unix `0600` Permissions

**Files:**
- Modify: `src-tauri/src/settings.rs`

**Interfaces:**
- Consumes: `AppSettings`, `save_settings_to_path`, `load_settings_from_path` in `src-tauri/src/settings.rs`
- Produces:
  - `pub struct McpSettings { pub enabled: bool, pub host: String, pub port: u16, pub api_key: String }` (with `Default`: `enabled: true`, `host: "127.0.0.1"`, `port: 47891`, `api_key: ""`)
  - `AppSettings.mcp: McpSettings` (with `#[serde(default)]`)

- [ ] **Step 1: Write failing tests in `src-tauri/src/settings.rs`**

Add unit tests covering:
- `default_mcp_settings_are_enabled_on_loopback_47891`: asserts `AppSettings::default().mcp == McpSettings { enabled: true, host: "127.0.0.1".into(), port: 47891, api_key: "".into() }`.
- `loads_legacy_settings_json_without_mcp_field_using_defaults`: writes a JSON string without `"mcp"` to a temp path and asserts `load_settings_from_path` succeeds with `loaded.mcp == McpSettings::default()`.
- `saves_and_loads_mcp_settings_round_trip_with_private_permissions`: saves custom `McpSettings` (including non-empty `api_key`), reloads and asserts equality; on `#[cfg(unix)]`, asserts file mode `& 0o777 == 0o600`.

- [ ] **Step 2: Run Rust tests to verify failure**

Run: `cargo test --manifest-path src-tauri/Cargo.toml settings::tests`
Expected: FAIL (missing `McpSettings` / `mcp` field).

- [ ] **Step 3: Implement `McpSettings`, `AppSettings.mcp`, and Unix `0600` mode in `src-tauri/src/settings.rs`**

Add `McpSettings` with `#[serde(rename_all = "camelCase", default)]`, default helpers (`true`, `"127.0.0.1"`, `47891`), add `#[serde(default)] pub mcp: McpSettings` to `AppSettings`, and in `save_settings_to_path` set permissions `0o600` on `tmp_path` before `fs::rename` under `#[cfg(unix)]`.

- [ ] **Step 4: Run Rust tests to verify pass**

Run: `cargo test --manifest-path src-tauri/Cargo.toml settings::tests`
Expected: PASS (all settings tests green).

- [ ] **Step 5: Commit**

```bash
git add src-tauri/src/settings.rs
git commit -m "feat(mcp): add McpSettings persistence with private file mode (#3)"
```

---

### Task 2: Rust MCP Validation, Title Enforcement & Tool Handlers

**Files:**
- Create: `src-tauri/src/mcp/mod.rs`
- Create: `src-tauri/src/mcp/validation.rs`
- Create: `src-tauri/src/mcp/tools.rs`
- Modify: `src-tauri/src/lib.rs` (declare `pub mod mcp;`)

**Interfaces:**
- Consumes: `crate::project::{ProjectData, DrawingEntry, AnnotationRevision, Dimension, PointGroup, GdtSpec, GdtDatumRef, PointSpec, MarkerPosition, LinkedPointSet}`
- Produces:
  - `pub const AI_REVIEW_PREFIX: &str = "AI Generate - ";`
  - `pub struct McpCreatedReviewPayload { pub drawing_id: String, pub revision: AnnotationRevision, pub dimensions: Vec<Dimension>, pub point_groups: Vec<PointGroup> }` (camelCase serde)
  - `pub fn normalize_ai_review_title(raw_title: &str, existing: &[AnnotationRevision]) -> String`
  - `pub fn build_validated_review(project: &ProjectData, input: CreateReviewInput) -> Result<(McpCreatedReviewPayload, HashMap<String, String>), Vec<String>>`
  - `pub fn list_tool_definitions() -> Vec<serde_json::Value>` (exact 5 tools: `get_project_overview`, `list_reviews`, `get_review`, `search_reviews`, `create_review`)
  - `pub fn execute_tool(project: &mut Option<ProjectData>, name: &str, args: serde_json::Value) -> ToolExecutionOutcome` (returns JSON text + `is_error` + optional `McpCreatedReviewPayload` for event emission)

- [ ] **Step 1: Write failing unit tests in `src-tauri/src/mcp/tools.rs` and `src-tauri/src/mcp/validation.rs`**

Cover:
- `normalize_ai_review_title`: plain title `"Pass 1"` → `"AI Generate - Pass 1"`; already-prefixed `"AI Generate - Pass 1"` / `"ai generate - Pass 1"` → `"AI Generate - Pass 1"` (no double prefix); empty title → `"AI Generate - Review N"`; case-insensitive collision → `"AI Generate - Pass 1 (2)"`.
- `build_validated_review`:
  - All 6 annotation kinds (`linear`, `gdt`, `non_dimensional`, `note`, `point`, `datum`) with `tempId` remapping for `linkedPointRefs`, `linkedPointSets`, `linkedNoteRefs`, and `pointGroups` into fresh UUIDs.
  - Rejects missing `drawingId`, out-of-range `page`, missing `nominal` on `linear`, invalid `gdt.symbol` / empty `gdt.tolerance`, empty `notes` on `note`/`non_dimensional`, empty coords or duplicate same-page point `name` on `point`, out-of-bounds `marker`.
  - Rejects invalid `tempId` references: duplicate `tempId`, `linkedPointRefs` referencing a `note`, `pointGroups` referencing a point on a different page.
- `execute_tool`:
  - Returns `is_error: true` when `project` is `None`.
  - `get_project_overview`, `list_reviews` (including legacy drawing with empty `annotationRevisions`), `get_review` (by `reviewId` and by `reviewName`), `search_reviews` (query, kind, page, limit/truncation).
  - `create_review`: appends new review/dimensions/pointGroups, leaves all existing reviews/dimensions and `latestAnnotationRevisionId` completely unchanged, returns `McpCreatedReviewPayload`.
  - `list_tool_definitions`: contains exactly the 5 expected tool names and zero update/delete/rename tools.

- [ ] **Step 2: Run Rust tests to verify failure**

Run: `cargo test --manifest-path src-tauri/Cargo.toml mcp::`
Expected: FAIL (modules not yet implemented).

- [ ] **Step 3: Implement `validation.rs`, `tools.rs`, and initial `mod.rs`**

Implement strict serde input types, field-path error collection (all-or-nothing validation), 14 valid `GdtSymbol` values matching `src/types/project.ts`, `normalize_ai_review_title`, JSON Schema definitions in `list_tool_definitions()`, and `execute_tool()`.

- [ ] **Step 4: Run Rust tests to verify pass**

Run: `cargo test --manifest-path src-tauri/Cargo.toml mcp::`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src-tauri/src/lib.rs src-tauri/src/mcp/
git commit -m "feat(mcp): implement read and append-only create_review MCP tools (#3)"
```

---

### Task 3: Rust MCP Streamable HTTP Server, Auth, Origin Guard & Tauri Commands

**Files:**
- Modify: `src-tauri/Cargo.toml` (add `axum = "0.8"`, `tokio = { version = "1", features = ["net", "rt-multi-thread", "sync", "macros"] }`)
- Create: `src-tauri/src/mcp/protocol.rs`
- Create: `src-tauri/src/mcp/server.rs`
- Modify: `src-tauri/src/mcp/mod.rs`
- Modify: `src-tauri/src/lib.rs` (manage `McpState`, register Tauri commands, auto-start in `.setup()`)

**Interfaces:**
- Consumes: `crate::mcp::tools::{list_tool_definitions, execute_tool, ToolExecutionOutcome}`, `crate::settings::{McpSettings, load_app_settings, save_app_settings}`
- Produces:
  - `pub struct McpState` (managed by Tauri; holds `Arc<RwLock<Option<ProjectData>>>` + server lifecycle handle)
  - `pub struct McpServerStatus { pub running: bool, pub enabled: bool, pub host: String, pub port: u16, pub url: String, pub auth_enabled: bool, pub last_error: Option<String> }` (camelCase serde)
  - Tauri commands: `sync_mcp_project_state`, `get_mcp_status`, `apply_mcp_settings`
  - Tauri event emitted on `create_review`: `"mcp://review-created"` with `McpCreatedReviewPayload`

- [ ] **Step 1: Add `axum` and `tokio` dependencies to `src-tauri/Cargo.toml` and write failing protocol/HTTP tests**

Write tests in `src-tauri/src/mcp/protocol.rs` and `src-tauri/src/mcp/server.rs` covering:
- `initialize` returns `protocolVersion: "2025-03-26"`, `capabilities.tools`, `serverInfo.name == "q-one-mcp"`, and non-empty `instructions`.
- `notifications/initialized` returns HTTP `202` with empty body; `ping` returns `{}`; malformed JSON returns JSON-RPC `-32700`.
- `GET /mcp` returns `405` with `Allow: POST`; `DELETE /mcp` returns `204`.
- Origin guard: no `Origin` allowed; `Origin: http://localhost:5173` and `Origin: http://127.0.0.1:8080` allowed (including `OPTIONS /mcp` CORS preflight); `Origin: https://evil.example` rejected with `403`.
- Constant-time auth: when `api_key` is set, missing/wrong key returns `401`; `Authorization: Bearer <key>` and `X-API-Key: <key>` succeed.
- Live server integration test bound to `127.0.0.1:0`: `initialize` → `tools/list` → `tools/call(create_review)` → verifies `on_review_created` callback fires and subsequent `tools/call(list_reviews)` reflects the new review → graceful shutdown.
- Port conflict test: binding a second server to an already-bound `TcpListener` port returns `running: false` with non-empty `last_error` without panicking.

- [ ] **Step 2: Run Rust tests to verify failure**

Run: `cargo test --manifest-path src-tauri/Cargo.toml mcp::`
Expected: FAIL.

- [ ] **Step 3: Implement `protocol.rs`, `server.rs`, `McpState`, and wire into `src-tauri/src/lib.rs`**

- Implement constant-time token comparison (`ct_eq`).
- Implement `is_allowed_origin(origin: &str) -> bool` checking scheme `http`/`https` and host in `{"localhost", "127.0.0.1", "[::1]"}`.
- Build `axum::Router` for `/mcp` (`post`, `get`, `delete`, `options`) with shared `Arc` state and callback hook `Arc<dyn Fn(McpCreatedReviewPayload) + Send + Sync>` (in Tauri runtime, emits `app_handle.emit("mcp://review-created", payload)`).
- Wire `McpState`, `.setup()` auto-start using `load_app_settings()`, and `sync_mcp_project_state`, `get_mcp_status`, `apply_mcp_settings` into `src-tauri/src/lib.rs`.

- [ ] **Step 4: Run full Rust test suite**

Run: `cargo test --manifest-path src-tauri/Cargo.toml`
Expected: PASS (all existing + new Rust tests green).

- [ ] **Step 5: Commit**

```bash
git add src-tauri/Cargo.toml src-tauri/Cargo.lock src-tauri/src/lib.rs src-tauri/src/mcp/
git commit -m "feat(mcp): add Streamable HTTP server, auth, origin guard, and Tauri commands (#3)"
```

---

### Task 4: Frontend Pure MCP Helpers & Tauri API Bridge

**Files:**
- Create: `src/lib/mcp.ts`
- Create: `src/lib/__tests__/mcp.test.ts`
- Modify: `src/lib/tauriApi.ts`

**Interfaces:**
- Consumes: `ProjectData`, `AnnotationRevision`, `Dimension`, `PointGroup` from `src/types/project.ts`
- Produces:
  - `src/lib/mcp.ts`:
    - `export interface McpSettings { enabled: boolean; host: string; port: number; apiKey: string; }`
    - `export interface McpServerStatus { running: boolean; enabled: boolean; host: string; port: number; url: string; authEnabled: boolean; lastError: string | null; }`
    - `export interface McpCreatedReviewPayload { drawingId: string; revision: AnnotationRevision; dimensions: Dimension[]; pointGroups: PointGroup[]; }`
    - `export const DEFAULT_MCP_SETTINGS: McpSettings = { enabled: true, host: "127.0.0.1", port: 47891, apiKey: "" };`
    - `export function normalizeMcpSettings(raw: Partial<McpSettings> | null | undefined): McpSettings`
    - `export function isLoopbackHost(host: string): boolean`
    - `export function buildMcpEndpointUrl(host: string, port: number): string`
    - `export function buildMcpClientConfigSnippet(settings: Pick<McpSettings, "host" | "port" | "apiKey">): string`
    - `export function generateMcpApiKey(): string`
    - `export function mergeMcpCreatedReview(project: ProjectData | null, payload: McpCreatedReviewPayload): { project: ProjectData; merged: boolean } | null`
  - `src/lib/tauriApi.ts`:
    - `AppSettings.mcp: McpSettings`
    - `export async function syncMcpProjectState(project: ProjectData | null): Promise<void>`
    - `export async function getMcpStatus(): Promise<McpServerStatus>`
    - `export async function applyMcpSettings(settings: McpSettings): Promise<McpServerStatus>`

- [ ] **Step 1: Write failing Vitest tests in `src/lib/__tests__/mcp.test.ts`**

Cover:
- `normalizeMcpSettings` defaults (`enabled: true`, `host: "127.0.0.1"`, `port: 47891`, `apiKey: ""`), clamping invalid ports (`0`, `99999`, `NaN`), trimming host.
- `isLoopbackHost` (`127.0.0.1`, `localhost`, `::1` → `true`; `0.0.0.0`, `192.168.1.10` → `false`).
- `buildMcpEndpointUrl` (IPv4, `localhost`, IPv6 bracketing for `::1`).
- `buildMcpClientConfigSnippet` (omits `headers` when `apiKey` is empty; includes `Authorization: Bearer <key>` when set; valid JSON).
- `mergeMcpCreatedReview`:
  - Appends revision, dimensions, and pointGroups to target drawing without modifying any existing revision, existing dimension, or `latestAnnotationRevisionId`.
  - Preserves concurrent edits to existing dimensions on the same drawing.
  - Idempotent: ignores payload if `revision.id` already exists (`merged: false`).
  - Returns `null` if `project` is `null` or `drawingId` does not exist.

- [ ] **Step 2: Run Vitest to verify failure**

Run: `npx vitest run src/lib/__tests__/mcp.test.ts`
Expected: FAIL (module not found).

- [ ] **Step 3: Implement `src/lib/mcp.ts` and extend `src/lib/tauriApi.ts`**

Implement all pure helpers in `src/lib/mcp.ts`. Extend `AppSettings` in `src/lib/tauriApi.ts` with `mcp: McpSettings` (normalizing in `loadAppSettings`/`saveAppSettings`) and add `syncMcpProjectState`, `getMcpStatus`, and `applyMcpSettings` with graceful non-Tauri fallbacks.

- [ ] **Step 4: Run Vitest to verify pass**

Run: `npx vitest run src/lib/__tests__/mcp.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/lib/mcp.ts src/lib/__tests__/mcp.test.ts src/lib/tauriApi.ts
git commit -m "feat(mcp): add frontend MCP helpers, delta merge logic, and Tauri bridge (#3)"
```

---

### Task 5: Preferences MCP Section & Live `App.tsx` Sync / Event Listener

**Files:**
- Modify: `src/components/PreferencesModal.tsx`
- Modify: `src/App.tsx`

**Interfaces:**
- Consumes: `McpSettings`, `McpServerStatus`, `McpCreatedReviewPayload`, `DEFAULT_MCP_SETTINGS`, `isLoopbackHost`, `buildMcpEndpointUrl`, `buildMcpClientConfigSnippet`, `generateMcpApiKey`, `mergeMcpCreatedReview` from `src/lib/mcp.ts`; `syncMcpProjectState`, `getMcpStatus`, `applyMcpSettings` from `src/lib/tauriApi.ts`
- Produces:
  - `PreferenceSectionId = "saving" | "display" | "mcp" | "updates"` in `PreferencesModal.tsx`
  - Optional props on `PreferencesModalProps`: `mcpStatus?: McpServerStatus | null`, `onApplyMcpSettings?: (mcp: McpSettings) => Promise<void>`

- [ ] **Step 1: Add `"mcp"` section to `src/components/PreferencesModal.tsx`**

Implement the MCP Preferences pane following Q-One UI Design System (`docs/standards/ui-design-system.md`):
- Add `mcp` category (`MCP` / `AI bridge & server`, `Plug` icon from `lucide-react`) to `PREFERENCE_SECTIONS`.
- Status header with `<Badge tone={...} dot>` (`Running` / `Stopped` / `Error`) + rose error callout when `mcpStatus?.lastError` is present.
- Enable MCP Server card with `<Switch />` (toggling immediately applies via `onApplyMcpSettings`).
- Connection card with `<Input surface="on-chrome" mono />` for `Listen Host` and `Port`, amber warning banner when `!isLoopbackHost(draftHost) && !draftApiKey.trim()`, and `<Button variant="secondary" size="xs">Apply & Restart</Button>` when draft differs from saved config.
- Authentication (Optional) card with show/hide API key `<Input surface="on-chrome" mono />`, `Generate` button (`generateMcpApiKey()`), and `Clear` button.
- Client Connection card displaying `font-mono` endpoint URL (`buildMcpEndpointUrl`) + `Copy URL`, and a read-only `font-mono` JSON config block (`buildMcpClientConfigSnippet`) + `Copy Config` with transient `"Copied"` feedback.

- [ ] **Step 2: Wire live sync, `mcp://review-created` listener, and status state in `src/App.tsx`**

- Include `mcp: { ...DEFAULT_MCP_SETTINGS }` in initial `appSettings` state.
- Add `mcpStatus` state fetched via `getMcpStatus()` on mount and when `preferencesOpen` opens.
- Add `handleApplyMcpSettings` that updates `appSettings.mcp`, calls `applyMcpSettings(nextMcp)`, and updates `mcpStatus` (showing an error toast if binding fails).
- Add `useEffect` syncing `project` to Rust via `syncMcpProjectState(project)` (immediate when `project` is `null` or `project.projectId` changes, 150ms debounce for subsequent edits).
- Add `useEffect` subscribing to Tauri `listen<McpCreatedReviewPayload>("mcp://review-created", ...)` (guarded with try/catch for non-Tauri browser preview): merges via `mergeMcpCreatedReview`, calls `markDirty()`, and sets an info status toast `AI created review "${payload.revision.name}" (${payload.dimensions.length} annotations)`.
- Pass `mcpStatus` and `onApplyMcpSettings` to `<PreferencesModal />`.

- [ ] **Step 3: Run frontend tests and build**

Run: `npm test && npm run build`
Expected: All Vitest tests PASS, `tsc && vite build` exits 0 with zero TypeScript errors.

- [ ] **Step 4: Commit**

```bash
git add src/components/PreferencesModal.tsx src/App.tsx
git commit -m "feat(mcp): add MCP Preferences UI and live App project sync (#3)"
```

---

### Task 6: Final Verification Gate & UI/UX Self-Review

**Files:**
- Verify all modified files in `../Q-One.worktrees/3-mcp-server`

- [ ] **Step 1: Run all mandatory verification commands**

```bash
cargo test --manifest-path src-tauri/Cargo.toml
npm test
npm run build
```
Expected: 0 failures across Rust tests, Vitest tests, and `tsc && vite build`.

- [ ] **Step 2: Verify UI/UX Consistency Self-Review Checklist (`docs/standards/development-workflow.md` §3)**

Verify all 10 gates on `PreferencesModal.tsx` and `App.tsx` (tokens/primitives, semantic colors, monospace values, modal/switch usage, keyboard/IME safety, persistence boundaries, states complete).

- [ ] **Step 3: Check git status and branch cleanliness**

Run: `git --no-pager status --short && git --no-pager log --oneline origin/dev..HEAD`
Expected: Clean working tree, clean linear commit history on `feat/3-mcp-server`.

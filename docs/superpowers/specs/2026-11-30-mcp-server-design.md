# Q-One Built-in MCP Server Design Specification

**Issue:** [ashton2914/Q-One#3](https://github.com/ashton2914/Q-One/issues/3)
**Date:** 2026-11-30
**Branch / Worktree:** `feat/3-mcp-server` (`../Q-One.worktrees/3-mcp-server`)

---

## 1. Intent & Why

Drawing ballooning and annotation entry is the most time-consuming step in Q-One's quality engineering workflow. As AI vision and CAD-reading capabilities mature, external AI agents need a standard, safe bridge to inspect Q-One's current project/review context and submit AI-generated annotation reviews directly into Q-One for human inspection, comparison, and manual refinement.

This feature adds a built-in **Model Context Protocol (MCP)** server inside Q-One so any MCP-compatible AI client can connect over HTTP, read existing reviews, and create new `AI Generate - ...` reviews without risking accidental mutation or deletion of human-authored (or previously AI-generated) reviews.

---

## 2. Goals, Non-Goals & Anti-Goals

### Goals
1. **Preferences Configuration**: Add an `MCP` section in Q-One's Preferences modal (`~/.config/qone/settings.json`) allowing users to enable/disable the MCP server, configure listen host and port, optionally configure an access Key (password/token), view live running status, and copy a ready-to-use MCP client configuration snippet.
2. **Standard MCP Protocol**: Expose a standards-compliant **MCP Streamable HTTP** endpoint (`POST /mcp`, JSON-RPC 2.0) with `initialize` (including clear usage `instructions`), `notifications/initialized`, `ping`, `tools/list` (rich JSON Schema), and `tools/call`.
3. **Read Access to Project & Reviews**: Allow AI clients to inspect the currently open project's parts/drawings metadata and list, inspect, or search all existing Reviews (`AnnotationRevision` + their `Dimension`s and `PointGroup`s).
4. **Guided Append-Only Review Creation**: Provide a single atomic `create_review` tool with strict schema guidance and validation so AI populates all required fields for any of Q-One's 6 annotation kinds (`linear`, `gdt`, `non_dimensional`, `note`, `point`, `datum`) plus optional `pointGroups`. Enforce the `AI Generate - ` title prefix automatically and surface the newly created review live in Q-One so the user can view, compare, and manually edit it.
5. **Strict Immutability Guardrail**: Guarantee at the protocol and backend level that MCP clients **cannot** modify, rename, overwrite, or delete any existing review (including reviews previously created by AI), nor change which review is marked `Selected` (`latestAnnotationRevisionId`).

### Non-Goals
- Generating multi-page annotated PDF files (annotated drawing views are delivered per-page as native MCP `image/png` blocks via `render_drawing_page`, while raw drawings are delivered via `get_drawing_pdf`).
- Operating on arbitrary closed `.qone` files on disk (MCP operates solely on the project currently open in Q-One).
- Modifying Parts, BOM hierarchy, Drawings, PDF display settings, or application settings via MCP.
- TLS/HTTPS termination inside Q-One (local/LAN HTTP; users exposing beyond localhost can place a reverse proxy in front).

### Anti-Goals (Failure Conditions)
- Any MCP tool or code path that mutates or deletes an existing `AnnotationRevision`, `Dimension`, or `PointGroup`.
- Silently overwriting concurrent edits the user is making in the Q-One UI when an AI creates a review.
- Blocking or timing out MCP requests when the frontend WebView is busy rendering large PDFs or minimized.
- Hardcoding non-standard UI styling or bypassing Q-One's `@theme` tokens and `src/components/ui/` primitives.

---

## 3. Constraints & Guardrails

- **Q-One Engineering Standards (`AGENTS.md` / `docs/standards/`)**:
  - Preferences persist to `~/.config/qone/settings.json` (`src-tauri/src/settings.rs`, `src/lib/tauriApi.ts`).
  - Project mutations flow into `.qone` via `markDirty()` (and trigger auto-save if enabled).
  - UI uses `@theme` tokens (`surface-*`, `border-*`, `ink-*`, `accent-*`), `src/components/ui/` primitives (`Switch`, `Input`, `Button`, `Badge`), `lucide-react` icons, and `font-mono` for host, port, URL, API key, counts, and config snippets.
  - Pure frontend state-merge/formatting logic lives in `src/lib/*.ts` with Vitest coverage in `src/lib/__tests__/`.
  - Rust backend logic lives in `src-tauri/src/` with `cargo test` coverage.
- **Security Defaults**:
  - MCP server is **enabled by default** (`enabled: true`).
  - Default bind address is `127.0.0.1` (loopback only), default port `47891`.
  - When `apiKey` is non-empty, every `/mcp` request MUST present a matching key via `Authorization: Bearer <key>` or `X-API-Key: <key>`, compared in constant time; otherwise respond HTTP `401 Unauthorized`.
  - If the user binds to a non-loopback address (e.g. `0.0.0.0`) with an empty API key, display an inline amber warning in Preferences recommending setting a key.

---

## 4. Approaches Considered

### Approach 1 (Selected): Rust-Embedded Async Streamable HTTP MCP Server + Project Snapshot Mirror & Incremental Event Push
- **How it works**: Embed an `axum` + `tokio` HTTP server directly in `src-tauri/src/mcp/`. Frontend `App.tsx` syncs the open `ProjectData` into a Rust `RwLock<Option<ProjectData>>` mirror (`sync_mcp_project_state`). Read tools serve directly from Rust memory with zero WebView round-trip. `create_review` validates inputs in Rust, appends the new review/dimensions/pointGroups to the Rust mirror, and emits a Tauri event (`mcp://review-created`) containing only the newly created payload; `App.tsx` merges the delta via a pure helper without clobbering concurrent UI edits and marks the project dirty.
- **Trade-offs**: Requires a small frontend → Rust snapshot sync hook (`useEffect`), and careful incremental delta merging on creation.
- **Why chosen**: Never stalls when the WebView is busy rendering PDFs or backgrounded; enables complete Rust unit/integration tests (`cargo test`) covering HTTP routing, auth, JSON-RPC 2.0, schema validation, and append-only guarantees; aligns with `src-tauri/src/{project,settings}.rs`.

### Approach 2 (Rejected): Rust HTTP Proxy + WebView Event-RPC
- **How it works**: Rust only listens on HTTP and authenticates requests, forwarding every MCP request to `App.tsx` via Tauri events and awaiting a frontend invoke callback.
- **Trade-offs**: Avoids a backend snapshot, but fails or times out when the WebView is busy or suspended, splits protocol/validation logic across Rust and TypeScript, and makes automated end-to-end protocol testing significantly harder.

---

## 5. Detailed Design

### 5.1 Settings Schema & Persistence

Extend `AppSettings` in `src-tauri/src/settings.rs` and `src/lib/tauriApi.ts`:

```ts
export interface McpSettings {
  enabled: boolean; // default true
  host: string;     // default "127.0.0.1"
  port: number;     // default 47891 (valid 1..=65535)
  apiKey: string;   // default "" (empty = auth disabled)
}
```

- Backward compatible: `#[serde(default)]` in Rust and normalizers in `tauriApi.ts` ensure existing `~/.config/qone/settings.json` files load cleanly with defaults (`enabled: true, host: "127.0.0.1", port: 47891, apiKey: ""`).
- Note: `apiKey` is persisted in `~/.config/qone/settings.json` alongside other user settings; on Unix platforms, `save_settings_to_path` sets file mode `0600` when writing the settings file to protect the key from other local users.

### 5.2 Server Lifecycle & Tauri Commands

Add `src-tauri/src/mcp/` (e.g. `mod.rs`, `protocol.rs`, `tools.rs`, `validation.rs`, `server.rs`) managed as `McpState` in `src-tauri/src/lib.rs`:

- **Runtime State (`McpState`)**:
  - `project: Arc<RwLock<Option<ProjectData>>>` — mirror of the currently open project (`None` when no project is open).
  - `server_handle: Mutex<Option<RunningServer>>` — holds the active bind config (`host`, `port`, `has_auth`), a `tokio::sync::oneshot::Sender<()>` for graceful shutdown, and `last_error: Option<String>`.
- **Startup**: In Tauri `.setup()`, load `AppSettings`; if `settings.mcp.enabled`, start the MCP server on `tauri::async_runtime`. Bind failures are captured in `last_error` (never panic app startup).
- **Tauri Commands**:
  - `sync_mcp_project_state(project: Option<ProjectData>) -> Result<(), String>` — updates the Rust project mirror.
  - `get_mcp_status() -> McpServerStatus` — returns `{ running: bool, enabled: bool, host: string, port: number, url: string, authEnabled: bool, lastError: string | null }`.
  - `apply_mcp_settings(settings: McpSettings) -> Result<McpServerStatus, String>` — persists updated MCP settings into `AppSettings` (or called right after `save_app_settings`), gracefully stops any existing server, starts a new listener if `enabled`, and returns the updated `McpServerStatus`.

### 5.3 MCP Protocol & Authentication

- **Endpoint**: `POST /mcp` (Streamable HTTP, JSON-RPC 2.0).
  - `GET /mcp` returns `405 Method Not Allowed` with `Allow: POST` (stateless JSON-response mode per MCP Streamable HTTP spec).
  - `DELETE /mcp` returns `204 No Content`.
  - `OPTIONS /mcp` returns `204 No Content` with CORS headers for allowed loopback origins (enabling local tools such as MCP Inspector).
- **Origin Validation & DNS-Rebinding Protection** *(builder call, per MCP 2025-03-26 spec)*:
  - Requests with no `Origin` header (standard CLI/native MCP clients) are allowed.
  - Requests with an `Origin` header are allowed only if the origin host is loopback (`localhost`, `127.0.0.1`, or `[::1]`, any port, `http`/`https`); any other `Origin` is rejected with HTTP `403 Forbidden` to prevent malicious browser tabs or DNS-rebinding attacks against the local server.
- **Auth Middleware**:
  - If `apiKey` is non-empty: extract token from `Authorization: Bearer <token>` or `X-API-Key: <token>`. Compare using constant-time byte equality. On mismatch or missing header, return HTTP `401 Unauthorized` with JSON body `{"error":"Unauthorized: valid API key required"}`.
  - If `apiKey` is empty: allow requests without auth header.
- **Supported JSON-RPC Methods**:
  - `initialize` → returns:
    - `protocolVersion`: `"2025-03-26"` (echoes client version if supported, otherwise `"2025-03-26"`)
    - `capabilities`: `{ "tools": { "listChanged": false } }`
    - `serverInfo`: `{ "name": "q-one-mcp", "version": env!("CARGO_PKG_VERSION") }`
    - `instructions`: concise guide explaining Q-One's data model (Project → Parts → Drawings → Reviews → Annotations of 6 kinds + PointGroups), the recommended workflow (`get_project_overview` → `list_reviews`/`get_review` → `create_review`), the `AI Generate - ` title convention, and the strict append-only rule.
  - `notifications/initialized` → HTTP `202 Accepted` (no JSON-RPC response body for notifications).
  - `ping` → `{}` result.
  - `tools/list` → returns the 5 tool definitions with full JSON Schema (`inputSchema`), descriptions, and `annotations` hints (`readOnlyHint: true` on read tools; `readOnlyHint: false, destructiveHint: false, idempotentHint: false` on `create_review`).
  - `tools/call` → dispatches to the named tool and returns MCP `CallToolResult` (`content: [{ type: "text", text: JSON }]`, `isError: bool`). Unknown tools return JSON-RPC error `-32602` or `isError: true`.

### 5.4 MCP Tool Catalog (Option A: Read + Append-Only Create)

If no project is currently open in Q-One, all tools return `isError: true` with a clear message: `"No project is currently open in Q-One. Open a .qone project in Q-One first."`

#### 1. `get_project_overview` (`readOnlyHint: true`)
- **Input**: `{}`
- **Output**:
  - `projectId`, `name`, `createdAt`, `updatedAt`
  - `parts`: list of `{ id, parentId, name, partNumber, revision, notes, drawingIds, latestDrawingId }`
  - `drawings`: list of `{ id, version, filename, pageCount, reviewCount, latestAnnotationRevisionId }`

#### 2. `list_reviews` (`readOnlyHint: true`)
- **Input**: `{ drawingId?: string }`
- **Output**: list of review summaries across all drawings (or filtered to `drawingId`):
  - `drawingId`, `drawingFilename`, `drawingVersion`
  - `reviewId`, `name`, `isSelected` (matches `latestAnnotationRevisionId`), `createdAt`, `updatedAt`
  - `dimensionCount`, `pointGroupCount`, `countsByKind` (`{ linear, gdt, non_dimensional, note, point, datum }`)

#### 3. `get_review` (`readOnlyHint: true`)
- **Input**: `{ drawingId: string, reviewId?: string, reviewName?: string }` (at least one of `reviewId` or `reviewName` required; if both omitted, returns error listing available reviews for that drawing).
- **Output**: full review object:
  - `drawing`: `{ id, version, filename, pageCount }`
  - `review`: `AnnotationRevision` (including `id`, `name`, `createdAt`, `updatedAt`, `isSelected`, `reviewResults`)
  - `dimensions`: full `Dimension[]` belonging to `(drawingId, reviewId)`
  - `pointGroups`: full `PointGroup[]` belonging to `(drawingId, reviewId)`

#### 4. `search_reviews` (`readOnlyHint: true`)
- **Input**:
  - `query?: string` (case-insensitive substring match against review name, dimension `name`, `dimensionType`, `nominal`, `notes`, `gdt.symbol`, `gdt.tolerance`, `gdt.datums`, `point` coords)
  - `drawingId?: string`
  - `reviewId?: string`
  - `kind?: AnnotationKind`
  - `page?: number`
  - `limit?: number` (default 50, max 200)
- **Output**: `{ totalMatches: number, truncated: boolean, matches: Array<{ drawingId, drawingFilename, reviewId, reviewName, dimension }> }`

#### 5. `create_review` (`readOnlyHint: false`, `destructiveHint: false`)
- **Purpose**: Atomically create a brand-new Review (`AnnotationRevision`) with its complete set of annotations and optional point groups on a target drawing. **Cannot modify or delete any existing review.**
- **Input Schema**:
  - `drawingId`: `string` (required — must exist in the open project)
  - `title`: `string` (required — suffix or full title; backend enforces exact prefix `"AI Generate - "`:
    - Strip any leading `"AI Generate - "` (case-insensitive) to avoid double-prefixing, trim, fallback to `"Review <N>"` if empty, then prepend `"AI Generate - "`.
    - Deduplicate case-insensitively against existing reviews on that drawing using ` (2)`, ` (3)`, etc., matching `resolveUniqueAnnotationRevisionName`.)
  - `dimensions`: `Array<CreateDimensionInput>` (required, at least 1 item? Allow empty array `[]`? Require at least 1 item OR allow empty — **decision**: allow `>= 0` items if the AI explicitly creates a skeleton, or warn? Better: allow `dimensions` as required array; if empty, still valid, while validating every provided item strictly so AI doesn't submit malformed records.)
    - Each `CreateDimensionInput`:
      - `tempId?: string` (optional caller-local reference ID used to link `linkedPointRefs`, `linkedNoteRefs`, `linkedPointSets`, and `pointGroups` within the same `create_review` call)
      - `kind`: `"linear" | "gdt" | "non_dimensional" | "note" | "point" | "datum"` (required)
      - `name`: `string` (required, non-empty; e.g. `"101"`, `"A"`, `"P1"`, `"N1"`)
      - `page?: number` (required `1..=drawing.pageCount` for all kinds except `"datum"`, where it is optional/null)
      - `balloonNumber?: number` (optional; auto-assigned sequentially `1..N` if omitted)
      - `dimensionType?: string` (optional, e.g. `"CTQ"`, `"CTF"`, `"SPC"`)
      - `quantity?: number` (optional, integer `>= 1`, default `1`)
      - `nominal?: string` (**required non-empty for `linear`**)
      - `upperTol?: string` (optional, e.g. `"+0.05"`)
      - `lowerTol?: string` (optional, e.g. `"-0.05"`)
      - `unit?: "" | "mm" | "in" | "deg"` (default `"mm"` for `linear`/`gdt`, `""` otherwise)
      - `notes?: string` (**required non-empty for `non_dimensional` and `note`**; optional for other kinds)
      - `gdt?: { symbol, diameterZone?, tolerance, materialCondition?, datums? }` (**required for `gdt`**; `symbol` must be one of the 14 valid `GdtSymbol` values, `tolerance` non-empty, `materialCondition` in `"" | "MMC" | "LMC" | "RFS"`)
      - `point?: { x?, y?, z?, datums? }` (**required for `point`**; at least one of `x`/`y`/`z` non-empty; same-page Point `name` must be unique within the created review)
      - `marker?: { x, y, width?, height?, page? }` (optional; `x`/`y` in `[0, 1]`, `width`/`height` in `(0, 1]`, default `0.04` / `0.025`; `page` defaults to dimension's `page`)
      - `linkedPointRefs?: string[]` (optional `tempId`s of `point` dimensions in this call)
      - `linkedPointSets?: Array<{ name?: string, pointRefs: string[] }>` (optional subsets of `tempId`s)
      - `linkedNoteRefs?: string[]` (optional `tempId`s of `note` dimensions in this call)
  - `pointGroups?: Array<{ page: number, name: string, pointRefs: string[] }>` (optional; each `pointRef` must resolve to a `point` dimension's `tempId` on the same page in this call)
- **Validation Behavior**:
  - Validate the entire payload **before** mutating state (all-or-nothing atomicity).
  - Return structured, field-path error messages (e.g. `dimensions[2].gdt.symbol: invalid value "roundness"; expected one of: flatness, straightness, ...`) so the AI can self-correct on retry.
- **Output**:
  - `{ drawingId, reviewId, reviewName, createdAt, dimensionCount, pointGroupCount, tempIdMap }`
- **Immutability Guarantee**:
  - Always generates fresh UUIDs (`rev-<uuid>`, `dim-<uuid>`, `pg-<uuid>`, `lps-<uuid>`).
  - Never modifies existing `annotationRevisions`, existing `dimensions`, existing `pointGroups`, or `drawing.latestAnnotationRevisionId`.

### 5.5 Frontend Integration & Live Sync

1. **Snapshot Sync (`App.tsx`)**:
   - A `useEffect` watches `project` and calls `syncMcpProjectState(project)` (debounced ~150ms for rapid typing, immediate when `project` becomes `null` or `projectId` changes).
2. **Receiving `mcp://review-created` (`App.tsx`)**:
   - Subscribe to Tauri event `mcp://review-created` on mount (cleaned up on unmount).
   - Call pure helper `mergeMcpCreatedReview(prevProject, payload)` in `src/lib/mcp.ts`:
     - Verifies `prevProject` is non-null and `drawingId` still exists, and ignores duplicate `revision.id` (idempotent guard).
     - Appends `payload.revision` to the target drawing's `annotationRevisions` without changing `latestAnnotationRevisionId` or touching any existing revision.
     - Appends `payload.dimensions` to `project.dimensions` and `payload.pointGroups` to `project.pointGroups`.
     - Updates `project.updatedAt`.
   - Calls `markDirty()` (which also triggers existing auto-save if enabled).
   - Displays a non-intrusive info toast: `AI created review "<reviewName>" (<N> annotations)`.
3. **Preferences Modal (`src/components/PreferencesModal.tsx`)**:
   - Add a 4th section `"mcp"` (`MCP`, subtitle `"AI bridge & server"`, `Cpu` or `Plug` icon from `lucide-react`) to `PREFERENCE_SECTIONS`.
   - Contents (strictly using `@theme` tokens, `Switch`, `Input`, `Button`, `Badge`, `font-mono`):
     - **Header & Status**: Section heading + live status `<Badge>` (`Running` in `emerald`/`active` tone when active, `Stopped` in `neutral`, `Error` in `danger` with `lastError` banner).
     - **Enable MCP Server** card: `<Switch>` toggle to enable/disable.
     - **Connection** card:
       - `Listen Host` (`<Input surface="on-chrome" mono />`, placeholder `127.0.0.1`) and `Port` (`<Input surface="on-chrome" mono />`, numeric `1..65535`).
       - Amber warning callout if `host` is not loopback (`127.0.0.1` / `localhost` / `::1`) and `apiKey` is empty.
       - `Apply & Restart` `<Button variant="secondary" size="xs">` when host/port/key edits differ from saved/running values.
     - **Authentication (Optional)** card:
       - `API Key` password/text `<Input surface="on-chrome" mono />` with show/hide toggle, `Generate` random 32-char hex key button, and `Clear` button.
       - Helper text explaining clients send `Authorization: Bearer <key>` (or leave blank to disable auth).
     - **Client Connection** card:
       - Monospace endpoint URL (`http://<host>:<port>/mcp`) + `Copy URL` button.
       - Read-only monospace JSON snippet for standard MCP clients (`mcpServers.q-one`) with `Copy Config` button (masking/omitting auth header if no key is set).

---

## 6. Verification Strategy

- **Rust (`cargo test --manifest-path src-tauri/Cargo.toml`)**:
  - Settings round-trip with `McpSettings` + backward-compatible deserialization of legacy settings files missing `mcp`.
  - MCP protocol tests: `initialize` (with `instructions`), `notifications/initialized`, `ping`, `tools/list` (all 5 tools, zero update/delete tools), unknown method/tool handling.
  - Auth tests: no-key allows requests; with-key rejects missing/wrong key with `401` and accepts `Bearer` and `X-API-Key`.
  - Tool tests: `get_project_overview`, `list_reviews`, `get_review`, `search_reviews` (filters + truncation), and `create_review` (prefix enforcement, double-prefix prevention, name deduplication, all 6 annotation kinds, `tempId` remapping for linked points/notes/pointGroups, validation errors, and verification that existing reviews + `latestAnnotationRevisionId` are completely untouched).
  - Live HTTP server start/request/hot-restart/shutdown test bound to ephemeral `127.0.0.1:0`.
- **Frontend (`npm test` & `npm run build`)**:
  - Vitest tests in `src/lib/__tests__/mcp.test.ts` covering `mergeMcpCreatedReview` (append-only merge, preserves concurrent edits & `latestAnnotationRevisionId`, idempotency, missing drawing guard), `normalizeMcpSettings`, `isLoopbackHost`, and `buildMcpClientConfigSnippet`.
  - Full `npm test` and `npm run build` (`tsc && vite build`) with zero errors.

---

## 7. Left to the Builder

- Exact Rust submodule file breakdown inside `src-tauri/src/mcp/`.
- Exact wording of `initialize.instructions` and JSON Schema field descriptions (must remain concise, accurate, and in English).
- Toast wording and minor layout spacing inside the `PreferencesModal` MCP pane, provided all Q-One UI Design System gates pass.

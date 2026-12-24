# Q-One Server Phase 2 (`q-one-server` Core & CLI) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build the standalone single-binary `q-one-server` (`crates/qone-server`) and shared protocol/RBAC/streaming primitives in `qone-core`: CLI (`init`, `serve`, `admin`, `config`), embedded SQLite + `SMK` Admin Keychain + Encrypted Mode, application-layer E2EE HTTP RPC & WebSocket, decomposed large-scale project storage (`project_units` + `blobs/` + streaming `.qone` import/export), generic RBAC/ACL enforcement, OCC unit sync, and audit logs.

**Architecture:** Extend `crates/qone-core` with E2EE handshake/session framing (`X25519` + `Ed25519` + `HKDF-SHA256` + `ChaCha20-Poly1305`), protocol versioning, pure RBAC/ACL evaluation, sync unit models, and `O(64 KiB)` streaming `.qone` entry import/export. Add `crates/qone-server` to the Cargo workspace using `axum 0.8` + `tokio 1` + `clap 4` + `rusqlite` (`bundled`), storing hot collaboration units in SQLite (`project_units`) and immutable PDFs/assets as chunk-encrypted files in `projects/<project_id>/blobs/`.

**Tech Stack:** Rust Cargo Workspace (`qone-core`, `qone-server`), `axum 0.8` (with `ws`), `tokio 1`, `clap 4`, `rusqlite` (`bundled`), `x25519-dalek`, `ed25519-dalek`, `hkdf`, `sha2`, `chacha20poly1305`, `argon2`, `base64`, `rpassword`.

**Spec:** `docs/superpowers/specs/2026-12-14-qone-server-design.md` (Sections 4, 6, 7, 8, 9, 10, 11, 15)

## Global Constraints

- `crates/qone-server/Cargo.toml` maintains an independent semantic version (`0.1.0`), and `qone-core` defines `PROTOCOL_VERSION: u32 = 1`, `MIN_SERVER_VERSION`, and `MIN_CLIENT_VERSION`.
- Application-layer E2EE must work over plain `http://` and `ws://`: Ed25519 `server_identity.key` (`0600` perms, outside `SMK`) signs the X25519 handshake transcript; `HKDF-SHA256` derives directional `c2s`/`s2c` HTTP and WS keys; monotonic sequence counters reject replayed envelopes/frames.
- `SMK` (256-bit random Server Master Key) is wrapped per Server Admin in `admin_key_wraps` via `Argon2id`; never stored in plaintext on disk. Server boots Locked when admins exist until unlocked via CLI `--unlock`, `QONE_SERVER_ADMIN_PASSWORD`, or E2EE `POST /api/v1/admin/unlock`.
- Encrypted Mode uses a separate Mode Password (Argon2id hash); enabling encrypts all `project_units` (via `SMK`) and `blobs/` (via per-project `QONEENC1` key in `project_keys` wrapped by `SMK`); disabling requires Mode Password; non-Server-Admin offline `.qone` export re-keys with a user-chosen export password.
- Unified RBAC + generic `resource_acls` (`annotset`, `mtd`, `measurement`, and future kinds) enforces Project Admin, Part Drawing Admin, `Owner` + `Contributor` + Last-Owner guard, and `Locked` resource write protection.
- Large-scale storage: `commit_unit` updates only the target `project_units` row in `O(single unit)` time with `baseVersion` OCC (`409 Conflict` on mismatch) and `audit_logs` append; `.qone` import/export streams entries in `O(64 KiB)` RAM.
- All code, comments, CLI output, and error messages must be in English. Verification gate: `cargo test --workspace`.

## Review Focus

1. **Replay & out-of-order E2EE frames**: Reusing a `seq` number or sending a `seq <= last_seq` on HTTP RPC or WebSocket must be rejected with an error. (Pinned in Task 1 & Task 6)
2. **Last-admin & last-owner protection**: Removing the last Server Admin or removing/demoting the last `Owner` of an `annotset`/`mtd`/`measurement` must be rejected cleanly. (Pinned in Task 1 & Task 4)
3. **Encrypted Mode boundary**: In Encrypted Mode, `project_keys` passwords must never be returned to non-Server-Admins, and non-Server-Admin offline `.qone` export must require a user-chosen export password (never plaintext). (Pinned in Task 5 & Task 6)
4. **Locked resource vs. Owner/Contributor**: When an `Annotset` or `MTD` is `locked == true`, even an `Owner` or `Contributor` must be blocked from editing contents until an `Owner` unlocks it. (Pinned in Task 1 & Task 6)
5. **OCC & Audit integrity**: Concurrent `CommitUnit` with stale `baseVersion` must return `409 Conflict` with latest unit snapshot without mutating `project_units` or appending a false `audit_logs` entry. (Pinned in Task 5 & Task 6)

---

### Task 1: Shared E2EE Transport, Protocol Versioning, RBAC & Sync Types in `qone-core`

**Files:**
- Modify: `crates/qone-core/Cargo.toml` (add `x25519-dalek = { version = "2", features = ["static_secrets"] }`, `ed25519-dalek = { version = "2", features = ["rand_core"] }`, `hkdf = "0.12"`, `sha2 = "0.10"`, `base64 = "0.22"`)
- Create: `crates/qone-core/src/transport.rs`
- Create: `crates/qone-core/src/permissions.rs`
- Create: `crates/qone-core/src/sync.rs`
- Modify: `crates/qone-core/src/lib.rs`

**Interfaces:**
- Produces (`qone_core::transport`):
  - `pub const PROTOCOL_VERSION: u32 = 1;`
  - `pub const MIN_SERVER_VERSION: &str = "0.1.0";`
  - `pub const MIN_CLIENT_VERSION: &str = "0.2.0-beta.2";`
  - `pub struct HandshakeRequest`, `pub struct HandshakeResponse`, `pub struct EncryptedRpcEnvelope`
  - `pub struct SessionKeys { pub c2s_rpc: [u8; 32], pub s2c_rpc: [u8; 32], pub c2s_ws: [u8; 32], pub s2c_ws: [u8; 32] }`
  - `pub fn server_identity_fingerprint(pub_key: &[u8; 32]) -> String` (`SHA256:<hex>`)
  - `pub fn seal_envelope(key: &[u8; 32], session_id: &str, seq: u64, plaintext: &[u8]) -> Result<EncryptedRpcEnvelope, QoneCryptoError>`
  - `pub fn open_envelope(key: &[u8; 32], session_id: &str, expected_min_seq: u64, env: &EncryptedRpcEnvelope) -> Result<Vec<u8>, QoneCryptoError>`
  - `pub fn seal_ws_frame(key: &[u8; 32], seq: u64, plaintext: &[u8]) -> Result<Vec<u8>, QoneCryptoError>`
  - `pub fn open_ws_frame(key: &[u8; 32], expected_min_seq: u64, frame: &[u8]) -> Result<(u64, Vec<u8>), QoneCryptoError>`
- Produces (`qone_core::permissions`):
  - `pub enum ResourceRole { Owner, Contributor }`
  - `pub enum ProjectAction { ViewProject, EditPartTree, ManageDrawingAdmins, EditDrawingFiles, SelectAnnotset, CreateChildUnit, EditUnitContents, ManageUnitLifecycleAndAcl }`
  - `pub struct PermissionContext { pub is_member: bool, pub is_project_admin: bool, pub is_part_drawing_admin: bool, pub resource_role: Option<ResourceRole>, pub is_locked: bool }`
  - `pub fn authorize(ctx: &PermissionContext, action: ProjectAction) -> Result<(), &'static str>`
- Produces (`qone_core::sync`):
  - `pub enum SyncUnitKind { PartTree, Drawing(String), Annotset(String), Mtd(String), Measurement(String), Asset(String) }` (with `unit_key(&self) -> String` & `parse(key: &str)`)
  - `pub struct ConflictPayload { pub unit_key: String, pub current_version: u64, pub updated_by: Option<String>, pub updated_at: Option<String>, pub latest_snapshot: serde_json::Value }`

- [ ] **Step 1: Write failing unit tests in `transport.rs`, `permissions.rs`, and `sync.rs`**

Test:
1. Full X25519 + Ed25519 handshake signature verification + `seal_envelope`/`open_envelope` + replay rejection (`seq <= expected_min_seq` fails).
2. `authorize` matrix covering all `ProjectAction` variants, `Owner` vs `Contributor` vs `ReadOnly`, and `is_locked == true` blocking `EditUnitContents`.
3. `SyncUnitKind::parse` / `unit_key` round-trip.

- [ ] **Step 2: Run tests to verify they fail**

Run: `cargo test -p qone-core`
Expected: FAIL.

- [ ] **Step 3: Implement `transport.rs`, `permissions.rs`, `sync.rs` and export in `lib.rs`**

- [ ] **Step 4: Run tests to verify they pass**

Run: `cargo test --workspace`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add Cargo.lock crates/qone-core
git commit -m "feat(core): add E2EE transport, protocol versioning, RBAC, and sync types (#146)"
```

---

### Task 2: Streaming `.qone` Entry Import/Export in `qone-core::archive`

**Files:**
- Modify: `crates/qone-core/src/archive.rs`

**Interfaces:**
- Produces (`qone_core::archive`):
  - `pub fn stream_extract_qone_to_blobs<F>(path: &Path, password: Option<&str>, write_blob: F) -> Result<ProjectData, QoneOpenError>` where `F: FnMut(&str, &mut dyn Read) -> Result<(), String>` streams each `drawings/*` and `assets/*` entry directly without buffering the whole archive in RAM.
  - `pub fn stream_assemble_qone_from_blobs<F>(dest_path: &Path, project: &ProjectData, password: Option<&str>, open_blob: F) -> Result<(), String>` where `F: FnMut(&str) -> Result<Box<dyn Read>, String>` streams `project.json` + blobs into plain ZIP or `QONEENC1` in `O(64 KiB)` RAM.

- [ ] **Step 1: Write failing streaming round-trip test in `crates/qone-core/src/archive.rs`**

Test extracting a multi-chunk encrypted `.qone` (> 150 KiB PDF + asset) via `stream_extract_qone_to_blobs` into temp files, then re-assembling into a new encrypted `.qone` via `stream_assemble_qone_from_blobs` and verifying `read_qone_with_password` matches byte-for-byte.

- [ ] **Step 2: Run test to verify it fails**

Run: `cargo test -p qone-core stream_extract_and_assemble`
Expected: FAIL.

- [ ] **Step 3: Implement `stream_extract_qone_to_blobs` and `stream_assemble_qone_from_blobs` in `crates/qone-core/src/archive.rs`**

- [ ] **Step 4: Run tests**

Run: `cargo test --workspace`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add crates/qone-core/src/archive.rs
git commit -m "feat(core): add O(64 KiB) streaming .qone blob extract and assemble helpers (#146)"
```

---

### Task 3: `crates/qone-server` Crate Scaffold, Config & CLI (`init`, `config`, `server_identity.key`)

**Files:**
- Modify: `Cargo.toml` (add `"crates/qone-server"` to workspace `members`)
- Create: `crates/qone-server/Cargo.toml`
- Create: `crates/qone-server/src/main.rs`
- Create: `crates/qone-server/src/lib.rs`
- Create: `crates/qone-server/src/config.rs`

**Interfaces:**
- Produces (`qone_server::config`):
  - `pub struct ServerConfig { pub host: String, pub port: u16, pub data_dir: PathBuf, pub registration_policy: String }`
  - `load_or_init_config`, `save_config`, `load_or_create_identity_key(data_dir: &Path) -> Result<SigningKey, String>` (`0600` perms on Unix).
- Produces CLI (`clap` v4):
  - `q-one-server init [--data-dir <path>]`
  - `q-one-server serve [--config <path>] [--data-dir <path>] [--unlock]`
  - `q-one-server admin add|list|remove|passwd`
  - `q-one-server config webui --host <addr> --port <port> [--config <path>]`

- [ ] **Step 1: Write failing config & identity key tests in `crates/qone-server/src/config.rs`**

Test `init_data_dir` creates `config.json` + `server_identity.key` (reused across reloads, same fingerprint) and `update_webui_config` persists `host`/`port` to JSON.

- [ ] **Step 2: Run test to verify it fails**

Run: `cargo test -p qone-server`
Expected: FAIL.

- [ ] **Step 3: Create `crates/qone-server` manifest, `config.rs`, `lib.rs`, and `clap` CLI in `main.rs`**

- [ ] **Step 4: Run tests**

Run: `cargo test --workspace`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add Cargo.toml Cargo.lock crates/qone-server
git commit -m "feat(server): scaffold qone-server crate with CLI, config.json, and Ed25519 identity (#146)"
```

---

### Task 4: Embedded SQLite, `SMK` Admin Keychain, Auth & Encrypted Mode

**Files:**
- Create: `crates/qone-server/src/db.rs`
- Create: `crates/qone-server/src/keychain.rs`
- Create: `crates/qone-server/src/auth.rs`
- Modify: `crates/qone-server/src/lib.rs` & `crates/qone-server/src/main.rs` (wire `admin add|list|remove|passwd` + `--unlock`)

**Interfaces:**
- Produces (`db.rs`): SQLite migrations for `server_meta`, `users`, `admin_key_wraps`, `sessions`, `projects`, `project_keys`, `project_members`, `part_drawing_admins`, `resource_acls`, `project_units`, `audit_logs`.
- Produces (`keychain.rs`):
  - `create_admin`, `list_admins`, `remove_admin` (blocks removing last admin), `change_admin_password`, `unlock_with_admin_password`, `promote_user_with_temp_password` (`must_change_password = true`), `enable_encrypted_mode`, `disable_encrypted_mode`, `reveal_project_key` (unlocked Server Admin only).
- Produces (`auth.rs`): `create_user`, `authenticate_user`, `complete_temp_password_change`, `verify_session_token`, `register_user` (respecting `admin_only` / `approval_required` / `auto_approve`).

- [ ] **Step 1: Write failing tests in `keychain.rs` & `auth.rs`**

Test:
1. Creating first admin generates `SMK`, wraps it; adding second admin wraps same `SMK`; removing last admin fails; unlocking with wrong password fails.
2. Promoting user / resetting admin password with one-time temp password unwraps `SMK` on next login and re-wraps on password change.
3. Encrypted Mode enable (requires separate Mode Password) & disable (rejects wrong Mode Password, succeeds with correct Mode Password).

- [ ] **Step 2: Run tests to verify they fail**

Run: `cargo test -p qone-server keychain::tests`
Expected: FAIL.

- [ ] **Step 3: Implement `db.rs`, `keychain.rs`, `auth.rs` and wire CLI `admin` subcommands**

- [ ] **Step 4: Run tests**

Run: `cargo test --workspace`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add crates/qone-server
git commit -m "feat(server): add SQLite storage, SMK admin keychain, auth, and Encrypted Mode (#146)"
```

---

### Task 5: Decomposed `project_store.rs` (`project_units` + `blobs/` + OCC + Audit Logs)

**Files:**
- Create: `crates/qone-server/src/project_store.rs`
- Modify: `crates/qone-server/src/lib.rs`

**Interfaces:**
- Produces (`project_store.rs`):
  - `create_empty_project`, `import_qone_project` (streams into `project_units` + `blobs/`), `export_qone_project` (streams out to temp file: uses `project_keys` for Server Admin or user-chosen export password for non-Server-Admin when Encrypted Mode is on).
  - `get_project_outline`, `get_unit`, `commit_unit` (per-project `tokio::sync::Mutex`, `authorize()`, `baseVersion` OCC check returning `ConflictPayload`, `audit_logs` append).
  - `put_blob`, `get_blob` (streamed/chunked, encrypted when Encrypted Mode is on).
  - `set_resource_acl` (with Last-Owner guard), `set_part_drawing_admin`, `set_project_member`, `get_audit_logs`.

- [ ] **Step 1: Write failing tests in `crates/qone-server/src/project_store.rs`**

Test:
1. `import_qone_project` -> `commit_unit` (increments version, writes `audit_logs`, rejects stale `baseVersion` with `Conflict`) -> `export_qone_project` round-trip.
2. Non-Server-Admin export in Encrypted Mode requires `export_password` and produces a valid `QONEENC1` `.qone` readable with that export password.
3. Last-Owner guard blocks removing/demoting the sole Owner of an `annotset`.

- [ ] **Step 2: Run tests to verify they fail**

Run: `cargo test -p qone-server project_store::tests`
Expected: FAIL.

- [ ] **Step 3: Implement `project_store.rs`**

- [ ] **Step 4: Run tests**

Run: `cargo test --workspace`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add crates/qone-server
git commit -m "feat(server): add decomposed project_units + blobs store with OCC and audit logs (#146)"
```

---

### Task 6: Axum E2EE HTTP RPC (`/api/v1/handshake`, `/api/v1/rpc`) & WebSocket (`/api/v1/ws`)

**Files:**
- Create: `crates/qone-server/src/rpc.rs`
- Create: `crates/qone-server/src/ws.rs`
- Modify: `crates/qone-server/src/lib.rs` & `crates/qone-server/src/main.rs` (wire `q-one-server serve` Axum router)
- Create: `crates/qone-server/tests/e2e_server.rs`

**Interfaces:**
- Produces Axum routes:
  - `POST /api/v1/handshake`
  - `POST /api/v1/rpc` (E2EE envelope dispatch for auth, admin unlock, user/project/ACL/unit/blob/audit/settings RPCs)
  - `GET /api/v1/ws` (E2EE binary WebSocket frames for `PresenceUpdate`, `UnitUpdated`, `AclUpdated`, `ProjectMetaUpdated`)

- [ ] **Step 1: Write failing end-to-end integration tests in `crates/qone-server/tests/e2e_server.rs`**

Test against live loopback Axum server over plain `http://` & `ws://`:
1. E2EE handshake + Ed25519 signature verification + version compatibility check + replay rejection (`seq` reuse fails).
2. RBAC matrix across 4 users (ProjectAdmin, DrawingAdmin, Owner/Contributor, ReadOnly) + locked resource blocking Contributor edits.
3. OCC 409 Conflict + WebSocket real-time `UnitUpdated` broadcast to second connected client.
4. Encrypted Mode enable/disable + Server Admin key reveal + non-admin offline `.qone` export opened via `qone_core::archive::read_qone_with_password`.

- [ ] **Step 2: Run test to verify it fails**

Run: `cargo test -p qone-server --test e2e_server`
Expected: FAIL.

- [ ] **Step 3: Implement `rpc.rs`, `ws.rs`, and wire `serve` in `main.rs`**

- [ ] **Step 4: Run full workspace verification**

Run:
```bash
cargo test --workspace
cargo test --manifest-path src-tauri/Cargo.toml
```
Expected: All unit & integration tests pass with 0 failures.

- [ ] **Step 5: Commit**

```bash
git add crates/qone-server
git commit -m "feat(server): implement E2EE HTTP RPC, WebSocket push, and e2e integration suite (#146)"
```

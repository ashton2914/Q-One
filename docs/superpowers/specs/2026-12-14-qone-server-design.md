# Q-One Server Architecture & Collaboration Design Specification

- **Issue**: [#146](https://github.com/ashton2914/Q-One/issues/146)
- **Date**: 2026-12-14
- **Status**: Approved
- **Target Branch**: `dev` (via phased branches/PRs)

---

## 1. Intent & Why

Q-One is currently a single-user local desktop Quality Management workstation that persists projects as `.qone` ZIP archives (`manifest.json` + PDFs + image assets). Teams need to collaborate concurrently on the same quality project—managing part trees, drawings, annotation sets (`Annotset`), metrology designs (`MTD`), and measurement reports (`Meas.`)—with role-based access control, full audit history, and strong security, **without inventing a proprietary server-only project format**.

**Core Principle**: Just as Excel files work locally and become collaborative when hosted on SharePoint, `.qone` remains the universal native project file format. A `.qone` file exported or copied from Q-One Server opens directly in standalone Q-One Desktop (with its password if encrypted). Q-One Server exposes a standard, encrypted collaboration interface over `.qone` projects while keeping user credentials, permissions, and keychains strictly separated on the server.

---

## 2. Goals, Non-Goals & Anti-Goals

### Goals
1. **Single-Binary Rust Server (`q-one-server`)**: Self-contained CLI + HTTP/WebSocket server + embedded SQLite + embedded Web UI (`rust-embed`), zero external database or reverse-proxy dependency.
2. **Native `.qone` Compatibility & File-Level Encryption**: Decoupled `.qone` password-protected container format shared by Desktop and Server.
3. **Server Keychain & Encrypted Mode**: Admin-protected Master Key (`SMK`) encrypting all user PII/credentials and per-project `.qone` keys; toggling Encrypted Mode with a separate Mode Password encrypts/decrypts all managed `.qone` files.
4. **Application-Layer Transport E2EE**: End-to-end encrypted HTTP RPC and WebSocket frames (X25519 + ChaCha20-Poly1305 + Ed25519 TOFU pinning) so deployments over plain `http://` on internal networks are still protected against eavesdropping and tampering.
5. **Fine-Grained RBAC + Generic Resource ACL**: Enforce Project Admin, per-Part Drawing Admin, and a unified `Owner + Contributor` framework for `Annotset`, `MTD`, `Measurement`, and future resource types without server rewrites.
6. **Unit-Level Incremental Sync & Real-Time Collaboration**: Optimistic concurrency control (OCC) per collaboration unit + WebSocket push + soft presence + full audit history.
7. **Version Compatibility Enforcement**: Independent `q-one-server` semver and `protocolVersion` checked during client handshake.

### Non-Goals (Out of Scope for Initial Release)
- Offline client-side editing with deferred 3-way merge/reconciliation on reconnect (users export a local `.qone` for offline work).
- Cell-by-cell or character-by-character CRDT/OT real-time co-editing within the same unit.
- External SSO/LDAP/OIDC identity providers (local server accounts only in this release).

### Anti-Goals
- Creating a separate server-only project format that breaks standalone `.qone` portability.
- Storing user credentials, emails, or server ACLs inside `.qone` archives.
- Requiring users to deploy Nginx/Caddy/HTTPS or PostgreSQL just to get transport encryption and persistence.

---

## 3. Approaches Considered & Selected

| Dimension | Options Considered | Selected Approach & Rationale |
|---|---|---|
| **Codebase Structure** | **A. Cargo Workspace (`crates/qone-core`, `crates/qone-server`, `src-tauri`)** vs. B. Separate server crate duplicating `.qone` logic | **Option A**: Single source of truth for `.qone` schema, ZIP I/O, `.qone` encryption, E2EE framing, and RBAC evaluation; eliminates format drift. |
| **Encryption Boundary** | **A. Decoupled `.qone` file encryption + Server Keychain + Transport E2EE** vs. B. Zero-knowledge client-side E2EE | **Option A**: Enables server-side fine-grained RBAC enforcement, unit-level OCC merging, and structured audit logs while protecting `.qone` at rest and traffic in transit over plain `http://`. |
| **Concurrency & Sync** | **1. Unit-level incremental sync + OCC + WS push** vs. 2. Exclusive unit check-out locks vs. 3. CRDT/OT | **Option 1**: Balances concurrent team productivity (different units edited simultaneously, multiple contributors allowed on one unit) with simple, deterministic conflict detection. |

---

## 4. Cargo Workspace & Binary Architecture

Convert the root Rust setup into a Cargo Workspace (`Cargo.toml` at repo root):

```text
Q-One/
├── Cargo.toml                  # Workspace: members = ["src-tauri", "crates/qone-core", "crates/qone-server"]
├── crates/
│   ├── qone-core/              # Pure shared domain, .qone ZIP + encryption, E2EE protocol, RBAC rules
│   │   ├── Cargo.toml
│   │   └── src/
│   │       ├── lib.rs
│   │       ├── model.rs        # ProjectData, Part, DrawingEntry, Annotset, MetrologyDesign, MeasurementDataset, etc.
│   │       ├── archive.rs      # Plain & encrypted .qone ZIP read/write/detect
│   │       ├── crypto.rs       # .qone file encryption (Argon2id + XChaCha20-Poly1305) & E2EE transport primitives
│   │       ├── permissions.rs  # Pure RBAC + generic Resource ACL evaluation
│   │       └── sync.rs         # SyncUnitId, UnitPatch, OCC version types, Conflict payload
│   └── qone-server/            # Standalone single-binary server (`q-one-server`)
│       ├── Cargo.toml          # Independent version (e.g. 0.1.0)
│       └── src/
│           ├── main.rs         # clap CLI entry (`init`, `serve`, `admin`, `config`)
│           ├── config.rs       # config.json load/save (host, port, data_dir, etc.)
│           ├── db.rs           # Embedded SQLite (rusqlite / sqlx-sqlite) + migrations + SMK wrapping
│           ├── keychain.rs     # SMK lifecycle, Admin key wrapping, Encrypted Mode project keys
│           ├── auth.rs         # User auth, sessions, Argon2id password hashing
│           ├── project_store.rs# Managed .qone storage, atomic writes, unit extraction/patching
│           ├── rpc.rs          # Encrypted HTTP RPC router (`/api/v1/handshake`, `/api/v1/rpc`)
│           ├── ws.rs           # Encrypted WebSocket `/api/v1/ws` + presence + broadcast
│           └── webui.rs        # `rust-embed` static asset serving for built Web UI
├── webui/                      # React 19 + Tailwind v4 + lucide-react Admin Web UI (builds to webui/dist)
└── src-tauri/                  # Q-One Desktop app depending on `qone-core`
```

### Independent Versioning & Compatibility
- `crates/qone-server/Cargo.toml` maintains its own semantic version (`SERVER_VERSION`, e.g., `0.1.0`) independently of Q-One Desktop's `package.json` / `src-tauri/Cargo.toml` version.
- `qone-core` defines `PROTOCOL_VERSION: u32 = 1` and `MIN_SERVER_VERSION` / `MIN_CLIENT_VERSION` constants.
- During handshake, the server returns `{ serverVersion, protocolVersion, minClientVersion }`. Q-One Desktop rejects connections if `serverVersion < requiredMinServerVersion` or `protocolVersion` is unsupported, displaying a clear upgrade prompt.

---

## 5. `.qone` File-Level Encryption Specification ("Safe" Model)

`.qone` file encryption is completely independent of transport encryption and server storage. Both Q-One Desktop and Q-One Server use `qone_core::archive` to read and write encrypted `.qone` files.

### Binary Container Format (`QONEENC1` — 64 KiB Chunked Seekable AEAD)
When unencrypted, a `.qone` file is a standard ZIP archive starting with `PK\x03\x04`.
When encrypted, the file uses a fixed-chunk seekable AEAD container designed for `O(chunk_size)` memory and instant random-access opening even on 10+ GB projects:

| Offset | Size | Field | Description |
|---|---|---|---|
| `0` | `8` bytes | `magic` | ASCII `QONEENC1` |
| `8` | `1` byte | `format_version` | `0x01` |
| `9` | `1` byte | `kdf_id` | `0x01` = Argon2id |
| `10` | `4` bytes | `argon2_m_cost` | `u32` LE (default `65536` = 64 MiB) |
| `14` | `4` bytes | `argon2_t_cost` | `u32` LE (default `3` iterations) |
| `18` | `4` bytes | `argon2_p_cost` | `u32` LE (default `1` lane) |
| `22` | `4` bytes | `chunk_size` | `u32` LE (default `65536` = 64 KiB, bounds `[4096..=16_777_216]`) |
| `26` | `8` bytes | `plaintext_len` | `u64` LE total unencrypted `.qone` ZIP byte length |
| `34` | `16` bytes | `salt` | CSPRNG 128-bit salt |
| `50` | `16` bytes | `nonce_prefix` | CSPRNG 128-bit per-file nonce prefix |
| `66` | `...` | `chunks` | `N = max(1, ceil(plaintext_len / chunk_size))` chunks, each `XChaCha20-Poly1305` ciphertext + 16-byte Poly1305 tag |

- **Per-Chunk Nonce & AAD Binding**: For chunk `i` (`0..N`):
  - `nonce = nonce_prefix (16B) || i_le (8B)` (24-byte `XNonce`, preventing cross-chunk and cross-file reuse).
  - `AAD = header[0..66] || i_le (8B) || is_final (1B: 0x01 if i == N - 1 else 0x00)` — binds header integrity, chunk ordering (blocks chunk-swapping), and final-chunk boundary (blocks truncation).
- **O(1) Truncation Check**: Exact encrypted file length is `66 + plaintext_len + N * 16`.
- **Random-Access Streaming**: `EncryptedSeekableReader<R: Read + Seek>` derives the key once, verifies chunk `0` eagerly on open (`WrongPassword`), and implements `Read + Seek` over the decrypted ZIP stream using `O(chunk_size)` memory—so `ZipArchive` reads only the ZIP Central Directory and `project.json` without decrypting gigabytes of untouched PDFs. Streaming writes and streaming rekey (`rekey_qone_file`) operate in `O(chunk_size)` RAM without decompressing or buffering the full file.
- **Cipher Choice**: `XChaCha20-Poly1305` + `Argon2id` (`chacha20poly1305` + `argon2` crates) — pure Rust, constant-time, cross-platform without hardware AES assumptions.

### Operations in `qone-core`
- `inspect_qone_header(bytes_or_path) -> QoneFileFormat`: Returns `PlainZip` (`PK\x03\x04`) or `Encrypted { header }` (`QONEENC1`) or `Invalid`.
- `read_qone(path, password: Option<&str>) -> Result<LoadedQone, QoneError>`: Prompts/requires password if `Encrypted`; returns `WrongPassword` if AEAD tag verification fails.
- `write_qone(path, project_data, assets, password: Option<&str>) -> Result<(), QoneError>`: Writes plain ZIP if `password` is `None`, or `QONEENC1` encrypted container if `Some(pw)`, always via temp file + atomic rename.
- `rekey_qone(path, old_password: Option<&str>, new_password: Option<&str>)`: Sets, changes, or removes `.qone` password.

---

## 6. Server Storage, Admin Keychain & Encrypted Mode

### Data Directory Layout
Default data directory (`--data-dir` or `config.json`, defaulting to OS app-data or `./qone-server-data`):
```text
<data_dir>/
├── config.json              # Listen host, port, data_dir, log level
├── server_identity.key      # Ed25519 transport identity private key (0600, outside SMK so E2EE works while locked)
├── server.db                # SQLite database (users, sessions, ACLs, audit logs, keychain, hot project units)
└── projects/
    └── <project_id>/
        └── blobs/           # Write-once PDFs & image assets (plain or QONEENC1 chunk-encrypted in Encrypted Mode)
```

*Large-Scale Decomposed Storage*: To support 100+ parts, thousands of CPK/MTD reports, and 10+ GB of drawings without write amplification, Q-One Server stores hot collaboration units (`part_tree`, `annotset:<id>`, `mtd:<id>`, `measurement:<id>`) as indexed rows in SQLite (`project_units`, SMK-encrypted in Encrypted Mode) and immutable PDFs/assets as individual files in `blobs/` (chunk-encrypted in Encrypted Mode). Standard `.qone` files are streamed on demand during export/download in `O(64 KiB)` RAM.

### Server Master Key (SMK) & Admin Keychain
1. **Initialization & First Admin**: When the first Server Admin is created (via `q-one-server admin add`), the server generates:
   - A random 256-bit **Server Master Key (`SMK`)**.
   - A persistent **Ed25519 Server Identity Keypair** stored in `server_identity.key` (0600 file permissions, outside `SMK` encryption, just like a TLS server key) and its public key in `server_meta`. Keeping `server_identity.key` outside `SMK` ensures the server can perform full TOFU-authenticated E2EE handshakes even while `SMK` is locked—so `POST /api/v1/admin/unlock` itself is E2EE-protected.
2. **Per-Admin SMK Wrapping**: Each Server Admin has a row in `admin_key_wraps(admin_id, argon2_salt, argon2_params, nonce, wrapped_smk)`. The admin's password derives a KEK via Argon2id which wraps `SMK` with XChaCha20-Poly1305.
   - Adding a new Server Admin (by an existing unlocked Admin or CLI) wraps `SMK` for the new admin without re-encrypting any database rows or `.qone` files.
   - **Promoting a User / Resetting an Admin Password via Web UI (Builder Call)**: Because an acting admin does not know the target user's plaintext password, promoting a user to Server Admin or resetting another admin's password in the Web UI sets a **one-time temporary password** that wraps `SMK` and flags `must_change_password = true`. On next login, the target user enters the temporary password (unwrapping `SMK` in memory) and is prompted to set their own password, which re-wraps `SMK`.
   - Removing a Server Admin deletes their `admin_key_wraps` row (and refuses to delete the last remaining Server Admin).
3. **Encrypted Database Columns**:
   - Once `SMK` exists, sensitive columns in SQLite are encrypted with `SMK` (XChaCha20-Poly1305 with per-row random nonces):
     - `users.encrypted_profile` (display name, email, notes — searchable username/id uses a normalized handle for login lookup while `display_name`, `email`, `metadata` are SMK-encrypted).
     - `project_keys.encrypted_qone_password` (per-project `.qone` password when Encrypted Mode is enabled).
4. **Server Boot & Unlock Behavior (Builder Call)**:
   - On `q-one-server serve` startup, `SMK` is **not** stored in plaintext on disk.
   - If at least one Server Admin exists, the server starts in **Locked** state until unlocked by a Server Admin via:
     - Interactive CLI prompt (`--unlock` flag or stdin prompt), **or**
     - Web UI Admin Unlock screen (`POST /api/v1/admin/unlock` over E2EE), **or**
     - Optional headless environment variable `QONE_SERVER_ADMIN_PASSWORD` / keyfile for unattended `systemd` restarts (explicitly documented trade-off).
   - While Locked, client project/login RPCs return `503 ServerLocked` until an admin unlocks `SMK` into server memory.

### Encrypted Mode Lifecycle
- **Mode State**: Stored in `server_meta` (`encrypted_mode_enabled: bool`, `mode_password_hash: Option<String>`).
- **Enabling Encrypted Mode**:
  1. Server Admin provides a **separate Mode Password** (independent from admin login passwords) via Web UI Settings.
  2. Server stores Argon2id hash of the Mode Password.
  3. For every managed project in `projects/`, server generates a unique 256-bit random `.qone` password (base64url-encoded), encrypts the `.qone` file into `QONEENC1` format on disk, and stores the password in `project_keys` encrypted with `SMK`.
  4. Any newly created or uploaded `.qone` project while Encrypted Mode is active automatically receives a generated password in `project_keys` and is stored as `QONEENC1`.
- **Transparent Access & Offline Export**:
  - When an authorized Project Admin or collaborator opens a project in Q-One Desktop, the server decrypts `project_keys.encrypted_qone_password` in memory using `SMK` and reads/patches the `.qone` file transparently—project members never need to know or carry the `.qone` password.
  - Only **Server Admins** can view/copy a project's `.qone` password via the Web UI (`Project Management -> Reveal Key`) if they need to hand someone an exported encrypted `.qone` file for offline opening.
  - **Non-Admin Offline Export Policy (Approved)**: When Encrypted Mode is active and a non-Server-Admin member exports/downloads a `.qone` for offline work, the client/Web UI prompts them to set a **user-chosen export password** and the server re-keys the exported copy with that password (so the exported file remains encrypted on disk and can be opened locally without exposing the server's `project_keys` password).
- **Disabling Encrypted Mode**:
  1. Server Admin enters the **Mode Password** (verified against `mode_password_hash`).
  2. Server decrypts all managed `QONEENC1` files back to plain `.qone` ZIPs, removes `project_keys` entries, and sets `encrypted_mode_enabled = false`.

---

## 7. Application-Layer Transport E2EE Protocol

Because internal deployments may use plain `http://` and `ws://` without TLS, all sensitive payloads (credentials, tokens, `.qone` data, unit patches, WebSocket events) are encrypted at the application layer.

### Identity & TOFU Pinning
- Server owns a persistent **Ed25519 identity keypair**. Its SHA-256 public key fingerprint (formatted `SHA256:<base64/hex>`) is printed by `q-one-server serve` / `q-one-server init` and displayed in Web UI Settings.
- Q-One Desktop stores trusted `{ serverUrl, fingerprint }` in `~/.config/qone/settings.json` on first connection (Trust On First Use). If a server's fingerprint ever changes, the client aborts and displays a security warning requiring explicit user confirmation.

### Handshake (`POST /api/v1/handshake`)
Unencrypted JSON handshake establishing an ephemeral forward-secret session:
1. **Client -> Server**: `{ clientEphemeralPub: b64(32B X25519), clientNonce: b64(16B), clientVersion: string, protocolVersion: u32 }`
2. **Server**:
   - Generates ephemeral X25519 keypair + `serverNonce` (16B) + `sessionId` (UUIDv4).
   - Computes `shared_secret = X25519(server_eph_sk, client_eph_pk)`.
   - Derives `c2s_key` (32B) and `s2c_key` (32B) via `HKDF-SHA256(ikm = shared_secret, salt = clientNonce || serverNonce, info = "qone-e2ee-v1")`.
   - Signs transcript `H = SHA256("qone-hs-v1" || clientEphemeralPub || serverEphemeralPub || clientNonce || serverNonce || serverVersion || protocolVersion)` with Server Ed25519 private key.
3. **Server -> Client**: `{ sessionId, serverEphemeralPub, serverNonce, serverIdentityPub, signature, serverVersion, protocolVersion, minClientVersion, serverLocked }`.
4. Client verifies Ed25519 signature against `serverIdentityPub` and checks TOFU fingerprint + version compatibility.

### Encrypted HTTP RPC (`POST /api/v1/rpc`) & WebSocket (`/api/v1/ws`)
- **HTTP Envelope**:
  - Request: `{ sessionId, seq: u64, nonce: b64(12B), ciphertext: b64 }` where `ciphertext = ChaCha20-Poly1305(c2s_key, nonce, aad = sessionId || seq, plaintext = JSON({ method, path, authToken, body }))`.
  - Response: `{ seq: u64, nonce: b64(12B), ciphertext: b64 }` encrypted with `s2c_key`.
  - Server enforces strictly increasing `c2s_seq` per `sessionId` (replay protection) and short session TTL with automatic re-handshake on expiry.
  - Binary transfers (PDFs / image assets) are either chunked inside the encrypted RPC envelope or transferred via encrypted binary framing (`[sessionId(16B) | seq(8B) | nonce(12B) | ChaCha20-Poly1305(payload)]`).
- **WebSocket (`/api/v1/ws?sessionId=...`)**:
  - Every WebSocket message is a binary frame `[seq(8B LE) | nonce(12B) | ChaCha20-Poly1305(key, nonce, aad=seq, json_event)]` using separate WS stream keys derived from `HKDF` (`"qone-ws-c2s-v1"`, `"qone-ws-s2c-v1"`).
- **Web UI**: Served from the same server origin; uses the exact same TypeScript E2EE handshake & RPC client (`@noble/curves` / WebCrypto X25519 + ChaCha20-Poly1305 or pure JS/WASM `chacha20poly1305`) over `http://` so admin passwords and `.qone` keys are never sent in plaintext even on `http://`.

---

## 8. Unified Permission Framework (RBAC + Generic Resource ACL)

To prevent server code churn as Q-One adds new collaboration elements, permissions are split into **structural admin roles** and a **generic resource ACL**.

### Roles & Scopes
1. **Server Admin** (Server-wide): Manages server users, Server Admins, Encrypted Mode, server settings, and project creation/deletion/Project Admin assignment. Does **not** automatically bypass project-level editing rules unless assigned as Project Admin/Owner, though Server Admin can assign Project Admins.
2. **Project Member** (`project_members(project_id, user_id, is_project_admin)`):
   - Any member added to a project has read (`View`) access to the project, and can create new `Annotset`, `MTD`, `Measurement` items (becoming their initial `Owner`).
   - **Project Admin** (`is_project_admin = true`): Can add, delete, rename, and reparent parts in the Part Tree, and assign/revoke **Drawing Admins** per part.
3. **Part Drawing Admin** (`part_drawing_admins(project_id, part_id, user_id)`):
   - Scoped to `(project_id, part_id)`.
   - Can add drawings, delete drawings, edit drawing version, set `Latest` drawing, and `Select Annotset` for that part.
4. **Generic Resource ACL** (`resource_acls(project_id, resource_kind, resource_id, user_id, role)`):
   - `resource_kind` is an extensible string (`"annotset"`, `"mtd"`, `"measurement"`, and future kinds).
   - `role` is `"owner"` or `"contributor"`.
   - **Creator Rule**: Whoever creates a resource automatically receives `role = "owner"`.
   - **Last-Owner Guard**: Server rejects removing or demoting the last `"owner"` of a resource (must transfer/add another owner first). Project Admin can reclaim/assign an owner if an owner's server account is deleted.

### Exact Permission Matrix (from Issue #146)

| Module / Domain | Action | Required Permission |
|---|---|---|
| **Project (Part Tree)** | Add, Delete, Rename, Modify parent/child relationships | **Project Admin** |
| **Project (Part Tree)** | Activate / select a part to view | **Anyone** (local client view state; never blocks others) |
| **Drawing** | Add, Delete, Edit version, Set `Latest` | **Part Drawing Admin** (for that `part_id`) |
| **Drawing** | `Select Annotset` | **Part Drawing Admin** (for that `part_id`) |
| **Drawing — Annotset** | Add new, Duplicate (`Create Copy`) | **Anyone** (creator becomes `Owner`) |
| **Drawing — Annotset** | Edit contents (dimensions, balloons, point groups, grids, discussions) | **Owner** or **Contributor** (of that `annotset_id`) |
| **Drawing — Annotset** | Delete, Rename, Lock/Unlock, Manage ACL (add/remove Owner/Contributor) | **Owner** (of that `annotset_id`) |
| **Annot. Module** | View / Edit / Delete / Lock | **Inherits** from the active Drawing `Annotset` ACL |
| **MTD** | New Design, Duplicate, Rebind (create copy) | **Anyone** (creator becomes `Owner`) |
| **MTD** | Rename, Delete, Lock/Unlock, Manage ACL | **Owner** (of that `mtd_id`) |
| **MTD** | Edit contents (steps, figures, points, verify GRR/ARR) | **Owner** or **Contributor** (of that `mtd_id`) |
| **Meas.** | New, Duplicate, Rebind (create copy) | **Anyone** (creator becomes `Owner`) |
| **Meas.** | Rename, Delete, Change type, Manage ACL | **Owner** (of that `measurement_id`) |
| **Meas.** | Edit contents (columns, rows, excluded dims) | **Owner** or **Contributor** (of that `measurement_id`) |

*Note on Lock + ACL*: When an `Owner` locks an `Annotset` or `MTD`, even `Owner`/`Contributor` cannot edit its contents until an `Owner` unlocks it.

---

## 9. Unit-Level Incremental Sync, OCC & Real-Time Push

### Sync Units
A `.qone` project is decomposed into addressable collaboration units for synchronization, each tracked with a monotonic `version: u64` in SQLite (`project_unit_versions(project_id, unit_key, version, updated_at, updated_by)`):

- `part_tree` — `parts[]` array (hierarchy, names, part numbers, revisions, notes, `latestDrawingId`, `drawingIds`).
- `drawing:<drawing_id>` — `DrawingEntry` metadata (`version`, `filename`, `pageCount`, `latestAnnotsetId`) + PDF binary upload/fetch.
- `annotset:<annotset_id>` — `Annotset` metadata + its scoped `dimensions[]`, `pointGroups[]`, `reviewResults`, `pageGrids[]`, `discussions[]`.
- `mtd:<mtd_id>` — Single `MetrologyDesign` object.
- `measurement:<measurement_id>` — Single `MeasurementDataset` object.
- `asset:<asset_id>` — `ProjectAssetEntry` + binary bytes (immutable content-addressed or write-once asset).

*Workspace UI state* (`workspace_state` in local `.qone`) is **client-local** during server collaboration so one user's zoom/scroll/active tab never overwrites another user's view.

### Optimistic Concurrency Control (OCC) & Atomic Persistence
1. Client sends `CommitUnit { projectId, unitKey, baseVersion, mutation }` over encrypted RPC.
2. Server acquires an in-memory per-project async mutex:
   - Verifies user authentication + RBAC/ACL for `(unitKey, action)`.
   - Checks `current_version == baseVersion`. If mismatched, returns `409 Conflict` with `{ currentVersion, latestUnitSnapshot, updatedBy, updatedAt }`.
   - Applies the mutation to the unit row in SQLite (`project_units`, SMK-encrypted if Encrypted Mode is on) in `O(single unit)` time—never rewriting untouched gigabytes of drawings/assets—increments `version = baseVersion + 1`, and stamps `updatedBy` and `updatedAt` (RFC 3339 UTC).
   - Appends an `audit_logs` record in SQLite.
   - Broadcasts `UnitUpdated { projectId, unitKey, newVersion, unitData, actor }` over WebSocket to all other connected sessions on that project.
   - **Desktop Lazy Loading**: When opening a server-hosted project, Q-One Desktop fetches the lightweight project outline (`part_tree` + unit metadata summaries) first, and loads individual `annotset`, `mtd`, `measurement` payloads and PDF/asset blobs on demand with local LRU caching.
3. **Commit Cadence & Conflict UX in Desktop (Builder Call)**:
   - Q-One Desktop batches edits per unit with a **debounced auto-commit (1.5s idle)** plus **explicit `Save` (`⌘S`)** to call `CommitUnit` (rather than committing on every keystroke/drag tick), preserving responsive local undo/redo and avoiding excessive ZIP re-encryptions.
   - When `409 Conflict` occurs, Q-One Desktop highlights a non-destructive conflict banner allowing the user to **Reload Server Version** or **Save My Changes as a Copy** (for Annotset/MTD/Meas.) so work is never silently lost.

### Soft Presence
Clients send lightweight `PresenceUpdate { projectId, activeUnitKey }` over WebSocket. Server broadcasts active viewers/editors per unit so users see avatar/name pills on units currently open by teammates.

---

## 10. Metadata & Audit History

### `.qone` Schema Additions (`qone-core/src/model.rs`)
Add optional collaboration metadata fields with `#[serde(default, skip_serializing_if = "Option::is_none")]` so existing local `.qone` files remain 100% backward-compatible:
- `Part`: `created_by: Option<String>`, `created_at: Option<String>`, `updated_by: Option<String>`, `updated_at: Option<String>`.
- `Annotset`: `created_by: Option<String>`, `updated_by: Option<String>` (`created_at` / `updated_at` already exist).
- `MetrologyDesign`: `created_by: Option<String>`, `updated_by: Option<String>`.
- `MeasurementDataset`: `created_by: Option<String>`, `updated_by: Option<String>`.
- `DrawingEntry`: `created_by: Option<String>`, `created_at: Option<String>`, `updated_by: Option<String>`, `updated_at: Option<String>`.

Local standalone edits stamp `updatedAt`; Server-synced edits stamp both `updatedBy` (user display name / username) and `updatedAt`.

### Server Audit Log (`audit_logs`)
Stored in SQLite (with sensitive details SMK-encrypted if needed, or inside the protected DB):
- Fields: `id`, `project_id`, `timestamp`, `actor_user_id`, `actor_username`, `resource_kind`, `resource_id`, `resource_name`, `action` (`create | update | delete | rename | lock | unlock | acl_change | upload_drawing | set_latest`), `summary` (human-readable JSON diff summary, e.g., `"Updated nominal on #4"`, `"Added Bob as Contributor"`).
- Queryable via `GetAuditLogs { projectId, resourceKind?, resourceId?, limit, cursor }` and displayed in Q-One Desktop's History drawer.

---

## 11. CLI Interface (`q-one-server`)

Built with `clap` v4:
- `q-one-server init [--data-dir <path>]`: Creates `config.json` and initializes `server.db` + directory structure.
- `q-one-server serve [--config <path>] [--data-dir <path>] [--unlock]`: Starts HTTP/WS server + Web UI on configured host/port.
- `q-one-server admin add --username <name> [--display-name <name>]`: Prompts password securely via `rpassword` (no echo), creates Server Admin and wraps `SMK` (generates `SMK` if first admin).
- `q-one-server admin list`: Lists Server Admin usernames and creation timestamps.
- `q-one-server admin remove --username <name>`: Removes a Server Admin (blocks removing the last admin).
- `q-one-server admin passwd --username <name>`: Changes a Server Admin's password and re-wraps `SMK`.
- `q-one-server config webui --host <addr> --port <port> [--config <path>]`: Updates listen address and port in `config.json`.

---

## 12. Embedded Web UI (`webui/`)

Built with React 19 + TypeScript + Tailwind v4 + `lucide-react` using Q-One's monochrome precision design tokens (`surface-*`, `border-*`, `ink-*`, `accent-*`), bundled via Vite into `webui/dist` and embedded into `q-one-server` via `rust-embed`.
All API calls from the Web UI use the same application-layer E2EE handshake + `/api/v1/rpc` client.

In addition to the three Admin views below, `webui/` provides a lightweight **Public / Self-Service** entry (Registration page when `Registration Policy` allows self-registration, and Account Password Change for logged-in non-admin users), mirrored in Q-One Desktop's Connection modal:
1. **User Management**:
   - Create user (username, display name, initial password), enable/disable user, reset password, delete user.
   - Pending registration approval queue (when self-registration with admin approval is enabled).
   - Manage Server Admins (promote/demote or view admin list).
2. **Project Management**:
   - List all hosted `.qone` projects (name, ID, size, encryption status, member count, last updated).
   - Create empty project, upload local `.qone` (prompts password if uploading an encrypted `.qone`), download/export `.qone`, delete project.
   - Assign **Project Admins** and manage **Project Members** per project.
   - **Reveal Project Key** (visible only to unlocked **Server Admins** when Encrypted Mode is active) to copy the `.qone` password for offline local opening.
3. **Settings**:
   - Server info: `serverVersion`, `protocolVersion`, Ed25519 identity fingerprint (copyable), active listen `host:port` (read-only display with CLI note, or restart-required edit).
   - **Encrypted Mode** toggle: Enable (requires setting a dedicated Mode Password) / Disable (requires verifying Mode Password).
   - **Registration Policy**: `Admin Only` / `Self-Register (Approval Required)` / `Self-Register (Auto-Approve)`.

---

## 13. Q-One Desktop Client Integration

- **Connection Entry**: Welcome screen & `File -> Connect to Q-One Server...` opens a `<Modal />` listing saved server connections (stored in `~/.config/qone/settings.json`: `label`, `url`, `pinnedFingerprint`, `lastUsername` — **never** plaintext passwords) plus a "New Connection" form.
- **Project Picker**: After E2EE handshake, version check, and login, user picks from projects they are a member of (with role badge: `Project Admin` / `Member`).
- **Local `.qone` Password Protection**: `File -> Project Security / Password...` modal to set, change, or remove password on a local `.qone` file; opening an encrypted `.qone` prompts for password.
- **Permission-Aware UI**:
  - Part Tree add/delete/rename/reparent controls disabled/hidden for non-Project-Admins with clear tooltip.
  - Drawing add/delete/version/`Latest`/`Select Annotset` gated on `Part Drawing Admin`.
  - Annotset / MTD / Measurement actions gated on `Owner` vs `Contributor` vs `Read-Only`.
  - **Unified Share Modal**: Single canonical "Share / Permissions" entry point on Annotset, MTD, and Measurement items to add/remove Contributors and add/transfer Owners.
  - **Presence & Conflict UI**: Subtle online collaborator pills on active units; non-destructive conflict banner on `409 Conflict`.
  - **History Drawer**: View project/resource audit logs (`who`, `when`, `what`).

---

## 14. CI / Release Pipeline (`.github/workflows/release.yml`)

- Build `q-one-server` binary alongside Q-One Desktop for:
  - `x86_64-unknown-linux-gnu`
  - `aarch64-unknown-linux-gnu`
  - `aarch64-apple-darwin`
  - `x86_64-pc-windows-msvc`
- **Server Build Reuse Optimization**:
  - Before compiling `q-one-server`, CI reads `crates/qone-server/Cargo.toml` (`SERVER_VERSION`) and checks if a GitHub Release asset for `q-one-server-v${SERVER_VERSION}-<target>` already exists in an earlier release tag.
  - If unchanged and all target binaries exist in that earlier release, CI downloads and re-attaches (or links) them instead of recompiling `q-one-server`, saving build minutes without risking stale builds whenever `crates/qone-server` or `crates/qone-core` version bumps.

---

## 15. 4-Phase Delivery Roadmap

| Phase | Scope | Key Deliverables |
|---|---|---|
| **Phase 1: Core Workspace & `.qone` Encryption** | Cargo workspace (`qone-core`), `.qone` `QONEENC1` encryption/decryption, Desktop password modal, optional collaboration metadata fields (`createdBy`, `updatedBy`). | `crates/qone-core`, updated `src-tauri`, Desktop UI password support, unit & integration tests. |
| **Phase 2: `q-one-server` Core & CLI** | `crates/qone-server` binary, CLI (`init`, `serve`, `admin`, `config`), SQLite + SMK keychain, Encrypted Mode, E2EE handshake/RPC/WS, RBAC/ACL, unit sync + OCC + audit logs. | Working `q-one-server` binary with comprehensive Rust crypto/RBAC/OCC/E2EE integration tests. |
| **Phase 3: Embedded Web UI** | React 19 + Tailwind v4 `webui/` (Users, Projects, Settings) using E2EE RPC client, embedded via `rust-embed`. | Self-contained `q-one-server` serving full Web UI over `http://` with E2EE. |
| **Phase 4: Desktop Collaboration & CI Release** | Desktop "Connect to Server" flow, permission-aware UI, Share modal, WS real-time sync, conflict banner, History view, `release.yml` multi-target Server build & reuse. | End-to-end multi-user Desktop <-> Server collaboration + automated releases. |

---

## 16. Explicit Calls & Items Left to the Builder

### Design Calls Made in This Spec
- **Argon2id + XChaCha20-Poly1305** for `.qone` file encryption (`QONEENC1` header as AAD).
- **Embedded SQLite** for server state (`server.db`) to keep `q-one-server` a zero-dependency single binary.
- **Username handle + SMK-encrypted profile PII** so login lookup works without decrypting every user row while keeping personal details encrypted.
- **Server boot unlock** via CLI `--unlock`, Web UI unlock screen, or optional `QONE_SERVER_ADMIN_PASSWORD` env var for headless `systemd` deployments.
- **Client-local `workspace_state`** during server collaboration so users' viewport/tab positions do not collide.

### Left to the Builder (Planned Per-Phase)
- Exact SQLite schema DDL, index definitions, and migration versioning.
- Exact Rust crate versions (compatible with existing `src-tauri/Cargo.toml` dependencies `axum 0.8`, `tokio 1`, `zip 2`, `serde 1`).
- Exact RPC method names and TypeScript/Rust DTO structs per phase.
- Exact Web UI and Desktop modal component layouts (must follow `docs/standards/ui-design-system.md` and `docs/standards/ux-interaction-patterns.md`).

# Q-One Server Phase 1 (Core Workspace & `.qone` Encryption) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Extract `.qone` domain models and archive I/O into a shared Rust crate (`crates/qone-core`), add optional collaboration metadata (`createdBy`, `updatedBy`, `createdAt`, `updatedAt`), and implement decoupled `QONEENC1` file-level password encryption/decryption in both `qone-core` and Q-One Desktop.

**Architecture:** Convert the repository's Rust build into a Cargo Workspace (`src-tauri` + `crates/qone-core`), re-exporting `qone-core` types from `src-tauri/src/project.rs` so existing `src-tauri/src/mcp/*` consumers remain untouched. Add `QONEENC1` (`Argon2id` + `XChaCha20-Poly1305` with AAD-bound 62-byte header) encryption/decryption in `qone-core::crypto` & `qone-core::archive`, track `active_password` in Tauri `AppState` so saves/auto-saves preserve encryption, and expose a single canonical `File -> Project Password...` entry + unlock modal in Q-One Desktop.

**Tech Stack:** Rust Cargo Workspace (`serde`, `serde_json`, `zip 2`, `tempfile 3`, `argon2`, `chacha20poly1305`, `rand`), Tauri v2, React 19, TypeScript 5.8 (strict), Tailwind CSS v4, `lucide-react`, Vitest.

**Spec:** `docs/superpowers/specs/2026-12-14-qone-server-design.md` (Sections 4, 5, 10, 13, 15)

## Global Constraints

- `.qone` encrypted binary format (`QONEENC1`): 8-byte ASCII magic `QONEENC1`, 1-byte format version `0x01`, 1-byte KDF ID `0x01` (Argon2id), `u32` LE `m_cost` (default `65536`), `u32` LE `t_cost` (default `3`), `u32` LE `p_cost` (default `1`), 16-byte CSPRNG salt, 24-byte CSPRNG XChaCha20-Poly1305 nonce, followed by AEAD ciphertext of raw `.qone` ZIP bytes with header bytes `[0..62]` bound as AAD.
- Unencrypted `.qone` files remain standard ZIP archives starting with `PK\x03\x04`; all existing `.qone` files (including legacy `annotationRevision*` / `non_dimensional` keys and missing collaboration metadata) must continue to open cleanly.
- All UI copy, code comments, and docs must be in English; UI strings must cover all 9 locales in `src/lib/i18n.ts`.
- UI must use `@theme` tokens (`surface-*`, `border-*`, `ink-*`, `accent-*`), shared primitives from `src/components/ui/` (`Modal`, `Input`, `Button`), `font-mono` for technical identifiers/status tags, `confirmAction()` for destructive confirmations, and **Single Entry Point Restraint** (`File -> Project Password...`).
- Verification gates before completion: `cargo test --workspace`, `npm test`, `npm run build`, and `npm run accept -- --issue 146`.

## Review Focus

1. **Silent encryption loss on save/auto-save**: Saving (`⌘S`) or auto-saving an already-encrypted `.qone` must preserve its `active_password` and write `QONEENC1`, never silently overwriting it with a plain ZIP. (Pinned in Task 4)
2. **Corrupted/truncated/tampered `QONEENC1` container**: Opening a truncated header (< 62 bytes), unsupported format/KDF version, or tampered header/ciphertext must return a typed error without panicking. (Pinned in Task 3)
3. **Legacy `.qone` backward compatibility & auto-migration**: Opening a legacy `.qone` without `createdBy`/`updatedBy`/`createdAt`/`updatedAt` or with `annotationRevision*` keys must succeed, and auto-migration on an encrypted `.qone` must re-write it encrypted with the same password. (Pinned in Task 2 & Task 4)
4. **Empty password or unauthorized password change**: Setting an empty/whitespace-only password must be rejected, and changing/removing a password must verify the current password before re-keying. (Pinned in Task 3 & Task 5)
5. **Drag-and-drop & CLI startup encrypted open**: Opening an encrypted `.qone` via OS file drag-and-drop or startup CLI path must trigger the unlock password modal instead of failing silently. (Pinned in Task 6)

---

### Task 1: Cargo Workspace & `crates/qone-core` Extraction

**Files:**
- Create: `Cargo.toml` (workspace root)
- Create: `crates/qone-core/Cargo.toml`
- Create: `crates/qone-core/src/lib.rs`
- Create: `crates/qone-core/src/model.rs`
- Create: `crates/qone-core/src/archive.rs`
- Modify: `src-tauri/Cargo.toml`
- Modify: `src-tauri/src/project.rs:1-1052`

**Interfaces:**
- Produces (`qone_core`):
  - `qone_core::model::{CURRENT_SCHEMA_VERSION, ProjectData, Part, DrawingEntry, Annotset, Dimension, PointGroup, MeasurementDataset, ProjectAssetEntry, MetrologyDesign, ProjectWorkspaceState, ...}`
  - `qone_core::archive::{validate_pdf_bytes, validate_archive_path, validate_asset_archive_path, migrate_legacy_project_data, write_qone_atomic, write_qone_atomic_with_assets, read_qone, read_qone_with_migration, read_qone_with_migration_and_assets}`
- Consumes (`src-tauri/src/project.rs`): `pub use qone_core::model::*; pub use qone_core::archive::*;`

- [ ] **Step 1: Write workspace & crate manifests and test compilation**

Create root `Cargo.toml`:
```toml
[workspace]
resolver = "2"
members = ["src-tauri", "crates/qone-core"]
```
Create `crates/qone-core/Cargo.toml` with `serde`, `serde_json`, `zip = { version = "2", default-features = false, features = ["deflate"] }`, `tempfile = "3"`, `uuid = { version = "1", features = ["v4"] }`.

- [ ] **Step 2: Move pure `.qone` model structs and ZIP archive I/O from `src-tauri/src/project.rs` into `crates/qone-core`**

Move lines `15..711` (all `.qone` data structs and serde defaults) into `crates/qone-core/src/model.rs`, and lines `746..1051` (PDF/asset path validation, legacy migration, `write_qone_atomic*`, `read_qone*`) into `crates/qone-core/src/archive.rs`. Re-export both modules in `crates/qone-core/src/lib.rs` and `pub use qone_core::model::*; pub use qone_core::archive::*;` inside `src-tauri/src/project.rs` while adding `qone-core = { path = "../crates/qone-core" }` to `src-tauri/Cargo.toml`.

- [ ] **Step 3: Run workspace tests to verify zero regressions**

Run: `cargo test --workspace`
Expected: PASS (all existing `src-tauri` tests including `mcp/*` and `project::tests::*` pass unchanged).

- [ ] **Step 4: Commit**

```bash
git add Cargo.toml crates/qone-core src-tauri/Cargo.toml src-tauri/src/project.rs
git commit -m "refactor(core): extract qone-core crate into Cargo workspace (#146)"
```

---

### Task 2: Optional Collaboration Metadata Fields

**Files:**
- Modify: `crates/qone-core/src/model.rs`
- Modify: `src/types/project.ts`
- Test: `crates/qone-core/src/model.rs` (unit tests)

**Interfaces:**
- Produces (`qone_core::model` & `src/types/project.ts`):
  - `Part`: optional `created_by`, `created_at`, `updated_by`, `updated_at` (`createdBy?`, `createdAt?`, `updatedBy?`, `updatedAt?`)
  - `DrawingEntry`: optional `created_by`, `created_at`, `updated_by`, `updated_at`
  - `Annotset`: optional `created_by`, `updated_by` (`created_at`/`updated_at` already exist)
  - `MetrologyDesign`: optional `created_by`, `updated_by` (`created_at`/`updated_at` already exist)
  - `MeasurementDataset`: optional `created_by`, `updated_by` (`created_at`/`updated_at` already exist)

- [ ] **Step 1: Write failing backward-compatibility & round-trip test in `crates/qone-core/src/model.rs`**

```rust
#[test]
fn deserializes_legacy_part_and_drawing_without_collab_metadata_and_roundtrips_with_metadata() {
    let legacy_part = r#"{"id":"p1","parentId":null,"name":"Body","partNumber":"PN-1","revision":"A","notes":"","drawingIds":[]}"#;
    let part: Part = serde_json::from_str(legacy_part).expect("legacy part should deserialize");
    assert_eq!(part.created_by, None);
    assert_eq!(part.updated_by, None);

    let mut stamped = part.clone();
    stamped.created_by = Some("alice".to_string());
    stamped.created_at = Some("2026-12-14T00:00:00Z".to_string());
    let json = serde_json::to_string(&stamped).unwrap();
    assert!(json.contains("\"createdBy\":\"alice\""));
    assert!(!json.contains("\"updatedBy\""));
}
```

- [ ] **Step 2: Run test to verify it fails**

Run: `cargo test -p qone-core deserializes_legacy_part_and_drawing`
Expected: FAIL (`no field 'created_by' on type 'Part'`).

- [ ] **Step 3: Add optional `#[serde(default, skip_serializing_if = "Option::is_none")]` metadata fields to `model.rs` and `src/types/project.ts`**

Add the fields to `Part`, `DrawingEntry`, `Annotset`, `MetrologyDesign`, and `MeasurementDataset` in both Rust and TypeScript. Fix any struct-literal test initializers in `src-tauri/src/project.rs` and `src-tauri/src/mcp/*.rs` (or implement `Default` / update literals cleanly).

- [ ] **Step 4: Run workspace tests & TypeScript typecheck**

Run: `cargo test --workspace && npm run build`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add crates/qone-core src-tauri src/types/project.ts
git commit -m "feat(core): add optional collaboration metadata fields to .qone schema (#146)"
```

---

### Task 3: `.qone` `QONEENC1` File-Level Encryption & Decryption in `qone-core`

**Files:**
- Modify: `crates/qone-core/Cargo.toml` (add `argon2 = "0.5"`, `chacha20poly1305 = "0.10"`, `rand = "0.8"`)
- Create: `crates/qone-core/src/crypto.rs`
- Modify: `crates/qone-core/src/lib.rs`
- Modify: `crates/qone-core/src/archive.rs`
- Test: `crates/qone-core/src/crypto.rs` & `crates/qone-core/src/archive.rs`

**Interfaces:**
- Produces (`qone_core::crypto`):
  - `pub const QONE_ENC_MAGIC: &[u8; 8] = b"QONEENC1";`
  - `pub const QONE_ENC_HEADER_LEN: usize = 62;`
  - `pub enum QoneContainerFormat { PlainZip, Encrypted(QoneEncHeader), Invalid }`
  - `pub enum QoneCryptoError { InvalidFormat, UnsupportedVersion(u8), UnsupportedKdf(u8), EmptyPassword, WrongPassword, CryptoFailure(String) }`
  - `pub fn inspect_qone_bytes(bytes: &[u8]) -> QoneContainerFormat`
  - `pub fn encrypt_qone_payload(zip_bytes: &[u8], password: &str) -> Result<Vec<u8>, QoneCryptoError>`
  - `pub fn decrypt_qone_payload(encrypted_bytes: &[u8], password: &str) -> Result<Vec<u8>, QoneCryptoError>`
- Produces (`qone_core::archive`):
  - `pub enum QoneOpenError { PasswordRequired, WrongPassword, Other(String) }`
  - `pub fn inspect_qone_file(path: &Path) -> Result<QoneContainerFormat, String>`
  - `pub fn write_qone_atomic_with_password(path: &Path, project: &ProjectData, drawings_map: &HashMap<String, Vec<u8>>, assets_map: &HashMap<String, Vec<u8>>, password: Option<&str>) -> Result<(), String>`
  - `pub fn read_qone_with_password(path: &Path, password: Option<&str>) -> Result<(ProjectData, HashMap<String, Vec<u8>>, HashMap<String, Vec<u8>>, bool), QoneOpenError>`
  - `pub fn rekey_qone_file(path: &Path, old_password: Option<&str>, new_password: Option<&str>) -> Result<(), QoneOpenError>`

- [ ] **Step 1: Write failing unit tests in `crates/qone-core/src/crypto.rs` and `crates/qone-core/src/archive.rs`**

Cover:
1. `encrypt_and_decrypt_roundtrip_succeeds` (checks `QONEENC1` magic, format `0x01`, KDF `0x01`, 62-byte header, round-trip match).
2. `decrypt_with_wrong_password_returns_wrong_password` (`Err(QoneCryptoError::WrongPassword)`).
3. `decrypt_rejects_tampered_header_aad_and_truncated_bytes` (tampering `m_cost` byte or ciphertext byte returns error without panic; `< 62` bytes returns `InvalidFormat`).
4. `encrypt_rejects_empty_or_whitespace_password` (`Err(QoneCryptoError::EmptyPassword)`).
5. `archive_read_without_password_returns_password_required_and_rekey_preserves_contents` (encrypted `.qone` opened with `None` returns `QoneOpenError::PasswordRequired`, wrong password returns `QoneOpenError::WrongPassword`, `rekey_qone_file` changes or removes password cleanly).

- [ ] **Step 2: Run tests to verify they fail**

Run: `cargo test -p qone-core`
Expected: FAIL (`module crypto not found`).

- [ ] **Step 3: Implement `crypto.rs` and password-aware `archive.rs` functions**

Implement `Argon2id` key derivation (`m_cost=65536, t_cost=3, p_cost=1` by default, using `Params` from `header` on decrypt with sane upper bounds against DoS) + `XChaCha20Poly1305` with `&bytes[..62]` as AAD. Implement `write_qone_atomic_with_password`, `read_qone_with_password` (reading ZIP from `Cursor::new(decrypted_bytes)`), and `rekey_qone_file`. Keep existing `read_qone*` and `write_qone_atomic*` delegating to the password-aware versions with `None`.

- [ ] **Step 4: Run tests to verify they pass**

Run: `cargo test --workspace`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add crates/qone-core
git commit -m "feat(core): implement QONEENC1 Argon2id + XChaCha20-Poly1305 encryption (#146)"
```

---

### Task 4: Tauri Backend Password State & Commands

**Files:**
- Modify: `src-tauri/src/project.rs`
- Modify: `src-tauri/src/lib.rs`
- Test: `src-tauri/src/project.rs` (unit tests)

**Interfaces:**
- Produces (`src-tauri/src/project.rs` & Tauri invoke handlers):
  - `AppState.active_password: Mutex<Option<String>>`
  - `OpenedProjectPayload`: add `pub is_encrypted: bool` (`isEncrypted` in camelCase JSON)
  - `open_project(path: String, force_unlock: Option<bool>, password: Option<String>, state: State<AppState>) -> Result<OpenedProjectPayload, String>` (returns `"QONE_PASSWORD_REQUIRED: ..."` or `"QONE_WRONG_PASSWORD: ..."` prefixed errors)
  - `save_project(path: String, project: ProjectData, state: State<AppState>) -> Result<(), String>` (reads `active_password` and calls `write_qone_atomic_with_password`)
  - `set_project_password(path: Option<String>, current_password: Option<String>, new_password: Option<String>, state: State<AppState>) -> Result<bool, String>` (returns new `is_encrypted` boolean; updates `active_password` and rekeys `path` on disk if provided)
  - `clear_project_password(state: State<AppState>) -> Result<(), String>` (called on New/Close Project)

- [ ] **Step 1: Write failing unit tests in `src-tauri/src/project.rs`**

Cover:
1. Saving a project when `active_password` is `Some("secret")` writes a `QONEENC1` encrypted file on disk (not plain ZIP).
2. Auto-migration of legacy `annotationRevision*` keys on an encrypted `.qone` re-writes the migrated `.qone` encrypted with the same password (never stripping encryption).
3. `set_project_password` rejects wrong `current_password` when `active_password` is set, and rejects empty `new_password` when enabling encryption.

- [ ] **Step 2: Run tests to verify they fail**

Run: `cargo test -p q-one save_preserves_encryption`
Expected: FAIL.

- [ ] **Step 3: Implement `active_password` tracking and Tauri commands in `src-tauri/src/project.rs` and register in `src-tauri/src/lib.rs`**

Implement helper functions on `AppState` / `project.rs` cleanly tested in unit tests, and wire `set_project_password` and `clear_project_password` into `tauri::generate_handler!`.

- [ ] **Step 4: Run workspace tests**

Run: `cargo test --workspace`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src-tauri/src/project.rs src-tauri/src/lib.rs
git commit -m "feat(tauri): add session password tracking and set_project_password command (#146)"
```

---

### Task 5: Frontend Security Logic, Tauri API Bridge & 9-Locale i18n

**Files:**
- Create: `src/lib/projectSecurity.ts`
- Create: `src/lib/__tests__/projectSecurity.test.ts`
- Modify: `src/types/project.ts` (`OpenedProjectPayload` add `isEncrypted?: boolean`)
- Modify: `src/lib/tauriApi.ts`
- Modify: `src/lib/i18n.ts`

**Interfaces:**
- Produces (`src/lib/projectSecurity.ts`):
  - `export type QonePasswordErrorKind = "password_required" | "wrong_password" | null;`
  - `export function parseQonePasswordError(error: unknown): QonePasswordErrorKind`
  - `export function validateNewProjectPassword(password: string, confirmPassword: string): "empty" | "mismatch" | null`
- Produces (`src/lib/tauriApi.ts`):
  - `openProject(path: string, options?: { forceUnlock?: boolean; password?: string }): Promise<OpenedProjectPayload>`
  - `setProjectPassword(params: { path: string | null; currentPassword?: string; newPassword: string | null }): Promise<boolean>`
  - `clearProjectPassword(): Promise<void>`

- [ ] **Step 1: Write failing Vitest tests in `src/lib/__tests__/projectSecurity.test.ts`**

Test `parseQonePasswordError` (`QONE_PASSWORD_REQUIRED:`, `QONE_WRONG_PASSWORD:`, generic errors) and `validateNewProjectPassword` (empty/whitespace, mismatch, valid match).

- [ ] **Step 2: Run Vitest to verify it fails**

Run: `npx vitest run src/lib/__tests__/projectSecurity.test.ts`
Expected: FAIL (`Cannot find module '../projectSecurity'`).

- [ ] **Step 3: Implement `src/lib/projectSecurity.ts`, update `src/types/project.ts`, `src/lib/tauriApi.ts`, and add 9-locale `security.*` / `menu.projectPassword` keys to `src/lib/i18n.ts`**

- [ ] **Step 4: Run Vitest and TypeScript build**

Run: `npm test && npm run build`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/lib/projectSecurity.ts src/lib/__tests__/projectSecurity.test.ts src/types/project.ts src/lib/tauriApi.ts src/lib/i18n.ts
git commit -m "feat(frontend): add project password helpers, API bridge, and i18n keys (#146)"
```

---

### Task 6: Desktop UI (`ProjectPasswordModal`, `MenuBar`, `App.tsx`) & Full Acceptance

**Files:**
- Create: `src/components/ProjectPasswordModal.tsx`
- Modify: `src/components/MenuBar.tsx`
- Modify: `src/App.tsx`

**Interfaces:**
- Consumes: `Modal`, `Input`, `Button` from `./ui/*`, `parseQonePasswordError` & `validateNewProjectPassword` from `../lib/projectSecurity`, `openProject`, `setProjectPassword`, `clearProjectPassword` from `../lib/tauriApi`.
- Produces:
  - `ProjectPasswordModal` supporting `"unlock"` (on opening encrypted `.qone`, shows inline wrong-password error) and `"manage"` (set / change / remove password on open project, using `confirmAction()` when removing password).
  - `MenuBar` `File -> Project Password...` single canonical menu entry (with `Lock` / `LockOpen` indicator when project is encrypted).
  - `App.tsx` unified encrypted-open retry flow shared across File Open, Drag-and-Drop (`projectFileDrop`), and Startup `.qone` arg, plus `isProjectEncrypted` state reset on New/Close Project.

- [ ] **Step 1: Implement `src/components/ProjectPasswordModal.tsx`**

Use `<Modal />`, `<Input type="password" />`, `<Button variant="primary" />` / `variant="ghost"`, `font-mono` for filename/status badge, and `confirmAction()` before removing an existing password.

- [ ] **Step 2: Add `File -> Project Password...` entry in `src/components/MenuBar.tsx`**

Single canonical entry point inside the `File` menu (`hasProject` enabled) plus subtle lock badge next to project name when `isProjectEncrypted` is true.

- [ ] **Step 3: Wire unlock & manage flows in `src/App.tsx`**

Extract a single helper `openProjectWithPasswordPrompt(path, forceUnlock?)` used by `handleOpenProject`, `onDragDropEvent`, and `takeStartupProjectPath` so encrypted `.qone` files opened via any entry point cleanly prompt via `ProjectPasswordModal`. Clear `isProjectEncrypted` and call `clearProjectPassword()` on New/Close Project.

- [ ] **Step 4: Run all mandatory verification gates**

Run:
```bash
cargo test --workspace
npm test
npm run build
```
Expected: All Rust tests pass, all Vitest tests pass, `tsc && vite build` exits 0.

- [ ] **Step 5: Commit**

```bash
git add src/components/ProjectPasswordModal.tsx src/components/MenuBar.tsx src/App.tsx
git commit -m "feat(ui): add .qone project password unlock and management UI (#146)"
```

- [ ] **Step 6: Launch Full Desktop App for Manual Acceptance**

Run (background/daemon):
```bash
npm run accept -- --issue 146
```
Expected: Window opens with title `Q-One [Issue #146]` on an auto-assigned port.

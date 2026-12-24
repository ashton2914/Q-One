# Q-One Standardized Development Workflow

This workflow applies to **all AI coding clients** (Codex, GitHub Copilot, Antigravity) and human contributors working on Q-One.

---

## 1. GitHub Issue, Worktree & Branching Flow (Mandatory)

All development work follows a strict **Issue → Worktree → PR to `dev` → Release PR to `main`** lifecycle:

1. **Require & Read the GitHub Issue First**:
   - Every feature, bug fix, or refactor task MUST be backed by a GitHub Issue (`#<id>`).
   - If the user has not provided an Issue number, ask for it or confirm creating one before writing code.
   - Before starting or resuming work, read the Issue body and all existing comments (`gh issue view #<id> --comments`) so prior decisions, constraints, and plans are respected.
2. **Create an Isolated Linked Worktree from `origin/dev`**:
   - Never develop directly on `main` or `dev`.
   - Always cut a dedicated branch from `origin/dev` inside the sibling worktree container:
     ```text
     ../Q-One.worktrees/<branch-slug>/
     ```
   - Branch naming: `feat/<issue>-<slug>`, `fix/<issue>-<slug>`, or `chore/<issue>-<slug>` (e.g., `feat/12-export-csv` in `../Q-One.worktrees/12-export-csv`).
   - Verify the worktree path, checked-out branch, base SHA (`origin/dev`), and that the primary checkout remains untouched.
3. **Auto-Launch Full Desktop App for Manual User Acceptance (Mandatory)**:
   - Once branch implementation and all automated verification gates (`npm test`, `npm run build`, and `cargo test` if `src-tauri/` changed) pass, AI coding clients MUST automatically launch the **complete Q-One Tauri desktop application** locally from the active worktree so the user can perform manual acceptance:
     ```bash
     npm run accept -- --issue <id>
     ```
   - Run the launcher as a long-running background/daemon process so the desktop window remains open for the user.
   - **Full-App Requirement**: Always launch the complete Q-One desktop application (Rust backend + webview shell) — NEVER a standalone Vite browser page, partial sub-view, or isolated component harness.
   - **Issue Titlebar Marker & Port Isolation**: `scripts/launch-acceptance.mjs` automatically resolves the Issue ID (from `--issue <id>`, `QONE_ACCEPTANCE_ISSUE`, or the branch name), allocates an available localhost port (preventing port `1420` collisions across concurrent worktrees), and sets `QONE_WINDOW_TITLE="Q-One [Issue #<id>]"` so the native window titlebar clearly identifies which Issue is under acceptance.
   - Notify the user that the full application is running with `Q-One [Issue #<id>]` in the titlebar and wait for manual acceptance feedback before declaring the Issue fully accepted.
4. **All Development PRs Target `dev`**:
   - Once implementation and all verification gates pass, push the feature branch and open a Pull Request targeting **`dev`** (never `main`, except for stable maintenance hotfixes below).
   - Reference the originating Issue in the PR body (e.g., `Closes #<id>` or `Fixes #<id>`).
   - After the PR is merged into `dev`, clean up the temporary worktree and local branch when requested.
5. **Promote `dev` → `main` Only When Stable**:
   - `main` is the stable release branch. Regular feature/fix PRs must NEVER target `main` directly.
   - When `dev` has been validated as stable, open a consolidated release PR from **`dev` → `main`**.
6. **Stable Maintenance Hotfix Path (`hotfix/<issue>-<slug>`)**:
   - When fixing an urgent bug for an already-released stable minor line on `main` while `dev` has moved ahead (e.g., `0.2.x` fixes on `main` while `0.3.x` is developed on `dev`), cut `hotfix/<issue>-<slug>` from **`origin/main`** in `../Q-One.worktrees/<slug>`.
   - Run full automated verification and `npm run accept -- --issue <id>` before opening a PR directly targeting **`main`** (the sole exception for non-release PRs).
   - After merging into `main`, `.github/workflows/sync-main-to-dev.yml` automatically merges `main` back into `dev` (or opens a `main` → `dev` PR if branch protection or merge conflicts require manual resolution; obsolete hotfixes on `dev` can be marked resolved with `git merge -s ours origin/main`).
   - **Release Tag Monotonicity**: Stable tags on `main` (`vX.Y.Z`, e.g., `v0.2.1`) remain valid even when `dev` already carries pre-release tags for the next minor series (`v0.3.0-alpha.N`); `dev` pre-release tags must continue to strictly exceed all existing tags.
7. **Q-One Server Version Compatibility (`major.minor`)**:
   - Q-One Desktop enforces strict `major.minor` (`X.Y.x`) equality against `REQUIRED_SERVER_VERSION` during handshake, while allowing patch (`Z`) differences so small bug fixes do not cause unnecessary client/server mismatches.
   - Any change affecting project data integrity (`.qone` schema/archive in `crates/qone-core`, sync units, RBAC/lock rules, or E2EE/RPC protocol) MUST bump the minor (second) version (`0.1.x` → `0.2.0`) across `crates/qone-core/Cargo.toml`, `crates/qone-server/Cargo.toml`, `webui/package.json`, `crates/qone-core/src/transport.rs`, and `src/lib/serverClient.ts`.

---

## 2. Issue Traceability & Real-Time Decision/Plan Logging (Mandatory)

To ensure every Issue's development lifecycle is auditable at any point in time, AI coding clients MUST keep the corresponding GitHub Issue (`#<id>`) synchronized in real time via append-only structured comments (`gh issue comment #<id>`):

1. **Read Issue History First**:
   - Before proposing solutions or writing code, inspect the Issue body and all existing comments (`gh issue view #<id> --comments`) so prior decisions, constraints, and plan updates are honored across sessions or clients.
2. **Log Decision Options & User Choices (`[Decision]`)**:
   - Whenever the AI presents design, architecture, scope, or trade-off options to help the user decide, promptly post a `[Decision]` comment once the user chooses:
     - **Context / Question**: What decision was required.
     - **Options Considered**: Concise summary of each option and key trade-offs.
     - **Final Choice**: The option selected by the user (and any stated rationale or constraints).
3. **Log Development Plan Summary (`[Plan]`)**:
   - Once the implementation plan is agreed upon (before or as implementation begins), promptly post a `[Plan]` comment summarizing:
     - **Goal & Scope**: What is in scope and out of scope.
     - **Planned Changes**: Target branch/worktree and key files/modules to modify or add.
     - **Verification Criteria**: Tests, builds, and acceptance checks required.
   - If scope or architecture materially changes mid-task, append a follow-up `[Decision]` or `[Plan]` update comment rather than silently diverging.
4. **Log Final Acceptance & Verification Results (`[Acceptance]`)**:
   - Upon completing implementation and opening the PR to `dev`, post an `[Acceptance]` comment containing:
     - **PR Link & Summary**: Link to the PR targeting `dev` and concise summary of actual changes.
     - **Verification Results**: Exact commands run (`npm test`, `npm run build`, and `cargo test` if applicable) with pass/fail outcomes.
     - **Self-Review & Caveats**: UI/UX self-review checklist status (when applicable) and any residual risks or follow-up items.
5. **Timeliness, Append-Only History & Offline Fallback**:
   - Write each milestone comment **as it happens** — never defer all logging to the end of a long session where interruptions could lose history.
   - Prefer appending new comments over editing/overwriting previous milestone comments so the chronological decision trail remains intact.
   - If `gh` CLI is unavailable, offline, or unauthenticated, do **not** silently skip traceability: inform the user and output the exact formatted markdown block ready to paste into the Issue.

---

## 3. Standard Feature & UI Development Flow

1. **Read Standards First**: Review `AGENTS.md` and the relevant files in `docs/standards/` before designing or editing.
2. **Reuse-First Audit**:
   - Check `src/components/ui/` (`Button`, `IconButton`, `Input`, `Badge`, `Switch`, `Modal`, `FloatingMenu`, `ToolbarGroup`, `PanelHeader`, `EmptyState`, `cn`) and `src/index.css` `@theme` tokens before writing new UI markup.
   - Extract a new primitive into `src/components/ui/` **only** when a generic UI pattern is reused across 2+ distinct modules. Keep domain-specific widgets (e.g., GD&T Feature Control Frame, BOM Node Card, Diff Card) in their owning feature folder.
3. **Single Entry Point Restraint**:
   - During initial feature development, keep a **single canonical entry point** per action (e.g., either the sidebar context menu OR a dedicated toolbar button, not both) instead of scattering duplicate buttons across top toolbars, headers, and context menus. Only add secondary entry points when explicitly requested or justified by a clear workflow need.
4. **Pure Logic Separation**:
   - Place pure state transitions, sorting, diffing, coordinate transforms, validation, formula evaluation, and shortcut resolution in `src/lib/*.ts`.
   - Cover all new pure logic with Vitest unit tests in `src/lib/__tests__/*.test.ts` (TDD: failing test first, then minimal implementation).
4. **Verification Gate (Mandatory Before Opening PR)**:
   - Run `npm test` (Vitest) — 0 failures.
   - Run `npm run build` (`tsc && vite build`) — exit 0 with zero TypeScript errors.
   - If `src-tauri/` was modified, run `cargo test --manifest-path src-tauri/Cargo.toml` — 0 failures.
5. **Manual Acceptance Launch (Mandatory When Development Completes)**:
   - Launch the full Q-One desktop app locally with the Issue titlebar tag via `npm run accept -- --issue <id>` (background/daemon) and report the running instance (`Q-One [Issue #<id>]`) for manual user acceptance.
6. **UI/UX Self-Review Checklist**: Verify every item in Section 4 before opening a PR.

---

## 4. UI/UX Consistency Self-Review Checklist

Before completing any UI or interaction change, verify all 10 gates:
- [ ] **Tokens & Primitives**: New UI uses `@theme` tokens (`surface-*`, `border-*`, `ink-*`, `accent-*`) and `src/components/ui/` primitives (`Modal`, `Switch`, `FloatingMenu`, `Button`, `Input`, etc.) where applicable.
- [ ] **Semantic Colors**: Primary CTA is monochrome (`variant="primary"`); `blue`/`emerald`/`amber`/`rose`/`purple`/`cyan`/`sky` and diff colors (`+`/`~`/`-`) strictly match their documented roles.
- [ ] **Monospace Values**: IDs, part numbers, revisions, tolerances, coordinates, filenames, version tags, counts, percentages, and shortcut hints use `font-mono`.
- [ ] **Modals & Portal Menus**: Dialogs use `<Modal />` (`Esc` + explicit close + ARIA; backdrop click disabled by default); context menus and popovers use `<FloatingMenu />` (`z-[100]` portal with viewport flip/clamp).
- [ ] **Keyboard & IME Guards**: All keyboard handlers guard `isComposing`, modifier keys, and `INPUT`/`TEXTAREA`/`SELECT`/`contentEditable` targets.
- [ ] **Tauri Pointer DnD**: Drag interactions and column resizing use pointer events (never HTML5 `draggable` / `onDragStart`).
- [ ] **Unified Confirmations**: Destructive actions and dirty-state discards call `confirmAction()` from `src/lib/confirm.ts` with explicit impact copy.
- [ ] **Persistence Boundaries**: User preferences save to `~/.config/qone/settings.json` (`loadAppSettings`/`saveAppSettings`); project data saves to `.qone` and calls `markDirty()`.
- [ ] **States Complete**: Empty (`<EmptyState />`), disabled, loading/error, and hover/focus states are handled cleanly; tabular workspaces preserve scroll/tab state across module switches.
- [ ] **Brand Mark & Backdrops**: Any Q-One logo renders `<QOneLogo />` (never plain text `Q1`); decorative backdrops remain monochrome, ultra-low-contrast, and `pointer-events-none`.
- [ ] **Sticky Tables (WebKit/Tauri)**: Scrollable tables with sticky headers/columns use `border-separate border-spacing-0`, apply `sticky` + **100% opaque** backgrounds (`bg-surface-chrome`) directly on `<th>` (never `sticky` on `<thead>` or `border-collapse`), place row dividers on `<td>` instead of `tbody` `divide-y`, and wrap the `overflow-auto` container with a non-scrolling `h-[3px]` `bg-surface-chrome` top-seam mask (`pointer-events-none absolute -top-px right-0 left-0 z-20`).
- [ ] **Single Entry Point Restraint**: Each action in a new feature has one clear canonical entry point; no redundant duplicate buttons across toolbars, headers, and menus unless explicitly justified.

---

## 5. Progressive Migration Policy

- **New code**: 100% compliant with `docs/standards/ui-design-system.md`, `docs/standards/ux-interaction-patterns.md`, `@theme` tokens, and `src/components/ui/`.
- **Existing large components**: Migrate touched sections opportunistically when modifying them; do **not** perform unrequested big-bang rewrites.

---

## 6. Cross-Client Rule Sync Discipline

- `docs/standards/*.md` and root `AGENTS.md` are the **single source of truth**.
- Client-specific files (`.github/copilot-instructions.md`, `.github/instructions/ui.instructions.md`, `src/components/AGENTS.md`) must remain **thin pointers** — never copy full design specs into them.
- When a new reusable pattern emerges across 2+ modules, extract it into `src/components/ui/` and update `docs/standards/*` first (and `AGENTS.md` only if a top-level guardrail or file path changed).

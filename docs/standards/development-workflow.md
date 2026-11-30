# Q-One Standardized Development Workflow

This workflow applies to **all AI coding clients** (Codex, GitHub Copilot, Antigravity) and human contributors working on Q-One.

---

## 1. GitHub Issue, Worktree & Branching Flow (Mandatory)

All development work follows a strict **Issue → Worktree → PR to `dev` → Release PR to `main`** lifecycle:

1. **Require a GitHub Issue First**:
   - Every feature, bug fix, or refactor task MUST be backed by a GitHub Issue (`#<id>`).
   - If the user has not provided an Issue number, ask for it or confirm creating one before writing code.
2. **Create an Isolated Linked Worktree from `origin/dev`**:
   - Never develop directly on `main` or `dev`.
   - Always cut a dedicated branch from `origin/dev` inside the sibling worktree container:
     ```text
     ../Q-One.worktrees/<branch-slug>/
     ```
   - Branch naming: `feat/<issue>-<slug>`, `fix/<issue>-<slug>`, or `chore/<issue>-<slug>` (e.g., `feat/12-export-csv` in `../Q-One.worktrees/12-export-csv`).
   - Verify the worktree path, checked-out branch, base SHA (`origin/dev`), and that the primary checkout remains untouched.
3. **All Development PRs Target `dev`**:
   - Once implementation and all verification gates pass, push the feature branch and open a Pull Request targeting **`dev`** (never `main`).
   - Reference the originating Issue in the PR body (e.g., `Closes #<id>` or `Fixes #<id>`).
   - After the PR is merged into `dev`, clean up the temporary worktree and local branch when requested.
4. **Promote `dev` → `main` Only When Stable**:
   - `main` is the stable release branch. Feature/fix PRs must NEVER target `main` directly.
   - When `dev` has been validated as stable, open a consolidated release PR from **`dev` → `main`**.

---

## 2. Standard Feature & UI Development Flow

1. **Read Standards First**: Review `AGENTS.md` and the relevant files in `docs/standards/` before designing or editing.
2. **Reuse-First Audit**:
   - Check `src/components/ui/` (`Button`, `IconButton`, `Input`, `Badge`, `Switch`, `Modal`, `FloatingMenu`, `ToolbarGroup`, `PanelHeader`, `EmptyState`, `cn`) and `src/index.css` `@theme` tokens before writing new UI markup.
   - Extract a new primitive into `src/components/ui/` **only** when a generic UI pattern is reused across 2+ distinct modules. Keep domain-specific widgets (e.g., GD&T Feature Control Frame, BOM Node Card, Diff Card) in their owning feature folder.
3. **Pure Logic Separation**:
   - Place pure state transitions, sorting, diffing, coordinate transforms, validation, formula evaluation, and shortcut resolution in `src/lib/*.ts`.
   - Cover all new pure logic with Vitest unit tests in `src/lib/__tests__/*.test.ts` (TDD: failing test first, then minimal implementation).
4. **Verification Gate (Mandatory Before Opening PR)**:
   - Run `npm test` (Vitest) — 0 failures.
   - Run `npm run build` (`tsc && vite build`) — exit 0 with zero TypeScript errors.
   - If `src-tauri/` was modified, run `cargo test --manifest-path src-tauri/Cargo.toml` — 0 failures.
5. **UI/UX Self-Review Checklist**: Verify every item in Section 3 before opening a PR.

---

## 3. UI/UX Consistency Self-Review Checklist

Before completing any UI or interaction change, verify all 10 gates:
- [ ] **Tokens & Primitives**: New UI uses `@theme` tokens (`surface-*`, `border-*`, `ink-*`, `accent-*`) and `src/components/ui/` primitives (`Modal`, `Switch`, `FloatingMenu`, `Button`, `Input`, etc.) where applicable.
- [ ] **Semantic Colors**: Primary CTA is monochrome (`variant="primary"`); `blue`/`emerald`/`amber`/`rose`/`purple`/`cyan`/`sky` and diff colors (`+`/`~`/`-`) strictly match their documented roles.
- [ ] **Monospace Values**: IDs, part numbers, revisions, tolerances, coordinates, filenames, version tags, counts, percentages, and shortcut hints use `font-mono`.
- [ ] **Modals & Portal Menus**: Dialogs use `<Modal />` (`Esc` + backdrop close + ARIA); context menus and popovers use `<FloatingMenu />` (`z-[100]` portal with viewport flip/clamp).
- [ ] **Keyboard & IME Guards**: All keyboard handlers guard `isComposing`, modifier keys, and `INPUT`/`TEXTAREA`/`SELECT`/`contentEditable` targets.
- [ ] **Tauri Pointer DnD**: Drag interactions and column resizing use pointer events (never HTML5 `draggable` / `onDragStart`).
- [ ] **Unified Confirmations**: Destructive actions and dirty-state discards call `confirmAction()` from `src/lib/confirm.ts` with explicit impact copy.
- [ ] **Persistence Boundaries**: User preferences save to `~/.config/qone/settings.json` (`loadAppSettings`/`saveAppSettings`); project data saves to `.qone` and calls `markDirty()`.
- [ ] **States Complete**: Empty (`<EmptyState />`), disabled, loading/error, and hover/focus states are handled cleanly; tabular workspaces preserve scroll/tab state across module switches.
- [ ] **Brand Mark & Backdrops**: Any Q-One logo renders `<QOneLogo />` (never plain text `Q1`); decorative backdrops remain monochrome, ultra-low-contrast, and `pointer-events-none`.

---

## 4. Progressive Migration Policy

- **New code**: 100% compliant with `docs/standards/ui-design-system.md`, `docs/standards/ux-interaction-patterns.md`, `@theme` tokens, and `src/components/ui/`.
- **Existing large components**: Migrate touched sections opportunistically when modifying them; do **not** perform unrequested big-bang rewrites.

---

## 5. Cross-Client Rule Sync Discipline

- `docs/standards/*.md` and root `AGENTS.md` are the **single source of truth**.
- Client-specific files (`.github/copilot-instructions.md`, `.github/instructions/ui.instructions.md`, `src/components/AGENTS.md`) must remain **thin pointers** — never copy full design specs into them.
- When a new reusable pattern emerges across 2+ modules, extract it into `src/components/ui/` and update `docs/standards/*` first (and `AGENTS.md` only if a top-level guardrail or file path changed).

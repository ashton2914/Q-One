# Q-One Engineering & UI/UX Standards

Q-One is a desktop Quality Management workstation built with **Tauri v2**, **React 19**, **TypeScript 5.8 (strict)**, **Tailwind CSS v4**, **`lucide-react`**, **`pdfjs-dist`**, and **Vitest**.

## Repository Map

- `src/App.tsx` — Top-level shell (`MenuBar`, `ActivityBar`, module router, project state, auto-save, dirty tracking)
- `src/components/` — Feature modules (`ProjectWorkspace`, `PdfViewer`, `DimensionSidebar`, `DrawingListSidebar`, `BalloonOverlay`, `AnnotationsWorkspace`, `SpreadsheetGrid`, `AnnotsetCompareView`, `PreferencesModal`, `AboutModal`, `WelcomeBlueprintBackdrop`, `QOneLogo`)
- `src/components/ui/` — Shared zero-dependency UI primitives (`Button`, `IconButton`, `Input`, `Badge`, `Switch`, `Modal`, `FloatingMenu`, `ToolbarGroup`, `PanelHeader`, `EmptyState`, `cn`)
- `src/index.css` — Tailwind v4 `@theme` semantic design tokens and PDF `.textLayer` CSS
- `src/lib/` — Pure domain logic, diff/table/recognition/formula helpers, Tauri bridge (`tauriApi.ts`), and unified `confirmAction` (`confirm.ts`), with Vitest tests in `src/lib/__tests__/`
- `src-tauri/` — Rust backend, `.qone` archive persistence (`project.rs`), and user settings (`settings.rs`)
- `docs/standards/` — Canonical UI/UX design system and development workflow specs

## Canonical Standards (Read Before Designing or Editing)

- **Visual Design System**: [docs/standards/ui-design-system.md](docs/standards/ui-design-system.md)
- **UX & Interaction Patterns**: [docs/standards/ux-interaction-patterns.md](docs/standards/ux-interaction-patterns.md)
- **Development Workflow & Self-Review**: [docs/standards/development-workflow.md](docs/standards/development-workflow.md)

## Non-Negotiable Guardrails

1. **Issue → Worktree → PR to `dev` → Release PR to `main`**: Every development task requires a GitHub Issue (`#<id>`). Never code directly on `main` or `dev`; create an isolated linked worktree at `../Q-One.worktrees/<slug>` on a branch cut from `origin/dev`, open all development PRs to `dev` (linking the Issue), and promote `dev` → `main` via PR only when stable. Exception for already-released stable maintenance: `hotfix/<issue>-<slug>` branches cut from `origin/main` may open PRs directly to `main`, which automatically triggers `.github/workflows/sync-main-to-dev.yml` to merge `main` back into `dev`.
2. **Issue Traceability & Real-Time Logging**: Read existing Issue comments (`gh issue view #<id> --comments`) before starting or resuming work, and promptly append structured milestone comments (`gh issue comment #<id>`) recording decision options & user choices (`[Decision]`), agreed implementation plan summaries (`[Plan]`), and final verification/acceptance results with PR links (`[Acceptance]`).
3. **Auto-Launch Full App for Manual Acceptance**: Once branch implementation and automated verification pass, automatically launch the **complete** Q-One Tauri desktop app locally (never a partial view or standalone browser page) via `npm run accept -- --issue <id>` (daemon/background) so the native window titlebar displays `Q-One [Issue #<id>]` on an auto-assigned free port for user manual acceptance.
4. **Monochrome Precision Aesthetic**: Use semantic `@theme` tokens (`surface-*`, `border-*`, `ink-*`, `accent-*`) in `src/index.css` and shared primitives from `src/components/ui/`. Primary CTAs are monochrome (`<Button variant="primary" />`); decorative backdrops stay monochrome and ultra-low-contrast.
5. **Strict Semantic Accents**: `blue` = selection/focus/placement/default switch, `emerald` = active entity/success/`LINEAR`/diff `+`, `amber` = dirty dot/`Latest`/`DATUM`/pre-release switch/diff `~`, `rose` = destructive/error/default box/diff `-`, `purple` = `POINT`, `cyan` = `GD&T`, `sky` = `NOTE`.
6. **Monospace Technical Data**: Always use `font-mono` for IDs, part numbers, revisions, tolerances, coordinates, filenames, version tags, counts, percentages, diff counters, and shortcut hints.
7. **Modals, Switches & Portal Menus**: Use `<Modal />` for dialogs (`Esc` + explicit close button + ARIA; backdrop click disabled by default), `<Switch />` for boolean toggles, and `<FloatingMenu />` (`z-[100]` portal) for context menus/popovers so they never clip inside sidebars.
8. **Zero New UI Libraries**: Stay on React + Tailwind v4 + `lucide-react`. Do not install external UI component kits without an approved spec.
9. **Tauri Pointer Drag-and-Drop**: Never use HTML5 `draggable`/`onDragStart` for in-app reordering, canvas dragging, or column resizing; use pointer events with a 4–6px threshold.
10. **Keyboard & IME Safety**: Always guard `keydown` handlers against `isComposing`, modifier keys, and `INPUT`/`TEXTAREA`/`SELECT`/`contentEditable` targets. Inline editors confirm on `⌘/Ctrl+Enter` and cancel on `Esc`.
11. **Unified Confirmations & Persistence Boundaries**: Use `confirmAction()` from `src/lib/confirm.ts` for destructive/discard prompts. Store user preferences in `~/.config/qone/settings.json` (`loadAppSettings`/`saveAppSettings`) and project data in `.qone` (`markDirty()`).
12. **Brand Mark**: Render `<QOneLogo />` for any Q-One brand surface (never a text `Q1` placeholder).
13. **Pure Logic + TDD & Progressive Migration**: Keep pure logic in `src/lib/*.ts` with Vitest tests in `src/lib/__tests__/`. Keep UI copy, code comments, and docs in English. New UI follows all standards; migrate legacy components opportunistically when touched.
14. **Sticky Tables in Tauri WebView**: Always use `border-separate border-spacing-0` (never `border-collapse`), apply `sticky` + **100% opaque** backgrounds directly on `<th>` (never `sticky` on `<thead>`), put row dividers (`border-b`) on `<td>` instead of `tbody` `divide-y`, and wrap the `overflow-auto` scroll container with a non-scrolling `h-[3px]` `bg-surface-chrome` top-seam mask (`pointer-events-none absolute -top-px right-0 left-0 z-20`).
15. **Single Entry Point Restraint**: During initial feature development, keep a single canonical entry point per action instead of scattering duplicate buttons across top toolbars, headers, and context menus; only add secondary entry points when explicitly requested.
16. **Server/Desktop `major.minor` Version Contract**: Q-One Desktop enforces strict `major.minor` (`X.Y.x`) equality against `REQUIRED_SERVER_VERSION`; patch (`Z`) increments are reserved for bug fixes preserving data compatibility. Any change affecting project data integrity (`.qone` schema/archive in `crates/qone-core`, sync units, RBAC/lock rules, or E2EE/RPC protocol) MUST bump the minor (second) version (`0.1.x` → `0.2.0`) across `crates/qone-core/Cargo.toml`, `crates/qone-server/Cargo.toml`, `webui/package.json`, and `REQUIRED_SERVER_VERSION`.

## Mandatory Verification Commands

Run before declaring any task complete:
```bash
npm test
npm run build
```
If `src-tauri/` was modified, also run:
```bash
cargo test --manifest-path src-tauri/Cargo.toml
```
Then automatically launch the full desktop app for manual user acceptance (as a background/daemon process):
```bash
npm run accept -- --issue <id>
```

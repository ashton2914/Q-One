# GitHub Copilot Instructions — Q-One

Follow the canonical project standards in [AGENTS.md](../AGENTS.md) and `docs/standards/`:
- Visual Design System: [docs/standards/ui-design-system.md](../docs/standards/ui-design-system.md)
- UX & Interaction Patterns: [docs/standards/ux-interaction-patterns.md](../docs/standards/ux-interaction-patterns.md)
- Development Workflow & Self-Review: [docs/standards/development-workflow.md](../docs/standards/development-workflow.md)

## Key Guardrails
- **Git & PR flow**: Every development task requires a GitHub Issue (`#<id>`). Create an isolated linked worktree (`../Q-One.worktrees/<slug>`) on a branch cut from `origin/dev`, open all development PRs to `dev`, and promote `dev` → `main` via PR only when stable (stable maintenance `hotfix/<issue>-<slug>` branches cut from `origin/main` may target `main` and auto-sync back to `dev`).
- **Issue traceability**: Read existing Issue comments (`gh issue view #<id> --comments`) before starting or resuming work, and promptly append structured comments (`[Decision]`, `[Plan]`, `[Acceptance]`) to the corresponding GitHub Issue so decisions, plans, and verification outcomes remain auditable.
- **Manual acceptance launch**: Once branch development and automated checks pass, automatically launch the **complete** Q-One desktop app locally via `npm run accept -- --issue <id>` (daemon/background) so the native titlebar shows `Q-One [Issue #<id>]` for user acceptance.
- Keep UI copy, code comments, and docs in **English**.
- Reuse `src/components/ui/` primitives (`Button`, `IconButton`, `Input`, `Badge`, `Switch`, `Modal`, `FloatingMenu`, `ToolbarGroup`, `PanelHeader`, `EmptyState`, `cn`) and `src/index.css` `@theme` tokens; do not add third-party UI libraries.
- Use pointer events (never HTML5 DnD), guard keyboard handlers for IME (`isComposing`) and form inputs, and use `confirmAction()` from `src/lib/confirm.ts` for destructive/discard prompts.
- Separate user preferences (`~/.config/qone/settings.json`) from `.qone` project data, and keep pure logic in `src/lib/*.ts` with Vitest tests in `src/lib/__tests__/`.
- Migrate legacy components opportunistically when touched; avoid unrequested big-bang rewrites.

## Verification
Before completing changes, run `npm test` and `npm run build` (plus `cargo test --manifest-path src-tauri/Cargo.toml` when `src-tauri/` changes).

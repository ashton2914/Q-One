---
applyTo: "src/**/*.{tsx,css}"
---

# Q-One UI & UX Standards (Scoped)

When editing React components or CSS in `src/`:
- Follow [docs/standards/ui-design-system.md](../../docs/standards/ui-design-system.md) and [docs/standards/ux-interaction-patterns.md](../../docs/standards/ux-interaction-patterns.md).
- Reuse primitives from `src/components/ui/` (`Button`, `IconButton`, `Input`, `Badge`, `Switch`, `Modal`, `FloatingMenu`, `ToolbarGroup`, `PanelHeader`, `EmptyState`, `cn`) and `@theme` tokens from `src/index.css`.
- Keep primary CTAs monochrome (`<Button variant="primary" />`) and preserve strict semantic accent roles (`blue`, `emerald`, `amber`, `rose`, `purple`, `cyan` GD&T, `sky` Note, diff `+`/`~`/`-`).
- Use `font-mono` for IDs, tolerances, coordinates, filenames, version tags, counts, percentages, diff counters, and shortcut hints.
- Use `<Modal />` for dialogs, `<Switch />` for toggles, `<FloatingMenu />` (`z-[100]`) for context menus/popovers, `<QOneLogo />` for brand marks, `lucide-react` for icons, pointer events for dragging, IME/form guards for shortcuts, and `confirmAction()` for confirmations.
- Complete the 10-item UI/UX self-review checklist in [docs/standards/development-workflow.md](../../docs/standards/development-workflow.md) before finishing.

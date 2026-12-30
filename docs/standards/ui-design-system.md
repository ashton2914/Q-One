# Q-One UI Design System

This document is the canonical visual specification for **Q-One**, a desktop Quality Management workstation built with Tauri v2, React 19, TypeScript, Tailwind CSS v4, and `lucide-react`.

---

## 1. Design Philosophy

**Monochrome Precision Engineering Workstation.**
- High-contrast dark neutral chrome inspired by CAD/IDE tools.
- Crisp 1px borders define structure; avoid decorative drop shadows, gradients, or consumer-style rounded-2xl cards.
- Color is never decorative: chromatic accents are strictly reserved for state, diff status, and domain semantics.
- Decorative backdrops (e.g., `WelcomeBlueprintBackdrop`) must stay strictly monochrome, ultra-low-contrast (`0.035–0.14` stroke opacity), `pointer-events-none`, and `aria-hidden="true"`.

---

## 2. Surface & Elevation Hierarchy

All semantic tokens are defined in `src/index.css` via Tailwind v4 `@theme`. Prefer semantic tokens in all new code.

| Token | Utility Examples | Hex / Neutral | Role |
| :--- | :--- | :--- | :--- |
| `--color-surface-chrome` | `bg-surface-chrome` | `#0a0a0a` (`neutral-950`) | `MenuBar`, `ActivityBar`, sidebars, modals, module sub-toolbars (`bg-surface-chrome/90`), elevated popovers/editors |
| `--color-surface-canvas` | `bg-surface-canvas` | `#171717` (`neutral-900`) | Main workspaces (`ProjectWorkspace`, `PdfViewer`, `AnnotationsWorkspace`, welcome/empty backdrops), toolbar pill groups, settings cards (`bg-surface-canvas/50`) |
| `--color-surface-raised` | `bg-surface-raised` | `#262626` (`neutral-800`) | Active nav items, secondary buttons, hover fills, count pills |
| `--color-surface-hover` | `hover:bg-surface-hover` | `#404040` (`neutral-700`) | Hover state on secondary buttons, active segmented controls, unchecked `Switch` track |

### Input Contrast Rule
Editable inputs must always have 1-step depth contrast against their container plus a 1px `border-border-control` border:
- Inside a `surface-chrome` (`#0a0a0a`) container (e.g., sidebars, `InPlacePartEditor`, modals): use `<Input surface="on-chrome" />` (`bg-surface-canvas`).
- Inside a `surface-canvas` (`#171717`) container (e.g., inline edit cards): use `<Input surface="on-canvas" />` (`bg-surface-chrome`).
- Inline title/version edits: use `<Input surface="inline" />` (transparent until hover/focus).

---

## 3. Border & Text (`ink-*`) Hierarchy

### Borders
| Token | Hex / Neutral | Role |
| :--- | :--- | :--- |
| `--color-border-subtle` | `#262626` (`neutral-800`) | Structural dividers (bars, sidebars, table dividers, section rules, resting cards) |
| `--color-border-control` | `#404040` (`neutral-700`) | Form inputs, modals, popovers, dashed upload zones, resting rings |
| `--color-border-focus` | `#737373` (`neutral-500`) | Focused inputs and active edit card outlines |

### Text (`ink-*`)
| Token | Hex / Neutral | Role |
| :--- | :--- | :--- |
| `--color-ink-primary` | `#f5f5f5` (`neutral-100`) | Headings, active values, primary labels |
| `--color-ink-secondary` | `#d4d4d4` (`neutral-300`) | Control labels, toolbar readouts, resting nav text |
| `--color-ink-muted` | `#a3a3a3` (`neutral-400`) | Field labels, metadata, inactive icons |
| `--color-ink-subtle` | `#737373` (`neutral-500`) | Counts, filenames, empty-state helper copy, shortcut hints |
| `--color-ink-disabled` | `#525252` (`neutral-600`) | Placeholders, `—` empty table cells, and disabled controls |

---

## 4. Primary CTA, Semantic Accents, Diff & Annotation Kind Colors

Do **not** repurpose semantic colors for unrelated meanings.

| Role | Token / Classes | Allowed Usage |
| :--- | :--- | :--- |
| **Primary CTA** | `bg-neutral-100 text-neutral-950 hover:bg-white` (`<Button variant="primary" />`) | Primary actions (`New Project`, `Add Part`, `Done`, `Attach PDF`, `Check for Updates`) — monochrome to match the B1 logo |
| **Selection / Focus / Placement** | `--color-accent-selection` (`#3b82f6` / `blue-500`, `blue-400`) | Active module left rail, selected annotation/box/ring, placing-mode banner, drag-reorder drop indicator, Compare badge, standard `Switch` on-state (`bg-blue-600`) |
| **Active Entity / Success / Added** | `--color-accent-active` (`#34d399` / `emerald-400`, `emerald-500`) | Active Part / Drawing / Selected Annotset indicator, info/success toast, `LINEAR` badge, diff **Added (`+N`)** cards/chips |
| **Attention / Version / Datum / Modified** | `--color-accent-warning` (`#fbbf24` / `amber-400`, `amber-500`) | Unsaved dirty dot, `Latest` star badge, `DATUM` & GD&T modifiers, pre-release/dev `Switch` (`tone="warning"`), diff **Modified (`~N`)** cards/chips |
| **Destructive / Error / Default Box / Removed** | `--color-accent-danger` (`#f43f5e` / `rose-500`, `rose-400`, `rose-950`) | Delete/Unlink hover states, error toast/banner, unselected dimension region boxes on PDF, diff **Removed (`-N`)** cards/chips |
| **Point Annotation** | `--color-accent-point` (`#c084fc` / `purple-400`, `purple-600`) | `POINT` badges and unselected point marker dots/labels on PDF |
| **GD&T Annotation** | `--color-accent-gdt` (`#22d3ee` / `cyan-400`, `cyan-300`) | `GD&T` kind badges and Feature Control Frame symbol glyphs |
| **Note Annotation** | `--color-accent-note` (`#38bdf8` / `sky-400`, `sky-300`) | `NOTE` kind badges and note reference chips |
| **Requirement** | `border-neutral-600 bg-neutral-800 text-neutral-300` | `REQ` kind badges |

---

## 5. Typography & Compact Desktop Density

- **UI Sans**: System sans-serif stack (`src/index.css`).
- **Monospace (`font-mono`) — Mandatory for technical values**: IDs, part numbers, revisions, tolerances, coordinates, filenames, page counts, zoom percentages, version tags (`v0.x.y`), file paths, diff counters (`+N / ~N / -N`), and keyboard shortcut hints (`⌘/Ctrl+S`, `⌘/Ctrl+,`, `Esc`, `C`, `V`, `P`, `M`).
- **Scale**:
  - `text-xs` (`12px`): Default UI body, buttons, inputs, menu items, table rows.
  - `text-[11px]`: Field labels, toolbar readouts, compact buttons (`size="xs"`), breadcrumb technical segments.
  - `text-[10px]`: Badges, metadata rows, shortcut chips, marker labels, table row numbers.
  - `text-[9px]`: `ActivityBar` labels, compact kind badges, engineering title-block ticks.
  - `text-sm` (`14px`) / `text-lg` (`18px`): Modal headers, empty-state, and welcome-screen headings only.

---

## 6. Layout Shell Anatomy & Z-Index Contract

- **`MenuBar`**: Fixed `h-9` (36px), `z-40`. Left: `<QOneLogo />` (18px) + `Q-One` + top-level menus (`File`, `About`). Right: middle-truncated multi-segment breadcrumb (`Project / Part / Drawing / Annotset`, technical segments `idx >= 2` in `font-mono text-[11px]`) + amber dirty dot.
- **`ActivityBar`**: Fixed `w-12` (48px), vertical `40×40px` icon+label buttons (`Project`, `Drawing`, `Annotations` with `shortLabel: "Annot."`), 2px `blue-500` left active indicator rail, emerald dot when inactive and populated.
- **Module Sub-Toolbar**: Fixed `h-10` (40px) — or `h-11` (44px) for `AnnotsetCompareView` split headers — `border-b border-border-subtle bg-surface-chrome/90 px-3`.
- **Module Sidebar**: Unified `w-[356px]` for Drawing/Annotations sidebars (with slide transition between Level 1 Drawings/Annotsets and Level 2 Annotations), `border-r border-border-subtle bg-surface-chrome`.
- **Z-Index Layers**:
  - `z-10`: PDF selectable `TextLayer`
  - `z-20`: Resting canvas/PDF markers
  - `z-30`: Selected/linked markers & persistent mode banners (e.g., Placing / Review mode)
  - `z-40`: Top `MenuBar`, in-place editors, drag previews, root drop zones
  - `z-50`: Modal dialogs (`<Modal />`) & floating status toasts
  - `z-[100]`: Portal-rendered `<FloatingMenu />` context menus & popovers (always above modals and overflow containers)

---

## 7. Modals, Settings Cards, Tables & Compare Views

- **Modal Dialogs (`<Modal />`)**: Centered over `bg-black/65 backdrop-blur-[2px]`, `rounded-xl border border-border-control/90 bg-surface-chrome shadow-2xl`. Header has 16px icon + `text-sm font-semibold` title + `Esc` close button. Sizes: `sm` (`480px`, single-pane like `AboutModal`), `md` (`560px`), `lg` (`660×440px`, two-column with `w-48` left category rail like `PreferencesModal`).
  - **Modal Dialog Spacing & Layout Standard (Mandatory)**: `<Modal />` itself does **not** inject body padding so two-column modals (`PreferencesModal`) can run full-bleed rails. Therefore every single-pane modal **must** follow this three-band rhythm and **never** place unpadded text, inputs, or buttons directly inside `<Modal />`:
    - **Header**: built-in `<Modal />` header (`border-b border-border-subtle px-4 py-3`).
    - **Body**: `px-5 py-4 space-y-4` (minimum horizontal padding `20px`, vertical `16px`; scrollable lists use `max-h-[...] overflow-y-auto px-5 py-4`).
    - **Footer**: separated action bar `flex items-center justify-end gap-2 border-t border-border-subtle bg-surface-chrome/60 px-5 py-3` with `Secondary` Cancel on the left and `Primary` Confirm on the right.
- **Settings Cards & Controls**: Grouped in `rounded-lg border border-border-subtle bg-surface-canvas/50 p-3.5`. Use `<Switch />` (`h-5 w-9` pill, `h-3.5 w-3.5` thumb) for boolean toggles and bordered monospace segmented groups (`bg-surface-chrome p-0.5 font-mono text-[11px]`) for discrete options.
- **Data Tables & Spreadsheets**:
  - Read-only `View` tables: subtle row dividers (`border-b border-border-subtle/70`), `hover:bg-surface-raised/40`, right-aligned numeric columns (`Qty`, `X/Y/Z`), em-dash (`—` in `text-ink-disabled`) for empty cells.
  - Editable `SpreadsheetGrid`: compact monospace cells, crisp selection border, drag fill preview, portal `FloatingMenu` context menu.
  - **Sticky Table Contract (Tauri / macOS WKWebView)**:
    - Always use `border-separate border-spacing-0` on any `<table>` with sticky headers or sticky columns — **never** `border-collapse`.
    - Apply `sticky top-0 z-10 border-b border-border-subtle bg-surface-chrome` directly on each **`<th>`** cell — **never** rely on `sticky` on `<thead>` alone.
    - Wrap the `overflow-auto` scroll container in `relative flex min-h-0 flex-1 flex-col` and place a non-scrolling top-seam mask sibling above it (`<div aria-hidden="true" className="pointer-events-none absolute -top-px right-0 left-0 z-20 h-[3px] border-t border-border-subtle bg-surface-chrome" />`) to seal WKWebView's composited sticky-layer gap.
    - Under `border-separate`, apply row dividers (`border-b border-border-subtle/70`) on `<td>` cells rather than `divide-y` on `<tbody>`.
    - Every sticky cell (`<th>` or pinned `<td>`) MUST use a **100% opaque** background (never `/90`, `/70`, `/50` alpha fills) and sit at a higher `z-index` than scrolling cells.
- **Compare / Diff Cards**: Tinted border + 10% surface fill (`emerald` added, `amber` modified, `rose` removed), `border-dashed` monospace partner placeholders (`— Not in base —` / `— Removed —`), flush top banners for review flags (`Suspicious` / `Flagged`).

---

## 8. Iconography & Brand Mark

- Use **`lucide-react`** exclusively for UI icons.
  - `h-3.5 w-3.5` (14px): Buttons, menus, toolbars, list actions.
  - `h-4 w-4` (16px): `ActivityBar`, modal headers, and large welcome CTAs.
  - `h-3 w-3` (12px): Micro-buttons, inline external links, and dense badges.
- Always render the Q-One brand mark via `<QOneLogo />` (`src/components/QOneLogo.tsx`). Never render a text placeholder like `Q1`.

---

## 9. Reusable UI Primitives (`src/components/ui/`)

Import shared primitives from `src/components/ui` instead of hand-writing repeated Tailwind strings:
- `Button` (`variant`: `primary` | `secondary` | `ghost` | `danger` | `dashed`; `size`: `xs` | `sm` | `md`)
- `IconButton` (`variant`: `ghost` | `subtle` | `danger`; `size`: `xs` | `sm`; requires `aria-label`)
- `Input` (`surface`: `on-chrome` | `on-canvas` | `inline`; `mono?: boolean`)
- `Badge` (`tone`: `neutral` | `active` | `accent` | `warning` | `danger` | `point`; `dot?: boolean`)
- `Switch` (`checked`, `onCheckedChange`, required `aria-label`; `tone`: `accent` | `warning`)
- `Modal` (`open`, `onClose`, `title`, `icon?`, `size`: `sm` | `md` | `lg`)
- `FloatingMenu` (portal-rendered at `z-[100]` with automatic viewport flip/clamp and `overscroll-contain`)
- `ToolbarGroup` (bordered pill container for segmented controls, page controls, and zoom bars)
- `PanelHeader` (uppercase sidebar title, count pill, optional subtitle and actions)
- `EmptyState` (centered card with icon tile, heading, optional description, and actions; `size`: `sm` | `lg`)

---

## 10. Forbidden Anti-Patterns

- Decorative gradients, colored primary CTA buttons (e.g. `bg-blue-600` for main CTAs), or `rounded-2xl` consumer cards.
- Hardcoded light-mode backgrounds (`bg-white`, `bg-gray-100`) outside the monochrome primary button hover state and `Switch` thumb.
- Hand-rolling modal backdrops/Esc handlers, toggle switches, or non-portal context menus that clip inside `overflow-hidden` sidebars.
- Raw `window.alert` / unguarded `window.confirm` calls (always use `confirmAction()` in `src/lib/confirm.ts`).
- Adding third-party UI component libraries without an approved design spec.
- Using `border-collapse`, `sticky` on `<thead>` instead of `<th>`, or translucent backgrounds on sticky table headers/columns in scrollable tables (causes WKWebView bleed-through).

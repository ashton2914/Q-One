# Q-One UX & Interaction Patterns

This document defines the behavioral and interaction contracts for **Q-One** across all modules.

---

## 1. Module & Active-Entity Mental Model

- **Upstream-to-Downstream Flow**:
  - `Project` owns the BOM part hierarchy and the **Active Part** (`activePartId`).
  - `Drawing` manages per-part PDF drawing versions and collapsible per-drawing **Annotsets** (with a single `Selected` official annotset per drawing) plus interactive PDF annotation and side-by-side **Compare** mode.
  - `Annotations` provides a structured dual-mode (`View` / `Edit`) tabular workspace over the active drawing's annotations with 1-click **Locate on Drawing**.
- **Actionable Empty States**: Whenever a module lacks required upstream context (no open project, no active part, no attached PDF), render an `<EmptyState />` that explains *what* is missing and provides a direct 1-click CTA (`Attach PDF`, `Go to Project`). Never leave a blank dark panel.

---

## 2. Modal Dialogs & Portal Floating Menus

- **Modal Dialogs (`<Modal />`)**:
  - Always set `role="dialog"`, `aria-modal="true"`, and `aria-labelledby`.
  - Close on `Esc` (guarded against `e.isComposing`) and explicit close/cancel controls; backdrop click-to-close is disabled by default (`closeOnBackdrop = false`) to prevent accidental dismissal.
  - Show a monospace `Esc` hint beside the top-right close button.
- **Context Menus & Popovers (`<FloatingMenu />`)**:
  - Always render via `FloatingMenu` (`createPortal` to `document.body`, `z-[100]`) so menus escape sidebar `overflow-hidden` and never clip at window edges.
  - Close on outside `pointerdown` and `Esc`; stop wheel propagation (`overscroll-contain`) so scrolling a menu never scrolls the underlying canvas or list.

---

## 3. Inline Editing Lifecycle

Applies to in-place editors such as `InPlacePartEditor` and `InlineEditCard`:
1. **Auto-Open & Focus**: Newly created entities open immediately in edit mode and focus their primary input.
2. **Confirm & Cancel**:
   - Confirm: `⌘/Ctrl+Enter` or explicit `Done` button (`<Button variant="primary">`).
   - Cancel: `Esc` or explicit cancel button — deletes a newly created uncommitted item, or restores the pre-edit snapshot for an existing item.
3. **Mandatory IME Guard**: Every `keydown` handler inspecting `Enter`, `Escape`, `Tab`, or single-key shortcuts MUST return early when `e.nativeEvent.isComposing` (or `e.isComposing` on native `KeyboardEvent`) is `true`.
4. **Inline Formula Evaluation**: Numeric engineering inputs (`Nominal`, `+Tol`, `-Tol`, GD&T `Tolerance`, Point `X/Y/Z`, and spreadsheet numeric cells) support `=formula` evaluation via `src/lib/mathEval.ts` on `Enter`.

---

## 4. Dual-Mode Workspaces & Spreadsheet Interaction

Applies to `AnnotationsWorkspace` and `SpreadsheetGrid` (and any future tabular modules):
- **Centered Mode Toggle**: Place the `View | Edit` segmented switcher prominently in the module sub-toolbar.
- **Workspace State Persistence**: Accept `isActive`, `restoreState`, and `onStateChange` so scroll positions, active mode, and category tabs survive module switches and `.qone` reloads without jarring jumps.
- **Spreadsheet Editing**: Support range selection (drag + Shift), row/column headers, pointer column resize, direct type-to-edit, TSV copy/cut/paste (with 1×1 broadcast), drag fill handle, and bounded Undo/Redo (`MAX_UNDO_STACK = 40`).

---

## 5. Side-by-Side Comparison & Review Diff

Applies to `AnnotsetCompareView` and the Drawing Review diff tool:
- **Synchronized Viewports**: Provide a `Lock / Unlock` sync toggle in the compare header; suppress feedback loops with a short cooldown when programmatically scrolling the partner PDF.
- **Cross-Pane Navigation**: Clicking a diff card scrolls and highlights the matching region (or union region with linked Points/Notes) in both PDF viewports; clicking a PDF marker scrolls the matching diff card into view.
- **Flush Diff Banners**: Flagged/suspicious annotations display a flush top status banner and require explicit confirmation/edit-snapshot verification before dismissal.

---

## 6. Keyboard Shortcuts Hygiene

- Single-letter shortcuts MUST ignore events when `metaKey`/`ctrlKey`/`altKey` is pressed, when IME is composing (`e.isComposing`), or when focus is inside `INPUT`, `TEXTAREA`, `SELECT`, or `contentEditable`.
- **Reserved Global & Viewer Shortcuts**:
  - `⌘/Ctrl+S`: Save project; `⌘/Ctrl+,`: Open Preferences; `Esc`: Cancel active mode / close modal or menu.
  - Drawing Viewer tools & nav: `C` Pan/Hand, `V` Text Selection, `P` Point Entry, `M` Batch Move, `WASD` smooth pan, `Q`/`E` cursor-anchored zoom, `R` Fit to view.
  - Annotations sidebar: `N` contextual insert, `ArrowUp`/`ArrowDown` step selection, `Enter` edit single selected annotation; inside edit mode `1`–`6` switch annotation kind, `G` auto-recognize, `Tab` focus first input.
- Keep shortcut resolution pure and testable in `src/lib/*` (e.g., `resolveViewerToolShortcut`, `resolveEditModeShortcut`).
- Every shortcut must be hinted visually in `font-mono` and reflected in `title` and `aria-label`.

---

## 7. Pointer-Based Drag & Drop (Tauri WebView Contract)

Native HTML5 Drag-and-Drop (`draggable`, `onDragStart`) is unreliable inside Tauri WebView and is **forbidden** for in-app canvas manipulation, list reordering, and column resizing.
- Use Pointer Events (`onPointerDown` + window `pointermove`/`pointerup`/`pointercancel` or `setPointerCapture`).
- Require a drag activation threshold (`>= 4–6px` Euclidean distance) before entering active drag state.
- Render a clear visual drop indicator (`blue-400`/`blue-500` line or target highlight) and suppress the trailing synthetic `click` (`suppressClickRef`).

---

## 8. Destructive Actions, Dirty State & Persistence Boundaries

- **Unified Confirmation**: All destructive deletions and unsaved-changes discard prompts MUST call `confirmAction(message, { title, kind: "warning" })` from `src/lib/confirm.ts` (Tauri native dialog with `window.confirm` fallback) and quantify cascading impact.
- **Dirty Tracking & Auto-Save**: Any mutation to persisted `ProjectData` must call `markDirty()`. Unsaved state is shown by the amber dot in `MenuBar` and guarded on project switch, close, and window close. Auto-Save writes only after an initial explicit Save.
- **User Settings vs. Project Data**: Persist user/device preferences (auto-save delay, drawing sort mode, PDF display theme/line weight, pre-release channel) to `~/.config/qone/settings.json` via `loadAppSettings` / `saveAppSettings` (`src-tauri/src/settings.rs`) — never mix them into `.qone` project archives.
- **Calm Dense Lists**: Secondary destructive row actions stay hidden until hover or keyboard focus (`opacity-0 group-hover:opacity-100 focus:opacity-100`).

---

## 9. Feedback, Mode Banners & Accessibility

- **Floating Status Toast**: Top-right fixed toast (`z-50`). `info` messages use emerald accent and auto-dismiss after `3.5s`; `error` messages use rose accent and persist until dismissed.
- **Persistent Mode Banners**: Interactive canvas modes (Placing, Point Entry, Batch Move, Review) show a `z-30` top bar explaining the gesture, hinting `Esc`, and offering a `Cancel` button.
- **Accessible Controls**: Every icon-only button requires `aria-label` (`<IconButton>`). Toggles use `role="switch"` + `aria-checked` (`<Switch>`). Segmented controls use `role="group"` + `aria-pressed`; navigation items use `aria-current="page"`.

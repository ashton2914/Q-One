# Metrology (MTD) Module & Metrology Design — Design Spec

**Issue**: [#86](https://github.com/ashton2914/Q-One/issues/86)  
**Date**: 2026-12-07  
**Status**: Approved

## 1. Intent & Goals
Provide a dedicated **MTD (Metrology)** module between `Annot.` and `Measurement` so engineers can design, document, and maintain metrology plans per dimension inside Q-One. When drawings revise, designs rebind cleanly to new locked Annotsets without losing process steps, figures, or point/line annotations. Structured data is persisted in `.qone` for consumption by future **Verification** (量测系统验证), **MSA** (量测系统分析), and `Measurement` modules.

## 2. Approaches Considered
1. **Storage & Canvas**:
   - **Approach 1 (Selected)**: Store pasted/imported images as binary files under `assets/<id>.<ext>` inside the `.qone` ZIP archive (matching `drawings/<id>.pdf`), and unify bottom-left/bottom-right rendering in a shared `MetrologyFigureCanvas` supporting both `pdf` and `image` sources.
   - **Approach 2 (Rejected)**: Store images as Base64 strings inside `project.json` — simpler backend, but bloats JSON and slows down auto-save.
2. **Rebind Migration**:
   - **Option A (Selected)**: Rebinding creates a new `MetrologyDesign` copy; `lab`/`gage` process fields migrate directly; `pdf` figures remap to `targetDrawingId`, preserve `view` (`zoomFactor`, `panX`, `panY`) and normalized `P1`/`L1` coordinates, and reset to `locked: false, needsReview: true` until the user verifies and re-locks. Pasted `image` figures keep their state intact.
   - **Option B / C (Rejected)**: Keeping PDF figures locked risks silent misalignment; auto-refocusing invalidates existing relative `P1`/`L1` positions.

## 3. Architecture Summary
- **Navigation**: `ActivityBar` adds `MTD` (`ActiveModule = "metrology"`, `DraftingCompass` icon) between `Annot.` and `Measurement`.
- **Sub-Modules**: Top sub-toolbar includes segmented switcher (`Design` | `Verification` [reserved] | `MSA` [reserved]).
- **Four-Quadrant Workspace** (per selected measurable dimension):
  - **Top-Left (Lab Process)**: Equipment Name, Fixture Name, step-by-step procedure editor.
  - **Top-Right (Shop-Floor Gage)**: Gage Name, Gage Type (free-text + presets), step-by-step procedure editor.
  - **Bottom-Left (Lab Figures)** & **Bottom-Right (Gage Figures)**: Multi-figure tab bar + `MetrologyFigureCanvas` (pan/zoom/focus for PDFs, image import/clipboard paste, `P1` points, `L1` auxiliary lines, Lock/Unlock toggle).
- **Persistence**: `ProjectData.assets` + `ProjectData.metrologyDesigns` + `ProjectWorkspaceState` fields in both TypeScript and Rust (`src-tauri/src/project.rs`).

# Q-One Desktop — Drawing & Annotations

[← Back to Q-One Documentation](../README.md) · [Repository README](../../../README.md)

The **Drawing** and **Annotations** modules form the core engineering inspection workspace in Q-One Desktop, turning static 2D PDF drawings into structured, revision-tracked **Annotsets** (annotation sets).

---

## 1. End-to-End Drawing Workflow

Q-One is designed around a repeatable revision lifecycle:

1. **Upload Drawing Version**: Attach a 2D PDF drawing to the active part and assign its version label (e.g., `A`, `B`, `C`).
2. **Set Up Grids (Optional)**: Define per-page drawing border zones (`A1`, `B3`, etc.) in **Grid** mode so discussions and locations can reference standard drawing coordinates.
3. **Create & Populate an Annotset**: Balloon and capture all dimensions, GD&T frames, requirements, notes, datums, and inspection points—either interactively on the PDF canvas or in bulk via **Table View** (**Annotations** module).
4. **Review & Discuss Issues**: Use **Review (`K`)** to cross-check annotations against PDF text and **Discussion** mode to log `@`-mentioned questions and track them from `Open` to `Resolved`.
5. **Select & Lock Annotset**: Mark the official annotset as **Selected** and **Lock** it to create an immutable snapshot for **Metrology Design (MTD)** and **Measurement** datasets.
6. **Iterate on New Revisions**: When a new PDF drawing revision arrives, upload the new version, **Copy** the previous annotset and **Paste** it onto the new drawing, **Move (`M`)** shifted balloons, **Compare (`L`)** side by side, **Review (`K`)** against the new PDF text, update, and **Lock** the new annotset.

### Annotset Workspace Modes & PDF Display

Inside **Drawing**, the top mode switcher provides four views for the active annotset:

- **Pages**: Clean, distraction-free PDF page viewer (`Clean PDF`).
- **Grid**: Configure per-page row/column border zones (`+ X Line`, `+ Y Line`, `Auto Grid`, `Auto All`, `Copy Grid` / `Paste Grid`, row/column label direction and custom names).
- **Annotation**: Interactive PDF canvas with balloon overlays, right-hand **Annotations** sidebar, and creation/editing tools.
- **Discussion**: Issue threads scoped to the annotset. Type `@` to mention a page (`@P1`), grid zone (`@P1-A1`), or annotation (`@#1`), click any mention pill to jump and highlight it on the PDF, and toggle threads between **Open** and **Resolved**.

Use the **Display** popover in the Drawing toolbar to adjust **Background Theme** (`Light` / `Dark`), **Line Weight** (`Original` / `Hairline` / `Custom`), **High Contrast** (monochrome lines & images), and **Show Grid**.

---

## 2. Uploading & Managing Drawing Versions

Open the **Drawings** sidebar on the left of the **Drawing** module (switch between **Drawings** and **Annotations** using the sidebar header):

- **Upload**: Click **Upload PDF Drawing** to import a `.pdf` file for the active part. Each uploaded file gets its own version card showing page count and annotset count.
- **Edit Version Label**: Double-click the `Version:` badge (or open the version `⋯` menu → **Edit Version**) to set a revision code such as `A`, `B`, `Rev 02`.
- **Sort Versions**: Switch between **Custom** (drag to reorder), **A → Z**, and **Z → A**.
- **Mark as Latest**: Click **Set Latest** (or **Set as Latest** in the `⋯` menu) to designate the current official drawing revision with the **Latest** badge.
- **Delete Drawing**: Open the version `⋯` menu → **Delete Drawing**. Drawings referenced by any Measurement dataset cannot be deleted.

---

## 3. Creating & Editing Annotsets and Batch Editing in Table Mode

### Managing Annotsets

Each drawing version can hold multiple **Annotsets** (for example, an in-progress draft, an AI-generated draft, and a locked release):

- **New Annotset**: Click **New Annotset** on a drawing card to create a blank annotset.
- **Rename / Duplicate / Delete**: Double-click an annotset name to rename it, or use its `⋯` action menu to **Duplicate Annotset**, **Rename**, or **Delete Annotset**. (You cannot delete the only remaining annotset on a drawing, a locked annotset, or an annotset referenced by a measurement dataset.)

### Six Annotation Kinds

| Kind | Badge / Color | Key Fields |
| --- | --- | --- |
| **Linear** | `LINEAR` (emerald) | Balloon ID, Type (e.g., `CTF`), Qty, Nominal, `+Tol`, `-Tol`, Unit (`mm`/`in`/`deg`), Description, Linked Points & Notes |
| **GD&T** | `GD&T` (cyan) | 14 ISO/ASME characteristics (Form, Profile, Orientation, Location, Runout), `⌀` cylindrical zone, Tolerance, Material Condition (`MMC`/`LMC`/`RFS`), 1st/2nd/3rd Datums, Linked Points & Notes |
| **Requirement** | `REQ` (amber) | Non-linear specs (e.g., Weight, Torque, Angle) with configurable **Input Type** (`Numeric`, `Text`, `PASS / FAIL`) for Measurement |
| **Note** | `NOTE` (sky) | Note `#` (e.g., `N1`) and Note Text; can be linked to dimensions |
| **Datum** | `DATUM` (amber) | Global datum identifier (e.g., `A`, `B`, `C`) and description; selectable in GD&T and Point datum slots |
| **Point** | `POINT` (purple) | Point `#` (e.g., `P1`), `X / Y / Z` coordinates, Coordinate Datums; can be grouped into **Point Groups** |

### Interactive Canvas Tools & Shortcuts

- **Pan (`C`) & Text (`V`)**: Pan by dragging or using `WASD`, zoom with `Q` / `E`, fit to viewport with `R`, or switch to **Text (`V`)** to select and copy text from the PDF.
- **Mark Area / Mark Point & Auto-Recognize (`G`)**: Drag on the PDF to box a dimension (**Mark Area** / **Redraw**) or click to place a point (**Mark Point** / **Relocate**), then press **`G`** (**Auto**) to extract PDF text and auto-fill Nominal, Tolerances, GD&T, or Point coordinates. Numeric fields also support `=formula` evaluation (e.g., `=50/2` + `Enter`).
- **Point Entry (`P`)**: Rapidly capture coordinate points on a page:
  1. Mark the vertical **`X = 0`** line, horizontal **`Y = 0`** line, and a distant **Anchor** point with its real-world `Ref X` and `Ref Y`.
  2. Click **Place** and click sequentially on the drawing—Q-One auto-increments Point IDs and calculates real-world coordinates.
  3. Use **Copy / Paste** calibration across pages or **Recalc** to regenerate coordinates for an existing Point Group.
- **Linked Points & Joint Definition Sets**: Inside a Linear or GD&T editor, link same-page Points and Notes. When multiple points jointly define a single feature (e.g., 15 points defining 1 Flatness plane), create a **Joint Definition Set** (`New Set`) and drag points into it so the entire set counts as `1` toward `Qty`.
- **Batch Move (`M`)**: Click or drag-box multiple markers, press `Space` to confirm the selection, drag the group together, and press `Enter` to finish.
- **Review (`K`)**: Run **Auto Review** (selected items or **Auto Review All**) to compare saved annotation specs against the underlying PDF text, flagging `Verified`, `Suspicious`, or `Flagged` items, or attach **Manual Review** notes.
- **AI-Assisted Creation (MCP)**: When enabled in **File > Preferences… > MCP**, external AI clients can read existing annotsets and create new `AI Generate - ` annotsets without ever modifying or deleting existing annotsets.

### Batch Editing in Table Mode (`Annotations` / `Table View`)

Click **Table View** in the Annotations sidebar—or switch to the **Annotations** module in the Activity Bar—to inspect and batch-edit annotations in a spreadsheet grid:

- **View vs. Edit Mode**: Browse safely in **View** mode, or switch to **Edit** mode to modify cells directly.
- **Category Tabs & Search**: Filter by `All`, `Linear`, `GD&T`, `Requirement`, `Note`, `Datum`, or `Point`, plus full-text filtering by ID, value, or notes.
- **Spreadsheet Operations**:
  - `Enter` or `F2` to edit a cell; `⌘/Ctrl+Z` and `⌘/Ctrl+⇧+Z` to Undo/Redo.
  - `⌘/Ctrl+C` / `X` / `V` for TSV copy/cut/paste with Excel or external sheets (context menu also offers **Copy with Headers** and **Copy with Headers & Specs**).
  - `⌘/Ctrl+D` (**Fill Down**) or drag the cell corner handle to fill values down.
  - **Add Row**, **Insert Row Above/Below**, **Duplicate Rows**, **Delete Rows**, and **Locate on Drawing** (jumps back to the balloon on the PDF).
  - **Duplicate ID Guard**: If pasted or edited IDs collide with existing annotations, Q-One prompts you to **Reject Input** or **Auto-Rename** to unique IDs.

---

## 4. Selecting, Locking, and Copying Annotsets Across Drawing Versions

### Marking as Selected

Every drawing version can have one **Selected** annotset (shown with a **Selected** badge), representing the official annotation set for that drawing version. Open the annotset `⋯` menu and click **Mark as Selected**.

### Locking an Annotset

Click **Lock** (or **Lock Annotset** in the `⋯` menu) to permanently freeze an annotset:

- Locked annotsets display a **Locked (Read-Only)** banner and cannot be edited or deleted.
- **Why Lock?** Both **Metrology Designs (MTD)** and **Measurement Datasets** anchor exclusively to **Locked Annotsets**, guaranteeing that measurement specs and balloon IDs never drift after inspection or MSA begins.
- **Need Changes Later?** Click **Duplicate to Edit** on a locked annotset to create an editable copy.

### Copying an Annotset to Another Drawing Version

When a new drawing revision (`Rev B`) is uploaded:

1. On the previous drawing version (`Rev A`), open the source annotset's `⋯` menu and choose **Copy Annotset**.
2. Switch to the target drawing version (`Rev B`) and click **Paste** (or `⋯` → **Paste "<name>"**).
3. Use **Move (`M`)** to adjust any shifted balloon positions, **Compare (`L`)** for a side-by-side Git-style diff (`Sync PDF` / `Free PDF`, `All` / `Changes` filter), and **Review (`K`)** to verify every dimension against the new PDF text before locking.

---

**Previous**: [← Project & Part Tree](./project.md) · **Next**: [Metrology Design (MTD) →](./metrology.md)

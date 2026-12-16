# Q-One Desktop — Measurement & Analysis

[← Back to Q-One Documentation](../README.md) · [Repository README](../../../README.md)

The **Measurement** module records actual inspection results—First Article Inspection (**FAI**), Process Capability (**CPK**), and **General** measurements—anchored to an immutable **Locked Annotset**, and provides real-time statistical analysis, distribution charts, and capability summaries.

---

## 1. Adding & Managing Measurement Reports (Datasets)

### Prerequisites & Creating a Dataset

- Ensure you have an **Active Part** with at least one **Locked Annotset** in **Drawing**.
- Open **Measurement** in the Activity Bar and click **New** (**New Measurement**).
- Configure:
  - **Dataset Type**: `FAI`, `CPK`, or `General` (determines which statistics and summary views are enabled).
  - **Dataset Name**: e.g., `T1 FAI — 5 pcs` or `MP CPK — 32 pcs`.
  - **Anchored Locked Annotset**: The immutable drawing/annotation snapshot this dataset measures against.

### Customizing Attributes & Entering Sample Data

- **Attribute Columns**: Click **Add Attribute** to add leading metadata columns (such as `Cavity`, `Lot`, `Operator`, `Date`). Drag column headers to reorder, double-click to rename, or delete a column from its menu.
- **Sample Rows**: Click **Add Row** to append samples, duplicate rows, or delete rows (at least one row is always kept). You can copy/paste TSV blocks directly from Excel or CMM reports.
- **Requirement Input Modes**: For `Requirement` annotations, click the column mode badge to switch between **Numeric (`NUM`)**, **Text (`TXT`)**, and **PASS / FAIL (`P/F`)**.

### Managing & Rebinding Datasets

From a dataset's `⋯` action menu:

- **Duplicate Dataset**: Clone the dataset (including attributes, scope, and sample values).
- **Change Type**: Switch an existing dataset between `FAI`, `CPK`, and `General`.
- **Rebind Annotset…**: When a newer Locked Annotset is published, create a **non-destructive rebound copy** anchored to the new annotset. Q-One shows a **Rebind Impact Preview** detailing **Added**, **Modified**, and **Removed** columns along with preserved, affected, and deleted cell counts before creating the new copy.
- **Delete Dataset**: Permanently remove the dataset after confirmation.

---

## 2. Configuring Measurement Scope (`Scope` Tab)

Large drawings often contain dozens or hundreds of annotations, while a specific inspection report may only cover a subset (for example, `CTF` dimensions or Page 2 features). Use the **Scope** tab to control which annotations appear as columns without losing any recorded data:

- **Filter Facets**: Narrow the checklist by **Kind** (`Linear`, `GD&T`, `Requirement`), **Type** (dimension type such as `CTF`, or `Untyped`), **Page**, **Status** (`In Scope`, `Excluded`, `Has Data`), or free-text search.
- **Bulk & Row Actions**:
  - Toggle individual annotation checkboxes, or use **Select All** / **Clear All**.
  - Use **Set as Scope** (include only the currently matching annotations and exclude all others), **Include Matching**, or **Exclude Matching**.
- **Non-Destructive Guarantee**: Excluding an annotation hides its columns from the grid and Summary without deleting any values already stored in `rows[].values`.
- **Supplemental Points**: Linked point columns in the **Supplemental** tab automatically follow the GD&T annotations included in Scope.
- Click **Open Grid** to jump straight back to the **Dimensions** spreadsheet.

---

## 3. Analyzing Measurement Data (`Dimensions`, `Supplemental`, & `Dimension Details`)

### Spreadsheet Grids & Pinned Statistics

Switch between the **Dimensions** tab (primary measurable dimensions) and **Supplemental** tab (individual linked points for GD&T features):

- **Column Actions**: Open any column's menu to **View in Drawing**, **View in Annotations**, or **View Supplemental Points**.
- **Pinned Statistics Rows**: Pin or unpin statistical rows directly beneath the spec header for instant visibility across all columns:
  - **General**: `Max`, `Min`, `Mean`, `Std Dev`.
  - **FAI**: `Max`, `Min`, `Mean`, `Std Dev`, `Max % Tol`, `Min % Tol`, and **`Judgment`** (`PASS`, `ALERT` when tolerance utilization reaches ≥ 65%, or `REJECT`).
  - **CPK**: `Max`, `Min`, `Mean`, `Std Dev`, `Cp`, `CpkU`, `CpkL`, `Cpk`, `Actual Yield`, and `Est. Yield`.

### Dimension Details Right Sidebar

Select one or more dimension columns in the grid to inspect them in the collapsible, resizable **Dimension Details** sidebar:

- **Drawing Preview**: Live cropped PDF preview centered on the selected dimension's marker. Zoom in/out, reset view, or cycle focus across the dimension, its linked points, and linked notes.
- **Statistics Card**: Displays the full CPK, FAI, or General statistics for the active column.
- **Distribution & Bell Curve**: Plots a sample histogram overlaid with a normal bell curve and Nominal / LSL / USL markers (bell curve requires at least 2 distinct numeric sample values with `σ > 0`).
- **Box Plot**: Displays quartiles, median, and whiskers. Toggle **Normalize** to convert values to `% of specification tolerance` (`-100%` LSL to `+100%` USL), making it easy to compare dimensions with different nominal sizes on the same scale.
- **Multi-Column Comparison**: Select multiple columns (or click **Expand All** on multi-instance dimensions like `4X` or linked point sets) to compare their box plots and statistics side by side; click any item in the comparison list to solo-inspect it.

---

## 4. Viewing Summary Reports (`Summary` Tab)

For **CPK** datasets, the **Summary** tab aggregates process capability across every in-scope dimension column:

- **CPK Capability Overview**:
  - Shows **evaluated coverage** (`evaluated / total`) and an **N/A** badge (columns without a valid `Cpk`—such as non-numeric columns or columns with insufficient data—are excluded from capability percentage denominators).
  - Displays four interactive capability tier cards:
    - **`≥ 1.33 (4σ)`** — Capable
    - **`1.00 – 1.33`** — Marginal
    - **`< 1.00`** — Incapable
    - **`N/A`** — Unevaluated / Non-numeric
- **Dimension Capability Summary Table**:
  - Click any tier card above to filter the table to that capability tier (or click **Show All**).
  - Sort columns by `ID`, `Cpk`, `Cp`, `Mean`, `Std Dev`, `Actual Yield`, `Est. Yield`, or Sample Count (`n`).
  - **Single-click** any row to inspect its drawing preview and distribution charts in the **Dimension Details** sidebar, or **double-click** / click the **Locate (`↗`)** button to jump directly to that column in the **Dimensions** grid.

---

**Previous**: [← Metrology Design (MTD)](./metrology.md) · [Back to Documentation Hub ↑](../README.md)

# Q-One Desktop — Metrology Design (MTD)

[← Back to Q-One Documentation](../README.md) · [Repository README](../../../README.md)

The **Metrology (MTD)** module bridges engineering drawings and production quality data. It lets you design how each dimension will be measured in the lab and on the shop floor, validate measurement system capability through **Measurement System Analysis (MSA)**, and review statistical diagnostics before trusting production measurements.

---

## 1. What Is MTD & How to Verify and Analyze a Measurement System

### Purpose of Metrology Design (MTD)

A drawing defines *what* the part tolerances are; **Metrology Design** defines *how* to measure them consistently across two complementary channels:

- **Lab Measurement Process (`Lab`)**: High-precision laboratory methods (e.g., CMM, optical projector, dedicated fixture).
- **Shop-Floor Gage (`Gage`)**: Production-line inspection tools (e.g., pin gage, go/no-go gage, micrometer) with defined inspection frequency.

### Two MSA Verification Methodologies

Before using a measurement system in production, **Verify** and **Analyze** validate its repeatability, reproducibility, and accuracy:

| Study | Applies To | Method | Key Metrics |
| --- | --- | --- | --- |
| **GRR** (Gage R&R) | **Variable** (continuous numeric outputs) | Two-Way ANOVA | Total GR&R `% Tol`, Total Gage R&R `% SV`, Distinct Categories (`ndc`), Repeatability vs. Reproducibility vs. Part-to-Part variation |
| **ARR** (Attribute Agreement) | **Attribute** (pass/fail `OK` / `NG` outputs) | Agreement Analysis & Fleiss' Kappa | Within Appraiser %, Between Appraisers %, All vs. Standard %, Fleiss' `κ`, Miss Rate (`β`), False Alarm Rate (`α`), plus Gray Zone & Analytic %GRR when numeric reference values are provided |

### Module Lifecycle

MTD follows a gated three-stage workflow:

1. **Metrology Design**: Author Lab & Gage plans, geometric CAD figures, and measurement steps, then click **Lock Design**.
2. **Verify**: Once locked, enter or import GRR / ARR study trials.
3. **Analyze**: Inspect automated KPIs, verdicts (`PASS`, `MARGINAL`, `FAIL`), and diagnostic charts per dimension.

---

## 2. Creating a Metrology Design in Q-One

### Prerequisites & Creating a Design

- Ensure you have an **Active Part** with at least one **Locked Annotset** in **Drawing**.
- Open **Metrology** in the Activity Bar and click **New Design**.
- Enter a **Design Name** and select the **Locked Annotset** to bind to.

### Selecting Dimensions

New MTD reports start empty so you can scope them cleanly:

1. Click **Add Dimensions** in the Dimensions list.
2. Select dimensions manually or batch-select using filters: **Page**, annotation **Kind**, **Balloon #** range (e.g., `1-10, 15`), and **Hide already added**.
3. Click **Add Selected** to include them. Removing a dimension later hides it from the report without losing any measurement design data you already authored if you re-add it.

### Authoring Lab & Shop-Floor Gage Plans

For each selected dimension, author specifications in the **Lab Measurement Process** and **Shop-Floor Gage** quadrants:

- **Multiple Plans (`+ Plan`)**: Add multiple candidate plans per channel, toggle which plans are active/selected (at least one must remain selected), rename, or delete plans.
- **Channel Metadata**:
  - *Lab*: **Equipment Name** (e.g., `Zeiss Contura CMM`) and **Fixture Name** (e.g., `Datum A-B Nest`).
  - *Gage*: **Gage Name** (e.g., `Pin Gage 25.00`) and **Inspection Frequency** (e.g., `100%`, `5 pcs / shift`).
- **Output Type**: Choose **Variable** (routes to **GRR** in Verify/Analyze) or **Attribute** (routes to **ARR**).
- **Constraint State**: Select `Free`, `Restrict`, or `Constraint`.
- **Measurement Steps**: Type a step and press `⌘/Ctrl+Enter` (or click **Add**). Reorder steps up/down, and type `@` to link **MTD Elements** (`P1`, `L1`, circles, ellipses) or **Annot Dimensions / Points** directly inside step instructions.

### Authoring Lab & Gage Figures

Use the **Lab Figures** and **Gage Figures** quadrants to illustrate setup, datums, and probing paths:

- **Add Sources**: Click **Add Linked Drawing** to pull in the bound PDF drawing, **Add Image** to import a photo/CAD screenshot, or paste directly from the clipboard (`⌘/Ctrl+V`).
- **CAD Geometry Overlay Tools**:
  - **Select / Marquee** and **Hand / Pan** (`Zoom In/Out`, `Reset View`, **Focus on dimension**).
  - **Place Point (`P1…`)**: Click to place points, or type `@` to reference a point from another figure or a Drawing `POINT` annotation.
  - **Draw Aux Line (`L1…`)**: Connect points or run **Fit Line**.
  - **Circle (3+ pts)**, **Ellipse (4+ pts)**, and **Midline (2 lines or 2 pts)** construction tools.
  - **Move & Scale** to adjust overlays, and **Lock / Unlock Figure** to protect finished figures.

### Rebinding & Locking the Design

- **Rebind**: When a newer Locked Annotset is released, open the design's `⋯` menu → **Rebind** to create a new copy linked to the target Locked Annotset. Lab/Gage steps migrate directly, while PDF figures unlock with a `Rebound: review alignment` reminder.
- **Lock Design**: When your metrology plans and figures are complete, click **Lock Design**. Locking freezes all Design specs and figures permanently (use **Duplicate to Edit** if you need changes later) and unlocks **Verify** and **Analyze**.

---

## 3. Adding Measurement System Verification Data (`Verify`)

Switch the top sub-module selector to **Verify** (requires a locked Design):

1. **Choose Study & Channel**: Select **GRR** (Variable) or **ARR** (Attribute), and toggle between **Lab** and **Gage**. Only dimensions whose channel Output Type matches the chosen study appear as columns.
2. **Configure Study Settings**: Click **Study Settings** to set:
   - *GRR Defaults*: `10` Parts × `3` Operators × `3` Trials, `6σ` study variation, Pass `≤ 10%`, Marginal `≤ 30%`.
   - *ARR Defaults*: `30` Parts × `3` Appraisers × `3` Trials, Pass Agreement `≥ 90%`, Min Fleiss' `κ ≥ 0.75`, Max Miss Rate `β ≤ 2%`, Max False Alarm `α ≤ 5%`.
3. **Generate Rows**: Click **Apply & Generate Rows** to scaffold structured `Part × Operator × Trial` rows (existing values are preserved when regenerating).
4. **Enter or Import Data**:
   - Type values directly or paste TSV data from Excel/CMM exports.
   - Use **Fill Down**, **Add Row**, or **Delete Row(s)**.
   - For **ARR**, fill in the **Reference Standards (`OK / NG`)** row for each Part (or enter numeric reference values to unlock analytic gray-zone diagnostics). You can also right-click or use **Set Selection OK** / **Set Selection NG** in bulk.
   - Click **Import from Design…** to pull matching verification columns from another Metrology Design, or **Clear Study Data** to reset values while keeping settings.

---

## 4. Analyzing Verification Data (`Analyze`)

Switch to **Analyze** and select any dimension in the matching study/channel to inspect live MSA results and the overall **Verdict** (`PASS`, `MARGINAL`, `FAIL`, or `NO DATA`).

### GRR Dashboard (Variable)

- **KPI Cards**: **Total GR&R (% Tol)**, **Total Gage R&R (% SV)**, **Distinct Categories (`ndc`)**, **% Tol Observed**, and **% Repeat Values**.
- **Diagnostic Charts**:
  1. **Components of Variation** (`Repeat` / `Repro` / `Part`)
  2. **Measurements by Part**
  3. **Measurements by Operator**
  4. **Part × Operator Interaction**
  5. **R Chart (Range)**
  6. **X̄ Chart (Mean)**

### ARR Dashboard (Attribute)

- **KPI Cards**: **Within Appraiser**, **Between Appraisers**, **All vs Standard**, **Fleiss' Kappa (`κ`)**, **Miss Rate (`β`)**, and **False Alarm (`α`)**.
- **Numeric-Reference Diagnostics** (when numeric reference values are entered in Verify): **Gray Zone (%Tol)**, **Boundary Gap (%Tol)**, **Analytic %GRR**, **Detection Probability Curve**, and automated diagnostic commentary (distinguishing strong gage capability from wide sample spread or weak capability).
- **Charts & Tables**: **Appraiser Agreement (%)** and **Part-by-Part Agreement Matrix**.

Use **View in Drawing**, **View in Design**, and **View in Analyze** to jump seamlessly between a dimension's drawing location, measurement plan, and MSA results.

---

**Previous**: [← Drawing & Annotations](./drawing.md) · **Next**: [Measurement & Analysis →](./measurement.md)

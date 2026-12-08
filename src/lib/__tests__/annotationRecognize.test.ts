import { describe, expect, it } from "vitest";
import {
  parseAnnotationFromRegionText,
  parsePointFromFieldCaptures,
  reconstructTextLines,
} from "../annotationRecognize";

describe("annotationRecognize", () => {
  it("reconstructs positioned text items into reading-order lines", () => {
    const lines = reconstructTextLines([
      { str: "±0.10", x: 0.28, y: 0.2, width: 0.05, height: 0.015 },
      { str: "111.84", x: 0.2, y: 0.201, width: 0.06, height: 0.015 },
      { str: "TOUCHPAD", x: 0.21, y: 0.23, width: 0.08, height: 0.015 },
    ]);
    expect(lines).toEqual(["111.84 ±0.10", "TOUCHPAD"]);
  });

  it("parses Note annotations into Note # and Note Text", () => {
    const res = parseAnnotationFromRegionText("note", [
      "3-1 REFER DOC M1292343 FOR TOUCHPAD DESIGN SPECIFICATIONS.",
    ]);
    expect(res).toEqual({
      name: "3-1",
      notes: "REFER DOC M1292343 FOR TOUCHPAD DESIGN SPECIFICATIONS.",
    });

    const numbered = parseAnnotationFromRegionText("note", [
      "1. INTERPRET DRAWING PER ASME Y14.100.",
    ]);
    expect(numbered).toEqual({
      name: "1",
      notes: "INTERPRET DRAWING PER ASME Y14.100.",
    });
  });

  it("parses Datum annotations cleanly", () => {
    expect(parseAnnotationFromRegionText("datum", ["-A-"])).toEqual({
      name: "A",
    });
    expect(
      parseAnnotationFromRegionText("datum", ["DATUM B PRIMARY PLANE"]),
    ).toEqual({
      name: "B",
      notes: "PRIMARY PLANE",
    });
  });

  it("parses Requirement specs including optional balloon ID and requirement text", () => {
    const res = parseAnnotationFromRegionText("requirement", [
      "3-2 TRACKPAD FTF AT C1, C2 and C3 = 165 ± 40 GRAMS. 303",
    ]);
    expect(res?.name).toBe("303");
    expect(res?.notes).toBe(
      "TRACKPAD FTF AT C1, C2 and C3 = 165 ± 40 GRAMS.",
    );
  });

  it("parses Linear dimensions with qty, symmetric/asymmetric tolerances, balloon ID, and description", () => {
    const sym = parseAnnotationFromRegionText("linear", [
      "2X 111.84 ±0.10",
      "TOUCHPAD",
      "306",
    ]);
    expect(sym).toMatchObject({
      quantity: 2,
      nominal: "111.84",
      upperTol: "0.10",
      lowerTol: "0.10",
      name: "306",
      notes: "TOUCHPAD",
    });

    const asym = parseAnnotationFromRegionText("linear", [
      "0.15 +0.10 -0.05 mm",
    ]);
    expect(asym).toMatchObject({
      nominal: "0.15",
      upperTol: "0.10",
      lowerTol: "0.05",
      unit: "mm",
    });

    // CAD vector-drawn "±" omitted from PDF text layer, with leading balloon ID
    const vectorPmLeadingId = parseAnnotationFromRegionText("linear", [
      "403 1.60 0.10",
      "C COVER",
    ]);
    expect(vectorPmLeadingId).toMatchObject({
      name: "403",
      nominal: "1.60",
      upperTol: "0.10",
      lowerTol: "0.10",
      notes: "C COVER",
    });

    // Trailing balloon ID + vector-drawn "±"
    const vectorPmTrailingId = parseAnnotationFromRegionText("linear", [
      "213.55 0.15",
      "C COVER",
      "401",
    ]);
    expect(vectorPmTrailingId).toMatchObject({
      name: "401",
      nominal: "213.55",
      upperTol: "0.15",
      lowerTol: "0.15",
      notes: "C COVER",
    });

    // Leading balloon ID + single decimal basic dimension (no tolerance)
    const basicWithId = parseAnnotationFromRegionText("linear", [
      "403 187.12",
    ]);
    expect(basicWithId).toMatchObject({
      name: "403",
      nominal: "187.12",
    });

    // Stacked asymmetric tolerances split above/below nominal with leading balloon ID
    const stackedAsym = parseAnnotationFromRegionText("linear", [
      "+0.35",
      "502 2X 0.00",
      "-0.20",
      "HINGE CAP TO",
      "C-COVER",
      "@ X2, X3",
    ]);
    expect(stackedAsym).toMatchObject({
      name: "502",
      quantity: 2,
      nominal: "0.00",
      upperTol: "0.35",
      lowerTol: "0.20",
      notes: "HINGE CAP TO C-COVER @ X2, X3",
    });

    // No space between qty and nominal (4X0.10) + alphanumeric balloon ID (511C)
    const compactQtyStacked = parseAnnotationFromRegionText("linear", [
      "+0.20",
      "511C 4X0.10",
      "-0.10",
    ]);
    expect(compactQtyStacked).toMatchObject({
      name: "511C",
      quantity: 4,
      nominal: "0.10",
      upperTol: "0.20",
      lowerTol: "0.10",
    });
  });

  it("reconstructs vector-drawn ± symbols from CAD numeric gaps in notes and dimensions", () => {
    // Spaced CAD vector ± in Note (e.g. "3-5 TRACKPAD SNAP RATIO AT C2 = 45% ± 15 GRAMS.")
    const noteLines = reconstructTextLines([
      { str: "3-5", x: 0.05, y: 0.2, width: 0.018, height: 0.012 },
      {
        str: "TRACKPAD SNAP RATIO AT C2 = 45%",
        x: 0.08,
        y: 0.2,
        width: 0.186,
        height: 0.012,
      },
      { str: "15 GRAMS.", x: 0.292, y: 0.2, width: 0.054, height: 0.012 },
    ]);
    expect(noteLines).toEqual([
      "3-5 TRACKPAD SNAP RATIO AT C2 = 45% ± 15 GRAMS.",
    ]);
    expect(parseAnnotationFromRegionText("note", noteLines)).toEqual({
      name: "3-5",
      notes: "TRACKPAD SNAP RATIO AT C2 = 45% ± 15 GRAMS.",
    });

    // Compact CAD vector ± in Linear dimension (e.g. "0.15 ± 0.14")
    const linearLines = reconstructTextLines([
      { str: "0.15", x: 0.1, y: 0.4, width: 0.024, height: 0.012 },
      { str: "0.14", x: 0.135, y: 0.4, width: 0.024, height: 0.012 },
    ]);
    expect(linearLines).toEqual(["0.15 ± 0.14"]);
  });

  it("parses GD&T feature control frames and sanitizes applicability rules", () => {
    const pos = parseAnnotationFromRegionText("gdt", [
      "⌖ ⌀0.05 Ⓜ A B Ⓜ",
      "210",
    ]);
    expect(pos?.name).toBe("210");
    expect(pos?.gdt).toEqual({
      symbol: "position",
      diameterZone: true,
      tolerance: "0.05",
      materialCondition: "MMC",
      datums: [
        { datum: "A", materialCondition: "" },
        { datum: "B", materialCondition: "MMC" },
        { datum: "", materialCondition: "" },
      ],
    });

    // GD&T with leading quantity prefix (e.g. "2X ⌒ 0.1 309 AT LEFT AND RIGHT")
    const profileWithQty = parseAnnotationFromRegionText("gdt", [
      "2X ⌒ 0.1 309",
      "AT LEFT AND RIGHT",
    ]);
    expect(profileWithQty?.quantity).toBe(2);
    expect(profileWithQty?.name).toBe("309");
    expect(profileWithQty?.gdt?.symbol).toBe("profile_line");
    expect(profileWithQty?.gdt?.tolerance).toBe("0.1");
    expect(profileWithQty?.notes).toBe("AT LEFT AND RIGHT");

    // Flatness should sanitize out datums & diameter zone
    const flat = parseAnnotationFromRegionText("gdt", ["⏥ 0.8"]);
    expect(flat?.gdt?.symbol).toBe("flatness");
    expect(flat?.gdt?.tolerance).toBe("0.8");
    expect(flat?.gdt?.diameterZone).toBe(false);

    // Leading balloon ID with CAD vector-drawn FCF glyph omitted from PDF text layer
    const leadingIdGdt = parseAnnotationFromRegionText("gdt", [
      "404 0.8",
      "E1 E16",
    ]);
    expect(leadingIdGdt?.name).toBe("404");
    expect(leadingIdGdt?.gdt?.tolerance).toBe("0.8");
    expect(leadingIdGdt?.notes).toBe("E1 E16");
  });

  it("returns null for single-box point annotations", () => {
    expect(parseAnnotationFromRegionText("point", ["F1"])).toBeNull();
  });

  it("parses guided ID / X / Y / Z point field captures cleanly, including Y1/X10 names and skipped steps", () => {
    const res = parsePointFromFieldCaptures({
      id: ["Y 1"],
      x: ["2X 50.15"],
      y: ["4X 142.73"],
      // z skipped
    });
    expect(res).toEqual({
      name: "Y1",
      point: {
        x: "50.15",
        y: "142.73",
        z: "",
        datums: ["", "", ""],
      },
    });

    // Preserves existing fields when a step is skipped
    const partial = parsePointFromFieldCaptures(
      { z: ["1.25"] },
      { x: "10.00", y: "20.00", z: "", datums: ["A", "B", ""] },
    );
    expect(partial).toEqual({
      point: {
        x: "10.00",
        y: "20.00",
        z: "1.25",
        datums: ["A", "B", ""],
      },
    });

    // All skipped returns null
    expect(parsePointFromFieldCaptures({})).toBeNull();
  });

  it("parses double-struck ±± and detached ± tolerance without leaking spec into description", () => {
    const doublePm = parseAnnotationFromRegionText("linear", [
      "3X 2.25±±0.15 518",
      "P4,P5,P6",
      "A-COVER INSIDE TO STIFNESS BAR",
    ]);
    expect(doublePm).toMatchObject({
      quantity: 3,
      nominal: "2.25",
      upperTol: "0.15",
      lowerTol: "0.15",
      name: "518",
      notes: "P4,P5,P6 A-COVER INSIDE TO STIFNESS BAR",
    });

    const detachedPm = parseAnnotationFromRegionText("linear", [
      "3X 2.25 518",
      "±±0.15",
      "P4,P5,P6",
    ]);
    expect(detachedPm).toMatchObject({
      quantity: 3,
      nominal: "2.25",
      upperTol: "0.15",
      lowerTol: "0.15",
      name: "518",
      notes: "P4,P5,P6",
    });
  });

  it("does not insert ± between bare integer balloon ID and revision delta, and parses tight bilateral tolerances like 2.4+0.15-0.20", () => {
    const lines = reconstructTextLines([
      { str: "527", x: 0.2, y: 0.1, width: 0.045, height: 0.02 },
      { str: "5", x: 0.3, y: 0.1, width: 0.015, height: 0.02 },
      { str: "2X 2.4+0.15-0.20", x: 0.1, y: 0.2, width: 0.2, height: 0.02 },
      { str: "TOP SURFACE OF BKT TO A-COVER SURFACE", x: 0.1, y: 0.3, width: 0.4, height: 0.02 },
    ]);
    expect(lines[0]).toBe("527 5");

    const parsed = parseAnnotationFromRegionText("linear", lines);
    expect(parsed).toMatchObject({
      name: "527",
      quantity: 2,
      nominal: "2.4",
      upperTol: "0.15",
      lowerTol: "0.20",
    });
    expect(parsed?.notes).toContain("TOP SURFACE OF BKT TO A-COVER SURFACE");
    expect(parsed?.notes).not.toContain("2.4+0.15-0.20");
  });

  it("preserves vertical order of tightly stacked tolerances beside a taller nominal without merging or swapping", () => {
    const lines = reconstructTextLines([
      { str: "12.50", x: 0.1, y: 0.2, width: 0.06, height: 0.02 },
      { str: "+0.10", x: 0.171, y: 0.198, width: 0.04, height: 0.01 },
      { str: "-0.05", x: 0.17, y: 0.21, width: 0.04, height: 0.01 },
    ]);
    const joined = lines.join(" ");
    expect(joined.indexOf("+0.10")).toBeGreaterThanOrEqual(0);
    expect(joined.indexOf("-0.05")).toBeGreaterThan(joined.indexOf("+0.10"));
    expect(parseAnnotationFromRegionText("linear", lines)).toMatchObject({
      nominal: "12.50",
      upperTol: "0.10",
      lowerTol: "0.05",
    });
  });

  it("joins split sign and magnitude PDF items without interleaving stacked tolerances", () => {
    const lines = reconstructTextLines([
      { str: "12.50", x: 0.1, y: 0.2, width: 0.06, height: 0.02 },
      { str: "+", x: 0.17, y: 0.198, width: 0.008, height: 0.01 },
      { str: "0.10", x: 0.18, y: 0.198, width: 0.032, height: 0.01 },
      { str: "-", x: 0.17, y: 0.21, width: 0.008, height: 0.01 },
      { str: "0.05", x: 0.18, y: 0.21, width: 0.032, height: 0.01 },
    ]);
    expect(lines.join(" ")).not.toContain("+-");
    expect(parseAnnotationFromRegionText("linear", lines)).toMatchObject({
      nominal: "12.50",
      upperTol: "0.10",
      lowerTol: "0.05",
    });
  });

  it("parses unilateral stacked tolerances with unsigned zero (0 / 0.00) without synthesizing ±", () => {
    expect(
      parseAnnotationFromRegionText("linear", ["+0.10", "12.50", "0.00"]),
    ).toMatchObject({
      nominal: "12.50",
      upperTol: "0.10",
      lowerTol: "0.00",
    });

    expect(
      parseAnnotationFromRegionText("linear", ["0.00", "12.50", "-0.10"]),
    ).toMatchObject({
      nominal: "12.50",
      upperTol: "0.00",
      lowerTol: "0.10",
    });

    expect(
      parseAnnotationFromRegionText("linear", ["12.50 +0.10", "0"]),
    ).toMatchObject({
      nominal: "12.50",
      upperTol: "0.10",
      lowerTol: "0",
    });

    const positionedLines = reconstructTextLines([
      { str: "12.50", x: 0.1, y: 0.2, width: 0.06, height: 0.018 },
      { str: "0.00", x: 0.18, y: 0.198, width: 0.035, height: 0.01 },
      { str: "-0.05", x: 0.18, y: 0.21, width: 0.04, height: 0.01 },
    ]);
    expect(positionedLines.join(" ")).not.toContain("±");
    expect(
      parseAnnotationFromRegionText("linear", positionedLines),
    ).toMatchObject({
      nominal: "12.50",
      upperTol: "0.00",
      lowerTol: "0.05",
    });
  });

  it("parses same-sign, integer, leading-dot, balloon-interleaved, and angular stacked tolerances", () => {
    expect(
      parseAnnotationFromRegionText("linear", ["+0.20", "10.00", "+0.05"]),
    ).toMatchObject({
      nominal: "10.00",
      upperTol: "0.20",
      lowerTol: "-0.05",
    });

    expect(
      parseAnnotationFromRegionText("linear", ["-0.05", "10.00", "-0.20"]),
    ).toMatchObject({
      nominal: "10.00",
      upperTol: "-0.05",
      lowerTol: "0.20",
    });

    expect(
      parseAnnotationFromRegionText("linear", ["+1", "10", "-0"]),
    ).toMatchObject({
      nominal: "10",
      upperTol: "1",
      lowerTol: "0",
    });

    expect(
      parseAnnotationFromRegionText("linear", ["+.10", "10.00", "-.05"]),
    ).toMatchObject({
      nominal: "10.00",
      upperTol: ".10",
      lowerTol: ".05",
    });

    expect(
      parseAnnotationFromRegionText("linear", ["2.4 527 +0.15 -0.20"]),
    ).toMatchObject({
      nominal: "2.4",
      upperTol: "0.15",
      lowerTol: "0.20",
      name: "527",
    });

    expect(
      parseAnnotationFromRegionText("linear", ["45° +0.5°", "-0.5°"]),
    ).toMatchObject({
      nominal: "45",
      upperTol: "0.5",
      lowerTol: "0.5",
    });

    expect(
      parseAnnotationFromRegionText("linear", ["+0.5°", "45°", "-0.2°"]),
    ).toMatchObject({
      nominal: "45",
      upperTol: "0.5",
      lowerTol: "0.2",
    });
  });
});

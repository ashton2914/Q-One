import { describe, expect, it } from "vitest";
import type { Dimension } from "../../types/project";
import {
  compareDimensionWithExtractedLines,
  computeDimensionReviewSnapshot,
  isReviewEligibleDimension,
} from "../reviewDiff";

const baseMarker = {
  drawingId: "drw-1",
  page: 1,
  x: 0.2,
  y: 0.3,
  width: 0.1,
  height: 0.04,
};

function makeDim(overrides: Partial<Dimension>): Dimension {
  return {
    id: "dim-1",
    drawingId: "drw-1",
    page: 1,
    kind: "linear",
    balloonNumber: 1,
    dimensionType: "CTF",
    name: "201",
    quantity: 1,
    nominal: "285.65",
    upperTol: "0.15",
    lowerTol: "0.15",
    unit: "mm",
    notes: "A Cover Length",
    marker: baseMarker,
    ...overrides,
  };
}

describe("reviewDiff", () => {
  it("excludes Point, Datum, and unplaced annotations from review eligibility", () => {
    expect(isReviewEligibleDimension(makeDim({ kind: "linear" }))).toBe(true);
    expect(isReviewEligibleDimension(makeDim({ kind: "gdt" }))).toBe(true);
    expect(isReviewEligibleDimension(makeDim({ kind: "note" }))).toBe(true);
    expect(
      isReviewEligibleDimension(makeDim({ kind: "non_dimensional" })),
    ).toBe(true);
    expect(isReviewEligibleDimension(makeDim({ kind: "point" }))).toBe(false);
    expect(isReviewEligibleDimension(makeDim({ kind: "datum" }))).toBe(false);
    expect(
      isReviewEligibleDimension(makeDim({ kind: "linear", marker: null })),
    ).toBe(false);
  });

  it("verifies Linear spec while ignoring description text and flags nominal/tolerance changes", () => {
    const dim = makeDim({
      name: "201",
      nominal: "285.65",
      upperTol: "0.15",
      lowerTol: "0.15",
      notes: "Custom user description not on PDF",
    });

    const match = compareDimensionWithExtractedLines(dim, [
      "201",
      "285.65 ±0.15",
    ]);
    expect(match.status).toBe("verified");
    expect(match.diffs).toEqual([]);

    const changed = compareDimensionWithExtractedLines(dim, [
      "201",
      "285.80 ±0.10",
    ]);
    expect(changed.status).toBe("suspicious");
    expect(changed.diffs.length).toBeGreaterThan(0);
  });

  it("checks Note ID and body text while normalizing dashes and whitespace", () => {
    const note = makeDim({
      kind: "note",
      name: "3–2",
      notes: "TRACKPAD FTF AT C1, C2 AND C3 = 165 GRAMS.",
    });

    const match = compareDimensionWithExtractedLines(note, [
      "3-2 TRACKPAD FTF AT C1, C2 and C3 = 165 GRAMS.",
    ]);
    expect(match.status).toBe("verified");

    const changed = compareDimensionWithExtractedLines(note, [
      "3-2 TRACKPAD FTF AT C1, C2 and C3 = 180 GRAMS.",
    ]);
    expect(changed.status).toBe("suspicious");
    expect(changed.diffs).toContain("Note text changed");
  });

  it("checks GD&T ID and spec fields while ignoring description", () => {
    const gdtDim = makeDim({
      kind: "gdt",
      name: "305",
      notes: "Mounting boss flatness",
      gdt: {
        symbol: "position",
        diameterZone: true,
        tolerance: "0.10",
        materialCondition: "MMC",
        datums: [
          { datum: "A", materialCondition: "" },
          { datum: "B", materialCondition: "" },
        ],
      },
    });

    const match = compareDimensionWithExtractedLines(gdtDim, [
      "305 ⌖ ⌀0.10 Ⓜ A B",
    ]);
    expect(match.status).toBe("verified");

    const changed = compareDimensionWithExtractedLines(gdtDim, [
      "305 ⌖ ⌀0.20 Ⓜ A B",
    ]);
    expect(changed.status).toBe("suspicious");
    expect(changed.diffs.some((d) => d.includes("Tol:"))).toBe(true);
  });

  it("detects edits via review snapshot comparison", () => {
    const dim = makeDim({ nominal: "10.00" });
    const snap1 = computeDimensionReviewSnapshot(dim);
    expect(computeDimensionReviewSnapshot({ ...dim })).toBe(snap1);
    expect(
      computeDimensionReviewSnapshot({ ...dim, nominal: "10.25" }),
    ).not.toBe(snap1);
  });
});

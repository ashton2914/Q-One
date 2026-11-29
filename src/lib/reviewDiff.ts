import type {
  Dimension,
  DimensionReviewEntry,
  DimensionReviewStatus,
  GdtDatumRef,
} from "../types/project";
import { getAnnotationKind } from "./annotations";
import { parseAnnotationFromRegionText } from "./annotationRecognize";

export type { DimensionReviewEntry, DimensionReviewStatus };

/**
 * Only Note, Non-Dimensional, Linear, and GD&T annotations with a PDF marker are checked.
 * Points and Datums are intentionally skipped to prevent noisy false positives.
 */
export function isReviewEligibleDimension(dim: Dimension): boolean {
  if (!dim.marker) return false;
  const kind = getAnnotationKind(dim);
  return (
    kind === "note" ||
    kind === "non_dimensional" ||
    kind === "linear" ||
    kind === "gdt"
  );
}

function normalizeId(value: string | undefined | null): string {
  return (value ?? "")
    .replace(/[–—−]/g, "-")
    .replace(/\s+/g, "")
    .trim()
    .toUpperCase();
}

function normalizeBodyText(value: string | undefined | null): string {
  return (value ?? "")
    .replace(/[–—−]/g, "-")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
}

function normalizeNumeric(value: string | undefined | null): string {
  const cleaned = (value ?? "")
    .replace(/[–—−]/g, "-")
    .replace(/^\+/, "")
    .trim();
  if (!cleaned) return "";
  const parsed = Number(cleaned);
  if (Number.isFinite(parsed)) {
    return String(parsed);
  }
  return cleaned.toLowerCase();
}

function formatDatumList(datums: readonly GdtDatumRef[] | undefined): string {
  if (!datums || datums.length === 0) return "";
  return datums
    .map((d) => {
      const letter = normalizeId(d.datum);
      const mc = (d.materialCondition ?? "").trim().toUpperCase();
      return mc ? `${letter}(${mc})` : letter;
    })
    .filter(Boolean)
    .join("|");
}

/**
 * Deterministic snapshot of a dimension's editable fields so we can tell
 * whether the user actually modified a flagged annotation before dismissing it.
 */
export function computeDimensionReviewSnapshot(dim: Dimension): string {
  return JSON.stringify({
    kind: getAnnotationKind(dim),
    name: dim.name,
    dimensionType: dim.dimensionType,
    quantity: dim.quantity,
    nominal: dim.nominal,
    upperTol: dim.upperTol,
    lowerTol: dim.lowerTol,
    unit: dim.unit,
    notes: dim.notes,
    gdt: dim.gdt ?? null,
    marker: dim.marker ?? null,
  });
}

/**
 * Compares an existing annotation against freshly extracted PDF text lines from its marker box.
 * Scoped strictly to:
 * - Note: ID + body (`notes`)
 * - Non-Dimensional: ID + requirement body (`notes`)
 * - Linear: ID + spec (`quantity`, `nominal`, `upperTol`, `lowerTol`) — excludes description (`notes`)
 * - GD&T: ID + spec (`symbol`, `diameterZone`, `tolerance`, `materialCondition`, `datums`) — excludes description (`notes`)
 */
export function compareDimensionWithExtractedLines(
  dim: Dimension,
  lines: readonly string[],
): DimensionReviewEntry {
  const kind = getAnnotationKind(dim);
  const parsed = parseAnnotationFromRegionText(kind, lines, dim);

  if (!parsed) {
    return {
      dimensionId: dim.id,
      status: "suspicious",
      diffs: ["No text detected in region"],
    };
  }

  const diffs: string[] = [];

  if (kind === "note") {
    if (
      parsed.name &&
      normalizeId(parsed.name) &&
      normalizeId(dim.name) !== normalizeId(parsed.name)
    ) {
      diffs.push(`ID: ${dim.name || "—"} → ${parsed.name}`);
    }
    if (normalizeBodyText(dim.notes) !== normalizeBodyText(parsed.notes)) {
      diffs.push("Note text changed");
    }
  } else if (kind === "non_dimensional") {
    if (
      parsed.name &&
      normalizeId(parsed.name) &&
      normalizeId(dim.name) !== normalizeId(parsed.name)
    ) {
      diffs.push(`ID: ${dim.name || "—"} → ${parsed.name}`);
    }
    if (normalizeBodyText(dim.notes) !== normalizeBodyText(parsed.notes)) {
      diffs.push("Requirement text changed");
    }
  } else if (kind === "linear") {
    if (
      parsed.name &&
      normalizeId(parsed.name) &&
      normalizeId(dim.name) !== normalizeId(parsed.name)
    ) {
      diffs.push(`ID: ${dim.name || "—"} → ${parsed.name}`);
    }
    const curQty = dim.quantity && dim.quantity > 0 ? dim.quantity : 1;
    const parsedQty =
      parsed.quantity !== undefined && parsed.quantity > 0
        ? parsed.quantity
        : 1;
    if (parsed.quantity !== undefined && curQty !== parsedQty) {
      diffs.push(`Qty: ${curQty}X → ${parsedQty}X`);
    }
    if (normalizeNumeric(dim.nominal) !== normalizeNumeric(parsed.nominal)) {
      diffs.push(`Nominal: ${dim.nominal || "—"} → ${parsed.nominal || "—"}`);
    }
    if (
      normalizeNumeric(dim.upperTol) !== normalizeNumeric(parsed.upperTol) ||
      normalizeNumeric(dim.lowerTol) !== normalizeNumeric(parsed.lowerTol)
    ) {
      const curTol = `${dim.upperTol || "0"}/${dim.lowerTol || "0"}`;
      const nextTol = `${parsed.upperTol || "0"}/${parsed.lowerTol || "0"}`;
      diffs.push(`Tol: ${curTol} → ${nextTol}`);
    }
  } else if (kind === "gdt") {
    if (
      parsed.name &&
      normalizeId(parsed.name) &&
      normalizeId(dim.name) !== normalizeId(parsed.name)
    ) {
      diffs.push(`ID: ${dim.name || "—"} → ${parsed.name}`);
    }
    const curQty = dim.quantity && dim.quantity > 0 ? dim.quantity : 1;
    const parsedQty =
      parsed.quantity !== undefined && parsed.quantity > 0
        ? parsed.quantity
        : 1;
    if (parsed.quantity !== undefined && curQty !== parsedQty) {
      diffs.push(`Qty: ${curQty}X → ${parsedQty}X`);
    }
    const curGdt = dim.gdt;
    const nextGdt = parsed.gdt;
    if (!curGdt || !nextGdt) {
      diffs.push("GD&T spec changed");
    } else {
      if (curGdt.symbol !== nextGdt.symbol) {
        diffs.push(`Symbol: ${curGdt.symbol} → ${nextGdt.symbol}`);
      }
      if (Boolean(curGdt.diameterZone) !== Boolean(nextGdt.diameterZone)) {
        diffs.push("Diameter zone (⌀) changed");
      }
      if (
        normalizeNumeric(curGdt.tolerance) !==
        normalizeNumeric(nextGdt.tolerance)
      ) {
        diffs.push(
          `Tol: ${curGdt.tolerance || "—"} → ${nextGdt.tolerance || "—"}`,
        );
      }
      if (
        (curGdt.materialCondition ?? "") !== (nextGdt.materialCondition ?? "")
      ) {
        diffs.push(
          `Modifier: ${curGdt.materialCondition || "—"} → ${nextGdt.materialCondition || "—"}`,
        );
      }
      if (formatDatumList(curGdt.datums) !== formatDatumList(nextGdt.datums)) {
        diffs.push(
          `Datums: ${formatDatumList(curGdt.datums) || "—"} → ${formatDatumList(nextGdt.datums) || "—"}`,
        );
      }
    }
  }

  return {
    dimensionId: dim.id,
    status: diffs.length > 0 ? "suspicious" : "verified",
    diffs,
  };
}

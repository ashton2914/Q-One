import type {
  AnnotationKind,
  Dimension,
  GdtDatumRef,
  GdtSpec,
  GdtSymbol,
  MaterialCondition,
  PointSpec,
} from "../types/project";
import {
  createDefaultGdtSpec,
  createDefaultPointSpec,
  sanitizeGdtSpec,
} from "./annotations";

export interface PositionedTextItem {
  str: string;
  /** Normalized [0..1] left coordinate in viewport space */
  x: number;
  /** Normalized [0..1] top coordinate in viewport space */
  y: number;
  /** Normalized [0..1] width */
  width: number;
  /** Normalized [0..1] height */
  height: number;
  /** Baseline direction angle in viewport degrees (-180..180]; 0 = horizontal LTR, -90 = vertical bottom-to-top, 90 = vertical top-to-bottom */
  angle?: number;
}

type TextOrientationBucket = "horizontal" | "vertical_ccw" | "vertical_cw";

function classifyOrientation(angle?: number): TextOrientationBucket {
  if (angle === undefined || !Number.isFinite(angle)) return "horizontal";
  let a = ((angle + 180) % 360 + 360) % 360 - 180;
  if (a === -180) a = 180;
  if (a >= -135 && a < -45) return "vertical_ccw";
  if (a > 45 && a <= 135) return "vertical_cw";
  return "horizontal";
}

function projectToHorizontalFrame(
  item: PositionedTextItem,
  orientation: TextOrientationBucket,
): PositionedTextItem {
  if (orientation === "horizontal") return item;
  if (orientation === "vertical_ccw") {
    // Bottom-to-top (-90°): reading axis is bottom->top (1 - (y + height)), line stack axis is left->right (x)
    return {
      ...item,
      x: 1 - (item.y + item.height),
      y: item.x,
      width: item.height,
      height: item.width,
    };
  }
  // Top-to-bottom (+90°): reading axis is top->bottom (y), line stack axis is right->left (1 - (x + width))
  return {
    ...item,
    x: item.y,
    y: 1 - (item.x + item.width),
    width: item.height,
    height: item.width,
  };
}
function horizontalOverlapRatio(
  a: PositionedTextItem,
  b: PositionedTextItem,
): number {
  const overlap = Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x);
  if (overlap <= 0) return 0;
  const minW = Math.min(a.width, b.width);
  if (minW <= 1e-9) return 0;
  return overlap / minW;
}

function collectContiguousToken(
  parts: readonly PositionedTextItem[],
  startIdx: number,
): { token: string; endIdx: number } {
  let token = parts[startIdx].str;
  let idx = startIdx;
  while (idx + 1 < parts.length) {
    const a = parts[idx];
    const b = parts[idx + 1];
    if (a.str.endsWith(" ") || b.str.startsWith(" ")) break;
    const nextGap = b.x - (a.x + a.width);
    const aCw = a.str.length > 0 ? a.width / a.str.length : 0.004;
    const bCw = b.str.length > 0 ? b.width / b.str.length : aCw;
    const nextCharWidth = (aCw + bCw) / 2;
    if (nextGap > Math.max(nextCharWidth * 0.28, 0.0004)) break;
    token += b.str;
    idx += 1;
  }
  return { token, endIdx: idx };
}

function reconstructHorizontalTextLines(
  items: readonly PositionedTextItem[],
): string[] {
  if (items.length === 0) return [];

  const sorted = [...items].sort((a, b) => {
    const aCy = a.y + a.height / 2;
    const bCy = b.y + b.height / 2;
    if (aCy !== bCy) {
      return aCy - bCy;
    }
    return a.x - b.x;
  });

  const lines: Array<{ cy: number; minH: number; parts: PositionedTextItem[] }> = [];
  for (const item of sorted) {
    const itemCy = item.y + item.height / 2;
    let bestLine: (typeof lines)[number] | null = null;
    let bestDist = Infinity;

    for (const line of lines) {
      const refH = Math.max(Math.min(line.minH, item.height), 0.004);
      const dist = Math.abs(itemCy - line.cy);
      if (
        dist <= refH * 0.55 &&
        dist < bestDist &&
        line.parts.every((p) => horizontalOverlapRatio(p, item) < 0.35)
      ) {
        bestLine = line;
        bestDist = dist;
      }
    }

    if (bestLine) {
      bestLine.parts.push(item);
      bestLine.minH = Math.min(bestLine.minH, item.height);
      const sumCy = bestLine.parts.reduce(
        (acc, p) => acc + p.y + p.height / 2,
        0,
      );
      bestLine.cy = sumCy / bestLine.parts.length;
    } else {
      lines.push({ cy: itemCy, minH: item.height, parts: [item] });
    }
  }

  lines.sort((a, b) => a.cy - b.cy);

  return lines
    .map((line) => {
      line.parts.sort((a, b) => a.x - b.x);
      let out = "";
      for (let i = 0; i < line.parts.length; i += 1) {
        const cur = line.parts[i];
        const prev = i > 0 ? line.parts[i - 1] : null;
        if (prev) {
          const prevRight = prev.x + prev.width;
          const gap = cur.x - prevRight;
          const prevCharW =
            prev.str.length > 0 ? prev.width / prev.str.length : 0.004;
          const curCharW =
            cur.str.length > 0 ? cur.width / cur.str.length : prevCharW;
          const charWidth = (prevCharW + curCharW) / 2;
          const prevTrimmed = prev.str.trim();
          const curTrimmed = cur.str.trim();
          const { token: rightToken, endIdx: rightEndIdx } =
            collectContiguousToken(line.parts, i);
          const hasFollowingNumericToken =
            rightEndIdx + 1 < line.parts.length &&
            /^\d+(?:\.\d+)?\b/.test(
              collectContiguousToken(line.parts, rightEndIdx + 1).token.trim(),
            );
          const outTrimmed = out.trimEnd();
          const isSplitSign =
            (prevTrimmed === "+" || prevTrimmed === "-" || prevTrimmed === "±") &&
            /^[0-9.]/.test(curTrimmed) &&
            gap <= Math.max(charWidth * 1.2, 0.006);
          if (isSplitSign) {
            out += curTrimmed;
            continue;
          }
          // CAD exporters (e.g. Creo/ProE) often draw the ± symbol as vector strokes rather than text,
          // leaving a ~0.85x–6.5x character-width gap between a numeric value and its tolerance number.
          // Guard against bare integer pairs like balloon ID + revision delta ("527   5") or
          // balloon ID + basic dimension ("403  187.12" / "403  1.60  0.10") by requiring either a
          // decimal on the left, a "%" unit, a preceding "=", or an integer nominal followed by a
          // small (< 10) terminal decimal tolerance with no trailing numeric token.
          // Also guard against unsigned zero tolerances (0 / 0.00) in unilateral tolerances.
          const leftNumMatch = outTrimmed.match(
            /(?:^|[\s=(])(\d+(?:\.\d+)?%?)$/,
          );
          const rightNumMatch = rightToken.trim().match(/^(\d+(?:\.\d+)?)\b/);
          const leftHasDecimal = Boolean(leftNumMatch?.[1].includes("."));
          const rightHasDecimal = Boolean(rightNumMatch?.[1].includes("."));
          const hasUnitOrEq =
            Boolean(leftNumMatch?.[1].endsWith("%")) ||
            /=\s*\d+(?:\.\d+)?%?$/.test(outTrimmed);
          const hasDecimalOrUnitOrEq =
            hasUnitOrEq ||
            leftHasDecimal ||
            (rightHasDecimal &&
              Boolean(rightNumMatch) &&
              Number.parseFloat(rightNumMatch![1]) < 10 &&
              !hasFollowingNumericToken);
          const isVectorPlusMinusGap =
            gap > Math.max(charWidth * 0.85, 0.0005) &&
            gap < Math.max(charWidth * 6.5, 0.06) &&
            !/±/.test(outTrimmed) &&
            !/^0(?:\.0+)?(?:\s|$)/.test(rightToken.trim()) &&
            Boolean(leftNumMatch) &&
            Boolean(rightNumMatch) &&
            hasDecimalOrUnitOrEq;
          if (isVectorPlusMinusGap) {
            out = `${outTrimmed} ± `;
          } else {
            const needsSpace =
              gap > Math.max(charWidth * 0.28, 0.0004) &&
              !out.endsWith(" ") &&
              !cur.str.startsWith(" ");
            if (needsSpace) {
              out += " ";
            }
          }
        }
        out += cur.str;
      }
      return out.replace(/\s+/g, " ").trim();
    })
    .filter(Boolean);
}

/**
 * Groups positioned PDF text items inside a marker box into reading-order lines,
 * supporting horizontal as well as 90° CCW / 90° CW vertical CAD annotations.
 */
export function reconstructTextLines(
  items: readonly PositionedTextItem[],
): string[] {
  const nonEmpty = items.filter((item) => item.str.trim().length > 0);
  if (nonEmpty.length === 0) return [];

  const buckets: Record<TextOrientationBucket, PositionedTextItem[]> = {
    vertical_ccw: [],
    vertical_cw: [],
    horizontal: [],
  };
  for (const item of nonEmpty) {
    buckets[classifyOrientation(item.angle)].push(item);
  }

  const orderedBuckets: TextOrientationBucket[] = [
    "vertical_ccw",
    "vertical_cw",
    "horizontal",
  ];
  const result: string[] = [];
  for (const bucket of orderedBuckets) {
    const bucketItems = buckets[bucket];
    if (bucketItems.length === 0) continue;
    const projected = bucketItems.map((item) =>
      projectToHorizontalFrame(item, bucket),
    );
    result.push(...reconstructHorizontalTextLines(projected));
  }
  return result;
}

const KNOWN_DIM_TYPES = new Set([
  "CTF",
  "CTQ",
  "SPC",
  "REF",
  "KEY",
  "KPC",
  "CPK",
  "FAI",
  "SC",
  "CC",
]);

const GDT_GLYPH_MAP: Array<{ pattern: RegExp; symbol: GdtSymbol }> = [
  { pattern: /[⏥▱]/, symbol: "flatness" },
  { pattern: /[⏤⎯]/, symbol: "straightness" },
  { pattern: /[○◯]/, symbol: "circularity" },
  { pattern: /⌭/, symbol: "cylindricity" },
  { pattern: /⌒/, symbol: "profile_line" },
  { pattern: /⌓/, symbol: "profile_surface" },
  { pattern: /[⊥⟂]/, symbol: "perpendicularity" },
  { pattern: /∠/, symbol: "angularity" },
  { pattern: /[∥‖⫽]/, symbol: "parallelism" },
  { pattern: /[⌖⊕]/, symbol: "position" },
  { pattern: /◎/, symbol: "concentricity" },
  { pattern: /⌯/, symbol: "symmetry" },
  { pattern: /↗/, symbol: "circular_runout" },
  { pattern: /⌰/, symbol: "total_runout" },
];

const GDT_KEYWORD_MAP: Array<{ pattern: RegExp; symbol: GdtSymbol }> = [
  { pattern: /\bFLATNESS\b/i, symbol: "flatness" },
  { pattern: /\bSTRAIGHTNESS\b/i, symbol: "straightness" },
  { pattern: /\bCIRCULARITY\b|\bROUNDNESS\b/i, symbol: "circularity" },
  { pattern: /\bCYLINDRICITY\b/i, symbol: "cylindricity" },
  { pattern: /\bPROFILE\s+OF\s+A?\s*LINE\b/i, symbol: "profile_line" },
  { pattern: /\bPROFILE\b/i, symbol: "profile_surface" },
  { pattern: /\bPERPENDICULARITY\b/i, symbol: "perpendicularity" },
  { pattern: /\bANGULARITY\b/i, symbol: "angularity" },
  { pattern: /\bPARALLELISM\b/i, symbol: "parallelism" },
  { pattern: /\bTRUE\s+POSITION\b|\bPOSITION\b/i, symbol: "position" },
  { pattern: /\bCONCENTRICITY\b/i, symbol: "concentricity" },
  { pattern: /\bSYMMETRY\b/i, symbol: "symmetry" },
  { pattern: /\bTOTAL\s+RUNOUT\b/i, symbol: "total_runout" },
  { pattern: /\bRUNOUT\b/i, symbol: "circular_runout" },
];

function normalizeParsedTolerance(raw: string, side: "upper" | "lower"): string {
  const cleaned = raw.replace(/\s+/g, "").replace(/−/g, "-");
  if (!cleaned) return "";
  const isNegative = cleaned.startsWith("-");
  const isPositive = cleaned.startsWith("+");
  const mag = cleaned.replace(/^[+-]/, "");
  if (!mag) return "";

  if (side === "upper") {
    // +Tol stores positive for +x, negative for -x
    return isNegative ? `-${mag}` : mag;
  }
  // -Tol stores positive for -x (or unsigned x), negative for +x
  return isPositive ? `-${mag}` : mag;
}

function parseMaterialConditionToken(token: string): MaterialCondition {
  const t = token.trim().toUpperCase();
  if (t === "Ⓜ" || t === "(M)" || t === "MMC") return "MMC";
  if (t === "Ⓛ" || t === "(L)" || t === "LMC") return "LMC";
  return "";
}

function parseNoteFromLines(lines: readonly string[]): Partial<Dimension> {
  const fullText = lines.join(" ").replace(/\s+/g, " ").trim();
  if (!fullText) return {};

  // Match leading note IDs such as "3-1 ", "2-1.", "N1:", "1. ", "12) "
  const m = fullText.match(
    /^([A-Za-z]?\d+(?:-\d+)?[A-Za-z]?)(?:[.):\]]\s*|\s+)(.+)$/,
  );
  if (m) {
    return {
      name: m[1].trim(),
      notes: m[2].trim(),
    };
  }

  return { notes: fullText };
}

function parseDatumFromLines(lines: readonly string[]): Partial<Dimension> {
  const fullText = lines.join(" ").replace(/\s+/g, " ").trim();
  if (!fullText) return {};

  // Match "DATUM A", "-A-", "[A]", or leading standalone uppercase letter "A ..."
  const explicit = fullText.match(
    /^(?:DATUM\s+)?[-|[\]()\s]*([A-Z]{1,2})[-|[\]()\s]*(.*)$/i,
  );
  if (explicit) {
    const datumName = explicit[1].toUpperCase();
    const rest = explicit[2].replace(/^[:\-–—\s]+/, "").trim();
    const patch: Partial<Dimension> = { name: datumName };
    if (rest) patch.notes = rest;
    return patch;
  }

  return { name: fullText.toUpperCase() };
}

function extractLeadingTypeAndTrailingId(text: string): {
  dimensionType?: string;
  id?: string;
  cleaned: string;
} {
  let working = text.trim();
  let dimensionType: string | undefined;
  let id: string | undefined;

  // Optional leading known dimension type token (e.g. "CTF 303 ..." or "CTQ ...")
  const typeMatch = working.match(/^([A-Z]{2,4})\b\s*(.*)$/);
  if (typeMatch && KNOWN_DIM_TYPES.has(typeMatch[1].toUpperCase())) {
    dimensionType = typeMatch[1].toUpperCase();
    working = typeMatch[2].trim();
  }

  // Optional trailing balloon ID (e.g. "... 303", "... 303B", "... (304)")
  const trailingId = working.match(
    /^(.*?)(?:\s+|\.)(?:\()?(\d{2,4}[A-Z]?)(?:\))?$/,
  );
  if (trailingId) {
    const candidate = trailingId[2];
    const before = trailingId[1].trim();
    // Avoid mistaking a measurement value after "=", "±", or with unit for a balloon ID
    const endsWithOperator = /[=±+\-*/<>]$/.test(before);
    if (before.length > 0 && !endsWithOperator) {
      id = candidate;
      working = before;
    }
  }

  return { dimensionType, id, cleaned: working.trim() };
}

function parseRequirementFromLines(
  lines: readonly string[],
): Partial<Dimension> {
  const fullText = lines.join(" ").replace(/\s+/g, " ").trim();
  if (!fullText) return {};

  // Strip optional leading note index like "3-2 " if user boxed a note line containing a spec
  const withoutNotePrefix = fullText.replace(/^\d+-\d+\s+/, "");
  const { dimensionType, id, cleaned } =
    extractLeadingTypeAndTrailingId(withoutNotePrefix);

  const patch: Partial<Dimension> = {};
  if (dimensionType) patch.dimensionType = dimensionType;
  if (id) patch.name = id;
  patch.notes = cleaned || fullText;
  return patch;
}

function parseLinearFromLines(lines: readonly string[]): Partial<Dimension> {
  const fullText = lines
    .join(" ")
    .replace(/[−－]/g, "-")
    .replace(/＋/g, "+")
    .replace(/\uF0B1|\+\/-|\+-|%%[pP]/g, "±")
    .replace(/(?:±\s*)+/g, "± ")
    .replace(/\s+/g, " ")
    .trim();
  if (!fullText) return {};

  const patch: Partial<Dimension> = {};
  let working = fullText;

  // Check for known dimension type token (e.g. CTF / CTQ / SPC)
  const typeMatch = working.match(/\b(CTF|CTQ|SPC|REF|KPC|FAI)\b/i);
  if (typeMatch) {
    patch.dimensionType = typeMatch[1].toUpperCase();
    working = working.replace(typeMatch[0], " ").replace(/\s+/g, " ").trim();
  }

  // Extract quantity prefix like "2X", "4X", "4X0.10", "17X", "2×"
  const qtyMatch = working.match(/\b(\d{1,3})\s*[xX×](?=\s|\d|[⌀ØøR]|$)/);
  if (qtyMatch) {
    const parsedQty = parseInt(qtyMatch[1], 10);
    if (parsedQty >= 1) {
      patch.quantity = parsedQty;
    }
    working = working.replace(qtyMatch[0], " ").replace(/\s+/g, " ").trim();
  }

  // Extract unit if explicitly present
  const unitMatch = working.match(/\b(mm|in|inch)\b/i);
  if (unitMatch) {
    const rawUnit = unitMatch[1].toLowerCase();
    patch.unit = rawUnit === "mm" ? "mm" : "in";
  }

  // 1) Try symmetric tolerance: "<nominal> ± <tol>"
  // Prefer a decimal nominal directly before ±; if only an integer sits before ±
  // while another decimal nominal exists elsewhere (e.g. "2.25 518 ± 0.15" where 518 is the balloon ID),
  // defer to detachedSymMatch so 2.25 becomes nominal and 518 becomes ID.
  const decimalSymMatch = working.match(
    /(?:[⌀ØøR]\s*)?(\d+\.\d+)°?\s*±\s*(\d*\.\d+|\d+)°?/,
  );
  const intSymMatch = !decimalSymMatch
    ? working.match(/(?:[⌀ØøR]\s*)?(\d+)°?\s*±\s*(\d*\.\d+|\d+)°?/)
    : null;
  const intSymShadowedByDecimal =
    intSymMatch !== null &&
    /\b\d+\.\d+\b/.test(working.replace(intSymMatch[0], " "));
  const symMatch =
    decimalSymMatch ?? (intSymShadowedByDecimal ? null : intSymMatch);
  if (symMatch) {
    patch.nominal = symMatch[1];
    patch.upperTol = normalizeParsedTolerance(symMatch[2], "upper");
    patch.lowerTol = normalizeParsedTolerance(symMatch[2], "lower");
    working = working.replace(symMatch[0], " ").replace(/\s+/g, " ").trim();
  } else {
    // 2) Try contiguous asymmetric / bilateral tolerance:
    //    "<nominal> +0.10 -0.05", "<nominal> +0.10/-0.05", or "<nominal>+0.15-0.20" (no space between signs)
    const decimalAsymMatch = working.match(
      /(?:[⌀ØøR]\s*)?(\d+\.\d+)°?\s*([+-]\s*(?:\d*\.\d+|\d+))°?\s*[/\s]?\s*([+-]\s*(?:\d*\.\d+|\d+))°?/,
    );
    const intAsymMatch = !decimalAsymMatch
      ? working.match(
          /(?:[⌀ØøR]\s*)?(\d+)°?\s*([+-]\s*(?:\d*\.\d+|\d+))°?\s*[/\s]?\s*([+-]\s*(?:\d*\.\d+|\d+))°?/,
        )
      : null;
    const intAsymShadowedByDecimal =
      intAsymMatch !== null &&
      /\b\d+\.\d+\b/.test(working.replace(intAsymMatch[0], " "));
    const asymMatch =
      decimalAsymMatch ?? (intAsymShadowedByDecimal ? null : intAsymMatch);
    if (asymMatch) {
      patch.nominal = asymMatch[1];
      patch.upperTol = normalizeParsedTolerance(asymMatch[2], "upper");
      patch.lowerTol = normalizeParsedTolerance(asymMatch[3], "lower");
      working = working.replace(asymMatch[0], " ").replace(/\s+/g, " ").trim();
    } else {
      // 3) Stacked asymmetric tolerances split across lines by vertical y-order
      //    e.g. "+0.35" (above), "502 0.00" (middle), "-0.20" (below)
      const signedMatches = Array.from(
        working.matchAll(/(?:^|[\s/])([+-]\s*(?:\d*\.\d+|\d+))°?(?=\s|$|\/)/g),
      );
      if (signedMatches.length >= 2) {
        const firstTok = signedMatches[0][1];
        const secondTok = signedMatches[1][1];
        patch.upperTol = normalizeParsedTolerance(firstTok, "upper");
        patch.lowerTol = normalizeParsedTolerance(secondTok, "lower");
        working = working
          .replace(signedMatches[0][0], " ")
          .replace(signedMatches[1][0], " ")
          .replace(/\s+/g, " ")
          .trim();

        const decimalNomMatch = working.match(/(?:[⌀ØøR]\s*)?(\d+\.\d+)°?/);
        const nomMatch =
          decimalNomMatch ?? working.match(/(?:[⌀ØøR]\s*)?(\d+)°?/);
        if (nomMatch) {
          patch.nominal = nomMatch[1];
          working = working.replace(nomMatch[0], " ").replace(/\s+/g, " ").trim();
        }
      } else if (signedMatches.length === 1) {
        // 3a) Unilateral stacked tolerance: 1 signed tolerance + 1 unsigned zero (0 / 0.0 / 0.00)
        const signedMatch = signedMatches[0];
        const signedStart = signedMatch.index ?? 0;
        const signedEnd = signedStart + signedMatch[0].length;
        const zeroMatches = Array.from(
          working.matchAll(/(?:^|[\s/])(0(?:\.0+)?)°?(?=\s|$|\/)/g),
        );
        const matchedZero = zeroMatches.find((zm) => {
          const zStart = zm.index ?? 0;
          const zEnd = zStart + zm[0].length;
          if (zStart < signedEnd && zEnd > signedStart) return false;
          const withoutBoth = (
            working.slice(0, Math.min(signedStart, zStart)) +
            " " +
            working.slice(Math.min(signedEnd, zEnd), Math.max(signedStart, zStart)) +
            " " +
            working.slice(Math.max(signedEnd, zEnd))
          )
            .replace(/\s+/g, " ")
            .trim();
          return /(?:[⌀ØøR]\s*)?(\d+(?:\.\d+)?)°?/.test(withoutBoth);
        });

        if (matchedZero) {
          const zStart = matchedZero.index ?? 0;
          if (signedStart < zStart) {
            patch.upperTol = normalizeParsedTolerance(signedMatch[1], "upper");
            patch.lowerTol = normalizeParsedTolerance(matchedZero[1], "lower");
          } else {
            patch.upperTol = normalizeParsedTolerance(matchedZero[1], "upper");
            patch.lowerTol = normalizeParsedTolerance(signedMatch[1], "lower");
          }
          const firstStart = Math.min(signedStart, zStart);
          const firstEnd =
            firstStart === signedStart ? signedEnd : zStart + matchedZero[0].length;
          const secondStart = Math.max(signedStart, zStart);
          const secondEnd =
            secondStart === signedStart ? signedEnd : zStart + matchedZero[0].length;
          working = (
            working.slice(0, firstStart) +
            " " +
            working.slice(firstEnd, secondStart) +
            " " +
            working.slice(secondEnd)
          )
            .replace(/\s+/g, " ")
            .trim();

          const decimalNomMatch = working.match(/(?:[⌀ØøR]\s*)?(\d+\.\d+)°?/);
          const nomMatch =
            decimalNomMatch ?? working.match(/(?:[⌀ØøR]\s*)?(\d+)°?/);
          if (nomMatch) {
            patch.nominal = nomMatch[1];
            working = working.replace(nomMatch[0], " ").replace(/\s+/g, " ").trim();
          }
        } else {
          // Single signed match without a zero pair — fall through to detached/fallback nominal extraction
          const decimalNomMatch = working.match(/(?:[⌀ØøR]\s*)?(\d+\.\d+)°?/);
          const nomMatch =
            decimalNomMatch ?? working.match(/(?:[⌀ØøR]\s*)?(\d+)°?/);
          if (nomMatch) {
            patch.nominal = nomMatch[1];
            working = working.replace(nomMatch[0], " ").replace(/\s+/g, " ").trim();
          }
        }
      } else {
        // 3b) Non-contiguous symmetric tolerance (e.g. PDF y-order split "2.25 518" and "±0.15" across lines)
        const detachedSymMatch = working.match(/±\s*(\d*\.\d+|\d+)°?/);
        if (detachedSymMatch) {
          patch.upperTol = normalizeParsedTolerance(detachedSymMatch[1], "upper");
          patch.lowerTol = normalizeParsedTolerance(detachedSymMatch[1], "lower");
          working = working
            .replace(detachedSymMatch[0], " ")
            .replace(/\s+/g, " ")
            .trim();

          const decimalNomMatch = working.match(/(?:[⌀ØøR]\s*)?(\d+\.\d+)°?/);
          const nomMatch =
            decimalNomMatch ?? working.match(/(?:[⌀ØøR]\s*)?(\d+)°?/);
          if (nomMatch) {
            patch.nominal = nomMatch[1];
            working = working
              .replace(nomMatch[0], " ")
              .replace(/\s+/g, " ")
              .trim();
          }
        } else {
          // 4) CAD vector-drawn "±" (not present in PDF text layer): "<decimal> <decimal>"
          const implicitSymMatch = working.match(
            /(?:[⌀ØøR]\s*)?(\d+\.\d+)°?\s+(\d*\.\d+)°?/,
          );
          if (implicitSymMatch) {
            patch.nominal = implicitSymMatch[1];
            patch.upperTol = normalizeParsedTolerance(
              implicitSymMatch[2],
              "upper",
            );
            patch.lowerTol = normalizeParsedTolerance(
              implicitSymMatch[2],
              "lower",
            );
            working = working
              .replace(implicitSymMatch[0], " ")
              .replace(/\s+/g, " ")
              .trim();
          } else {
            // 4b) CAD vector-drawn "±" on integer nominal + decimal tolerance: "<int> <decimal>"
            //     Require 0 < tolerance < 10 and an accompanying diameter/radius prefix, quantity, or separate balloon ID
            //     so "<balloonId> <basicDim>" (e.g. "403 1.60") is not misread as nominal ± tolerance.
            const intDecSymMatch = working.match(
              /(?:([⌀ØøR])\s*)?(\d+)°?\s+(\d*\.\d+)°?(?=\s|$)/,
            );
            const intDecTolVal = intDecSymMatch
              ? Number.parseFloat(intDecSymMatch[3])
              : NaN;
            const intDecRemaining = intDecSymMatch
              ? working.replace(intDecSymMatch[0], " ").replace(/\s+/g, " ").trim()
              : "";
            const hasCompanionId = /(?:^|\s)\(?\d{2,4}[A-Z]?\)?(?=\s|$)/.test(
              intDecRemaining,
            );
            if (
              intDecSymMatch &&
              Number.isFinite(intDecTolVal) &&
              intDecTolVal > 0 &&
              intDecTolVal < 10 &&
              (Boolean(intDecSymMatch[1]) ||
                patch.quantity !== undefined ||
                hasCompanionId)
            ) {
              patch.nominal = intDecSymMatch[2];
              patch.upperTol = normalizeParsedTolerance(
                intDecSymMatch[3],
                "upper",
              );
              patch.lowerTol = normalizeParsedTolerance(
                intDecSymMatch[3],
                "lower",
              );
              working = intDecRemaining;
            } else {
              // 5) Fallback: strongly prefer a decimal value over a bare integer (which is often the balloon ID)
              const decimalNomMatch = working.match(/(?:[⌀ØøR]\s*)?(\d+\.\d+)°?/);
              const nomMatch =
                decimalNomMatch ?? working.match(/(?:[⌀ØøR]\s*)?(\d+)°?/);
              if (nomMatch) {
                patch.nominal = nomMatch[1];
                working = working
                  .replace(nomMatch[0], " ")
                  .replace(/\s+/g, " ")
                  .trim();
              }
            }
          }
        }
      }
    }
  }

  // Strip unit token from remaining description
  if (unitMatch) {
    working = working
      .replace(new RegExp(`\\b${unitMatch[1]}\\b`, "i"), " ")
      .replace(/\s+/g, " ")
      .trim();
  }

  // Check if a standalone balloon ID token remains (e.g. "306", "103B")
  const idMatch = working.match(/(?:^|\s)\(?(\d{2,4}[A-Z]?)\)?(?=\s|$)/);
  if (idMatch) {
    patch.name = idMatch[1];
    working = working.replace(idMatch[0], " ").replace(/\s+/g, " ").trim();
  }

  // Clean stray punctuation from remaining description
  const desc = working.replace(/^[()[\],.;:/°\s]+|[()[\],.;:/°\s]+$/g, "").trim();
  if (desc) {
    patch.notes = desc;
  }

  return patch;
}

function parseGdtFromLines(
  lines: readonly string[],
  existingGdt?: GdtSpec | null,
): Partial<Dimension> {
  const fullText = lines.join(" ").replace(/\s+/g, " ").trim();
  if (!fullText) return {};

  const baseGdt: GdtSpec = existingGdt
    ? {
        ...existingGdt,
        datums: [0, 1, 2].map((i) => ({
          datum: existingGdt.datums?.[i]?.datum ?? "",
          materialCondition: existingGdt.datums?.[i]?.materialCondition ?? "",
        })),
      }
    : createDefaultGdtSpec();

  let working = fullText;
  let detectedQuantity: number | undefined;
  const qtyMatch = working.match(/(?:^|\s)(\d{1,3})\s*[xX×](?=\s|$)/);
  if (qtyMatch) {
    const parsedQty = Number.parseInt(qtyMatch[1], 10);
    if (Number.isFinite(parsedQty) && parsedQty >= 1 && parsedQty <= 999) {
      detectedQuantity = parsedQty;
      working = working.replace(qtyMatch[0], " ").replace(/\s+/g, " ").trim();
    }
  }

  let detectedSymbol: GdtSymbol | null = null;

  for (const { pattern, symbol } of GDT_GLYPH_MAP) {
    const m = working.match(pattern);
    if (m) {
      detectedSymbol = symbol;
      working = working.replace(m[0], " ").replace(/\s+/g, " ").trim();
      break;
    }
  }

  if (!detectedSymbol) {
    for (const { pattern, symbol } of GDT_KEYWORD_MAP) {
      if (pattern.test(working)) {
        detectedSymbol = symbol;
        break;
      }
    }
  }

  const nextGdt: GdtSpec = {
    ...baseGdt,
    symbol: detectedSymbol ?? baseGdt.symbol,
  };

  // Look for optional diameter zone + tolerance value + optional material condition.
  // Strongly prefer an explicit diameter-prefixed value or a decimal value (e.g. "0.8", "0.05")
  // over a bare integer so a leading balloon ID (e.g. "404 0.8") is not mistaken for tolerance.
  const explicitDiaTolMatch = working.match(
    /([⌀Øø])\s*(\d*\.\d+|\d+)\s*(Ⓜ|Ⓛ|\(M\)|\(L\)|MMC|LMC)?/i,
  );
  const decimalTolMatch = working.match(
    /([⌀Øø])?\s*(\d*\.\d+)\s*(Ⓜ|Ⓛ|\(M\)|\(L\)|MMC|LMC)?/i,
  );
  const fallbackIntTolMatch = working.match(
    /([⌀Øø])?\s*(\d+)\s*(Ⓜ|Ⓛ|\(M\)|\(L\)|MMC|LMC)?/i,
  );
  const tolMatch = explicitDiaTolMatch ?? decimalTolMatch ?? fallbackIntTolMatch;
  if (tolMatch) {
    nextGdt.diameterZone = Boolean(tolMatch[1]);
    nextGdt.tolerance = tolMatch[2];
    if (tolMatch[3]) {
      nextGdt.materialCondition = parseMaterialConditionToken(tolMatch[3]);
    }
    working = working.replace(tolMatch[0], " ").replace(/\s+/g, " ").trim();
  }

  // Extract up to 3 datum references (single uppercase letters A-Z, excluding common words)
  const datumRefs: GdtDatumRef[] = [];
  const tokens = working.split(/\s+/).filter(Boolean);
  const consumedIndices = new Set<number>();

  for (let i = 0; i < tokens.length && datumRefs.length < 3; i += 1) {
    const cleanTok = tokens[i].replace(/^\[|\]$/g, "");
    const m = cleanTok.match(/^([A-Z])(Ⓜ|Ⓛ|\(M\)|\(L\))?$/);
    if (m) {
      const datumLetter = m[1];
      let mc: MaterialCondition = m[2]
        ? parseMaterialConditionToken(m[2])
        : "";
      consumedIndices.add(i);
      if (!mc && i + 1 < tokens.length) {
        const nextMc = parseMaterialConditionToken(tokens[i + 1]);
        if (nextMc) {
          mc = nextMc;
          consumedIndices.add(i + 1);
          i += 1;
        }
      }
      datumRefs.push({ datum: datumLetter, materialCondition: mc });
    }
  }

  if (datumRefs.length > 0) {
    nextGdt.datums = [0, 1, 2].map(
      (i) => datumRefs[i] ?? { datum: "", materialCondition: "" },
    );
  }

  const remainingTokens = tokens.filter((_, idx) => !consumedIndices.has(idx));
  let remainder = remainingTokens.join(" ").trim();

  const patch: Partial<Dimension> = {
    gdt: sanitizeGdtSpec(nextGdt),
  };
  if (detectedQuantity !== undefined) {
    patch.quantity = detectedQuantity;
  }

  // Optional known type token
  const typeMatch = remainder.match(/\b(CTF|CTQ|SPC|REF|KPC|FAI)\b/i);
  if (typeMatch) {
    patch.dimensionType = typeMatch[1].toUpperCase();
    remainder = remainder.replace(typeMatch[0], " ").replace(/\s+/g, " ").trim();
  }

  // Optional balloon ID
  const idMatch = remainder.match(/(?:^|\s)\(?(\d{2,4}[A-Z]?)\)?(?=\s|$)/);
  if (idMatch) {
    patch.name = idMatch[1];
    remainder = remainder.replace(idMatch[0], " ").replace(/\s+/g, " ").trim();
  }

  if (remainder) {
    patch.notes = remainder;
  }

  return patch;
}

/**
 * Parses extracted PDF region text lines into a Dimension patch tailored to the chosen AnnotationKind.
 * Returns null for `point` or when no text was extracted.
 */
export function parseAnnotationFromRegionText(
  kind: AnnotationKind,
  lines: readonly string[],
  currentDimension?: Partial<Dimension>,
): Partial<Dimension> | null {
  if (kind === "point") return null;
  const cleanedLines = lines.map((l) => l.trim()).filter(Boolean);
  if (cleanedLines.length === 0) return null;

  switch (kind) {
    case "note":
      return parseNoteFromLines(cleanedLines);
    case "datum":
      return parseDatumFromLines(cleanedLines);
    case "requirement":
      return parseRequirementFromLines(cleanedLines);
    case "linear":
      return parseLinearFromLines(cleanedLines);
    case "gdt":
      return parseGdtFromLines(cleanedLines, currentDimension?.gdt);
    default:
      return null;
  }
}

export type PointCaptureField = "id" | "x" | "y" | "z";

export const POINT_CAPTURE_STEPS: readonly PointCaptureField[] = [
  "id",
  "x",
  "y",
  "z",
];

export interface PointFieldCaptureTexts {
  id?: readonly string[];
  x?: readonly string[];
  y?: readonly string[];
  z?: readonly string[];
}

function extractPointIdFromLines(lines: readonly string[]): string {
  const raw = lines
    .map((l) => l.trim())
    .filter(Boolean)
    .join(" ")
    .replace(/\s+/g, " ")
    .trim();
  if (!raw) return "";
  // Collapse accidental PDF glyph split between letters and digits (e.g. "Y 1" -> "Y1", "X 10" -> "X10")
  const compact = raw.replace(/^([A-Za-z]{1,3})\s+(\d{1,3}[A-Za-z]?)$/, "$1$2");
  return compact.toUpperCase();
}

function extractCoordinateFromLines(lines: readonly string[]): string {
  const raw = lines
    .map((l) => l.trim())
    .filter(Boolean)
    .join(" ")
    .replace(/−/g, "-")
    .replace(/\b\d{1,3}\s*[xX×](?=\s|\d|[⌀ØøR]|$)/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (!raw) return "";
  const decMatch = raw.match(/([+-]?\d+\.\d+)/);
  if (decMatch) return decMatch[1];
  const intMatch = raw.match(/([+-]?\d+)/);
  return intMatch ? intMatch[1] : "";
}

/**
 * Parses explicitly guided Point capture fields (ID, X, Y, Z) into a Dimension patch.
 * Any skipped/empty field leaves the existing value untouched.
 */
export function parsePointFromFieldCaptures(
  captures: PointFieldCaptureTexts,
  existingPoint?: PointSpec | null,
): Partial<Dimension> | null {
  const basePoint: PointSpec = existingPoint
    ? {
        x: existingPoint.x ?? "",
        y: existingPoint.y ?? "",
        z: existingPoint.z ?? "",
        datums: [
          existingPoint.datums?.[0] ?? "",
          existingPoint.datums?.[1] ?? "",
          existingPoint.datums?.[2] ?? "",
        ],
      }
    : createDefaultPointSpec();

  const name = captures.id ? extractPointIdFromLines(captures.id) : "";
  const x = captures.x ? extractCoordinateFromLines(captures.x) : "";
  const y = captures.y ? extractCoordinateFromLines(captures.y) : "";
  const z = captures.z ? extractCoordinateFromLines(captures.z) : "";

  if (!name && !x && !y && !z) {
    return null;
  }

  const patch: Partial<Dimension> = {};
  if (name) {
    patch.name = name;
  }
  if (x || y || z) {
    patch.point = {
      ...basePoint,
      x: x || basePoint.x,
      y: y || basePoint.y,
      z: z || basePoint.z,
    };
  }
  return patch;
}

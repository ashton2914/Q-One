import type {
  Dimension,
  MetrologyDimensionEntry,
  MetrologyFigure,
} from "../types/project";
import { getAnnotationKind } from "./annotations";

export type MetrologyMtdElementKind = "point" | "line" | "circle" | "ellipse";

export type MetrologyMentionCandidate =
  | {
      group: "mtd";
      token: string;
      label: string;
      subtitle: string;
      searchText: string;
      elementKind: MetrologyMtdElementKind;
      elementId: string;
      figureId: string;
      figureMode: "lab" | "gage";
    }
  | {
      group: "annot";
      token: string;
      label: string;
      subtitle: string;
      searchText: string;
      dimensionId: string;
      balloonNumber: number;
    };

export type MetrologyStepSegment =
  | { type: "text"; text: string }
  | { type: "mention"; text: string; candidate: MetrologyMentionCandidate };

function buildMtdFromFigure(
  fig: MetrologyFigure,
  figureMode: "lab" | "gage",
): MetrologyMentionCandidate[] {
  const out: MetrologyMentionCandidate[] = [];
  const figLabel = `${figureMode === "lab" ? "Lab" : "Gage"} · ${fig.title}`;

  for (const pt of fig.points) {
    const name = pt.name.trim();
    if (!name) continue;
    const token = `@${name}`;
    out.push({
      group: "mtd",
      token,
      label: name,
      subtitle: figLabel,
      searchText: `${name} point ${figLabel}`.toLowerCase(),
      elementKind: "point",
      elementId: pt.id,
      figureId: fig.id,
      figureMode,
    });
  }

  for (const ln of fig.lines) {
    const name = ln.name.trim();
    if (!name) continue;
    const token = `@${name}`;
    out.push({
      group: "mtd",
      token,
      label: name,
      subtitle: figLabel,
      searchText: `${name} line ${figLabel}`.toLowerCase(),
      elementKind: "line",
      elementId: ln.id,
      figureId: fig.id,
      figureMode,
    });
  }

  for (const cir of fig.circles ?? []) {
    const name = cir.name.trim();
    if (!name) continue;
    const token = `@${name}`;
    out.push({
      group: "mtd",
      token,
      label: name,
      subtitle: figLabel,
      searchText: `${name} circle ${figLabel}`.toLowerCase(),
      elementKind: "circle",
      elementId: cir.id,
      figureId: fig.id,
      figureMode,
    });
  }

  for (const el of fig.ellipses ?? []) {
    const name = el.name.trim();
    if (!name) continue;
    const token = `@${name}`;
    out.push({
      group: "mtd",
      token,
      label: name,
      subtitle: figLabel,
      searchText: `${name} ellipse ${figLabel}`.toLowerCase(),
      elementKind: "ellipse",
      elementId: el.id,
      figureId: fig.id,
      figureMode,
    });
  }

  return out;
}

function buildAnnotToken(dim: Dimension): string {
  const trimmedName = dim.name.trim();
  if (trimmedName && !/\s/.test(trimmedName)) {
    return `@${trimmedName}`;
  }
  return `@#${dim.balloonNumber}`;
}

export function buildMetrologyMentionCandidates(params: {
  entry: MetrologyDimensionEntry | null;
  scopedDimensions: readonly Dimension[];
}): MetrologyMentionCandidate[] {
  const mtd: MetrologyMentionCandidate[] = [];
  if (params.entry) {
    for (const fig of params.entry.labFigures) {
      mtd.push(...buildMtdFromFigure(fig, "lab"));
    }
    for (const fig of params.entry.gageFigures) {
      mtd.push(...buildMtdFromFigure(fig, "gage"));
    }
  }

  const annot: MetrologyMentionCandidate[] = params.scopedDimensions.map((dim) => {
    const token = buildAnnotToken(dim);
    const kind = getAnnotationKind(dim).toUpperCase();
    const spec = dim.nominal ? `${dim.nominal}${dim.unit}` : dim.notes;
    const label = dim.name.trim()
      ? `#${dim.balloonNumber} ${dim.name.trim()}`
      : `#${dim.balloonNumber}`;
    return {
      group: "annot",
      token,
      label,
      subtitle: [kind, spec].filter(Boolean).join(" · "),
      searchText: `${token} #${dim.balloonNumber} ${dim.name} ${dim.nominal} ${dim.notes}`.toLowerCase(),
      dimensionId: dim.id,
      balloonNumber: dim.balloonNumber,
    };
  });

  return [...mtd, ...annot];
}

export function filterMetrologyMentionCandidates(
  candidates: readonly MetrologyMentionCandidate[],
  query: string,
  limit = 20,
): MetrologyMentionCandidate[] {
  const q = query.trim().toLowerCase();
  const scored: Array<{ candidate: MetrologyMentionCandidate; score: number }> = [];

  for (const c of candidates) {
    if (!q) {
      scored.push({ candidate: c, score: c.group === "mtd" ? 0 : 100 });
      continue;
    }
    const tokenNoAt = c.token.slice(1).toLowerCase();
    const labelLower = c.label.toLowerCase();
    let matchScore: number | null = null;
    if (tokenNoAt === q || labelLower === q) {
      matchScore = 0;
    } else if (tokenNoAt.startsWith(q) || labelLower.startsWith(q)) {
      matchScore = 1;
    } else if (c.searchText.includes(q)) {
      matchScore = 2;
    }
    if (matchScore === null) continue;
    const groupBase = c.group === "mtd" ? 0 : 100;
    scored.push({ candidate: c, score: groupBase + matchScore });
  }

  scored.sort((a, b) => a.score - b.score);
  return scored.slice(0, limit).map((s) => s.candidate);
}

export function detectActiveMentionQuery(
  text: string,
  cursorPos: number,
): { start: number; end: number; query: string } | null {
  const clamped = Math.max(0, Math.min(text.length, cursorPos));
  const before = text.slice(0, clamped);
  const match = /(^|\s)@([^\s@]*)$/.exec(before);
  if (!match) return null;
  const start = before.length - match[2].length - 1;
  return {
    start,
    end: clamped,
    query: match[2],
  };
}

export function applyMentionInsertion(
  text: string,
  range: { start: number; end: number },
  token: string,
): { nextText: string; nextCursor: number } {
  const before = text.slice(0, range.start);
  const after = text.slice(range.end);
  const inserted = `${token} `;
  const nextText = `${before}${inserted}${after}`;
  return {
    nextText,
    nextCursor: before.length + inserted.length,
  };
}

export function parseMetrologyStepSegments(
  text: string,
  candidates: readonly MetrologyMentionCandidate[],
): MetrologyStepSegment[] {
  if (!text) return [];
  // Build lookup prioritizing MTD candidates on token collision
  const byToken = new Map<string, MetrologyMentionCandidate>();
  for (const c of candidates) {
    const key = c.token.toLowerCase();
    const existing = byToken.get(key);
    if (!existing || (existing.group !== "mtd" && c.group === "mtd")) {
      byToken.set(key, c);
    }
  }

  const segments: MetrologyStepSegment[] = [];
  const regex = /(^|\s)(@[^\s.,;:!?()[\]{}"']+)/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;

  while ((match = regex.exec(text)) !== null) {
    const leadingWs = match[1];
    const token = match[2];
    const tokenStart = match.index + leadingWs.length;
    const candidate = byToken.get(token.toLowerCase());
    if (!candidate) continue;

    if (tokenStart > lastIndex) {
      segments.push({
        type: "text",
        text: text.slice(lastIndex, tokenStart),
      });
    }
    segments.push({
      type: "mention",
      text: token,
      candidate,
    });
    lastIndex = tokenStart + token.length;
  }

  if (lastIndex < text.length) {
    segments.push({
      type: "text",
      text: text.slice(lastIndex),
    });
  }

  return segments;
}

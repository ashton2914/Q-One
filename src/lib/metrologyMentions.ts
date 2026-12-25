import type {
  Dimension,
  MetrologyDimensionEntry,
  MetrologyFigure,
  MetrologyStepMention,
  PointGroup,
} from "../types/project";
import { getAnnotationKind } from "./annotations";
import { getAnnotationPage } from "./dimensions";

export type MetrologyMtdElementKind =
  | "point"
  | "line"
  | "circle"
  | "ellipse"
  | "plane"
  | "figure";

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
      annotTargetKind?: "dimension" | "point" | "pointGroup";
      dimensionId?: string;
      balloonNumber?: number;
      pointGroupId?: string;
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
    if (pt.refPointId || pt.refDrawingPointId) continue;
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

  for (const pl of fig.planes ?? []) {
    const name = pl.name.trim();
    if (!name) continue;
    const token = `@${name}`;
    out.push({
      group: "mtd",
      token,
      label: name,
      subtitle: figLabel,
      searchText: `${name} plane ${figLabel}`.toLowerCase(),
      elementKind: "plane",
      elementId: pl.id,
      figureId: fig.id,
      figureMode,
    });
  }

  const figTitle = fig.title.trim();
  if (figTitle) {
    const token = `@${figTitle}`;
    out.push({
      group: "mtd",
      token,
      label: figTitle,
      subtitle: `${figureMode === "lab" ? "Lab" : "Gage"} · Figure`,
      searchText: `${figTitle} figure ${figureMode}`.toLowerCase(),
      elementKind: "figure",
      elementId: fig.id,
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
  drawingPoints?: readonly Dimension[];
  drawingNotes?: readonly Dimension[];
  pointGroups?: readonly PointGroup[];
  labFigures?: readonly MetrologyFigure[];
  gageFigures?: readonly MetrologyFigure[];
}): MetrologyMentionCandidate[] {
  const mtd: MetrologyMentionCandidate[] = [];
  if (params.entry) {
    const labFigs = params.labFigures ?? params.entry.labFigures;
    const gageFigs = params.gageFigures ?? params.entry.gageFigures;
    for (const fig of labFigs) {
      mtd.push(...buildMtdFromFigure(fig, "lab"));
    }
    for (const fig of gageFigs) {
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
      annotTargetKind: "dimension",
      dimensionId: dim.id,
      balloonNumber: dim.balloonNumber,
    };
  });

  const drawingPointCandidates: MetrologyMentionCandidate[] = [];
  for (const pt of params.drawingPoints ?? []) {
    const name = pt.name.trim();
    if (!name) continue;
    const token = /\s/.test(name) ? `@#${pt.balloonNumber}` : `@${name}`;
    const page = getAnnotationPage(pt);
    const coords =
      pt.point && (pt.point.x || pt.point.y)
        ? `(${pt.point.x || "0"}, ${pt.point.y || "0"})`
        : "";
    drawingPointCandidates.push({
      group: "annot",
      token,
      label: name,
      subtitle: ["POINT", page !== null ? `P${page}` : "", coords]
        .filter(Boolean)
        .join(" · "),
      searchText: `${token} ${name} point p${page ?? ""} ${pt.notes}`.toLowerCase(),
      annotTargetKind: "point",
      dimensionId: pt.id,
      balloonNumber: pt.balloonNumber,
    });
  }

  const pointGroupCandidates: MetrologyMentionCandidate[] = [];
  for (const grp of params.pointGroups ?? []) {
    const name = grp.name.trim();
    if (!name) continue;
    const token = `@${name}`;
    pointGroupCandidates.push({
      group: "annot",
      token,
      label: name,
      subtitle: ["GROUP", `P${grp.page}`, `${grp.pointIds.length} pts`].join(
        " · ",
      ),
      searchText: `${token} ${name} group p${grp.page}`.toLowerCase(),
      annotTargetKind: "pointGroup",
      pointGroupId: grp.id,
    });
  }

  const scopedDimIds = new Set(params.scopedDimensions.map((d) => d.id));
  const drawingNoteCandidates: MetrologyMentionCandidate[] = [];
  for (const nt of params.drawingNotes ?? []) {
    if (scopedDimIds.has(nt.id)) continue;
    const token = buildAnnotToken(nt);
    const kind = getAnnotationKind(nt).toUpperCase();
    const spec = nt.notes.trim() || nt.name.trim();
    const label = nt.name.trim()
      ? `#${nt.balloonNumber} ${nt.name.trim()}`
      : `#${nt.balloonNumber}`;
    drawingNoteCandidates.push({
      group: "annot",
      token,
      label,
      subtitle: [kind, spec].filter(Boolean).join(" · "),
      searchText: `${token} #${nt.balloonNumber} ${nt.name} ${nt.notes}`.toLowerCase(),
      annotTargetKind: "dimension",
      dimensionId: nt.id,
      balloonNumber: nt.balloonNumber,
    });
  }

  return [
    ...mtd,
    ...annot,
    ...drawingNoteCandidates,
    ...drawingPointCandidates,
    ...pointGroupCandidates,
  ];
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

export type MetrologyClickedFigureElement =
  | {
      kind: "mtdPoint";
      pointId: string;
      figureId: string;
      refPointId?: string;
      refDrawingPointId?: string;
    }
  | {
      kind: "mtdElement";
      elementKind: "line" | "circle" | "ellipse" | "plane";
      elementId: string;
      figureId: string;
    }
  | {
      kind: "drawingPoint";
      dimensionId: string;
    }
  | {
      kind: "annotElement";
      dimensionId: string;
    };

export type MetrologyClickedPoint = MetrologyClickedFigureElement;

export function applyDirectMentionInsertion(
  text: string,
  selection: { start: number; end: number },
  token: string,
): { nextText: string; nextCursor: number; insertAt: number } {
  const rawStart = Math.max(0, Math.min(text.length, selection.start));
  const rawEnd = Math.max(rawStart, Math.min(text.length, selection.end));

  if (rawStart === rawEnd) {
    const active = detectActiveMentionQuery(text, rawStart);
    if (active) {
      const before = text.slice(0, active.start);
      const after = text.slice(active.end);
      const needsTrailingSpace = after.length === 0 || !/^\s/.test(after);
      const inserted = needsTrailingSpace ? `${token} ` : token;
      return {
        nextText: `${before}${inserted}${after}`,
        nextCursor: before.length + inserted.length,
        insertAt: active.start,
      };
    }
  }

  const before = text.slice(0, rawStart);
  const after = text.slice(rawEnd);
  const needsLeadingSpace = before.length > 0 && !/\s$/.test(before);
  const needsTrailingSpace = after.length === 0 || !/^\s/.test(after);
  const prefix = needsLeadingSpace ? " " : "";
  const suffix = needsTrailingSpace ? " " : "";
  const insertAt = before.length + prefix.length;
  const inserted = `${prefix}${token}${suffix}`;
  return {
    nextText: `${before}${inserted}${after}`,
    nextCursor: before.length + inserted.length,
    insertAt,
  };
}

export function insertStepMentionInOrder(
  prev: readonly MetrologyStepMention[],
  sourceText: string,
  rangeStart: number,
  mentionRecord: MetrologyStepMention,
): MetrologyStepMention[] {
  const beforeText = sourceText.slice(0, rangeStart);
  const tokenKey = mentionRecord.token.toLowerCase();
  const regex = /(^|\s)(@[^\s.,;:!?()[\]{}"']+)/g;
  let priorSameTokens = 0;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(beforeText)) !== null) {
    if (match[2].toLowerCase() === tokenKey) priorSameTokens += 1;
  }
  let seen = 0;
  let insertAt = prev.length;
  for (let i = 0; i < prev.length; i += 1) {
    if (prev[i].token.toLowerCase() === tokenKey) {
      if (seen === priorSameTokens) {
        insertAt = i;
        break;
      }
      seen += 1;
    }
  }
  const next = [...prev];
  next.splice(insertAt, 0, mentionRecord);
  return next;
}

export function resolveFigureElementClickMentionCandidate(
  clicked: MetrologyClickedFigureElement,
  candidates: readonly MetrologyMentionCandidate[],
): MetrologyMentionCandidate | null {
  if (clicked.kind === "drawingPoint") {
    return (
      candidates.find(
        (c) =>
          c.group === "annot" &&
          c.annotTargetKind === "point" &&
          c.dimensionId === clicked.dimensionId,
      ) ?? null
    );
  }
  if (clicked.kind === "annotElement") {
    return (
      candidates.find(
        (c) =>
          c.group === "annot" &&
          c.annotTargetKind !== "pointGroup" &&
          c.dimensionId === clicked.dimensionId,
      ) ?? null
    );
  }
  if (clicked.kind === "mtdElement") {
    return (
      candidates.find(
        (c) =>
          c.group === "mtd" &&
          c.elementKind === clicked.elementKind &&
          c.elementId === clicked.elementId,
      ) ?? null
    );
  }
  if (clicked.refDrawingPointId) {
    return (
      candidates.find(
        (c) =>
          c.group === "annot" &&
          c.annotTargetKind === "point" &&
          c.dimensionId === clicked.refDrawingPointId,
      ) ?? null
    );
  }
  const targetPointId = clicked.refPointId ?? clicked.pointId;
  return (
    candidates.find(
      (c) =>
        c.group === "mtd" &&
        c.elementKind === "point" &&
        c.elementId === targetPointId,
    ) ?? null
  );
}

export const resolvePointClickMentionCandidate =
  resolveFigureElementClickMentionCandidate;

export function candidateToStepMention(
  candidate: MetrologyMentionCandidate,
): MetrologyStepMention {
  if (candidate.group === "mtd") {
    return {
      group: "mtd",
      token: candidate.token,
      elementKind: candidate.elementKind,
      elementId: candidate.elementId,
      figureId: candidate.figureId,
    };
  }
  return {
    group: "annot",
    token: candidate.token,
    annotTargetKind: candidate.annotTargetKind,
    dimensionId: candidate.dimensionId,
    pointGroupId: candidate.pointGroupId,
  };
}

interface MentionTokenMatch {
  start: number;
  end: number;
  token: string;
}

function findMentionTokenMatches(
  text: string,
  knownComplexTokens: readonly string[],
): MentionTokenMatch[] {
  const complexTokens = Array.from(
    new Set(
      knownComplexTokens
        .filter((t) => t.startsWith("@") && /[\s.,;:!?()[\]{}"']/.test(t.slice(1)))
        .map((t) => t.trim()),
    ),
  ).sort((a, b) => b.length - a.length);

  const matches: MentionTokenMatch[] = [];
  let i = 0;
  while (i < text.length) {
    if (text[i] === "@" && (i === 0 || /\s/.test(text[i - 1]))) {
      const rest = text.slice(i);
      const restLower = rest.toLowerCase();
      let matchedToken: string | null = null;

      for (const ct of complexTokens) {
        if (restLower.startsWith(ct.toLowerCase())) {
          const nextChar = rest[ct.length];
          if (nextChar === undefined || /[\s.!?;:()[\]{}"']/.test(nextChar)) {
            matchedToken = rest.slice(0, ct.length);
            break;
          }
        }
      }

      if (!matchedToken) {
        const simple = /^@[^\s.,;:!?()[\]{}"']+/.exec(rest);
        if (simple) {
          matchedToken = simple[0];
        }
      }

      if (matchedToken) {
        matches.push({
          start: i,
          end: i + matchedToken.length,
          token: matchedToken,
        });
        i += matchedToken.length;
        continue;
      }
    }
    i += 1;
  }
  return matches;
}

export function pruneMetrologyStepMentions(
  text: string,
  mentions: readonly MetrologyStepMention[],
): MetrologyStepMention[] {
  if (!text || mentions.length === 0) return [];
  const queues = new Map<string, MetrologyStepMention[]>();
  const knownTokens: string[] = [];
  for (const mention of mentions) {
    knownTokens.push(mention.token);
    const key = mention.token.toLowerCase();
    const list = queues.get(key);
    if (list) list.push(mention);
    else queues.set(key, [mention]);
  }

  const kept: MetrologyStepMention[] = [];
  for (const m of findMentionTokenMatches(text, knownTokens)) {
    const queue = queues.get(m.token.toLowerCase());
    const next = queue?.shift();
    if (next) kept.push(next);
  }
  return kept;
}

function findCandidateForRecordedMention(
  mention: MetrologyStepMention,
  candidates: readonly MetrologyMentionCandidate[],
): MetrologyMentionCandidate | undefined {
  if (mention.group === "mtd" && mention.elementId) {
    return candidates.find(
      (c) =>
        c.group === "mtd" &&
        c.elementId === mention.elementId &&
        (!mention.elementKind || c.elementKind === mention.elementKind),
    );
  }
  if (mention.group === "annot") {
    if (mention.annotTargetKind === "pointGroup" && mention.pointGroupId) {
      return candidates.find(
        (c) =>
          c.group === "annot" &&
          c.annotTargetKind === "pointGroup" &&
          c.pointGroupId === mention.pointGroupId,
      );
    }
    if (mention.dimensionId) {
      return candidates.find(
        (c) =>
          c.group === "annot" &&
          c.dimensionId === mention.dimensionId &&
          (!mention.annotTargetKind || c.annotTargetKind === mention.annotTargetKind),
      );
    }
  }
  return undefined;
}

export function parseMetrologyStepSegments(
  text: string,
  candidates: readonly MetrologyMentionCandidate[],
  recordedMentions?: readonly MetrologyStepMention[],
): MetrologyStepSegment[] {
  if (!text) return [];
  // Build fallback lookup prioritizing MTD candidates on token collision
  const byToken = new Map<string, MetrologyMentionCandidate>();
  const knownTokens: string[] = [];
  for (const c of candidates) {
    knownTokens.push(c.token);
    const key = c.token.toLowerCase();
    const existing = byToken.get(key);
    if (!existing || (existing.group !== "mtd" && c.group === "mtd")) {
      byToken.set(key, c);
    }
  }

  const recordedQueues = new Map<string, MetrologyStepMention[]>();
  if (recordedMentions && recordedMentions.length > 0) {
    for (const mention of recordedMentions) {
      knownTokens.push(mention.token);
      const key = mention.token.toLowerCase();
      const list = recordedQueues.get(key);
      if (list) list.push(mention);
      else recordedQueues.set(key, [mention]);
    }
  }

  const segments: MetrologyStepSegment[] = [];
  let lastIndex = 0;

  for (const m of findMentionTokenMatches(text, knownTokens)) {
    const key = m.token.toLowerCase();
    const recorded = recordedQueues.get(key)?.shift();
    const candidate =
      (recorded ? findCandidateForRecordedMention(recorded, candidates) : undefined) ??
      byToken.get(key);
    if (!candidate) continue;

    if (m.start > lastIndex) {
      segments.push({
        type: "text",
        text: text.slice(lastIndex, m.start),
      });
    }
    segments.push({
      type: "mention",
      text: m.token,
      candidate,
    });
    lastIndex = m.end;
  }

  if (lastIndex < text.length) {
    segments.push({
      type: "text",
      text: text.slice(lastIndex),
    });
  }

  return segments;
}

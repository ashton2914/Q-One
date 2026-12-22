import type {
  Dimension,
  DiscussionComment,
  DiscussionMention,
  DiscussionMentionKind,
  DiscussionThread,
  PageGridConfig,
} from "../types/project";
import { getAnnotationKind } from "./annotations";
import { getAnnotationPage } from "./dimensions";
import { formatMarkerLocation, getGridCells } from "./drawingGrid";

export interface DiscussionMentionCandidate extends DiscussionMention {
  /** Human-readable search/display subtitle */
  subtitle?: string;
  /** Lowercased search haystack */
  searchText: string;
}

export type DiscussionSegment =
  | { type: "text"; text: string }
  | { type: "mention"; text: string; mention: DiscussionMention };

function makeId(prefix: string): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return `${prefix}-${crypto.randomUUID()}`;
  }
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

export function createDiscussionThread(
  content: string,
  mentions: readonly DiscussionMention[] = [],
  now?: string,
): DiscussionThread {
  const timestamp = now ?? new Date().toISOString();
  return {
    id: makeId("disc"),
    content: content.trim(),
    mentions: mentions.length > 0 ? [...mentions] : undefined,
    status: "open",
    createdAt: timestamp,
    updatedAt: timestamp,
    comments: [],
  };
}

export function addDiscussionComment(
  threads: readonly DiscussionThread[],
  threadId: string,
  content: string,
  mentions: readonly DiscussionMention[] = [],
  now?: string,
): DiscussionThread[] {
  const trimmed = content.trim();
  if (!trimmed) return [...threads];
  const timestamp = now ?? new Date().toISOString();
  const comment: DiscussionComment = {
    id: makeId("cmt"),
    content: trimmed,
    mentions: mentions.length > 0 ? [...mentions] : undefined,
    createdAt: timestamp,
  };
  return threads.map((t) =>
    t.id === threadId
      ? {
          ...t,
          updatedAt: timestamp,
          comments: [...t.comments, comment],
        }
      : t,
  );
}

export function toggleDiscussionResolved(
  threads: readonly DiscussionThread[],
  threadId: string,
  now?: string,
): DiscussionThread[] {
  const timestamp = now ?? new Date().toISOString();
  return threads.map((t) => {
    if (t.id !== threadId) return t;
    if (t.status === "resolved") {
      const { resolvedAt: _removed, ...rest } = t;
      return {
        ...rest,
        status: "open",
        updatedAt: timestamp,
      };
    }
    return {
      ...t,
      status: "resolved",
      resolvedAt: timestamp,
      updatedAt: timestamp,
    };
  });
}

export function deleteDiscussionThread(
  threads: readonly DiscussionThread[],
  threadId: string,
): DiscussionThread[] {
  return threads.filter((t) => t.id !== threadId);
}

export function deleteDiscussionComment(
  threads: readonly DiscussionThread[],
  threadId: string,
  commentId: string,
): DiscussionThread[] {
  return threads.map((t) =>
    t.id === threadId
      ? {
          ...t,
          comments: t.comments.filter((c) => c.id !== commentId),
        }
      : t,
  );
}

export function formatAnnotationMentionToken(dim: Dimension): string {
  const kind = getAnnotationKind(dim);
  const cleanName = dim.name.trim().replace(/\s+/g, "");
  if (kind === "point") {
    return `@Pt:${cleanName || dim.id.slice(-4)}`;
  }
  if (kind === "datum") {
    return `@Datum:${cleanName || dim.id.slice(-4)}`;
  }
  if (kind === "note") {
    return `@Note:${cleanName || dim.balloonNumber || dim.id.slice(-4)}`;
  }
  if (cleanName) {
    return cleanName.startsWith("#") ? `@${cleanName}` : `@#${cleanName}`;
  }
  if (dim.balloonNumber > 0) {
    return `@#${dim.balloonNumber}`;
  }
  return `@${dim.id.slice(-4)}`;
}

export function buildMentionCandidates(params: {
  pageCount: number;
  pageGrids?: readonly PageGridConfig[];
  dimensions: readonly Dimension[];
}): DiscussionMentionCandidate[] {
  const out: DiscussionMentionCandidate[] = [];
  const totalPages = Math.max(0, Math.floor(params.pageCount));

  // 1. Pages
  for (let p = 1; p <= totalPages; p += 1) {
    const token = `@P${p}`;
    out.push({
      token,
      kind: "page",
      page: p,
      label: `P${p}`,
      subtitle: `Page ${p}`,
      searchText: `p${p} page ${p}`.toLowerCase(),
    });
  }

  // 2. Grid cells (for pages with grids)
  const sortedGrids = [...(params.pageGrids ?? [])].sort(
    (a, b) => a.page - b.page,
  );
  for (const grid of sortedGrids) {
    const cells = getGridCells(grid);
    for (const cell of cells) {
      const token = `@P${grid.page}-${cell.zone}`;
      out.push({
        token,
        kind: "grid",
        page: grid.page,
        zone: cell.zone,
        label: `P${grid.page}-${cell.zone}`,
        subtitle: `Page ${grid.page} · Grid ${cell.zone}`,
        searchText: `p${grid.page}-${cell.zone} ${cell.zone} grid page ${grid.page}`.toLowerCase(),
      });
    }
  }

  // 3. Annotations
  for (const dim of params.dimensions) {
    const token = formatAnnotationMentionToken(dim);
    const page = getAnnotationPage(dim);
    const loc = dim.marker
      ? formatMarkerLocation(dim.marker, params.pageGrids)
      : page
        ? `P${page}`
        : "";
    const valuePart = dim.nominal
      ? `${dim.nominal}${dim.unit ? ` ${dim.unit}` : ""}`
      : dim.gdt?.tolerance
        ? `${dim.gdt.symbol} ${dim.gdt.tolerance}`
        : dim.name;
    const subtitleParts = [
      dim.name && dim.name !== valuePart ? dim.name : "",
      valuePart,
      loc,
    ].filter(Boolean);
    out.push({
      token,
      kind: "annotation",
      page: page ?? undefined,
      dimensionId: dim.id,
      label: token.slice(1),
      subtitle: subtitleParts.join(" · "),
      searchText: `${token} ${dim.name} ${dim.nominal} ${dim.notes} ${loc}`.toLowerCase(),
    });
  }

  return out;
}

export function filterMentionCandidates(
  candidates: readonly DiscussionMentionCandidate[],
  query: string,
  limit = 24,
): DiscussionMentionCandidate[] {
  const q = query.trim().toLowerCase();
  if (!q) return candidates.slice(0, limit);
  const scored: Array<{ cand: DiscussionMentionCandidate; score: number }> = [];
  for (const c of candidates) {
    const tokLower = c.token.toLowerCase();
    const bareTok = tokLower.replace(/^@#?/, "");
    if (bareTok === q || tokLower === `@${q}`) {
      scored.push({ cand: c, score: 0 });
    } else if (bareTok.startsWith(q) || tokLower.startsWith(`@${q}`)) {
      scored.push({ cand: c, score: 1 });
    } else if (tokLower.includes(q)) {
      scored.push({ cand: c, score: 2 });
    } else if (c.searchText.includes(q)) {
      scored.push({ cand: c, score: 3 });
    }
  }
  scored.sort((a, b) => a.score - b.score);
  return scored.slice(0, limit).map((s) => s.cand);
}

/**
 * Detects an active `@query` immediately preceding `cursorPos`.
 * Returns null if cursor is not inside a mention trigger (or `@` is part of an email).
 */
export function extractActiveMentionQuery(
  text: string,
  cursorPos: number,
): { startIndex: number; query: string } | null {
  const clamped = Math.max(0, Math.min(cursorPos, text.length));
  const before = text.slice(0, clamped);
  const match = /(^|[\s([（【])@([^\s@]*)$/.exec(before);
  if (!match) return null;
  const startIndex = before.length - match[2].length - 1;
  return { startIndex, query: match[2] };
}

export function insertMentionToken(
  text: string,
  cursorPos: number,
  startIndex: number,
  token: string,
): { nextText: string; nextCursorPos: number } {
  const before = text.slice(0, startIndex);
  const after = text.slice(cursorPos);
  const spacer = after.startsWith(" ") ? "" : " ";
  const nextText = `${before}${token}${spacer}${after}`;
  const nextCursorPos = before.length + token.length + spacer.length;
  return { nextText, nextCursorPos };
}

export function parseDiscussionSegments(
  content: string,
  mentions: readonly DiscussionMention[] | undefined,
  context: {
    pageCount: number;
    pageGrids?: readonly PageGridConfig[];
    dimensions: readonly Dimension[];
  },
): DiscussionSegment[] {
  if (!content) return [];

  // Build lookup map: live candidates first, then recorded mentions (without letting
  // stale/missing annotation dimensionIds overwrite valid live candidates).
  const byToken = new Map<string, DiscussionMention>();
  const liveDimIds = new Set(context.dimensions.map((d) => d.id));
  const candidates = buildMentionCandidates(context);
  for (const c of candidates) {
    if (!byToken.has(c.token.toLowerCase())) {
      byToken.set(c.token.toLowerCase(), {
        token: c.token,
        kind: c.kind,
        page: c.page,
        zone: c.zone,
        dimensionId: c.dimensionId,
        label: c.label,
      });
    }
  }
  for (const m of mentions ?? []) {
    const key = m.token.toLowerCase();
    if (m.kind === "annotation") {
      const hasLiveId = Boolean(m.dimensionId && liveDimIds.has(m.dimensionId));
      if (!hasLiveId && byToken.has(key)) {
        continue;
      }
    }
    byToken.set(key, m);
  }

  const segments: DiscussionSegment[] = [];
  const tokenRegex = /@[A-Za-z0-9#._:-]+/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;

  while ((match = tokenRegex.exec(content)) !== null) {
    const raw = match[0];
    const start = match.index;
    // Skip email-like occurrences where @ is preceded by an alphanumeric character
    if (start > 0 && /[A-Za-z0-9]/.test(content[start - 1])) {
      continue;
    }
    // Strip trailing punctuation if any (e.g. "@P1-A1." -> "@P1-A1")
    const cleaned = raw.replace(/[.,;:!?]+$/, "");
    const resolved = byToken.get(cleaned.toLowerCase()) ?? inferMention(cleaned, context);
    if (!resolved) continue;

    if (start > lastIndex) {
      segments.push({ type: "text", text: content.slice(lastIndex, start) });
    }
    segments.push({ type: "mention", text: cleaned, mention: resolved });
    lastIndex = start + cleaned.length;
  }

  if (lastIndex < content.length) {
    segments.push({ type: "text", text: content.slice(lastIndex) });
  }
  return segments;
}

function inferMention(
  token: string,
  context: { pageCount: number },
): DiscussionMention | null {
  const gridMatch = /^@P(\d+)-([A-Za-z]+\d+)$/i.exec(token);
  if (gridMatch) {
    const page = Number.parseInt(gridMatch[1], 10);
    const zone = gridMatch[2].toUpperCase();
    if (page >= 1 && (context.pageCount === 0 || page <= context.pageCount)) {
      return {
        token: `@P${page}-${zone}`,
        kind: "grid",
        page,
        zone,
        label: `P${page}-${zone}`,
      };
    }
  }
  const pageMatch = /^@P(\d+)$/i.exec(token);
  if (pageMatch) {
    const page = Number.parseInt(pageMatch[1], 10);
    if (page >= 1 && (context.pageCount === 0 || page <= context.pageCount)) {
      return {
        token: `@P${page}`,
        kind: "page",
        page,
        label: `P${page}`,
      };
    }
  }
  return null;
}

export function getMentionKindTone(kind: DiscussionMentionKind): string {
  switch (kind) {
    case "page":
      return "border-neutral-600/80 bg-neutral-800/80 text-neutral-200 hover:border-neutral-400";
    case "grid":
      return "border-amber-500/40 bg-amber-500/15 text-amber-300 hover:border-amber-400";
    case "annotation":
      return "border-blue-500/40 bg-blue-500/15 text-blue-300 hover:border-blue-400";
  }
}

function stripMentionCode(value: string): string {
  return value.trim().replace(/^@?#?/, "").toLowerCase();
}

/**
 * Resolves an annotation discussion mention to a live Dimension using:
 * (a) exact dimensionId, (b) normalized mention token, or (c) stripped code/label.
 */
export function resolveDiscussionMentionDimension(
  mention: DiscussionMention,
  dimensions: readonly Dimension[],
): Dimension | null {
  if (mention.kind !== "annotation") return null;

  if (mention.dimensionId) {
    const exact = dimensions.find((d) => d.id === mention.dimensionId);
    if (exact) return exact;
  }

  const normalizedToken = mention.token.trim().toLowerCase();
  if (normalizedToken) {
    const byToken = dimensions.find(
      (d) => formatAnnotationMentionToken(d).toLowerCase() === normalizedToken,
    );
    if (byToken) return byToken;
  }

  const candidateCodes = [
    mention.token ? stripMentionCode(mention.token) : "",
    mention.label ? stripMentionCode(mention.label) : "",
  ].filter(Boolean);

  for (const code of candidateCodes) {
    const matched = dimensions.find((d) => {
      const dimName = d.name.trim().replace(/^#/, "").toLowerCase();
      if (dimName && dimName === code) return true;
      if (d.balloonNumber > 0 && String(d.balloonNumber).toLowerCase() === code) {
        return true;
      }
      return false;
    });
    if (matched) return matched;
  }

  return null;
}

function remapMentionList(
  mentions: readonly DiscussionMention[] | undefined,
  dimIdMap: ReadonlyMap<string, string>,
): DiscussionMention[] | undefined {
  if (!mentions) return undefined;
  return mentions.map((m) => {
    if (m.kind === "annotation" && m.dimensionId) {
      const nextId = dimIdMap.get(m.dimensionId);
      if (nextId) {
        return { ...m, dimensionId: nextId };
      }
    }
    return { ...m };
  });
}

/**
 * Remaps annotation mention dimensionIds across threads and comments using dimIdMap.
 */
export function remapDiscussionMentions(
  discussions: readonly DiscussionThread[],
  dimIdMap: ReadonlyMap<string, string>,
): DiscussionThread[] {
  return discussions.map((thread) => ({
    ...thread,
    mentions: remapMentionList(thread.mentions, dimIdMap),
    comments: thread.comments.map((comment) => ({
      ...comment,
      mentions: remapMentionList(comment.mentions, dimIdMap),
    })),
  }));
}

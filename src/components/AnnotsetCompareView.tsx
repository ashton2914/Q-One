import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  Check,
  ChevronDown,
  GitCompareArrows,
  Lock,
  MapPin,
  Star,
  Unlock,
  X,
} from "lucide-react";
import type { Dimension } from "../types/project";
import { GDT_SYMBOL_OPTIONS, getAnnotationKind } from "../lib/annotations";
import {
  buildAnnotsetComparison,
  groupCompareAnnotsetOptions,
  type CompareDiffRow,
  type CompareDiffStatus,
  type CompareDrawingGroup,
} from "../lib/annotsetCompare";
import { FloatingMenu } from "./ui";
import { computeHighlightUnionRegion } from "../lib/viewerState";
import { useI18n } from "../contexts/I18nContext";
import type { Translator } from "../lib/i18n";
import {
  PdfViewer,
  type CompareAnnotsetOption,
  type ScrollToPageRequest,
} from "./PdfViewer";

export interface AnnotsetCompareViewProps {
  baseDrawingId: string;
  baseAnnotsetId: string;
  baseDrawingLabel: string;
  baseAnnotsetLabel: string;
  basePdfBytes: Uint8Array;
  basePageCount: number;
  baseDimensions: Dimension[];
  currentDrawingId: string;
  currentDrawingLabel: string;
  currentAnnotsetLabel: string;
  currentPdfBytes: Uint8Array;
  currentPageCount: number;
  currentDimensions: Dimension[];
  compareOptions: CompareAnnotsetOption[];
  initialScrollTop?: number;
  initialSelectedDimensionId?: string | null;
  initialPdfViewport?: {
    zoom: number;
    scrollLeft: number;
    scrollTop: number;
    page: number;
  } | null;
  onSwitchBaseAnnotset: (drawingId: string, revisionId: string) => void;
  onExit: (scrollTop?: number) => void;
}

const GDT_GLYPH_BY_SYMBOL = new Map(
  GDT_SYMBOL_OPTIONS.map((o) => [o.value, o.glyph]),
);

function formatLinearValue(dim: Dimension): string {
  const qty = dim.quantity && dim.quantity > 1 ? `${dim.quantity}X ` : "";
  const nom = dim.nominal.trim() || "—";
  const up = dim.upperTol.trim();
  const lo = dim.lowerTol.trim();
  let tol = "";
  if (up && lo) {
    const upClean = up.replace(/^\+/, "");
    const loClean = lo.replace(/^[-−–]/, "");
    if (upClean === loClean) {
      tol = ` ±${upClean}`;
    } else {
      tol = ` +${upClean} / −${loClean}`;
    }
  } else if (up) {
    tol = ` +${up.replace(/^\+/, "")}`;
  } else if (lo) {
    tol = ` −${lo.replace(/^[-−–]/, "")}`;
  }
  const unit = dim.unit.trim() ? ` ${dim.unit.trim()}` : "";
  return `${qty}${nom}${tol}${unit}`;
}

function getKindBadge(
  dim: Dimension,
  t: Translator,
): { label: string; className: string } {
  const kind = getAnnotationKind(dim);
  switch (kind) {
    case "linear":
      return {
        label: t("compare.kindLinear"),
        className:
          "border-emerald-500/35 bg-emerald-500/10 text-emerald-300",
      };
    case "gdt":
      return {
        label: "GD&T",
        className: "border-cyan-500/35 bg-cyan-500/10 text-cyan-300",
      };
    case "requirement":
      return {
        label: t("compare.kindRequirement"),
        className: "border-neutral-600 bg-neutral-800 text-neutral-300",
      };
    case "note":
      return {
        label: t("compare.kindNote"),
        className: "border-sky-500/35 bg-sky-500/10 text-sky-300",
      };
    case "point":
      return {
        label: t("compare.kindPoint"),
        className: "border-purple-500/35 bg-purple-500/10 text-purple-300",
      };
    case "datum":
      return {
        label: t("compare.kindDatum"),
        className: "border-amber-500/35 bg-amber-500/10 text-amber-300",
      };
  }
}

function getCardToneClass(
  status: CompareDiffStatus,
  side: "base" | "current",
  isSelected: boolean,
): string {
  const selectionRing = isSelected
    ? " ring-1 ring-blue-400/90 border-blue-400"
    : "";
  if (status === "modified") {
    return `border-amber-500/50 bg-amber-500/10 hover:bg-amber-500/15${selectionRing}`;
  }
  if (status === "added" && side === "current") {
    return `border-emerald-500/50 bg-emerald-500/10 hover:bg-emerald-500/15${selectionRing}`;
  }
  if (status === "removed" && side === "base") {
    return `border-rose-500/50 bg-rose-500/10 hover:bg-rose-500/15${selectionRing}`;
  }
  return `border-neutral-800 bg-neutral-900/50 hover:border-neutral-700 hover:bg-neutral-900/80${selectionRing}`;
}

function normalizeLinkName(name: string): string {
  return name.replace(/[–—−]/g, "-").replace(/\s+/g, "").trim().toUpperCase();
}

function buildScrollRequestForDimension(
  dim: Dimension,
  byId: ReadonlyMap<string, Dimension>,
  key: number,
): ScrollToPageRequest | null {
  const m = dim.marker;
  if (!m) return null;
  const linkedSamePageMarkers: Array<{
    x: number;
    y: number;
    width: number;
    height: number;
  }> = [];
  for (const pid of dim.linkedPointIds ?? []) {
    const pt = byId.get(pid);
    if (pt?.marker && pt.marker.page === m.page) {
      linkedSamePageMarkers.push(pt.marker);
    }
  }
  for (const nid of dim.linkedNoteIds ?? []) {
    const nt = byId.get(nid);
    if (nt?.marker && nt.marker.page === m.page) {
      linkedSamePageMarkers.push(nt.marker);
    }
  }
  if (linkedSamePageMarkers.length === 0) {
    return { page: m.page, marker: m, key };
  }
  const union = computeHighlightUnionRegion(m, linkedSamePageMarkers);
  return {
    page: m.page,
    marker: {
      ...m,
      x: union.x,
      y: union.y,
      width: union.width,
      height: union.height,
    },
    key,
  };
}

interface DiffCardProps {
  dim: Dimension | null;
  partnerDim: Dimension | null;
  dimById: ReadonlyMap<string, Dimension>;
  partnerById: ReadonlyMap<string, Dimension>;
  status: CompareDiffStatus;
  side: "base" | "current";
  changedFields: string[];
  isSelected: boolean;
  onSelect: () => void;
}

function DiffCard({
  dim,
  partnerDim,
  dimById,
  partnerById,
  status,
  side,
  changedFields,
  isSelected,
  onSelect,
}: DiffCardProps) {
  const { t } = useI18n();

  if (!dim) {
    const emptyTone =
      status === "added"
        ? "border-emerald-500/20 bg-emerald-950/10 text-neutral-600"
        : "border-rose-500/20 bg-rose-950/10 text-neutral-600";
    return (
      <button
        type="button"
        onClick={onSelect}
        className={`flex h-full min-h-[52px] w-full items-center justify-center rounded border border-dashed px-2.5 py-2 text-[10px] font-mono transition-colors ${emptyTone} ${
          isSelected ? "ring-1 ring-blue-400/70" : ""
        }`}
      >
        {status === "added"
          ? t("compare.notInBase")
          : t("compare.removedPlaceholder")}
      </button>
    );
  }

  const kind = getAnnotationKind(dim);
  const badge = getKindBadge(dim, t);
  const pageNum = dim.marker?.page ?? dim.page ?? null;
  const gdtGlyph = dim.gdt
    ? GDT_GLYPH_BY_SYMBOL.get(dim.gdt.symbol) ?? dim.gdt.symbol
    : null;

  return (
    <button
      type="button"
      onClick={onSelect}
      className={`flex h-full w-full flex-col gap-1 rounded border px-2.5 py-2 text-left transition-colors ${getCardToneClass(
        status,
        side,
        isSelected,
      )}`}
    >
      <div className="flex items-center justify-between gap-1.5">
        <div className="flex min-w-0 items-center gap-1.5">
          <span
            className={`shrink-0 rounded border px-1 py-0.5 font-mono text-[9px] font-semibold leading-none ${badge.className}`}
          >
            {badge.label}
          </span>
          {dim.dimensionType && (
            <span className="shrink-0 rounded border border-neutral-700 bg-neutral-800/80 px-1 py-0.5 font-mono text-[9px] text-neutral-300 leading-none">
              {dim.dimensionType}
            </span>
          )}
          <span className="truncate font-mono text-[11px] font-semibold text-neutral-100">
            {dim.name || `#${dim.balloonNumber}`}
          </span>
        </div>
        {pageNum !== null && (
          <span className="inline-flex shrink-0 items-center gap-0.5 font-mono text-[10px] text-emerald-400/90">
            <MapPin className="h-2.5 w-2.5" />P{pageNum}
          </span>
        )}
      </div>

      {kind === "linear" && (
        <div className="font-mono text-[11px] text-neutral-200">
          {formatLinearValue(dim)}
        </div>
      )}

      {kind === "gdt" && dim.gdt && (
        <div className="flex flex-wrap items-center gap-1 font-mono text-[11px] text-neutral-100">
          {dim.quantity && dim.quantity > 1 && (
            <span className="text-neutral-300">{dim.quantity}X</span>
          )}
          <span className="inline-flex items-center divide-x divide-neutral-700 rounded border border-neutral-700 bg-neutral-950/70 text-[10px]">
            <span className="px-1.5 py-0.5 text-cyan-300">{gdtGlyph}</span>
            <span className="px-1.5 py-0.5">
              {dim.gdt.diameterZone ? "Ø" : ""}
              {dim.gdt.tolerance || "—"}
              {dim.gdt.materialCondition ? ` (${dim.gdt.materialCondition})` : ""}
            </span>
            {dim.gdt.datums
              .filter((d) => d.datum.trim())
              .map((d, idx) => (
                <span key={idx} className="px-1.5 py-0.5 text-amber-300">
                  {d.datum}
                  {d.materialCondition ? `(${d.materialCondition})` : ""}
                </span>
              ))}
          </span>
        </div>
      )}

      {kind === "point" && dim.point && (
        <div className="flex flex-wrap items-center gap-2 font-mono text-[10px] text-neutral-300">
          {dim.point.x && <span>X {dim.point.x}</span>}
          {dim.point.y && <span>Y {dim.point.y}</span>}
          {dim.point.z && <span>Z {dim.point.z}</span>}
          {dim.point.datums && dim.point.datums.length > 0 && (
            <span className="text-amber-300/90">
              [{dim.point.datums.join(", ")}]
            </span>
          )}
        </div>
      )}

      {kind === "requirement" && dim.quantity && dim.quantity > 1 && (
        <div className="font-mono text-[10px] font-semibold text-neutral-300">
          {dim.quantity}X
        </div>
      )}

      {dim.notes && (
        <p
          className={`text-[10px] leading-snug text-neutral-400 ${
            isSelected ? "whitespace-pre-wrap break-words" : "line-clamp-2"
          }`}
        >
          {dim.notes}
        </p>
      )}

      {(() => {
        const linkedPoints = (dim.linkedPointIds ?? [])
          .map((id) => dimById.get(id))
          .filter((d): d is Dimension => Boolean(d));
        const linkedNotes = (dim.linkedNoteIds ?? [])
          .map((id) => dimById.get(id))
          .filter((d): d is Dimension => Boolean(d));
        if (linkedPoints.length === 0 && linkedNotes.length === 0) return null;

        const highlightDiffs = status === "modified" && Boolean(partnerDim);
        const partnerPointNames = highlightDiffs
          ? new Set(
              (partnerDim?.linkedPointIds ?? [])
                .map((id) => partnerById.get(id)?.name ?? "")
                .map(normalizeLinkName)
                .filter(Boolean),
            )
          : null;
        const partnerNoteNames = highlightDiffs
          ? new Set(
              (partnerDim?.linkedNoteIds ?? [])
                .map((id) => partnerById.get(id)?.name ?? "")
                .map(normalizeLinkName)
                .filter(Boolean),
            )
          : null;

        return (
          <div className="mt-0.5 flex flex-wrap items-center gap-1">
            {linkedPoints.map((pt) => {
              const ptPage = pt.marker?.page ?? pt.page ?? null;
              const ptDisplay = `${pt.name || `#${pt.balloonNumber}`}${ptPage !== null ? ` (P${ptPage})` : ""}`;
              const isDiff =
                partnerPointNames !== null &&
                !partnerPointNames.has(normalizeLinkName(pt.name));
              return (
                <span
                  key={pt.id}
                  title={ptDisplay}
                  className={`max-w-full truncate rounded border px-1 py-0.5 font-mono text-[9px] leading-none ${
                    isDiff
                      ? "border-amber-400/80 bg-amber-500/20 text-amber-200"
                      : "border-purple-500/40 bg-purple-500/15 text-purple-200"
                  }`}
                >
                  {ptDisplay}
                </span>
              );
            })}
            {linkedNotes.map((nt) => {
              const isDiff =
                partnerNoteNames !== null &&
                !partnerNoteNames.has(normalizeLinkName(nt.name));
              return (
                <span
                  key={nt.id}
                  className={`rounded border px-1 py-0.5 font-mono text-[9px] leading-none ${
                    isDiff
                      ? "border-amber-400/80 bg-amber-500/20 text-amber-200"
                      : "border-sky-500/40 bg-sky-500/15 text-sky-200"
                  }`}
                >
                  {nt.name || `#${nt.balloonNumber}`}
                </span>
              );
            })}
          </div>
        );
      })()}

      {status === "modified" && side === "current" && changedFields.length > 0 && (
        <div className="mt-0.5 flex flex-wrap items-center gap-1">
          {changedFields.map((field) => (
            <span
              key={field}
              className="rounded border border-amber-500/40 bg-amber-500/15 px-1 py-0.5 font-mono text-[9px] font-medium text-amber-300 leading-none"
            >
              {field}
            </span>
          ))}
        </div>
      )}
    </button>
  );
}

export function AnnotsetCompareView({
  baseDrawingId,
  baseAnnotsetId,
  baseDrawingLabel,
  baseAnnotsetLabel,
  basePdfBytes,
  basePageCount,
  baseDimensions,
  currentDrawingId,
  currentDrawingLabel,
  currentAnnotsetLabel,
  currentPdfBytes,
  currentPageCount,
  currentDimensions,
  compareOptions,
  initialScrollTop = 0,
  initialSelectedDimensionId = null,
  initialPdfViewport = null,
  onSwitchBaseAnnotset,
  onExit,
}: AnnotsetCompareViewProps) {
  const { t } = useI18n();
  const [filterMode, setFilterMode] = useState<"all" | "changes">("all");
  const [syncPdf, setSyncPdf] = useState<boolean>(true);
  const [selectedRowKey, setSelectedRowKey] = useState<string | null>(null);
  const [baseMenuPos, setBaseMenuPos] = useState<{
    x: number;
    y: number;
  } | null>(null);
  const baseDrawingGroups = useMemo<CompareDrawingGroup[]>(
    () => groupCompareAnnotsetOptions(compareOptions),
    [compareOptions],
  );

  useEffect(() => {
    if (!baseMenuPos) return;
    const close = () => setBaseMenuPos(null);
    window.addEventListener("pointerdown", close);
    return () => window.removeEventListener("pointerdown", close);
  }, [baseMenuPos]);

  const initialPage = Math.max(1, initialPdfViewport?.page ?? 1);
  const initialZoom = initialPdfViewport?.zoom ?? 1;
  const initialRestoreState = useMemo(
    () =>
      initialPdfViewport
        ? {
            key: 1,
            zoom: initialPdfViewport.zoom,
            scrollLeft: initialPdfViewport.scrollLeft,
            scrollTop: initialPdfViewport.scrollTop,
            page: initialPdfViewport.page,
          }
        : null,
    // Intentionally capture only the entry snapshot on mount
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );

  // Base PDF viewer state
  const [baseLoadedPageCount, setBaseLoadedPageCount] = useState<number>(
    Math.max(1, basePageCount),
  );
  const [baseCurrentPage, setBaseCurrentPage] = useState<number>(
    Math.min(Math.max(1, basePageCount), initialPage),
  );
  const [baseZoom, setBaseZoom] = useState<number>(initialZoom);
  const [baseFitKey, setBaseFitKey] = useState<number>(
    initialPdfViewport ? 0 : 1,
  );
  const [baseScrollReq, setBaseScrollReq] =
    useState<ScrollToPageRequest | null>(null);
  const [baseExternalSync, setBaseExternalSync] = useState<{
    key: number;
    zoom: number;
    scrollLeft: number;
    scrollTop: number;
  } | null>(null);

  // Current PDF viewer state
  const [currentLoadedPageCount, setCurrentLoadedPageCount] = useState<number>(
    Math.max(1, currentPageCount),
  );
  const [currentCurrentPage, setCurrentCurrentPage] = useState<number>(
    Math.min(Math.max(1, currentPageCount), initialPage),
  );
  const [currentZoom, setCurrentZoom] = useState<number>(initialZoom);
  const [currentFitKey, setCurrentFitKey] = useState<number>(
    initialPdfViewport ? 0 : 1,
  );
  const [currentScrollReq, setCurrentScrollReq] =
    useState<ScrollToPageRequest | null>(null);
  const [currentExternalSync, setCurrentExternalSync] = useState<{
    key: number;
    zoom: number;
    scrollLeft: number;
    scrollTop: number;
  } | null>(null);

  const scrollReqCounterRef = useRef<number>(1);
  const syncCounterRef = useRef<number>(1);
  const suppressSyncUntilRef = useRef<number>(
    initialPdfViewport ? performance.now() + 600 : 0,
  );
  const syncPdfRef = useRef<boolean>(syncPdf);
  syncPdfRef.current = syncPdf;

  const sectionRefs = useRef<Map<number, HTMLDivElement>>(new Map());
  const rowRefs = useRef<Map<string, HTMLDivElement>>(new Map());
  const listScrollRef = useRef<HTMLDivElement | null>(null);
  const currentListScrollTopRef = useRef<number>(initialScrollTop);
  const didRestoreInitialScrollRef = useRef<boolean>(false);

  const handleExit = useCallback(() => {
    onExit(filterMode === "all" ? currentListScrollTopRef.current : undefined);
  }, [onExit, filterMode]);

  // Restore initial dimension list scroll position on entering Compare mode
  useLayoutEffect(() => {
    if (didRestoreInitialScrollRef.current) return;
    const el = listScrollRef.current;
    if (!el) return;
    didRestoreInitialScrollRef.current = true;
    const targetTop = Math.max(0, initialScrollTop);
    el.scrollTop = targetTop;
    currentListScrollTopRef.current = el.scrollTop;
  }, [initialScrollTop]);

  const prevBaseIdentityRef = useRef<string>(
    `${baseDrawingId}::${baseAnnotsetId}`,
  );
  // Reset Base viewer page count & fit only when user switches base drawing/review after mount
  useEffect(() => {
    const nextIdentity = `${baseDrawingId}::${baseAnnotsetId}`;
    if (prevBaseIdentityRef.current === nextIdentity) return;
    prevBaseIdentityRef.current = nextIdentity;
    setBaseLoadedPageCount(Math.max(1, basePageCount));
    setBaseCurrentPage(1);
    setBaseFitKey((k) => k + 1);
    setSelectedRowKey(null);
  }, [baseDrawingId, baseAnnotsetId, basePageCount]);

  // Escape or L exits compare mode when not typing in a form element
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.isComposing || e.metaKey || e.ctrlKey || e.altKey) return;
      if (baseMenuPos && e.key === "Escape") {
        e.preventDefault();
        setBaseMenuPos(null);
        return;
      }
      const isExitKey = e.key === "Escape" || e.key.toLowerCase() === "l";
      if (!isExitKey) return;
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName?.toUpperCase() ?? "";
      if (
        tag === "INPUT" ||
        tag === "TEXTAREA" ||
        tag === "SELECT" ||
        target?.isContentEditable
      ) {
        return;
      }
      e.preventDefault();
      handleExit();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [handleExit, baseMenuPos]);

  // Canonical sort + uncollapsed flat 1-to-1 diff
  const comparison = useMemo(
    () => buildAnnotsetComparison(baseDimensions, currentDimensions),
    [baseDimensions, currentDimensions],
  );

  const baseById = useMemo(
    () => new Map(baseDimensions.map((d) => [d.id, d])),
    [baseDimensions],
  );
  const currentById = useMemo(
    () => new Map(currentDimensions.map((d) => [d.id, d])),
    [currentDimensions],
  );

  const visibleRows = useMemo(
    () =>
      filterMode === "changes"
        ? comparison.rows.filter((r) => r.status !== "same")
        : comparison.rows,
    [comparison.rows, filterMode],
  );

  const rowByKey = useMemo(
    () => new Map(comparison.rows.map((r) => [r.rowKey, r])),
    [comparison.rows],
  );

  const rowKeyByBaseDimId = useMemo(() => {
    const map = new Map<string, string>();
    for (const r of comparison.rows) {
      if (r.base) map.set(r.base.id, r.rowKey);
    }
    return map;
  }, [comparison.rows]);

  const rowKeyByCurrentDimId = useMemo(() => {
    const map = new Map<string, string>();
    for (const r of comparison.rows) {
      if (r.current) map.set(r.current.id, r.rowKey);
    }
    return map;
  }, [comparison.rows]);

  // Preserve initial selection when entering Compare mode
  useEffect(() => {
    if (!initialSelectedDimensionId) return;
    const key = rowKeyByCurrentDimId.get(initialSelectedDimensionId);
    if (key) {
      setSelectedRowKey((prev) => prev ?? key);
    }
  }, [initialSelectedDimensionId, rowKeyByCurrentDimId]);

  const selectedRow = selectedRowKey
    ? (rowByKey.get(selectedRowKey) ?? null)
    : null;

  // Build shared page navigation rail items (G + P1..maxPages + U)
  const totalPages = Math.max(
    1,
    baseLoadedPageCount,
    currentLoadedPageCount,
  );

  const pageStats = useMemo(() => {
    const stats = new Map<
      number,
      { total: number; modified: number; added: number; removed: number }
    >();
    for (const row of comparison.rows) {
      const entry = stats.get(row.sectionPage) ?? {
        total: 0,
        modified: 0,
        added: 0,
        removed: 0,
      };
      entry.total += 1;
      if (row.status === "modified") entry.modified += 1;
      if (row.status === "added") entry.added += 1;
      if (row.status === "removed") entry.removed += 1;
      stats.set(row.sectionPage, entry);
    }
    return stats;
  }, [comparison.rows]);

  const navSections = useMemo(() => {
    const items: Array<{ page: number; label: string }> = [];
    if ((pageStats.get(0)?.total ?? 0) > 0) {
      items.push({ page: 0, label: "G" });
    }
    for (let p = 1; p <= totalPages; p++) {
      items.push({ page: p, label: `P${p}` });
    }
    if ((pageStats.get(-1)?.total ?? 0) > 0) {
      items.push({ page: -1, label: "U" });
    }
    return items;
  }, [pageStats, totalPages]);

  // Flatten visible rows into grid items (section headers + diff rows)
  const gridItems = useMemo(() => {
    const items: Array<
      | { type: "header"; sectionPage: number; count: number; diffCount: number }
      | { type: "row"; row: CompareDiffRow }
    > = [];
    let lastSection: number | null = null;
    for (const row of visibleRows) {
      if (row.sectionPage !== lastSection) {
        const s = pageStats.get(row.sectionPage);
        items.push({
          type: "header",
          sectionPage: row.sectionPage,
          count: s?.total ?? 0,
          diffCount: (s?.modified ?? 0) + (s?.added ?? 0) + (s?.removed ?? 0),
        });
        lastSection = row.sectionPage;
      }
      items.push({ type: "row", row });
    }
    return items;
  }, [visibleRows, pageStats]);

  // Locked selection handler: highlights & centers both PDFs simultaneously
  // (auto-zoom union includes linked Points & Notes on the same page)
  const handleSelectRow = useCallback(
    (row: CompareDiffRow, scrollListIntoView = false) => {
      setSelectedRowKey(row.rowKey);
      // Suppress PDF viewport echo during programmatic marker centering
      suppressSyncUntilRef.current = performance.now() + 450;

      if (row.base?.marker) {
        scrollReqCounterRef.current += 1;
        const req = buildScrollRequestForDimension(
          row.base,
          baseById,
          scrollReqCounterRef.current,
        );
        if (req) setBaseScrollReq(req);
      } else if (row.sectionPage > 0 && row.sectionPage <= baseLoadedPageCount) {
        scrollReqCounterRef.current += 1;
        setBaseScrollReq({
          page: row.sectionPage,
          key: scrollReqCounterRef.current,
        });
      }

      if (row.current?.marker) {
        scrollReqCounterRef.current += 1;
        const req = buildScrollRequestForDimension(
          row.current,
          currentById,
          scrollReqCounterRef.current,
        );
        if (req) setCurrentScrollReq(req);
      } else if (
        row.sectionPage > 0 &&
        row.sectionPage <= currentLoadedPageCount
      ) {
        scrollReqCounterRef.current += 1;
        setCurrentScrollReq({
          page: row.sectionPage,
          key: scrollReqCounterRef.current,
        });
      }

      if (scrollListIntoView) {
        const el = rowRefs.current.get(row.rowKey);
        el?.scrollIntoView({ behavior: "smooth", block: "nearest" });
      }
    },
    [baseById, currentById, baseLoadedPageCount, currentLoadedPageCount],
  );

  const handleSelectBasePdfDim = useCallback(
    (dimId: string) => {
      const rowKey = rowKeyByBaseDimId.get(dimId);
      if (!rowKey) return;
      const row = rowByKey.get(rowKey);
      if (row) handleSelectRow(row, true);
    },
    [rowKeyByBaseDimId, rowByKey, handleSelectRow],
  );

  const handleSelectCurrentPdfDim = useCallback(
    (dimId: string) => {
      const rowKey = rowKeyByCurrentDimId.get(dimId);
      if (!rowKey) return;
      const row = rowByKey.get(rowKey);
      if (row) handleSelectRow(row, true);
    },
    [rowKeyByCurrentDimId, rowByKey, handleSelectRow],
  );

  const handleJumpSharedPage = useCallback(
    (page: number) => {
      const sectionEl = sectionRefs.current.get(page);
      if (sectionEl) {
        sectionEl.scrollIntoView({ behavior: "smooth", block: "start" });
      }
      if (page > 0) {
        suppressSyncUntilRef.current = performance.now() + 450;
        if (page <= baseLoadedPageCount) {
          scrollReqCounterRef.current += 1;
          setBaseScrollReq({ page, key: scrollReqCounterRef.current });
        }
        if (page <= currentLoadedPageCount) {
          scrollReqCounterRef.current += 1;
          setCurrentScrollReq({ page, key: scrollReqCounterRef.current });
        }
      }
    },
    [baseLoadedPageCount, currentLoadedPageCount],
  );

  // Sync PDF viewport handlers (locked <-> unlocked)
  const handleBaseViewportChange = useCallback(
    (state: {
      zoom: number;
      scrollLeft: number;
      scrollTop: number;
      page: number;
    }) => {
      if (!syncPdfRef.current) return;
      if (performance.now() < suppressSyncUntilRef.current) return;
      syncCounterRef.current += 1;
      setCurrentExternalSync({
        key: syncCounterRef.current,
        zoom: state.zoom,
        scrollLeft: state.scrollLeft,
        scrollTop: state.scrollTop,
      });
    },
    [],
  );

  const handleCurrentViewportChange = useCallback(
    (state: {
      zoom: number;
      scrollLeft: number;
      scrollTop: number;
      page: number;
    }) => {
      if (!syncPdfRef.current) return;
      if (performance.now() < suppressSyncUntilRef.current) return;
      syncCounterRef.current += 1;
      setBaseExternalSync({
        key: syncCounterRef.current,
        zoom: state.zoom,
        scrollLeft: state.scrollLeft,
        scrollTop: state.scrollTop,
      });
    },
    [],
  );

  const handleBasePageCountLoaded = useCallback((count: number) => {
    setBaseLoadedPageCount(Math.max(1, count));
  }, []);

  const handleCurrentPageCountLoaded = useCallback((count: number) => {
    setCurrentLoadedPageCount(Math.max(1, count));
  }, []);

  const noop = useCallback(() => {}, []);

  const sectionLabel = (page: number) => {
    if (page === 0) return t("compare.sectionDatums");
    if (page === -1) return t("compare.sectionUnassigned");
    return t("compare.sectionPage", { page });
  };

  const totalGridRows = Math.max(1, gridItems.length);

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-hidden bg-neutral-950 text-neutral-100">
      {/* Top Compare Header Bar */}
      <header className="flex h-11 shrink-0 items-center justify-between gap-3 border-b border-neutral-800 bg-neutral-950 px-3">
        {/* Left: Base Review selector vs Current Review */}
        <div className="flex min-w-0 items-center gap-2">
          <span className="inline-flex shrink-0 items-center gap-1.5 rounded border border-blue-500/40 bg-blue-500/15 px-2 py-0.5 text-[11px] font-semibold text-blue-200">
            <GitCompareArrows className="h-3.5 w-3.5" />
            {t("compare.badgeCompare")}
          </span>

          <div className="flex min-w-0 items-center gap-1.5 text-xs">
            <span className="shrink-0 text-[10px] font-medium uppercase tracking-wider text-neutral-500">
              {t("compare.baseLabel")}
            </span>
            <button
              type="button"
              aria-label={t("compare.selectBaseAnnotsetAria")}
              aria-expanded={Boolean(baseMenuPos)}
              onClick={(e) => {
                e.stopPropagation();
                if (baseMenuPos) {
                  setBaseMenuPos(null);
                } else {
                  const rect = e.currentTarget.getBoundingClientRect();
                  setBaseMenuPos({ x: rect.left, y: rect.bottom + 6 });
                }
              }}
              className={`inline-flex max-w-[260px] items-center gap-1.5 rounded border px-2 py-1 font-mono text-[11px] transition-colors focus:outline-none ${
                baseMenuPos
                  ? "border-blue-500 bg-neutral-900 text-neutral-100"
                  : "border-neutral-700 bg-neutral-900 text-neutral-100 hover:border-neutral-600"
              }`}
            >
              <span className="min-w-0 truncate">
                {baseDrawingLabel} · {baseAnnotsetLabel}
              </span>
              <ChevronDown className="h-3 w-3 shrink-0 text-neutral-400" />
            </button>
            {baseMenuPos && (
              <FloatingMenu
                x={baseMenuPos.x}
                y={baseMenuPos.y}
                role="menu"
                aria-label={t("compare.selectBaseAnnotsetAria")}
                onPointerDown={(e) => e.stopPropagation()}
                className="w-80 rounded-md border border-neutral-700 bg-neutral-950/95 p-1.5 text-xs text-neutral-200 shadow-2xl backdrop-blur-md"
              >
                <div className="mb-1 flex items-center justify-between border-b border-neutral-800 px-2 py-1.5">
                  <span className="text-[10px] font-semibold uppercase tracking-wider text-neutral-400">
                    {t("viewer.compareMenuHeading")}
                  </span>
                  <span className="font-mono text-[10px] text-neutral-500">
                    {compareOptions.length}
                  </span>
                </div>
                {baseDrawingGroups.length === 0 ? (
                  <div className="px-2.5 py-3 text-[11px] leading-relaxed text-neutral-500">
                    {t("viewer.compareEmpty")}
                  </div>
                ) : (
                  <div className="flex max-h-72 flex-col gap-1.5 overflow-y-auto py-0.5">
                    {baseDrawingGroups.map((group) => (
                      <div
                        key={group.drawingId}
                        className="rounded border border-neutral-800/80 bg-neutral-900/40 p-1"
                      >
                        <div className="px-1.5 py-1">
                          <div className="flex items-center justify-between gap-1.5">
                            <span className="min-w-0 truncate font-mono text-[11px] font-semibold text-neutral-100">
                              {group.versionLabel}
                            </span>
                            <div className="flex shrink-0 items-center gap-1">
                              {group.isLatestDrawing && (
                                <span className="inline-flex items-center gap-0.5 rounded-full bg-amber-500/15 px-1.5 py-[1px] text-[9px] font-medium text-amber-300 ring-1 ring-amber-500/40">
                                  <Star className="h-2.5 w-2.5 fill-amber-400 text-amber-400" />
                                  {t("drawings.latest")}
                                </span>
                              )}
                              {group.isCurrentDrawing && (
                                <span className="inline-flex items-center rounded-full bg-neutral-800 px-1.5 py-[1px] text-[9px] font-medium text-neutral-300 ring-1 ring-neutral-700">
                                  {t("compare.currentLabel")}
                                </span>
                              )}
                            </div>
                          </div>
                          {group.drawingVersion && (
                            <div
                              title={group.filename}
                              className="mt-0.5 truncate font-mono text-[10px] text-neutral-500"
                            >
                              {group.filename}
                            </div>
                          )}
                        </div>
                        <div className="mt-0.5 flex flex-col gap-0.5 pl-2">
                          {group.annotsets.map((opt) => {
                            const isSelected =
                              opt.drawingId === baseDrawingId &&
                              opt.annotsetId === baseAnnotsetId;
                            return (
                              <button
                                key={`${opt.drawingId}::${opt.annotsetId}`}
                                type="button"
                                role="menuitemradio"
                                aria-checked={isSelected}
                                onClick={() => {
                                  setBaseMenuPos(null);
                                  if (!isSelected) {
                                    onSwitchBaseAnnotset(
                                      opt.drawingId,
                                      opt.annotsetId,
                                    );
                                  }
                                }}
                                className={`flex w-full items-center justify-between gap-2 rounded px-2 py-1.5 text-left transition-colors ${
                                  isSelected
                                    ? "bg-blue-600/20 text-blue-100 ring-1 ring-blue-500/40"
                                    : "hover:bg-neutral-800"
                                }`}
                              >
                                <span className="flex min-w-0 flex-1 items-center gap-1.5">
                                  {isSelected && (
                                    <Check className="h-3 w-3 shrink-0 text-blue-400" />
                                  )}
                                  <span className="min-w-0 truncate text-[11px] text-neutral-200">
                                    {opt.annotsetLabel}
                                  </span>
                                </span>
                                <span className="shrink-0 rounded bg-neutral-900 px-1.5 py-0.5 font-mono text-[10px] text-neutral-400 ring-1 ring-neutral-800">
                                  {opt.annotationCount}
                                </span>
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </FloatingMenu>
            )}

            <span className="shrink-0 font-mono text-[11px] text-neutral-500">
              →
            </span>

            <span className="shrink-0 text-[10px] font-medium uppercase tracking-wider text-neutral-500">
              {t("compare.currentLabel")}
            </span>
            <span className="truncate rounded border border-neutral-800 bg-neutral-900/80 px-2 py-1 font-mono text-[11px] text-neutral-200">
              {currentDrawingLabel} · {currentAnnotsetLabel}
            </span>
          </div>
        </div>

        {/* Center: Diff Summary & Filter */}
        <div className="flex shrink-0 items-center gap-2">
          <div className="flex items-center gap-1.5 font-mono text-[11px]">
            <span
              title={t("compare.addedInCurrent")}
              className="rounded border border-emerald-500/40 bg-emerald-500/10 px-1.5 py-0.5 text-emerald-300"
            >
              +{comparison.summary.added}
            </span>
            <span
              title={t("compare.modifiedBetween")}
              className="rounded border border-amber-500/40 bg-amber-500/10 px-1.5 py-0.5 text-amber-300"
            >
              ~{comparison.summary.modified}
            </span>
            <span
              title={t("compare.removedFromBase")}
              className="rounded border border-rose-500/40 bg-rose-500/10 px-1.5 py-0.5 text-rose-300"
            >
              -{comparison.summary.removed}
            </span>
            <span
              title={t("compare.unchanged")}
              className="rounded border border-neutral-800 bg-neutral-900 px-1.5 py-0.5 text-neutral-400"
            >
              ={comparison.summary.same}
            </span>
          </div>

          <div
            role="group"
            aria-label={t("compare.filterDiffRowsAria")}
            className="flex items-center rounded bg-neutral-900 p-0.5 ring-1 ring-neutral-800"
          >
            <button
              type="button"
              onClick={() => setFilterMode("all")}
              className={`rounded px-2 py-0.5 text-[11px] font-medium transition-colors ${
                filterMode === "all"
                  ? "bg-neutral-700 text-white"
                  : "text-neutral-400 hover:text-neutral-200"
              }`}
            >
              {t("compare.filterAll")}
            </button>
            <button
              type="button"
              onClick={() => setFilterMode("changes")}
              className={`rounded px-2 py-0.5 text-[11px] font-medium transition-colors ${
                filterMode === "changes"
                  ? "bg-neutral-700 text-white"
                  : "text-neutral-400 hover:text-neutral-200"
              }`}
            >
              {t("compare.filterChanges")}
            </button>
          </div>
        </div>

        {/* Right: PDF Sync Lock & Exit */}
        <div className="flex shrink-0 items-center gap-2">
          <button
            type="button"
            onClick={() => setSyncPdf((v) => !v)}
            aria-pressed={syncPdf}
            title={
              syncPdf
                ? t("compare.syncPdfLockedTitle")
                : t("compare.syncPdfUnlockedTitle")
            }
            className={`inline-flex items-center gap-1.5 rounded border px-2.5 py-1 text-[11px] font-medium transition-colors ${
              syncPdf
                ? "border-blue-500/50 bg-blue-500/15 text-blue-200 hover:bg-blue-500/25"
                : "border-neutral-700 bg-neutral-900 text-neutral-300 hover:bg-neutral-800 hover:text-white"
            }`}
          >
            {syncPdf ? (
              <Lock className="h-3.5 w-3.5" />
            ) : (
              <Unlock className="h-3.5 w-3.5" />
            )}
            <span>
              {syncPdf ? t("compare.syncPdf") : t("compare.freePdf")}
            </span>
          </button>

          <button
            type="button"
            onClick={handleExit}
            title={t("compare.exitCompareTitle")}
            className="inline-flex items-center gap-1 rounded border border-neutral-700 bg-neutral-900 px-2.5 py-1 text-[11px] font-medium text-neutral-200 transition-colors hover:border-neutral-600 hover:bg-neutral-800 hover:text-white"
          >
            <X className="h-3.5 w-3.5" />
            <span>{t("compare.exit")}</span>
          </button>
        </div>
      </header>

      {/* Mirrored 3-Pane Body: Base PDF (Left) | Base List + Shared Page Rail + Current List (Center) | Current PDF (Right) */}
      <div className="flex min-h-0 flex-1 overflow-hidden">
        {/* Far Left: Base (Compared) PDF Viewer */}
        <section
          aria-label={t("compare.basePdfViewerAria")}
          className="flex min-w-0 flex-1 flex-col overflow-hidden"
        >
          <PdfViewer
            isActive={true}
            enableKeyboardShortcuts={false}
            readOnly={true}
            pdfBytes={basePdfBytes}
            drawingId={baseDrawingId}
            drawingFilename={`${baseDrawingLabel} · ${baseAnnotsetLabel}`}
            currentPage={baseCurrentPage}
            pageCount={baseLoadedPageCount}
            zoom={baseZoom}
            fitRequestKey={baseFitKey}
            scrollToPageRequest={baseScrollReq}
            dimensions={baseDimensions}
            selectedDimensionId={selectedRow?.base?.id ?? null}
            editingDimensionId={null}
            placingDimensionId={null}
            onPageCountLoaded={handleBasePageCountLoaded}
            onPageChange={setBaseCurrentPage}
            onZoomChange={setBaseZoom}
            onFitToView={() => setBaseFitKey((k) => k + 1)}
            onPlaceMarker={noop}
            onSelectDimension={handleSelectBasePdfDim}
            onClearSelection={() => setSelectedRowKey(null)}
            onMoveMarker={noop}
            onCancelPlacing={noop}
            restoreViewportState={initialRestoreState}
            externalViewportSync={baseExternalSync}
            onViewportChange={handleBaseViewportChange}
          />
        </section>

        {/* Center: Mirrored 1-to-1 Aligned Dimensions + Shared Sticky Page Nav Rail */}
        <section
          aria-label={t("compare.diffListAria")}
          className="flex w-[600px] shrink-0 flex-col overflow-hidden border-x border-neutral-800 bg-neutral-950"
        >
          {/* Column Sub-headers */}
          <div className="grid shrink-0 grid-cols-[minmax(0,1fr)_44px_minmax(0,1fr)] items-center border-b border-neutral-800 bg-neutral-900/60 text-[10px] font-semibold uppercase tracking-wider text-neutral-400">
            <div className="flex items-center justify-between px-3 py-1.5">
              <span className="truncate">
                {t("compare.baseHeader", {
                  drawing: baseDrawingLabel,
                  revision: baseAnnotsetLabel,
                })}
              </span>
              <span className="font-mono text-neutral-500">
                {baseDimensions.length}
              </span>
            </div>
            <div className="border-x border-neutral-800 py-1.5 text-center font-mono text-[9px] text-neutral-500">
              {t("compare.pageRailHeader")}
            </div>
            <div className="flex items-center justify-between px-3 py-1.5">
              <span className="truncate">
                {t("compare.currentHeader", {
                  drawing: currentDrawingLabel,
                  revision: currentAnnotsetLabel,
                })}
              </span>
              <span className="font-mono text-neutral-500">
                {currentDimensions.length}
              </span>
            </div>
          </div>

          {/* Unified Locked Scroll Container */}
          <div
            ref={listScrollRef}
            onScroll={(e) => {
              currentListScrollTopRef.current = e.currentTarget.scrollTop;
            }}
            className="min-h-0 flex-1 overflow-y-auto"
          >
            {gridItems.length === 0 ? (
              <div className="flex h-full flex-col items-center justify-center gap-2 px-6 text-center text-xs text-neutral-500">
                <GitCompareArrows className="h-6 w-6 text-neutral-700" />
                <p>
                  {filterMode === "changes"
                    ? t("compare.noDifferences")
                    : t("compare.bothEmpty")}
                </p>
              </div>
            ) : (
              <div
                className="grid min-h-full grid-cols-[minmax(0,1fr)_44px_minmax(0,1fr)] content-start"
              >
                {/* Column 2: Shared Sticky Page Navigation Rail */}
                <div
                  style={{
                    gridColumn: 2,
                    gridRow: `1 / span ${totalGridRows}`,
                  }}
                  className="border-x border-neutral-800/80 bg-neutral-950"
                >
                  <div className="sticky top-0 flex max-h-[calc(100vh-110px)] flex-col items-center gap-1 overflow-y-auto px-1 py-2">
                    {navSections.map((sec) => {
                      const stat = pageStats.get(sec.page);
                      const hasDiff =
                        (stat?.modified ?? 0) +
                          (stat?.added ?? 0) +
                          (stat?.removed ?? 0) >
                        0;
                      const isActivePage =
                        sec.page > 0 &&
                        (sec.page === currentCurrentPage ||
                          sec.page === baseCurrentPage);
                      return (
                        <button
                          key={sec.page}
                          type="button"
                          onClick={() => handleJumpSharedPage(sec.page)}
                          title={
                            hasDiff
                              ? t("compare.railSectionTooltipWithChanges", {
                                  section: sectionLabel(sec.page),
                                  count: stat?.total ?? 0,
                                })
                              : t("compare.railSectionTooltip", {
                                  section: sectionLabel(sec.page),
                                  count: stat?.total ?? 0,
                                })
                          }
                          className={`relative flex w-full flex-col items-center rounded px-0.5 py-1 font-mono transition-colors ${
                            isActivePage
                              ? "bg-blue-500/20 text-blue-200 ring-1 ring-blue-500/50"
                              : "text-neutral-400 hover:bg-neutral-800/80 hover:text-neutral-100"
                          }`}
                        >
                          <span
                            className={`text-[10px] font-semibold leading-tight ${
                              sec.page === 0 ? "text-amber-400" : ""
                            }`}
                          >
                            {sec.label}
                          </span>
                          <span className="text-[9px] text-neutral-500 leading-tight">
                            {stat?.total ?? 0}
                          </span>
                          {hasDiff && (
                            <span className="absolute top-0.5 right-0.5 h-1.5 w-1.5 rounded-full bg-amber-400" />
                          )}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Columns 1 & 3: Section Headers and 1-to-1 Aligned Diff Rows */}
                {gridItems.map((item, idx) => {
                  const gridRowIndex = idx + 1;
                  if (item.type === "header") {
                    const label = sectionLabel(item.sectionPage);
                    return (
                      <div
                        key={`hdr-${item.sectionPage}`}
                        style={{ display: "contents" }}
                      >
                        <div
                          ref={(el) => {
                            if (el) {
                              sectionRefs.current.set(item.sectionPage, el);
                            } else {
                              sectionRefs.current.delete(item.sectionPage);
                            }
                          }}
                          style={{ gridColumn: 1, gridRow: gridRowIndex }}
                          className="flex items-center justify-between border-y border-neutral-800/70 bg-neutral-900/40 px-2.5 py-1 text-[10px] font-semibold uppercase tracking-wider text-neutral-400"
                        >
                          <span>{label}</span>
                          <span className="font-mono text-neutral-500">
                            {item.count}
                          </span>
                        </div>
                        <div
                          style={{ gridColumn: 3, gridRow: gridRowIndex }}
                          className="flex items-center justify-between border-y border-neutral-800/70 bg-neutral-900/40 px-2.5 py-1 text-[10px] font-semibold uppercase tracking-wider text-neutral-400"
                        >
                          <span>{label}</span>
                          {item.diffCount > 0 ? (
                            <span className="font-mono text-amber-400">
                              {t("compare.diffCount", {
                                count: item.diffCount,
                              })}
                            </span>
                          ) : (
                            <span className="font-mono text-neutral-500">
                              {item.count}
                            </span>
                          )}
                        </div>
                      </div>
                    );
                  }

                  const { row } = item;
                  const isSelected = selectedRowKey === row.rowKey;
                  return (
                    <div key={row.rowKey} style={{ display: "contents" }}>
                      <div
                        ref={(el) => {
                          if (el) {
                            rowRefs.current.set(row.rowKey, el);
                          } else {
                            rowRefs.current.delete(row.rowKey);
                          }
                        }}
                        style={{ gridColumn: 1, gridRow: gridRowIndex }}
                        className="p-1.5"
                      >
                        <DiffCard
                          dim={row.base}
                          partnerDim={row.current}
                          dimById={baseById}
                          partnerById={currentById}
                          status={row.status}
                          side="base"
                          changedFields={row.changedFields}
                          isSelected={isSelected}
                          onSelect={() => handleSelectRow(row)}
                        />
                      </div>
                      <div
                        style={{ gridColumn: 3, gridRow: gridRowIndex }}
                        className="p-1.5"
                      >
                        <DiffCard
                          dim={row.current}
                          partnerDim={row.base}
                          dimById={currentById}
                          partnerById={baseById}
                          status={row.status}
                          side="current"
                          changedFields={row.changedFields}
                          isSelected={isSelected}
                          onSelect={() => handleSelectRow(row)}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </section>

        {/* Far Right: Current PDF Viewer */}
        <section
          aria-label={t("compare.currentPdfViewerAria")}
          className="flex min-w-0 flex-1 flex-col overflow-hidden"
        >
          <PdfViewer
            isActive={true}
            readOnly={true}
            pdfBytes={currentPdfBytes}
            drawingId={currentDrawingId}
            drawingFilename={`${currentDrawingLabel} · ${currentAnnotsetLabel}`}
            currentPage={currentCurrentPage}
            pageCount={currentLoadedPageCount}
            zoom={currentZoom}
            fitRequestKey={currentFitKey}
            scrollToPageRequest={currentScrollReq}
            dimensions={currentDimensions}
            selectedDimensionId={selectedRow?.current?.id ?? null}
            editingDimensionId={null}
            placingDimensionId={null}
            onPageCountLoaded={handleCurrentPageCountLoaded}
            onPageChange={setCurrentCurrentPage}
            onZoomChange={setCurrentZoom}
            onFitToView={() => setCurrentFitKey((k) => k + 1)}
            onPlaceMarker={noop}
            onSelectDimension={handleSelectCurrentPdfDim}
            onClearSelection={() => setSelectedRowKey(null)}
            onMoveMarker={noop}
            onCancelPlacing={noop}
            restoreViewportState={initialRestoreState}
            externalViewportSync={currentExternalSync}
            onViewportChange={handleCurrentViewportChange}
          />
        </section>
      </div>
    </div>
  );
}

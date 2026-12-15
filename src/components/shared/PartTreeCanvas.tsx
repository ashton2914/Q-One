import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import {
  Box,
  Check,
  Maximize2,
  Pencil,
  Plus,
  Trash2,
  Unlink,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import {
  canReparentPart,
  layoutPartTree,
  PART_CARD_HEIGHT,
  PART_CARD_WIDTH,
} from "../../lib/partTree";
import type { Part } from "../../types/project";

const EMPTY_COLLAPSED = new Set<string>();
const CARD_DRAG_THRESHOLD_PX = 6;

type PointerDragState =
  | {
      kind: "card";
      partId: string;
      startClientX: number;
      startClientY: number;
      clientX: number;
      clientY: number;
      active: boolean;
    }
  | {
      kind: "wire";
      direction: "from-parent" | "from-child";
      sourcePartId: string;
      originCanvasX: number;
      originCanvasY: number;
      cursorCanvasX: number;
      cursorCanvasY: number;
    };

export interface PartTreeCanvasProps {
  parts: Part[];
  selectedPartId: string | null;
  readOnly?: boolean;
  editablePartIds?: Set<string>;
  canAddRootPart?: boolean;
  partBadges?: Record<string, ReactNode>;
  onSelectPart: (partId: string | null) => void;
  onAddPart?: (parentId: string | null) => void;
  onUpdatePart?: (partId: string, patch: Partial<Part>) => void;
  onReparentPart?: (partId: string, newParentId: string | null) => void;
  onDeletePart?: (partId: string) => void;
}

export function PartTreeCanvas({
  parts,
  selectedPartId,
  readOnly = false,
  editablePartIds,
  canAddRootPart = true,
  partBadges,
  onSelectPart,
  onAddPart,
  onUpdatePart,
  onReparentPart,
  onDeletePart,
}: PartTreeCanvasProps) {
  const viewportRef = useRef<HTMLDivElement | null>(null);
  const canvasInnerRef = useRef<HTMLDivElement | null>(null);
  const rootDropZoneRef = useRef<HTMLDivElement | null>(null);

  const [zoom, setZoom] = useState(1);
  const zoomRef = useRef(zoom);
  zoomRef.current = zoom;

  const [editingPartId, setEditingPartId] = useState<string | null>(null);
  const [pointerDrag, setPointerDrag] = useState<PointerDragState | null>(null);
  const [hoveredTargetId, setHoveredTargetId] = useState<string | null>(null);
  const [hoveredEdgeId, setHoveredEdgeId] = useState<string | null>(null);
  const [isPanning, setIsPanning] = useState(false);

  const pointerDragRef = useRef<PointerDragState | null>(null);
  pointerDragRef.current = pointerDrag;
  const partsRef = useRef<Part[]>(parts);
  partsRef.current = parts;

  const panRef = useRef<{
    pointerId: number;
    startClientX: number;
    startClientY: number;
    startScrollLeft: number;
    startScrollTop: number;
  } | null>(null);

  const layout = useMemo(() => layoutPartTree(parts, EMPTY_COLLAPSED), [parts]);

  function canEditPart(partId: string): boolean {
    if (readOnly) return false;
    if (!editablePartIds) return true;
    return editablePartIds.has(partId);
  }

  const clientToCanvasPoint = (clientX: number, clientY: number) => {
    const inner = canvasInnerRef.current;
    if (!inner) return { x: 0, y: 0 };
    const rect = inner.getBoundingClientRect();
    return {
      x: (clientX - rect.left) / zoomRef.current,
      y: (clientY - rect.top) / zoomRef.current,
    };
  };

  const findPartIdAtClientPoint = (clientX: number, clientY: number): string | null => {
    const elements = document.elementsFromPoint(clientX, clientY);
    for (const el of elements) {
      const card = (el as HTMLElement).closest?.("[data-shared-part-id]") as HTMLElement | null;
      if (card) {
        return card.dataset.sharedPartId ?? null;
      }
    }
    return null;
  };

  const isOverRootZone = (clientX: number, clientY: number): boolean => {
    const zone = rootDropZoneRef.current;
    if (!zone) return false;
    const rect = zone.getBoundingClientRect();
    return (
      clientX >= rect.left &&
      clientX <= rect.right &&
      clientY >= rect.top &&
      clientY <= rect.bottom
    );
  };

  // Cmd/Ctrl + wheel zoom
  useEffect(() => {
    const el = viewportRef.current;
    if (!el) return;
    const handleWheel = (e: WheelEvent) => {
      if (!e.metaKey && !e.ctrlKey) return;
      e.preventDefault();
      const delta = e.deltaY < 0 ? 0.1 : -0.1;
      const next = Math.min(2, Math.max(0.4, Math.round((zoomRef.current + delta) * 100) / 100));
      setZoom(next);
    };
    el.addEventListener("wheel", handleWheel, { passive: false });
    return () => el.removeEventListener("wheel", handleWheel);
  }, []);

  // Global pointer tracking for card drag-to-reparent & live Bezier wire connecting
  useEffect(() => {
    if (!pointerDrag) return;

    const handleMove = (e: PointerEvent) => {
      const current = pointerDragRef.current;
      if (!current) return;

      if (current.kind === "card") {
        const active =
          current.active ||
          Math.hypot(e.clientX - current.startClientX, e.clientY - current.startClientY) >=
            CARD_DRAG_THRESHOLD_PX;
        setPointerDrag({
          ...current,
          clientX: e.clientX,
          clientY: e.clientY,
          active,
        });
        if (!active) return;

        if (isOverRootZone(e.clientX, e.clientY)) {
          setHoveredTargetId("__root__");
          return;
        }
        const hitId = findPartIdAtClientPoint(e.clientX, e.clientY);
        if (
          hitId &&
          hitId !== current.partId &&
          canReparentPart(partsRef.current, current.partId, hitId)
        ) {
          setHoveredTargetId(hitId);
        } else {
          setHoveredTargetId(null);
        }
      } else {
        const pt = clientToCanvasPoint(e.clientX, e.clientY);
        setPointerDrag({
          ...current,
          cursorCanvasX: pt.x,
          cursorCanvasY: pt.y,
        });
        const hitId = findPartIdAtClientPoint(e.clientX, e.clientY);
        if (!hitId || hitId === current.sourcePartId) {
          setHoveredTargetId(null);
          return;
        }
        const valid =
          current.direction === "from-parent"
            ? canReparentPart(partsRef.current, hitId, current.sourcePartId)
            : canReparentPart(partsRef.current, current.sourcePartId, hitId);
        setHoveredTargetId(valid ? hitId : null);
      }
    };

    const handleUp = (e: PointerEvent) => {
      const current = pointerDragRef.current;
      if (!current) return;

      if (current.kind === "card") {
        if (!current.active) {
          onSelectPart(current.partId);
        } else if (isOverRootZone(e.clientX, e.clientY)) {
          const src = partsRef.current.find((p) => p.id === current.partId);
          if (src && src.parentId !== null && onReparentPart) {
            onReparentPart(current.partId, null);
          }
        } else {
          const hitId = findPartIdAtClientPoint(e.clientX, e.clientY);
          const src = partsRef.current.find((p) => p.id === current.partId);
          if (
            hitId &&
            src &&
            src.parentId !== hitId &&
            onReparentPart &&
            canReparentPart(partsRef.current, current.partId, hitId)
          ) {
            onReparentPart(current.partId, hitId);
          }
        }
      } else if (onReparentPart) {
        const hitId = findPartIdAtClientPoint(e.clientX, e.clientY);
        if (current.direction === "from-parent") {
          if (
            hitId &&
            hitId !== current.sourcePartId &&
            canReparentPart(partsRef.current, hitId, current.sourcePartId)
          ) {
            const child = partsRef.current.find((p) => p.id === hitId);
            if (child && child.parentId !== current.sourcePartId) {
              onReparentPart(hitId, current.sourcePartId);
            }
          }
        } else if (
          hitId &&
          hitId !== current.sourcePartId &&
          canReparentPart(partsRef.current, current.sourcePartId, hitId)
        ) {
          const child = partsRef.current.find((p) => p.id === current.sourcePartId);
          if (child && child.parentId !== hitId) {
            onReparentPart(current.sourcePartId, hitId);
          }
        }
      }

      setPointerDrag(null);
      setHoveredTargetId(null);
    };

    window.addEventListener("pointermove", handleMove);
    window.addEventListener("pointerup", handleUp);
    window.addEventListener("pointercancel", handleUp);
    return () => {
      window.removeEventListener("pointermove", handleMove);
      window.removeEventListener("pointerup", handleUp);
      window.removeEventListener("pointercancel", handleUp);
    };
  }, [Boolean(pointerDrag), onReparentPart, onSelectPart]);

  const startCanvasPan = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 || pointerDrag) return;
    const target = e.target as HTMLElement;
    if (target.closest("[data-shared-part-id]") || target.closest("button, input, textarea")) return;
    const el = viewportRef.current;
    if (!el) return;
    if (editingPartId) {
      setEditingPartId(null);
    }
    panRef.current = {
      pointerId: e.pointerId,
      startClientX: e.clientX,
      startClientY: e.clientY,
      startScrollLeft: el.scrollLeft,
      startScrollTop: el.scrollTop,
    };
    setIsPanning(true);
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const moveCanvasPan = (e: React.PointerEvent<HTMLDivElement>) => {
    const pan = panRef.current;
    const el = viewportRef.current;
    if (!pan || !el || pan.pointerId !== e.pointerId) return;
    el.scrollLeft = Math.max(0, pan.startScrollLeft - (e.clientX - pan.startClientX));
    el.scrollTop = Math.max(0, pan.startScrollTop - (e.clientY - pan.startClientY));
  };

  const stopCanvasPan = (e: React.PointerEvent<HTMLDivElement>) => {
    const pan = panRef.current;
    if (!pan || pan.pointerId !== e.pointerId) return;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    panRef.current = null;
    setIsPanning(false);
  };

  const startCardDrag = (e: React.PointerEvent<HTMLDivElement>, partId: string) => {
    if (e.button !== 0 || editingPartId === partId) return;
    const target = e.target as HTMLElement;
    if (target.closest("button, input, textarea") || target.closest("[data-port='true']")) return;
    e.stopPropagation();
    onSelectPart(partId);
    if (!canEditPart(partId) || !onReparentPart) return;
    if (editingPartId && editingPartId !== partId) {
      setEditingPartId(null);
    }
    setPointerDrag({
      kind: "card",
      partId,
      startClientX: e.clientX,
      startClientY: e.clientY,
      clientX: e.clientX,
      clientY: e.clientY,
      active: false,
    });
  };

  const startWireDrag = (
    e: React.PointerEvent<HTMLButtonElement>,
    direction: "from-parent" | "from-child",
    partId: string,
    originCanvasX: number,
    originCanvasY: number,
  ) => {
    if (!canEditPart(partId) || !onReparentPart || e.button !== 0) return;
    e.stopPropagation();
    e.preventDefault();
    if (editingPartId) {
      setEditingPartId(null);
    }
    const pt = clientToCanvasPoint(e.clientX, e.clientY);
    setPointerDrag({
      kind: "wire",
      direction,
      sourcePartId: partId,
      originCanvasX,
      originCanvasY,
      cursorCanvasX: pt.x,
      cursorCanvasY: pt.y,
    });
  };

  const handleFitView = () => {
    setZoom(1);
    if (viewportRef.current) {
      viewportRef.current.scrollTo({ left: 0, top: 0, behavior: "smooth" });
    }
  };

  const activeDraggingCardPart =
    pointerDrag?.kind === "card" && pointerDrag.active
      ? parts.find((p) => p.id === pointerDrag.partId) ?? null
      : null;

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-lg border border-border-subtle bg-surface-canvas">
      <div className="flex h-10 shrink-0 items-center justify-between border-b border-border-subtle bg-surface-chrome px-3 text-xs">
        <div className="flex items-center gap-2">
          {!readOnly && canAddRootPart && onAddPart && (
            <button
              type="button"
              onClick={() => onAddPart(null)}
              className="inline-flex items-center gap-1.5 rounded-md bg-ink-primary px-2.5 py-1 text-xs font-medium text-surface-chrome hover:bg-ink-secondary cursor-pointer"
            >
              <Plus className="h-3.5 w-3.5" /> Add Root Part
            </button>
          )}
          <span className="font-mono text-[11px] text-ink-muted">
            {parts.length} {parts.length === 1 ? "part" : "parts"}
          </span>
          {!readOnly && (
            <span className="hidden text-[11px] text-ink-muted xl:inline">
              &middot; Drag card or port wire to reparent &middot; Click link to disconnect &middot; Double-click to edit
            </span>
          )}
        </div>

        <div className="flex items-center gap-1 rounded border border-border-subtle bg-surface-canvas px-1 py-0.5">
          <button
            type="button"
            disabled={zoom <= 0.4}
            onClick={() => setZoom((z) => Math.max(0.4, Math.round((z - 0.15) * 100) / 100))}
            className="rounded p-1 text-ink-secondary hover:bg-surface-raised disabled:opacity-40 cursor-pointer"
            title="Zoom out"
          >
            <ZoomOut className="h-3.5 w-3.5" />
          </button>
          <span className="w-11 text-center font-mono text-[11px] text-ink-secondary">
            {Math.round(zoom * 100)}%
          </span>
          <button
            type="button"
            disabled={zoom >= 2}
            onClick={() => setZoom((z) => Math.min(2, Math.round((z + 0.15) * 100) / 100))}
            className="rounded p-1 text-ink-secondary hover:bg-surface-raised disabled:opacity-40 cursor-pointer"
            title="Zoom in"
          >
            <ZoomIn className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={handleFitView}
            className="rounded p-1 text-ink-secondary hover:bg-surface-raised cursor-pointer"
            title="Reset zoom & position"
          >
            <Maximize2 className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      <div
        ref={viewportRef}
        onPointerDown={startCanvasPan}
        onPointerMove={moveCanvasPan}
        onPointerUp={stopCanvasPan}
        onPointerCancel={stopCanvasPan}
        onClick={() => {
          if (!pointerDrag) setEditingPartId(null);
        }}
        style={{
          backgroundImage: "radial-gradient(rgba(255,255,255,0.06) 1px, transparent 1px)",
          backgroundSize: "20px 20px",
        }}
        className={`relative min-h-0 flex-1 overflow-auto select-none ${
          pointerDrag?.kind === "wire"
            ? "cursor-crosshair"
            : isPanning || activeDraggingCardPart
              ? "cursor-grabbing"
              : "cursor-grab"
        }`}
      >
        {/* Root Drop Zone shown when dragging a child part */}
        {activeDraggingCardPart && activeDraggingCardPart.parentId !== null && (
          <div
            ref={rootDropZoneRef}
            className={`sticky top-3 z-30 mx-auto mt-3 flex w-fit items-center gap-2 rounded-lg border-2 border-dashed px-4 py-2 text-xs font-medium shadow-lg transition-colors ${
              hoveredTargetId === "__root__"
                ? "border-accent-blue bg-accent-blue/20 text-accent-blue"
                : "border-border-strong bg-surface-chrome/95 text-ink-secondary"
            }`}
          >
            <Unlink className="h-3.5 w-3.5" />
            Drop here to make top-level root part
          </div>
        )}

        {parts.length === 0 ? (
          <div className="flex h-full items-center justify-center p-8 text-center">
            <div className="max-w-sm rounded-xl border border-border-subtle bg-surface-panel p-6">
              <Box className="mx-auto mb-3 h-7 w-7 text-ink-muted" />
              <p className="text-sm font-medium text-ink-primary">No Parts in BOM</p>
              <p className="mt-1 text-xs text-ink-muted">
                {readOnly
                  ? "No visible parts are assigned to your account."
                  : "Add a root part to build the server-authoritative BOM tree."}
              </p>
              {!readOnly && canAddRootPart && onAddPart && (
                <button
                  type="button"
                  onClick={() => onAddPart(null)}
                  className="mt-4 inline-flex items-center gap-1.5 rounded-md bg-ink-primary px-3 py-1.5 text-xs font-medium text-surface-chrome hover:bg-ink-secondary cursor-pointer"
                >
                  <Plus className="h-3.5 w-3.5" /> Add Root Part
                </button>
              )}
            </div>
          </div>
        ) : (
          <div
            style={{
              width: Math.max((layout.width + 120) * zoom, 760),
              height: Math.max((layout.height + 240) * zoom, 480),
            }}
            className="relative"
          >
            <div
              ref={canvasInnerRef}
              style={{
                width: Math.max(layout.width + 120, 760),
                height: Math.max(layout.height + 240, 480),
                transform: `scale(${zoom})`,
                transformOrigin: "0 0",
              }}
              className="relative"
            >
              <svg
                width={Math.max(layout.width + 120, 760)}
                height={Math.max(layout.height + 240, 480)}
                className="pointer-events-none absolute inset-0 overflow-visible"
              >
                {layout.edges.map((edge) => {
                  const midX = (edge.x1 + edge.x2) / 2;
                  const midY = (edge.y1 + edge.y2) / 2;
                  const d = `M ${edge.x1} ${edge.y1} C ${midX} ${edge.y1}, ${midX} ${edge.y2}, ${edge.x2} ${edge.y2}`;
                  const isHovered = hoveredEdgeId === edge.id;
                  const isHighlighted =
                    edge.fromId === selectedPartId || edge.toId === selectedPartId;
                  const canDisconnect = !readOnly && canEditPart(edge.toId) && Boolean(onReparentPart);
                  return (
                    <g
                      key={edge.id}
                      className={canDisconnect ? "pointer-events-auto cursor-pointer" : "pointer-events-none"}
                      onMouseEnter={() => {
                        if (canDisconnect) setHoveredEdgeId(edge.id);
                      }}
                      onMouseLeave={() =>
                        setHoveredEdgeId((prev) => (prev === edge.id ? null : prev))
                      }
                      onPointerDown={(e) => e.stopPropagation()}
                      onClick={(e) => {
                        e.stopPropagation();
                        if (!canDisconnect || !onReparentPart) return;
                        setHoveredEdgeId(null);
                        onReparentPart(edge.toId, null);
                      }}
                    >
                      {canDisconnect && <title>Click to disconnect parent link</title>}
                      <path d={d} fill="none" stroke="transparent" strokeWidth={16} />
                      <path
                        d={d}
                        fill="none"
                        stroke={
                          isHovered ? "#f43f5e" : isHighlighted ? "#3b82f6" : "#525252"
                        }
                        strokeWidth={isHovered || isHighlighted ? 2.2 : 1.5}
                      />
                      {isHovered && (
                        <g transform={`translate(${midX}, ${midY})`}>
                          <circle
                            r={9}
                            fill="#171717"
                            stroke="#f43f5e"
                            strokeWidth={1.5}
                          />
                          <path
                            d="M -3 -3 L 3 3 M 3 -3 L -3 3"
                            stroke="#fda4af"
                            strokeWidth={1.6}
                            strokeLinecap="round"
                          />
                        </g>
                      )}
                    </g>
                  );
                })}

                {pointerDrag?.kind === "wire" &&
                  (() => {
                    const x1 = pointerDrag.originCanvasX;
                    const y1 = pointerDrag.originCanvasY;
                    const x2 = pointerDrag.cursorCanvasX;
                    const y2 = pointerDrag.cursorCanvasY;
                    const dx = Math.max(48, Math.abs(x2 - x1) * 0.5);
                    const c1x = pointerDrag.direction === "from-parent" ? x1 + dx : x1 - dx;
                    const c2x = pointerDrag.direction === "from-parent" ? x2 - dx : x2 + dx;
                    const d = `M ${x1} ${y1} C ${c1x} ${y1}, ${c2x} ${y2}, ${x2} ${y2}`;
                    return (
                      <g>
                        <path
                          d={d}
                          fill="none"
                          stroke="#3b82f6"
                          strokeWidth={2}
                          strokeDasharray="6 4"
                        />
                        <circle cx={x2} cy={y2} r={4} fill="#60a5fa" />
                      </g>
                    );
                  })()}
              </svg>

              {layout.nodes.map((node) => {
                const { part } = node;
                const isSelected = part.id === selectedPartId;
                const isDropTarget = hoveredTargetId === part.id;
                const editable = canEditPart(part.id);
                const isEditing = editable && editingPartId === part.id;
                const leftPortX = node.x;
                const rightPortX = node.x + PART_CARD_WIDTH;
                const portY = node.y + PART_CARD_HEIGHT / 2;

                return (
                  <div
                    key={part.id}
                    data-shared-part-id={part.id}
                    onPointerDown={(e) => startCardDrag(e, part.id)}
                    onClick={(e) => {
                      e.stopPropagation();
                      onSelectPart(part.id);
                    }}
                    onDoubleClick={(e) => {
                      e.stopPropagation();
                      if (editable && onUpdatePart) setEditingPartId(part.id);
                    }}
                    style={{
                      left: node.x,
                      top: node.y,
                      width: PART_CARD_WIDTH,
                      minHeight: PART_CARD_HEIGHT,
                    }}
                    className={`group absolute flex flex-col justify-between rounded-xl border p-3 transition-shadow ${
                      isDropTarget
                        ? "border-accent-blue bg-accent-blue/10 ring-2 ring-accent-blue/60"
                        : isSelected
                          ? "border-accent-blue bg-surface-raised shadow-lg shadow-black/40"
                          : "border-border-subtle bg-surface-panel hover:border-border-strong"
                    }`}
                  >
                    {/* Left connection port (wire to parent) */}
                    {editable && onReparentPart && (
                      <button
                        type="button"
                        data-port="true"
                        onPointerDown={(e) =>
                          startWireDrag(e, "from-child", part.id, leftPortX, portY)
                        }
                        title="Drag to connect to a parent part"
                        className="absolute top-1/2 -left-2 flex h-4 w-4 -translate-y-1/2 items-center justify-center rounded-full border border-border-strong bg-surface-chrome text-ink-muted opacity-0 transition-opacity group-hover:opacity-100 hover:border-accent-blue hover:text-accent-blue cursor-crosshair"
                      >
                        <span className="h-1.5 w-1.5 rounded-full bg-current" />
                      </button>
                    )}

                    {/* Right connection port (wire to child) */}
                    {editable && onReparentPart && (
                      <button
                        type="button"
                        data-port="true"
                        onPointerDown={(e) =>
                          startWireDrag(e, "from-parent", part.id, rightPortX, portY)
                        }
                        title="Drag to connect to a child part"
                        className="absolute top-1/2 -right-2 flex h-4 w-4 -translate-y-1/2 items-center justify-center rounded-full border border-border-strong bg-surface-chrome text-ink-muted opacity-0 transition-opacity group-hover:opacity-100 hover:border-accent-blue hover:text-accent-blue cursor-crosshair"
                      >
                        <span className="h-1.5 w-1.5 rounded-full bg-current" />
                      </button>
                    )}

                    {isEditing && onUpdatePart ? (
                      <div
                        className="space-y-1.5"
                        onClick={(e) => e.stopPropagation()}
                        onPointerDown={(e) => e.stopPropagation()}
                      >
                        <input
                          type="text"
                          value={part.name}
                          onChange={(e) => onUpdatePart(part.id, { name: e.target.value })}
                          onKeyDown={(e) => {
                            if (e.key === "Enter" || e.key === "Escape") setEditingPartId(null);
                          }}
                          autoFocus
                          className="w-full rounded border border-border-strong bg-surface-input px-2 py-1 text-xs font-semibold text-ink-primary focus:outline-none"
                          placeholder="Part name"
                        />
                        <div className="flex items-center gap-1.5">
                          <input
                            type="text"
                            value={part.partNumber}
                            onChange={(e) => onUpdatePart(part.id, { partNumber: e.target.value })}
                            placeholder="Part #"
                            className="w-2/3 rounded border border-border-subtle bg-surface-input px-2 py-0.5 font-mono text-[11px] text-ink-secondary focus:outline-none"
                          />
                          <input
                            type="text"
                            value={part.revision}
                            onChange={(e) => onUpdatePart(part.id, { revision: e.target.value })}
                            placeholder="Rev"
                            className="w-1/3 rounded border border-border-subtle bg-surface-input px-2 py-0.5 font-mono text-[11px] text-ink-secondary focus:outline-none"
                          />
                        </div>
                        <div className="flex justify-end">
                          <button
                            type="button"
                            onClick={() => setEditingPartId(null)}
                            className="inline-flex items-center gap-1 rounded bg-ink-primary px-2 py-0.5 text-[11px] font-medium text-surface-chrome cursor-pointer"
                          >
                            <Check className="h-3 w-3" /> Done
                          </button>
                        </div>
                      </div>
                    ) : (
                      <>
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5">
                              <Box className="h-3.5 w-3.5 shrink-0 text-ink-muted" />
                              <span className="truncate text-xs font-semibold text-ink-primary">
                                {part.name || "Untitled Part"}
                              </span>
                            </div>
                            <div className="mt-0.5 truncate font-mono text-[11px] text-ink-muted">
                              {part.partNumber ? `${part.partNumber} · Rev ${part.revision}` : "—"}
                            </div>
                          </div>

                          {editable && (
                            <div className="flex shrink-0 items-center gap-0.5 opacity-0 transition-opacity group-hover:opacity-100">
                              {onUpdatePart && (
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setEditingPartId(part.id);
                                  }}
                                  className="rounded p-1 text-ink-muted hover:bg-surface-canvas hover:text-ink-primary cursor-pointer"
                                  title="Rename part"
                                >
                                  <Pencil className="h-3 w-3" />
                                </button>
                              )}
                              {onAddPart && (
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    onAddPart(part.id);
                                  }}
                                  className="rounded p-1 text-ink-muted hover:bg-surface-canvas hover:text-ink-primary cursor-pointer"
                                  title="Add child part"
                                >
                                  <Plus className="h-3 w-3" />
                                </button>
                              )}
                              {part.parentId && onReparentPart && (
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    onReparentPart(part.id, null);
                                  }}
                                  className="rounded p-1 text-ink-muted hover:bg-surface-canvas hover:text-ink-primary cursor-pointer"
                                  title="Detach to root"
                                >
                                  <Unlink className="h-3 w-3" />
                                </button>
                              )}
                              {onDeletePart && (
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    onDeletePart(part.id);
                                  }}
                                  className="rounded p-1 text-ink-muted hover:bg-surface-canvas hover:text-accent-danger cursor-pointer"
                                  title="Delete part"
                                >
                                  <Trash2 className="h-3 w-3" />
                                </button>
                              )}
                            </div>
                          )}
                        </div>

                        <div className="mt-2 flex items-center justify-between gap-2 text-[11px] text-ink-muted">
                          <span className="font-mono">
                            {part.drawingIds.length}{" "}
                            {part.drawingIds.length === 1 ? "drawing" : "drawings"}
                          </span>
                          {partBadges?.[part.id]}
                        </div>
                      </>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>

      {/* Floating ghost card while dragging */}
      {activeDraggingCardPart && pointerDrag?.kind === "card" && (
        <div
          style={{
            left: pointerDrag.clientX + 12,
            top: pointerDrag.clientY + 12,
          }}
          className="pointer-events-none fixed z-50 rounded-lg border border-accent-blue bg-surface-raised/95 px-3 py-2 text-xs font-semibold text-ink-primary shadow-xl"
        >
          {activeDraggingCardPart.name || "Untitled Part"}
        </div>
      )}
    </div>
  );
}

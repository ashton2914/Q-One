import { useMemo, useRef, useState, type ReactNode } from "react";
import {
  Box,
  Check,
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
  const [zoom, setZoom] = useState(1);
  const [editingPartId, setEditingPartId] = useState<string | null>(null);
  const [dragPartId, setDragPartId] = useState<string | null>(null);
  const [dropTargetId, setDropTargetId] = useState<string | null>(null);
  const dragStartRef = useRef<{ x: number; y: number; active: boolean } | null>(null);

  const layout = useMemo(() => layoutPartTree(parts, EMPTY_COLLAPSED), [parts]);

  function canEditPart(partId: string): boolean {
    if (readOnly) return false;
    if (!editablePartIds) return true;
    return editablePartIds.has(partId);
  }

  function handlePointerDown(e: React.PointerEvent<HTMLDivElement>, partId: string) {
    if (e.button !== 0) return;
    if ((e.target as HTMLElement).closest("button, input, textarea")) return;
    e.stopPropagation();
    onSelectPart(partId);
    if (!canEditPart(partId) || !onReparentPart) return;
    dragStartRef.current = { x: e.clientX, y: e.clientY, active: false };
    setDragPartId(partId);
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
  }

  function handlePointerMove(e: React.PointerEvent<HTMLDivElement>) {
    if (!dragPartId || !dragStartRef.current) return;
    const dist = Math.hypot(
      e.clientX - dragStartRef.current.x,
      e.clientY - dragStartRef.current.y,
    );
    if (!dragStartRef.current.active && dist >= CARD_DRAG_THRESHOLD_PX) {
      dragStartRef.current.active = true;
    }
    if (!dragStartRef.current.active) return;

    const el = document.elementFromPoint(e.clientX, e.clientY) as HTMLElement | null;
    const targetCard = el?.closest("[data-shared-part-id]") as HTMLElement | null;
    const hitId = targetCard?.dataset.sharedPartId ?? null;
    if (
      hitId &&
      hitId !== dragPartId &&
      canEditPart(hitId) &&
      canReparentPart(parts, dragPartId, hitId)
    ) {
      setDropTargetId(hitId);
    } else {
      setDropTargetId(null);
    }
  }

  function handlePointerUp(e: React.PointerEvent<HTMLDivElement>) {
    if (!dragPartId) return;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    if (dragStartRef.current?.active && dropTargetId && onReparentPart) {
      onReparentPart(dragPartId, dropTargetId);
    }
    dragStartRef.current = null;
    setDragPartId(null);
    setDropTargetId(null);
  }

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
        </div>

        <div className="flex items-center gap-1 rounded bg-surface-canvas px-1 py-0.5 border border-border-subtle">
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
            disabled={zoom >= 1.6}
            onClick={() => setZoom((z) => Math.min(1.6, Math.round((z + 0.15) * 100) / 100))}
            className="rounded p-1 text-ink-secondary hover:bg-surface-raised disabled:opacity-40 cursor-pointer"
            title="Zoom in"
          >
            <ZoomIn className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      <div
        ref={viewportRef}
        onClick={() => {
          setEditingPartId(null);
        }}
        className="relative min-h-0 flex-1 overflow-auto bg-[radial-gradient(#262626_1px,transparent_1px)] [background-size:20px_20px]"
      >
        {parts.length === 0 ? (
          <div className="flex h-full min-h-[280px] flex-col items-center justify-center gap-2 text-xs text-ink-muted">
            <Box className="h-8 w-8 text-ink-disabled" />
            <span>No parts in this project yet.</span>
          </div>
        ) : (
          <div
            style={{
              width: Math.max(layout.width * zoom, 560),
              height: Math.max(layout.height * zoom, 360),
            }}
            className="relative"
          >
            <div
              style={{
                width: layout.width,
                height: layout.height,
                transform: `scale(${zoom})`,
                transformOrigin: "top left",
              }}
              className="relative"
            >
              <svg
                width={layout.width}
                height={layout.height}
                className="pointer-events-none absolute inset-0"
              >
                {layout.edges.map((edge) => {
                  const dx = Math.max(40, (edge.x2 - edge.x1) * 0.5);
                  const d = `M ${edge.x1} ${edge.y1} C ${edge.x1 + dx} ${edge.y1}, ${edge.x2 - dx} ${edge.y2}, ${edge.x2} ${edge.y2}`;
                  return (
                    <path
                      key={edge.id}
                      d={d}
                      fill="none"
                      stroke="#525252"
                      strokeWidth={2}
                    />
                  );
                })}
              </svg>

              {layout.nodes.map((node) => {
                const part = node.part;
                const editable = canEditPart(part.id);
                const isSelected = part.id === selectedPartId;
                const isDropTarget = dropTargetId === part.id;
                const isEditing = editable && editingPartId === part.id;

                if (isEditing && onUpdatePart) {
                  return (
                    <div
                      key={part.id}
                      data-shared-part-id={part.id}
                      onClick={(e) => e.stopPropagation()}
                      style={{
                        left: node.x,
                        top: node.y,
                        width: PART_CARD_WIDTH,
                        minHeight: PART_CARD_HEIGHT,
                      }}
                      className="absolute z-30 flex flex-col gap-1.5 rounded-lg border-2 border-accent-selection bg-surface-canvas p-2.5 shadow-2xl"
                    >
                      <input
                        type="text"
                        value={part.name}
                        autoFocus
                        onChange={(e) => onUpdatePart(part.id, { name: e.target.value })}
                        placeholder="Part name"
                        className="w-full rounded border border-border-control bg-surface-chrome px-2 py-1 text-xs font-semibold text-ink-primary focus:border-accent-selection focus:outline-none"
                      />
                      <div className="grid grid-cols-2 gap-1.5">
                        <input
                          type="text"
                          value={part.partNumber}
                          onChange={(e) => onUpdatePart(part.id, { partNumber: e.target.value })}
                          placeholder="Part No."
                          className="w-full rounded border border-border-control bg-surface-chrome px-2 py-1 font-mono text-[11px] text-ink-secondary focus:border-accent-selection focus:outline-none"
                        />
                        <input
                          type="text"
                          value={part.revision}
                          onChange={(e) => onUpdatePart(part.id, { revision: e.target.value })}
                          placeholder="Rev"
                          className="w-full rounded border border-border-control bg-surface-chrome px-2 py-1 font-mono text-[11px] text-ink-secondary focus:border-accent-selection focus:outline-none"
                        />
                      </div>
                      <div className="flex items-center justify-between pt-1">
                        <div className="flex items-center gap-1">
                          {part.parentId && onReparentPart && (
                            <button
                              type="button"
                              onClick={() => onReparentPart(part.id, null)}
                              title="Unlink from parent"
                              className="rounded p-1 text-ink-muted hover:bg-surface-raised hover:text-ink-primary cursor-pointer"
                            >
                              <Unlink className="h-3 w-3" />
                            </button>
                          )}
                          {onDeletePart && (
                            <button
                              type="button"
                              onClick={() => {
                                setEditingPartId(null);
                                onDeletePart(part.id);
                              }}
                              title="Delete part"
                              className="rounded p-1 text-accent-danger hover:bg-accent-danger/15 cursor-pointer"
                            >
                              <Trash2 className="h-3 w-3" />
                            </button>
                          )}
                        </div>
                        <button
                          type="button"
                          onClick={() => setEditingPartId(null)}
                          className="inline-flex items-center gap-1 rounded bg-ink-primary px-2 py-0.5 text-[11px] font-medium text-surface-chrome hover:bg-ink-secondary cursor-pointer"
                        >
                          <Check className="h-3 w-3" /> Done
                        </button>
                      </div>
                    </div>
                  );
                }

                return (
                  <div
                    key={part.id}
                    data-shared-part-id={part.id}
                    onPointerDown={(e) => handlePointerDown(e, part.id)}
                    onPointerMove={handlePointerMove}
                    onPointerUp={handlePointerUp}
                    onDoubleClick={(e) => {
                      e.stopPropagation();
                      onSelectPart(part.id);
                      if (editable) setEditingPartId(part.id);
                    }}
                    style={{
                      left: node.x,
                      top: node.y,
                      width: PART_CARD_WIDTH,
                      height: PART_CARD_HEIGHT,
                    }}
                    className={`group absolute flex flex-col justify-between rounded-lg border p-2.5 shadow-lg select-none transition-colors ${
                      editable ? "cursor-grab" : "cursor-pointer"
                    } ${
                      isDropTarget
                        ? "border-accent-selection bg-accent-selection/10 ring-2 ring-accent-selection/60"
                        : isSelected
                          ? "border-ink-muted bg-surface-raised ring-2 ring-accent-selection/40"
                          : "border-border-control bg-surface-chrome hover:border-border-focus"
                    }`}
                  >
                    <div className="flex items-start justify-between gap-1.5">
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5">
                          <Box className="h-3.5 w-3.5 shrink-0 text-ink-muted" />
                          <span className="truncate text-xs font-semibold text-ink-primary">
                            {part.name.trim() || "Untitled Part"}
                          </span>
                        </div>
                        <div className="mt-0.5 truncate font-mono text-[10px] text-ink-muted">
                          {[part.partNumber.trim(), part.revision.trim()]
                            .filter(Boolean)
                            .join(" · ") || "—"}
                        </div>
                      </div>
                      <div className="flex shrink-0 items-center gap-1">
                        {editable && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onSelectPart(part.id);
                              setEditingPartId(part.id);
                            }}
                            title="Edit part"
                            className="rounded p-1 text-ink-muted opacity-0 group-hover:opacity-100 hover:bg-surface-raised hover:text-ink-primary cursor-pointer"
                          >
                            <Pencil className="h-3 w-3" />
                          </button>
                        )}
                        {editable && onAddPart && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onAddPart(part.id);
                            }}
                            title="Add child part"
                            className="rounded p-1 text-ink-muted opacity-0 group-hover:opacity-100 hover:bg-surface-raised hover:text-ink-primary cursor-pointer"
                          >
                            <Plus className="h-3 w-3" />
                          </button>
                        )}
                      </div>
                    </div>

                    <div className="flex items-center justify-between gap-2 border-t border-border-subtle pt-1.5 text-[10px]">
                      <span className="font-mono text-ink-muted">
                        {part.drawingIds.length} {part.drawingIds.length === 1 ? "drawing" : "drawings"}
                      </span>
                      <div className="flex items-center gap-1">{partBadges?.[part.id]}</div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

import { useRef, useState } from "react";
import { X } from "lucide-react";
import type { PageGridConfig } from "../types/project";
import {
  findGridCellRect,
  getGridCells,
  resolveGridBounds,
} from "../lib/drawingGrid";

export interface GridOverlayProps {
  page: number;
  grid: PageGridConfig | null;
  interactive: boolean;
  /** Low-contrast non-intrusive reference grid rendered when Show Grid is enabled outside Grid mode */
  subtle?: boolean;
  readOnly?: boolean;
  addAxis: "x" | "y" | null;
  highlightedZone?: string | null;
  onAddLine?: (page: number, axis: "x" | "y", value: number) => void;
  onMoveLine?: (
    page: number,
    axis: "x" | "y",
    index: number,
    nextValue: number,
  ) => void;
  onRemoveLine?: (page: number, axis: "x" | "y", index: number) => void;
}

export function GridOverlay({
  page,
  grid,
  interactive,
  subtle = false,
  readOnly = false,
  addAxis,
  highlightedZone = null,
  onAddLine,
  onMoveLine,
  onRemoveLine,
}: GridOverlayProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [hoverCoord, setHoverCoord] = useState<{ x: number; y: number } | null>(
    null,
  );
  const [dragging, setDragging] = useState<{
    axis: "x" | "y";
    index: number;
    value: number;
  } | null>(null);

  const bounds = resolveGridBounds(grid?.bounds);
  const cells = grid ? getGridCells(grid) : [];
  const highlightedCell =
    highlightedZone && grid
      ? findGridCellRect([grid], page, highlightedZone)
      : null;

  const canEdit = interactive && !readOnly;

  const getNormalizedCoords = (clientX: number, clientY: number) => {
    const rect = containerRef.current?.getBoundingClientRect();
    if (!rect || rect.width <= 0 || rect.height <= 0) return null;
    const x = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
    const y = Math.max(0, Math.min(1, (clientY - rect.top) / rect.height));
    return { x, y };
  };

  // Non-interactive mode: subtle background reference grid (Show Grid) and/or Discussion @P1-A1 highlight
  if (!interactive) {
    if (!highlightedCell && (!subtle || !grid)) return null;
    return (
      <div className="pointer-events-none absolute inset-0 z-[15]">
        {subtle && grid && (
          <>
            {cells.map((cell) => (
              <div
                key={`subtle-${cell.zone}`}
                style={{
                  left: `${cell.x * 100}%`,
                  top: `${cell.y * 100}%`,
                  width: `${cell.width * 100}%`,
                  height: `${cell.height * 100}%`,
                }}
                className="absolute"
              >
                <span className="absolute left-1 top-0.5 select-none font-mono text-[9px] font-medium text-amber-500/40">
                  {cell.zone}
                </span>
              </div>
            ))}
            {grid.xLines.map((xVal, idx) => (
              <div
                key={`sx-${idx}`}
                style={{
                  left: `${xVal * 100}%`,
                  top: `${bounds.top * 100}%`,
                  height: `${(bounds.bottom - bounds.top) * 100}%`,
                }}
                className="absolute w-0 border-l border-dashed border-amber-500/20"
              />
            ))}
            {grid.yLines.map((yVal, idx) => (
              <div
                key={`sy-${idx}`}
                style={{
                  top: `${yVal * 100}%`,
                  left: `${bounds.left * 100}%`,
                  width: `${(bounds.right - bounds.left) * 100}%`,
                }}
                className="absolute h-0 border-t border-dashed border-amber-500/20"
              />
            ))}
          </>
        )}
        {highlightedCell && (
          <div
            style={{
              left: `${highlightedCell.x * 100}%`,
              top: `${highlightedCell.y * 100}%`,
              width: `${highlightedCell.width * 100}%`,
              height: `${highlightedCell.height * 100}%`,
            }}
            className="absolute z-30 border-2 border-amber-400 bg-amber-400/15 shadow-[inset_0_0_0_1px_rgba(251,191,36,0.45)] transition-all"
          >
            <span className="absolute left-1.5 top-1 rounded bg-amber-500 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-neutral-950">
              P{page}-{highlightedCell.zone}
            </span>
          </div>
        )}
      </div>
    );
  }

  return (
    <div
      ref={containerRef}
      onPointerMove={(e) => {
        if (!canEdit || !addAxis) return;
        const pos = getNormalizedCoords(e.clientX, e.clientY);
        setHoverCoord(pos);
      }}
      onPointerLeave={() => {
        setHoverCoord(null);
      }}
      onPointerDown={(e) => {
        if (!canEdit || !addAxis || e.button !== 0) return;
        const pos = getNormalizedCoords(e.clientX, e.clientY);
        if (!pos) return;
        e.stopPropagation();
        e.preventDefault();
        onAddLine?.(page, addAxis, addAxis === "x" ? pos.x : pos.y);
      }}
      className={`absolute inset-0 z-20 ${
        canEdit && addAxis
          ? addAxis === "x"
            ? "cursor-col-resize"
            : "cursor-row-resize"
          : "pointer-events-none"
      }`}
    >
      {/* Grid Cells & Zone Labels */}
      {cells.map((cell) => {
        const isHighlighted =
          highlightedZone?.toUpperCase() === cell.zone.toUpperCase();
        return (
          <div
            key={cell.zone}
            style={{
              left: `${cell.x * 100}%`,
              top: `${cell.y * 100}%`,
              width: `${cell.width * 100}%`,
              height: `${cell.height * 100}%`,
            }}
            className={`pointer-events-none absolute border border-amber-400/20 ${
              isHighlighted ? "bg-amber-400/20 ring-2 ring-amber-400" : ""
            }`}
          >
            <span className="absolute left-1 top-1 rounded bg-neutral-950/75 px-1 py-0.5 font-mono text-[10px] font-semibold text-amber-300/90">
              {cell.zone}
            </span>
          </div>
        );
      })}

      {/* Outer Bounds Frame (when custom bounds) */}
      {grid?.bounds && (
        <div
          style={{
            left: `${bounds.left * 100}%`,
            top: `${bounds.top * 100}%`,
            width: `${(bounds.right - bounds.left) * 100}%`,
            height: `${(bounds.bottom - bounds.top) * 100}%`,
          }}
          className="pointer-events-none absolute border border-amber-400/50"
        />
      )}

      {/* Vertical X Divider Lines */}
      {(grid?.xLines ?? []).map((xVal, idx) => {
        const displayVal =
          dragging && dragging.axis === "x" && dragging.index === idx
            ? dragging.value
            : xVal;
        return (
          <div
            key={`x-${idx}`}
            style={{
              left: `${displayVal * 100}%`,
              top: `${bounds.top * 100}%`,
              height: `${(bounds.bottom - bounds.top) * 100}%`,
            }}
            onPointerDown={(e) => {
              if (!canEdit || addAxis || e.button !== 0) return;
              e.stopPropagation();
              e.preventDefault();
              const target = e.currentTarget;
              target.setPointerCapture(e.pointerId);
              setDragging({ axis: "x", index: idx, value: xVal });
            }}
            onPointerMove={(e) => {
              if (
                !dragging ||
                dragging.axis !== "x" ||
                dragging.index !== idx
              ) {
                return;
              }
              const pos = getNormalizedCoords(e.clientX, e.clientY);
              if (pos) {
                setDragging({ axis: "x", index: idx, value: pos.x });
              }
            }}
            onPointerUp={(e) => {
              if (
                !dragging ||
                dragging.axis !== "x" ||
                dragging.index !== idx
              ) {
                return;
              }
              e.stopPropagation();
              const finalVal = dragging.value;
              setDragging(null);
              onMoveLine?.(page, "x", idx, finalVal);
            }}
            onPointerCancel={() => setDragging(null)}
            className={`group absolute -ml-[5px] w-[11px] ${
              canEdit && !addAxis
                ? "pointer-events-auto cursor-col-resize"
                : "pointer-events-none"
            }`}
          >
            <div className="mx-auto h-full w-[1.5px] bg-amber-400/85 shadow-[0_0_2px_rgba(0,0,0,0.6)] group-hover:w-[2px] group-hover:bg-blue-400" />
            {canEdit && !addAxis && (
              <button
                type="button"
                aria-label={`Remove X line ${idx + 1}`}
                onPointerDown={(e) => e.stopPropagation()}
                onClick={(e) => {
                  e.stopPropagation();
                  onRemoveLine?.(page, "x", idx);
                }}
                className="absolute -top-2.5 left-1/2 flex h-4 w-4 -translate-x-1/2 items-center justify-center rounded-full border border-neutral-700 bg-neutral-950 text-neutral-300 opacity-0 transition-opacity hover:border-rose-500 hover:bg-rose-950 hover:text-rose-200 group-hover:opacity-100"
              >
                <X className="h-2.5 w-2.5" />
              </button>
            )}
          </div>
        );
      })}

      {/* Horizontal Y Divider Lines */}
      {(grid?.yLines ?? []).map((yVal, idx) => {
        const displayVal =
          dragging && dragging.axis === "y" && dragging.index === idx
            ? dragging.value
            : yVal;
        return (
          <div
            key={`y-${idx}`}
            style={{
              top: `${displayVal * 100}%`,
              left: `${bounds.left * 100}%`,
              width: `${(bounds.right - bounds.left) * 100}%`,
            }}
            onPointerDown={(e) => {
              if (!canEdit || addAxis || e.button !== 0) return;
              e.stopPropagation();
              e.preventDefault();
              const target = e.currentTarget;
              target.setPointerCapture(e.pointerId);
              setDragging({ axis: "y", index: idx, value: yVal });
            }}
            onPointerMove={(e) => {
              if (
                !dragging ||
                dragging.axis !== "y" ||
                dragging.index !== idx
              ) {
                return;
              }
              const pos = getNormalizedCoords(e.clientX, e.clientY);
              if (pos) {
                setDragging({ axis: "y", index: idx, value: pos.y });
              }
            }}
            onPointerUp={(e) => {
              if (
                !dragging ||
                dragging.axis !== "y" ||
                dragging.index !== idx
              ) {
                return;
              }
              e.stopPropagation();
              const finalVal = dragging.value;
              setDragging(null);
              onMoveLine?.(page, "y", idx, finalVal);
            }}
            onPointerCancel={() => setDragging(null)}
            className={`group absolute -mt-[5px] h-[11px] ${
              canEdit && !addAxis
                ? "pointer-events-auto cursor-row-resize"
                : "pointer-events-none"
            }`}
          >
            <div className="my-auto mt-[5px] h-[1.5px] w-full bg-amber-400/85 shadow-[0_0_2px_rgba(0,0,0,0.6)] group-hover:h-[2px] group-hover:bg-blue-400" />
            {canEdit && !addAxis && (
              <button
                type="button"
                aria-label={`Remove Y line ${idx + 1}`}
                onPointerDown={(e) => e.stopPropagation()}
                onClick={(e) => {
                  e.stopPropagation();
                  onRemoveLine?.(page, "y", idx);
                }}
                className="absolute -left-2.5 top-1/2 flex h-4 w-4 -translate-y-1/2 items-center justify-center rounded-full border border-neutral-700 bg-neutral-950 text-neutral-300 opacity-0 transition-opacity hover:border-rose-500 hover:bg-rose-950 hover:text-rose-200 group-hover:opacity-100"
              >
                <X className="h-2.5 w-2.5" />
              </button>
            )}
          </div>
        );
      })}

      {/* Live Preview Line when Adding X or Y Line */}
      {canEdit && addAxis && hoverCoord && (
        <div
          style={
            addAxis === "x"
              ? {
                  left: `${hoverCoord.x * 100}%`,
                  top: 0,
                  height: "100%",
                }
              : {
                  top: `${hoverCoord.y * 100}%`,
                  left: 0,
                  width: "100%",
                }
          }
          className={`pointer-events-none absolute ${
            addAxis === "x"
              ? "w-[2px] border-l-2 border-dashed border-blue-400"
              : "h-[2px] border-t-2 border-dashed border-blue-400"
          }`}
        />
      )}
    </div>
  );
}

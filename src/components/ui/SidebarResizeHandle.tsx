import { useRef, useState } from "react";
import {
  clampSidebarWidth,
  computeResizedSidebarWidth,
  resolveKeyboardResizeWidth,
  type SidebarResizeEdge,
} from "../../lib/sidebarWidth";
import { cn } from "./cn";

export interface SidebarResizeHandleProps {
  edge: SidebarResizeEdge;
  width: number;
  minWidth: number;
  maxWidth: number;
  defaultWidth?: number;
  onWidthChange: (nextWidth: number) => void;
  ariaLabel: string;
  className?: string;
}

/**
 * Pointer-based vertical drag separator for resizing sidebars along their left or right edge.
 * Supports double-click to reset to `defaultWidth` and keyboard arrow adjustment when focused.
 */
export function SidebarResizeHandle({
  edge,
  width,
  minWidth,
  maxWidth,
  defaultWidth,
  onWidthChange,
  ariaLabel,
  className,
}: SidebarResizeHandleProps) {
  const [isDragging, setIsDragging] = useState(false);
  const dragRef = useRef<{
    pointerId: number;
    startX: number;
    startWidth: number;
  } | null>(null);

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    dragRef.current = {
      pointerId: e.pointerId,
      startX: e.clientX,
      startWidth: width,
    };
    setIsDragging(true);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== e.pointerId) return;
    const nextWidth = computeResizedSidebarWidth(
      drag.startWidth,
      e.clientX - drag.startX,
      edge,
      minWidth,
      maxWidth,
    );
    onWidthChange(nextWidth);
  };

  const finishDrag = (e: React.PointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== e.pointerId) return;
    dragRef.current = null;
    setIsDragging(false);
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
  };

  const handleDoubleClick = () => {
    if (defaultWidth === undefined) return;
    onWidthChange(clampSidebarWidth(defaultWidth, minWidth, maxWidth));
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.nativeEvent.isComposing || e.metaKey || e.ctrlKey || e.altKey) {
      return;
    }
    const step = e.shiftKey ? 40 : 16;
    const nextWidth = resolveKeyboardResizeWidth(
      e.key,
      width,
      edge,
      minWidth,
      maxWidth,
      step,
    );
    if (nextWidth === null) return;
    e.preventDefault();
    onWidthChange(nextWidth);
  };

  return (
    <div
      role="separator"
      tabIndex={0}
      aria-orientation="vertical"
      aria-label={ariaLabel}
      aria-valuenow={Math.round(width)}
      aria-valuemin={minWidth}
      aria-valuemax={maxWidth}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={finishDrag}
      onPointerCancel={finishDrag}
      onDoubleClick={handleDoubleClick}
      onKeyDown={handleKeyDown}
      className={cn(
        "absolute inset-y-0 z-20 w-1.5 cursor-col-resize transition-colors hover:bg-blue-500/50 active:bg-blue-500/70 focus-visible:bg-blue-500/60 focus-visible:outline-none",
        edge === "right"
          ? "right-0 translate-x-1/2"
          : "left-0 -translate-x-1/2",
        isDragging && "bg-blue-500/70",
        className,
      )}
    />
  );
}

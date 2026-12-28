import { useEffect, useRef, useState } from "react";
import {
  Box,
  Check,
  ChevronDown,
  Crosshair,
  Files,
  Grid3X3,
  MessageSquare,
} from "lucide-react";
import type { DrawingAnnotsetMode } from "../types/project";
import { useI18n } from "../contexts/I18nContext";
import { FloatingMenu } from "./ui/FloatingMenu";

export interface AnnotsetModeMenuProps {
  activeMode: DrawingAnnotsetMode;
  onSelectMode: (mode: DrawingAnnotsetMode) => void;
  allowedModes?: DrawingAnnotsetMode[];
  hasModel3d?: boolean;
  pageCount?: number;
  griddedPageCount?: number;
  annotationCount?: number;
  openDiscussionCount?: number;
}

const MODE_ORDER: DrawingAnnotsetMode[] = [
  "geometry",
  "pages",
  "grid",
  "annotation",
  "discussion",
];

export function AnnotsetModeMenu({
  activeMode,
  onSelectMode,
  allowedModes,
  hasModel3d,
  pageCount,
  griddedPageCount,
  annotationCount,
  openDiscussionCount,
}: AnnotsetModeMenuProps) {
  const visibleModes =
    allowedModes && allowedModes.length > 0
      ? MODE_ORDER.filter((m) => allowedModes.includes(m))
      : MODE_ORDER;
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const menuContainerRef = useRef<HTMLDivElement | null>(null);
  const [anchorPos, setAnchorPos] = useState<{ x: number; y: number } | null>(
    null,
  );

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: PointerEvent) => {
      const target = e.target as Node | null;
      if (
        (target && triggerRef.current?.contains(target)) ||
        (target && menuContainerRef.current?.contains(target))
      ) {
        return;
      }
      setOpen(false);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.isComposing) return;
      if (e.key === "Escape") setOpen(false);
    };
    window.addEventListener("pointerdown", onPointerDown, true);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("pointerdown", onPointerDown, true);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  const getModeMeta = (mode: DrawingAnnotsetMode) => {
    switch (mode) {
      case "geometry":
        return {
          label: t("annotsetModes.geometry"),
          icon: Box,
          badge: hasModel3d ? "3D" : null,
        };
      case "pages":
        return {
          label: t("annotsetModes.pages"),
          icon: Files,
          badge:
            pageCount !== undefined && pageCount > 0 ? String(pageCount) : null,
        };
      case "grid":
        return {
          label: t("annotsetModes.grid"),
          icon: Grid3X3,
          badge:
            griddedPageCount !== undefined && griddedPageCount > 0
              ? String(griddedPageCount)
              : null,
        };
      case "annotation":
        return {
          label: t("annotsetModes.annotation"),
          icon: Crosshair,
          badge:
            annotationCount !== undefined ? String(annotationCount) : null,
        };
      case "discussion":
        return {
          label: t("annotsetModes.discussion"),
          icon: MessageSquare,
          badge:
            openDiscussionCount !== undefined && openDiscussionCount > 0
              ? String(openDiscussionCount)
              : null,
        };
    }
  };

  const activeMeta = getModeMeta(activeMode);
  const ActiveIcon = activeMeta.icon;

  const handleToggle = () => {
    if (open) {
      setOpen(false);
      return;
    }
    const rect = triggerRef.current?.getBoundingClientRect();
    if (rect) {
      setAnchorPos({ x: rect.left, y: rect.bottom + 4 });
    }
    setOpen(true);
  };

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        onClick={handleToggle}
        aria-haspopup="menu"
        aria-expanded={open}
        className="inline-flex items-center gap-1.5 rounded border border-transparent px-1.5 py-0.5 text-xs font-semibold uppercase tracking-wider text-ink-primary transition-colors hover:border-border-control hover:bg-surface-raised"
      >
        <ActiveIcon className="h-3.5 w-3.5 text-ink-muted" />
        <span>{activeMeta.label}</span>
        <ChevronDown
          className={`h-3.5 w-3.5 text-ink-muted transition-transform ${
            open ? "rotate-180" : ""
          }`}
        />
      </button>

      {open && anchorPos && (
        <FloatingMenu
          x={anchorPos.x}
          y={anchorPos.y}
          className="min-w-[196px] rounded-lg border border-border-control bg-surface-chrome shadow-2xl"
        >
          <div ref={menuContainerRef} className="py-1" role="menu">
            {visibleModes.map((mode) => {
              const meta = getModeMeta(mode);
              const Icon = meta.icon;
              const isSelected = mode === activeMode;
              return (
                <button
                  key={mode}
                  type="button"
                  role="menuitemradio"
                  aria-checked={isSelected}
                  onClick={() => {
                    setOpen(false);
                    if (mode !== activeMode) {
                      onSelectMode(mode);
                    }
                  }}
                  className={`flex w-full items-center justify-between gap-2 px-2.5 py-1.5 text-left text-xs transition-colors ${
                    isSelected
                      ? "bg-blue-500/15 text-blue-300"
                      : "text-ink-secondary hover:bg-surface-raised hover:text-ink-primary"
                  }`}
                >
                  <span className="flex items-center gap-2">
                    <Icon
                      className={`h-3.5 w-3.5 ${
                        isSelected ? "text-blue-400" : "text-ink-muted"
                      }`}
                    />
                    <span className="font-medium">{meta.label}</span>
                  </span>
                  <span className="flex items-center gap-1.5">
                    {meta.badge !== null && (
                      <span className="rounded-full bg-surface-raised px-1.5 py-0.5 font-mono text-[10px] text-ink-muted">
                        {meta.badge}
                      </span>
                    )}
                    <span className="flex h-3.5 w-3.5 items-center justify-center">
                      {isSelected && <Check className="h-3.5 w-3.5 text-blue-400" />}
                    </span>
                  </span>
                </button>
              );
            })}
          </div>
        </FloatingMenu>
      )}
    </>
  );
}

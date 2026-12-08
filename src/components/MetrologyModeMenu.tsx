import { useEffect, useRef, useState } from "react";
import {
  BarChart3,
  Check,
  ChevronDown,
  ClipboardCheck,
  DraftingCompass,
  Lock,
} from "lucide-react";
import type { MetrologySubModule } from "../types/project";
import { useI18n } from "../contexts/I18nContext";
import { FloatingMenu } from "./ui/FloatingMenu";

export interface MetrologyModeMenuProps {
  activeMode: MetrologySubModule;
  onSelectMode: (mode: MetrologySubModule) => void;
  isLocked: boolean;
  includedDimensionCount: number;
  verifyColumnCount: number;
}

const MODE_ORDER: MetrologySubModule[] = ["design", "verify", "analyze"];

export function MetrologyModeMenu({
  activeMode,
  onSelectMode,
  isLocked,
  includedDimensionCount,
  verifyColumnCount,
}: MetrologyModeMenuProps) {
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

  const getModeMeta = (mode: MetrologySubModule) => {
    switch (mode) {
      case "design":
        return {
          label: t("metrology.subDesign"),
          icon: DraftingCompass,
          badge: String(includedDimensionCount),
          lockedGate: false,
        };
      case "verify":
        return {
          label: t("metrology.subVerify"),
          icon: ClipboardCheck,
          badge: verifyColumnCount > 0 ? String(verifyColumnCount) : null,
          lockedGate: !isLocked,
        };
      case "analyze":
        return {
          label: t("metrology.subAnalyze"),
          icon: BarChart3,
          badge: includedDimensionCount > 0 ? String(includedDimensionCount) : null,
          lockedGate: !isLocked,
        };
    }
  };

  const activeMeta = getModeMeta(activeMode);
  const ActiveIcon = activeMeta.icon;

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => {
          if (open) {
            setOpen(false);
            return;
          }
          const rect = triggerRef.current?.getBoundingClientRect();
          if (rect) {
            setAnchorPos({ x: rect.left, y: rect.bottom + 4 });
          }
          setOpen(true);
        }}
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
          role="menu"
          className="min-w-[196px] rounded-lg border border-border-control bg-surface-chrome shadow-2xl"
        >
          <div ref={menuContainerRef} className="py-1">
            {MODE_ORDER.map((mode) => {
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
                    onSelectMode(mode);
                    setOpen(false);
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
                  <span className="flex items-center gap-1.5 font-mono text-[10px] text-ink-subtle">
                    {meta.lockedGate && (
                      <Lock className="h-3 w-3 text-amber-400/80" />
                    )}
                    {meta.badge !== null && (
                      <span className="rounded-full bg-surface-raised px-1.5 py-0.5 font-mono text-[10px] text-ink-muted">
                        {meta.badge}
                      </span>
                    )}
                    {isSelected && <Check className="h-3.5 w-3.5 text-blue-400" />}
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

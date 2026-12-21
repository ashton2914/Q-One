import { useEffect, useId, type ReactNode } from "react";
import { X } from "lucide-react";
import { useI18n } from "../../contexts/I18nContext";
import { cn } from "./cn";

export type ModalSize = "sm" | "md" | "lg";

export interface ModalProps {
  open: boolean;
  onClose: () => void;
  title: string;
  icon?: ReactNode;
  size?: ModalSize;
  closeLabel?: string;
  closeOnBackdrop?: boolean;
  className?: string;
  children: ReactNode;
}

const SIZE_CLASSES: Record<ModalSize, string> = {
  sm: "w-[480px] max-w-[calc(100vw-32px)]",
  md: "w-[560px] max-w-[calc(100vw-32px)]",
  lg: "h-[440px] max-h-[calc(100vh-48px)] w-[660px] max-w-[calc(100vw-32px)]",
};

export function Modal({
  open,
  onClose,
  title,
  icon,
  size = "sm",
  closeLabel,
  closeOnBackdrop = false,
  className,
  children,
}: ModalProps) {
  const { t } = useI18n();
  const titleId = useId();
  const resolvedCloseLabel = closeLabel ?? t("common.close");

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.isComposing) return;
      if (e.key === "Escape") {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby={titleId}
      onMouseDown={(e) => {
        if (closeOnBackdrop && e.target === e.currentTarget) {
          onClose();
        }
      }}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-4 backdrop-blur-[2px]"
    >
      <div
        className={cn(
          "flex flex-col overflow-hidden rounded-xl border border-border-control/90 bg-surface-chrome text-ink-primary shadow-2xl",
          SIZE_CLASSES[size],
          className,
        )}
      >
        <div className="flex shrink-0 items-center justify-between border-b border-border-subtle bg-surface-chrome px-4 py-3">
          <div className="flex items-center gap-2">
            {icon && (
              <span className="inline-flex shrink-0 text-ink-muted">
                {icon}
              </span>
            )}
            <h2
              id={titleId}
              className="text-sm font-semibold tracking-tight text-ink-primary"
            >
              {title}
            </h2>
          </div>
          <button
            type="button"
            aria-label={resolvedCloseLabel}
            onClick={onClose}
            className="inline-flex items-center gap-1 rounded px-1.5 py-1 text-xs text-ink-muted transition-colors hover:bg-surface-raised hover:text-ink-primary"
          >
            <span className="font-mono text-[10px] text-ink-subtle">Esc</span>
            <X className="h-3.5 w-3.5" />
          </button>
        </div>

        {children}
      </div>
    </div>
  );
}

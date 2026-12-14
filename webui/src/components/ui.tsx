import { useEffect, type ButtonHTMLAttributes, type InputHTMLAttributes, type ReactNode } from "react";
import { X } from "lucide-react";

type ButtonVariant = "primary" | "secondary" | "ghost" | "danger";
type ButtonSize = "sm" | "md";

export function Button({
  variant = "secondary",
  size = "md",
  className = "",
  children,
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: ButtonVariant;
  size?: ButtonSize;
}) {
  const styles: Record<ButtonVariant, string> = {
    primary:
      "bg-ink-primary text-surface-chrome hover:bg-ink-secondary border border-transparent font-medium",
    secondary:
      "bg-surface-raised text-ink-primary hover:bg-surface-hover border border-border-control",
    ghost:
      "bg-transparent text-ink-secondary hover:bg-surface-raised hover:text-ink-primary border border-transparent",
    danger:
      "bg-accent-danger/15 text-accent-danger hover:bg-accent-danger/25 border border-accent-danger/40",
  };
  const sizes: Record<ButtonSize, string> = {
    md: "rounded-md px-3 py-1.5 text-xs gap-1.5",
    sm: "rounded px-2 py-0.5 text-[11px] gap-1",
  };
  return (
    <button
      {...props}
      className={`inline-flex items-center justify-center transition-colors disabled:opacity-40 disabled:pointer-events-none cursor-pointer ${sizes[size]} ${styles[variant]} ${className}`}
    >
      {children}
    </button>
  );
}

export function Input({
  className = "",
  ...props
}: InputHTMLAttributes<HTMLInputElement>) {
  return (
    <input
      {...props}
      className={`w-full rounded-md bg-surface-chrome border border-border-control px-3 py-1.5 text-xs text-ink-primary placeholder:text-ink-subtle focus:outline-none focus:border-accent-selection ${className}`}
    />
  );
}

type BadgeTone = "neutral" | "blue" | "emerald" | "amber" | "rose";

export function Badge({
  tone = "neutral",
  className = "",
  children,
}: {
  tone?: BadgeTone;
  className?: string;
  children: ReactNode;
}) {
  const tones: Record<BadgeTone, string> = {
    neutral: "bg-surface-raised text-ink-secondary border-border-control",
    blue: "bg-accent-selection/15 text-accent-selection border-accent-selection/30",
    emerald: "bg-accent-active/15 text-accent-active border-accent-active/30",
    amber: "bg-accent-warning/15 text-accent-warning border-accent-warning/30",
    rose: "bg-accent-danger/15 text-accent-danger border-accent-danger/30",
  };
  return (
    <span
      className={`inline-flex items-center gap-1 rounded border px-1.5 py-0.5 text-[11px] font-medium ${tones[tone]} ${className}`}
    >
      {children}
    </span>
  );
}

export function Switch({
  checked,
  onChange,
  disabled = false,
  tone = "blue",
  label,
}: {
  checked: boolean;
  onChange: (next: boolean) => void;
  disabled?: boolean;
  tone?: "blue" | "amber";
  label?: string;
}) {
  const activeBg = tone === "amber" ? "bg-accent-warning" : "bg-accent-selection";
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full border transition-colors cursor-pointer disabled:opacity-40 disabled:pointer-events-none ${
        checked ? `${activeBg} border-transparent` : "bg-surface-chrome border-border-control"
      }`}
    >
      <span
        className={`inline-block h-3.5 w-3.5 rounded-full bg-ink-primary transition-transform ${
          checked ? "translate-x-4" : "translate-x-0.5"
        }`}
      />
    </button>
  );
}

export function Modal({
  open,
  onClose,
  title,
  children,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  children: ReactNode;
}) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!open) return null;
  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className="w-full max-w-md rounded-lg border border-border-control bg-surface-canvas shadow-2xl"
      >
        <div className="flex items-center justify-between border-b border-border-subtle px-4 py-3">
          <h2 className="text-sm font-semibold text-ink-primary">{title}</h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="rounded p-1 text-ink-muted hover:bg-surface-raised hover:text-ink-primary cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
        <div className="p-4">{children}</div>
      </div>
    </div>
  );
}

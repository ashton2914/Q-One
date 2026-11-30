import { cn } from "./cn";

export type SwitchTone = "accent" | "warning";

export interface SwitchProps {
  checked: boolean;
  onCheckedChange: (checked: boolean) => void;
  "aria-label": string;
  tone?: SwitchTone;
  disabled?: boolean;
  className?: string;
}

const ACTIVE_TONE_CLASSES: Record<SwitchTone, string> = {
  accent: "bg-blue-600",
  warning: "bg-amber-500",
};

export function Switch({
  checked,
  onCheckedChange,
  "aria-label": ariaLabel,
  tone = "accent",
  disabled = false,
  className,
}: SwitchProps) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={ariaLabel}
      disabled={disabled}
      onClick={() => onCheckedChange(!checked)}
      className={cn(
        "relative inline-flex h-5 w-9 shrink-0 cursor-pointer items-center rounded-full transition-colors disabled:cursor-not-allowed disabled:opacity-50",
        checked ? ACTIVE_TONE_CLASSES[tone] : "bg-surface-hover",
        className,
      )}
    >
      <span
        className={cn(
          "inline-block h-3.5 w-3.5 transform rounded-full bg-white transition-transform",
          checked ? "translate-x-4.5" : "translate-x-1",
        )}
      />
    </button>
  );
}

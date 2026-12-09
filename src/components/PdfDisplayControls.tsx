import { Contrast, Grid3X3, Moon, Sun } from "lucide-react";
import { useI18n } from "../contexts/I18nContext";
import {
  MAX_CUSTOM_LINE_WIDTH,
  MIN_CUSTOM_LINE_WIDTH,
  type PdfDisplaySettings,
} from "../lib/pdfDisplay";
import { Switch } from "./ui/Switch";

export interface PdfDisplayControlsProps {
  settings: PdfDisplaySettings;
  onChange: (patch: Partial<PdfDisplaySettings>) => void;
  layout?: "popover" | "preferences";
}

export function PdfDisplayControls({
  settings,
  onChange,
  layout = "popover",
}: PdfDisplayControlsProps) {
  const { t } = useI18n();
  const isPreferences = layout === "preferences";

  return (
    <div className={isPreferences ? "flex flex-col gap-3.5" : "flex flex-col gap-3"}>
      {/* 1. Light / Dark Theme */}
      <div className="flex flex-col gap-1.5">
        <span className="text-[11px] text-ink-muted">
          {t("viewer.backgroundTheme")}
        </span>
        <div className="grid grid-cols-2 gap-1 rounded border border-border-subtle bg-surface-chrome p-0.5">
          <button
            type="button"
            onClick={() => onChange({ theme: "light" })}
            className={`inline-flex items-center justify-center gap-1.5 rounded py-1 text-[11px] font-medium transition-colors ${
              settings.theme === "light"
                ? "bg-surface-hover text-ink-primary"
                : "text-ink-muted hover:text-ink-primary"
            }`}
          >
            <Sun className="h-3.5 w-3.5" />
            {t("viewer.themeLight")}
          </button>
          <button
            type="button"
            onClick={() => onChange({ theme: "dark" })}
            className={`inline-flex items-center justify-center gap-1.5 rounded py-1 text-[11px] font-medium transition-colors ${
              settings.theme === "dark"
                ? "bg-surface-hover text-ink-primary"
                : "text-ink-muted hover:text-ink-primary"
            }`}
          >
            <Moon className="h-3.5 w-3.5" />
            {t("viewer.themeDark")}
          </button>
        </div>
      </div>

      {/* 2. Line Weight */}
      <div className="flex flex-col gap-1.5">
        <div className="flex items-center justify-between">
          <span className="text-[11px] text-ink-muted">
            {t("viewer.lineWeight")}
          </span>
          {settings.lineWeightMode === "custom" && (
            <span className="font-mono text-[10px] text-ink-secondary">
              {settings.customLineWidth.toFixed(2)}px
            </span>
          )}
        </div>
        <div className="grid grid-cols-3 gap-1 rounded border border-border-subtle bg-surface-chrome p-0.5">
          {(
            [
              { value: "original", label: t("viewer.lineWeightOriginal") },
              { value: "thin", label: t("viewer.lineWeightHairline") },
              { value: "custom", label: t("viewer.lineWeightCustom") },
            ] as const
          ).map((opt) => (
            <button
              key={opt.value}
              type="button"
              onClick={() => onChange({ lineWeightMode: opt.value })}
              className={`rounded py-1 text-[11px] font-medium transition-colors ${
                settings.lineWeightMode === opt.value
                  ? "bg-surface-hover text-ink-primary"
                  : "text-ink-muted hover:text-ink-primary"
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>
        {settings.lineWeightMode === "custom" && (
          <div className="flex items-center gap-2 pt-0.5">
            <span className="font-mono text-[10px] text-ink-subtle">
              {MIN_CUSTOM_LINE_WIDTH}
            </span>
            <input
              type="range"
              min={MIN_CUSTOM_LINE_WIDTH}
              max={MAX_CUSTOM_LINE_WIDTH}
              step={0.25}
              value={settings.customLineWidth}
              aria-label={t("viewer.lineWeight")}
              onChange={(e) => {
                const val = Number.parseFloat(e.target.value);
                if (Number.isFinite(val)) {
                  onChange({ customLineWidth: val });
                }
              }}
              className="h-1.5 flex-1 cursor-pointer accent-neutral-200"
            />
            <span className="font-mono text-[10px] text-ink-subtle">
              {MAX_CUSTOM_LINE_WIDTH}
            </span>
          </div>
        )}
      </div>

      {/* 3. High Contrast Monochrome */}
      <div className="flex items-center justify-between gap-3 border-t border-border-subtle pt-2.5">
        <div className="flex items-center gap-2">
          <Contrast className="h-3.5 w-3.5 shrink-0 text-ink-muted" />
          <div className="flex flex-col">
            <span className="text-[11px] font-medium text-ink-primary">
              {t("viewer.highContrast")}
            </span>
            <span className="text-[10px] text-ink-subtle">
              {t("viewer.highContrastDescription")}
            </span>
          </div>
        </div>
        <Switch
          checked={settings.highContrast}
          onCheckedChange={(checked) => onChange({ highContrast: checked })}
          aria-label={t("viewer.highContrast")}
        />
      </div>

      {/* 4. Show Grid Overlay */}
      <div className="flex items-center justify-between gap-3 border-t border-border-subtle pt-2.5">
        <div className="flex items-center gap-2">
          <Grid3X3 className="h-3.5 w-3.5 shrink-0 text-ink-muted" />
          <div className="flex flex-col">
            <span className="text-[11px] font-medium text-ink-primary">
              {t("viewer.showGrid")}
            </span>
            <span className="text-[10px] text-ink-subtle">
              {t("viewer.showGridDescription")}
            </span>
          </div>
        </div>
        <Switch
          checked={settings.showGrid}
          onCheckedChange={(checked) => onChange({ showGrid: checked })}
          aria-label={t("viewer.showGrid")}
        />
      </div>
    </div>
  );
}

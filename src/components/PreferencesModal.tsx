import { useEffect, useRef, useState } from "react";
import {
  AlertTriangle,
  Check,
  Copy,
  Download,
  Eye,
  EyeOff,
  Globe,
  KeyRound,
  Minus,
  Plug,
  Plus,
  RefreshCw,
  RotateCcw,
  Save,
  Settings,
  SlidersHorizontal,
} from "lucide-react";
import type { AppSettings } from "../lib/tauriApi";
import {
  LANGUAGE_OPTIONS,
  getLocaleNativeName,
  resolveLocale,
  type LanguagePreference,
} from "../lib/i18n";
import { useI18n } from "../contexts/I18nContext";
import {
  buildMcpClientConfigSnippet,
  buildMcpEndpointUrl,
  generateMcpApiKey,
  isLoopbackHost,
  normalizeMcpSettings,
  type McpServerStatus,
  type McpSettings,
} from "../lib/mcp";
import {
  DEFAULT_UI_ZOOM,
  MAX_UI_ZOOM,
  MIN_UI_ZOOM,
  UI_ZOOM_PRESETS,
  formatUiZoomPercent,
  normalizeUiZoom,
  stepUiZoom,
} from "../lib/uiZoom";
import { Badge, Button, Input, Modal, Switch } from "./ui";
import { PdfDisplayControls } from "./PdfDisplayControls";
import {
  DEFAULT_PDF_DISPLAY_SETTINGS,
  hasCustomPdfDisplaySettings,
  updatePdfDisplaySettings,
} from "../lib/pdfDisplay";
import {
  DEFAULT_GEOMETRY_DISPLAY_SETTINGS,
  hasCustomGeometryDisplaySettings,
  normalizeGeometryDisplaySettings,
  type GeometryBackgroundStyle,
  type GeometryBackgroundTheme,
} from "../lib/geometryState";

export type PreferenceSectionId =
  | "general"
  | "saving"
  | "display"
  | "mcp"
  | "updates";

export interface PreferencesModalProps {
  open: boolean;
  settings: AppSettings;
  onUpdateSettings: (patch: Partial<AppSettings>) => void;
  mcpStatus?: McpServerStatus | null;
  onApplyMcpSettings?: (mcp: McpSettings) => Promise<void>;
  onClose: () => void;
}

export function PreferencesModal({
  open,
  settings,
  onUpdateSettings,
  mcpStatus,
  onApplyMcpSettings,
  onClose,
}: PreferencesModalProps) {
  const { t } = useI18n();
  const [activeSection, setActiveSection] =
    useState<PreferenceSectionId>("general");
  const initialGpuPrefRef = useRef<boolean | null>(null);
  if (open && initialGpuPrefRef.current === null) {
    initialGpuPrefRef.current = settings.preferHighPerformanceGpu;
  }
  const gpuRestartRequired =
    initialGpuPrefRef.current !== null &&
    settings.preferHighPerformanceGpu !== initialGpuPrefRef.current;
  const detectedSystemLocale = resolveLocale("auto");
  const detectedSystemNativeName = getLocaleNativeName(detectedSystemLocale);

  const preferenceSections: Array<{
    id: PreferenceSectionId;
    label: string;
    description: string;
    icon: typeof Save;
  }> = [
    {
      id: "general",
      label: t("preferences.section.general"),
      description: t("preferences.section.generalDesc"),
      icon: Globe,
    },
    {
      id: "saving",
      label: t("preferences.section.saving"),
      description: t("preferences.section.savingDesc"),
      icon: Save,
    },
    {
      id: "display",
      label: t("preferences.section.display"),
      description: t("preferences.section.displayDesc"),
      icon: SlidersHorizontal,
    },
    {
      id: "mcp",
      label: t("preferences.section.mcp"),
      description: t("preferences.section.mcpDesc"),
      icon: Plug,
    },
    {
      id: "updates",
      label: t("preferences.section.updates"),
      description: t("preferences.section.updatesDesc"),
      icon: Download,
    },
  ];
  const [mcpHostDraft, setMcpHostDraft] = useState(settings.mcp.host);
  const [mcpPortDraft, setMcpPortDraft] = useState(String(settings.mcp.port));
  const [mcpKeyDraft, setMcpKeyDraft] = useState(settings.mcp.apiKey);
  const [showApiKey, setShowApiKey] = useState(false);
  const [applyingMcp, setApplyingMcp] = useState(false);
  const [copiedTarget, setCopiedTarget] = useState<"url" | "config" | null>(
    null,
  );

  useEffect(() => {
    setMcpHostDraft(settings.mcp.host);
    setMcpPortDraft(String(settings.mcp.port));
    setMcpKeyDraft(settings.mcp.apiKey);
  }, [settings.mcp.host, settings.mcp.port, settings.mcp.apiKey, open]);

  const parsedDraftPort = Number.parseInt(mcpPortDraft.trim(), 10);
  const isDraftPortValid =
    Number.isInteger(parsedDraftPort) &&
    parsedDraftPort >= 1 &&
    parsedDraftPort <= 65535;
  const normalizedDraftHost = mcpHostDraft.trim() || "127.0.0.1";
  const hasMcpDraftChanges =
    normalizedDraftHost !== settings.mcp.host ||
    (isDraftPortValid && parsedDraftPort !== settings.mcp.port) ||
    mcpKeyDraft !== settings.mcp.apiKey;

  const commitMcpSettings = async (next: McpSettings) => {
    const normalized = normalizeMcpSettings(next);
    setApplyingMcp(true);
    try {
      if (onApplyMcpSettings) {
        await onApplyMcpSettings(normalized);
      } else {
        onUpdateSettings({ mcp: normalized });
      }
    } finally {
      setApplyingMcp(false);
    }
  };

  const handleCopyText = async (target: "url" | "config", text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedTarget(target);
      window.setTimeout(() => {
        setCopiedTarget((curr) => (curr === target ? null : curr));
      }, 1800);
    } catch {
      // Ignore clipboard failures
    }
  };

  const activeEndpointUrl =
    mcpStatus?.url || buildMcpEndpointUrl(settings.mcp.host, settings.mcp.port);
  const clientConfigSnippet = buildMcpClientConfigSnippet({
    host: settings.mcp.host,
    port: mcpStatus?.port ?? settings.mcp.port,
    apiKey: settings.mcp.apiKey,
  });

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={t("preferences.title")}
      icon={<Settings className="h-4 w-4" />}
      size="lg"
      closeLabel={t("preferences.closeLabel")}
    >
      {/* Two-column body: extensible category rail + scrollable settings pane */}
      <div className="flex min-h-0 flex-1">
          <nav
            aria-label={t("preferences.categoriesAria")}
            className="flex w-48 shrink-0 flex-col gap-1 border-r border-neutral-800/90 bg-neutral-950/90 p-2"
          >
            {preferenceSections.map((sec) => {
              const Icon = sec.icon;
              const isActive = activeSection === sec.id;
              return (
                <button
                  key={sec.id}
                  type="button"
                  onClick={() => setActiveSection(sec.id)}
                  className={`flex w-full items-center gap-2.5 rounded-md px-2.5 py-2 text-left transition-colors ${
                    isActive
                      ? "bg-neutral-800/90 text-white ring-1 ring-neutral-700/80"
                      : "text-neutral-400 hover:bg-neutral-900 hover:text-neutral-200"
                  }`}
                >
                  <Icon
                    className={`h-3.5 w-3.5 shrink-0 ${
                      isActive ? "text-neutral-100" : "text-neutral-500"
                    }`}
                  />
                  <div className="min-w-0">
                    <div className="truncate text-xs font-medium">
                      {sec.label}
                    </div>
                    <div className="truncate text-[10px] text-neutral-500">
                      {sec.description}
                    </div>
                  </div>
                </button>
              );
            })}
          </nav>

          <div className="flex min-w-0 flex-1 flex-col overflow-y-auto p-5">
            {activeSection === "general" && (
              <div className="space-y-5">
                <div>
                  <h3 className="text-xs font-semibold uppercase tracking-wider text-ink-secondary">
                    {t("preferences.general.heading")}
                  </h3>
                  <p className="mt-1 text-xs text-ink-subtle">
                    {t("preferences.general.subtitle")}
                  </p>
                </div>

                <div className="rounded-lg border border-border-subtle bg-surface-canvas/50 p-3.5">
                  <div className="flex items-start justify-between gap-4">
                    <div className="min-w-0">
                      <div className="text-xs font-medium text-ink-primary">
                        {t("preferences.general.languageTitle")}
                      </div>
                      <p className="mt-1 text-[11px] leading-relaxed text-ink-muted">
                        {t("preferences.general.languageDesc")}
                      </p>
                    </div>
                    <select
                      aria-label={t("preferences.general.languageAria")}
                      value={settings.language}
                      onChange={(e) =>
                        onUpdateSettings({
                          language: e.target.value as LanguagePreference,
                        })
                      }
                      className="mt-0.5 shrink-0 rounded-md border border-border-control bg-surface-chrome px-2.5 py-1.5 text-xs text-ink-primary transition-colors hover:border-neutral-600 focus:border-blue-500 focus:outline-none"
                    >
                      <option value="auto">
                        {t("language.autoWithDetected", {
                          language: detectedSystemNativeName,
                        })}
                      </option>
                      {LANGUAGE_OPTIONS.map((opt) => (
                        <option key={opt.code} value={opt.code}>
                          {opt.nativeLabel}
                        </option>
                      ))}
                    </select>
                  </div>

                  {settings.language === "auto" && (
                    <div className="mt-3 flex items-center justify-between border-t border-border-subtle pt-2.5 text-[11px] text-ink-subtle">
                      <span>
                        {t("language.systemDetected", {
                          language: detectedSystemNativeName,
                        })}
                      </span>
                      <span className="font-mono text-[10px] text-ink-muted">
                        {detectedSystemLocale}
                      </span>
                    </div>
                  )}
                </div>
              </div>
            )}

            {activeSection === "saving" && (
              <div className="space-y-5">
                <div>
                  <h3 className="text-xs font-semibold uppercase tracking-wider text-neutral-300">
                    {t("preferences.saving.heading")}
                  </h3>
                  <p className="mt-1 text-xs text-neutral-500">
                    {t("preferences.saving.subtitle")}
                  </p>
                </div>

                <div className="rounded-lg border border-neutral-800 bg-neutral-900/50 p-3.5">
                  <div className="flex items-start justify-between gap-4">
                    <div className="min-w-0">
                      <div className="text-xs font-medium text-neutral-100">
                        {t("preferences.saving.autoSaveTitle")}
                      </div>
                      <p className="mt-1 text-[11px] leading-relaxed text-neutral-400">
                        {t("preferences.saving.autoSaveDesc")}
                      </p>
                    </div>
                    <Switch
                      checked={settings.autoSaveEnabled}
                      onCheckedChange={(checked) =>
                        onUpdateSettings({ autoSaveEnabled: checked })
                      }
                      aria-label={t("preferences.saving.autoSaveAria")}
                      className="mt-0.5"
                    />
                  </div>
                </div>
              </div>
            )}

            {activeSection === "display" && (
              <div className="space-y-5">
                <div>
                  <h3 className="text-xs font-semibold uppercase tracking-wider text-ink-secondary">
                    {t("preferences.display.heading")}
                  </h3>
                  <p className="mt-1 text-xs text-ink-subtle">
                    {t("preferences.display.subtitle")}
                  </p>
                </div>

                <div className="rounded-lg border border-border-subtle bg-surface-canvas/50 p-3.5">
                  <div className="flex items-start justify-between gap-4">
                    <div className="min-w-0">
                      <div className="text-xs font-medium text-ink-primary">
                        {t("preferences.display.uiZoomTitle")}
                      </div>
                      <p className="mt-1 text-[11px] leading-relaxed text-ink-muted">
                        {t("preferences.display.uiZoomDesc")}
                      </p>
                    </div>
                    <div className="flex shrink-0 items-center gap-1.5">
                      <Button
                        variant="secondary"
                        size="xs"
                        aria-label={t("preferences.display.uiZoomOutAria")}
                        disabled={normalizeUiZoom(settings.uiZoom) <= MIN_UI_ZOOM}
                        onClick={() =>
                          onUpdateSettings({
                            uiZoom: stepUiZoom(settings.uiZoom, "out"),
                          })
                        }
                      >
                        <Minus className="h-3 w-3" />
                      </Button>
                      <span className="min-w-[3.25rem] text-center font-mono text-xs font-medium text-ink-primary">
                        {formatUiZoomPercent(settings.uiZoom)}
                      </span>
                      <Button
                        variant="secondary"
                        size="xs"
                        aria-label={t("preferences.display.uiZoomInAria")}
                        disabled={normalizeUiZoom(settings.uiZoom) >= MAX_UI_ZOOM}
                        onClick={() =>
                          onUpdateSettings({
                            uiZoom: stepUiZoom(settings.uiZoom, "in"),
                          })
                        }
                      >
                        <Plus className="h-3 w-3" />
                      </Button>
                      <Button
                        variant="ghost"
                        size="xs"
                        aria-label={t("preferences.display.uiZoomResetAria")}
                        disabled={
                          normalizeUiZoom(settings.uiZoom) === DEFAULT_UI_ZOOM
                        }
                        onClick={() =>
                          onUpdateSettings({ uiZoom: DEFAULT_UI_ZOOM })
                        }
                      >
                        <RotateCcw className="h-3 w-3" />
                        {t("preferences.display.uiZoomReset")}
                      </Button>
                    </div>
                  </div>

                  <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-border-subtle pt-2.5">
                    <div className="inline-flex items-center rounded border border-border-subtle bg-surface-chrome p-0.5 font-mono text-[11px]">
                      {UI_ZOOM_PRESETS.map((preset) => {
                        const selected =
                          normalizeUiZoom(settings.uiZoom) === preset;
                        return (
                          <button
                            key={preset}
                            type="button"
                            onClick={() => onUpdateSettings({ uiZoom: preset })}
                            className={`rounded px-2 py-0.5 transition-colors ${
                              selected
                                ? "bg-neutral-700 text-white"
                                : "text-ink-muted hover:text-ink-primary"
                            }`}
                          >
                            {formatUiZoomPercent(preset)}
                          </button>
                        );
                      })}
                    </div>
                    <span className="font-mono text-[10px] text-ink-subtle">
                      {t("preferences.display.uiZoomShortcutHint")}
                    </span>
                  </div>
                </div>

                <div className="rounded-lg border border-neutral-800 bg-neutral-900/50 p-3.5">
                  <div className="flex items-center justify-between gap-4">
                    <div>
                      <div className="text-xs font-medium text-neutral-100">
                        {t("preferences.display.sortTitle")}
                      </div>
                      <p className="mt-0.5 text-[11px] text-neutral-400">
                        {t("preferences.display.sortDesc")}
                      </p>
                    </div>
                    <div
                      role="group"
                      aria-label={t("preferences.display.sortAria")}
                      className="inline-flex shrink-0 items-center rounded border border-neutral-800 bg-neutral-950 p-0.5 text-[11px]"
                    >
                      {(
                        [
                          {
                            id: "custom",
                            label: t("preferences.display.sortCustom"),
                          },
                          {
                            id: "alpha_asc",
                            label: t("preferences.display.sortAlphaAsc"),
                          },
                          {
                            id: "alpha_desc",
                            label: t("preferences.display.sortAlphaDesc"),
                          },
                        ] as const
                      ).map((opt) => (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() =>
                            onUpdateSettings({ drawingSortMode: opt.id })
                          }
                          className={`rounded px-2 py-0.5 font-mono transition-colors ${
                            settings.drawingSortMode === opt.id
                              ? "bg-neutral-700 text-white"
                              : "text-neutral-400 hover:text-neutral-200"
                          }`}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>

                <div className="rounded-lg border border-border-subtle bg-surface-canvas/50 p-3.5">
                  <div className="mb-3 flex items-start justify-between gap-4 border-b border-border-subtle pb-2.5">
                    <div className="min-w-0">
                      <div className="text-xs font-medium text-ink-primary">
                        {t("preferences.display.pdfDisplayTitle")}
                      </div>
                      <p className="mt-1 text-[11px] leading-relaxed text-ink-muted">
                        {t("preferences.display.pdfDisplayDesc")}
                      </p>
                    </div>
                    <Button
                      variant="ghost"
                      size="xs"
                      disabled={
                        !hasCustomPdfDisplaySettings(settings.pdfDisplay)
                      }
                      onClick={() =>
                        onUpdateSettings({
                          pdfDisplay: { ...DEFAULT_PDF_DISPLAY_SETTINGS },
                        })
                      }
                    >
                      <RotateCcw className="h-3 w-3" />
                      {t("viewer.reset")}
                    </Button>
                  </div>
                  <PdfDisplayControls
                    settings={settings.pdfDisplay}
                    onChange={(patch) =>
                      onUpdateSettings({
                        pdfDisplay: updatePdfDisplaySettings(
                          settings.pdfDisplay,
                          patch,
                        ),
                      })
                    }
                    layout="preferences"
                  />
                </div>

                <div className="rounded-lg border border-border-subtle bg-surface-canvas/50 p-3.5">
                  <div className="mb-3 flex items-start justify-between gap-4 border-b border-border-subtle pb-2.5">
                    <div className="min-w-0">
                      <div className="text-xs font-medium text-ink-primary">
                        {t("preferences.display.geometryDisplayTitle")}
                      </div>
                      <p className="mt-1 text-[11px] leading-relaxed text-ink-muted">
                        {t("preferences.display.geometryDisplayDesc")}
                      </p>
                    </div>
                    <Button
                      variant="ghost"
                      size="xs"
                      disabled={
                        !hasCustomGeometryDisplaySettings(
                          settings.geometryDisplay,
                        )
                      }
                      onClick={() =>
                        onUpdateSettings({
                          geometryDisplay: {
                            ...DEFAULT_GEOMETRY_DISPLAY_SETTINGS,
                          },
                        })
                      }
                    >
                      <RotateCcw className="h-3 w-3" />
                      {t("viewer.reset")}
                    </Button>
                  </div>

                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div>
                      <div className="mb-1.5 text-[11px] font-medium text-ink-secondary">
                        {t("geometry.backgroundTheme")}
                      </div>
                      <div className="grid grid-cols-2 gap-1.5">
                        {(["dark", "light"] as GeometryBackgroundTheme[]).map(
                          (themeOpt) => {
                            const active =
                              settings.geometryDisplay.theme === themeOpt;
                            return (
                              <button
                                key={themeOpt}
                                type="button"
                                onClick={() =>
                                  onUpdateSettings({
                                    geometryDisplay:
                                      normalizeGeometryDisplaySettings({
                                        ...settings.geometryDisplay,
                                        theme: themeOpt,
                                      }),
                                  })
                                }
                                className={`rounded-md border px-2.5 py-1.5 text-xs transition-colors ${
                                  active
                                    ? "border-blue-500/60 bg-blue-500/20 text-blue-300"
                                    : "border-border-control bg-surface-raised/60 text-ink-secondary hover:bg-surface-raised hover:text-ink-primary"
                                }`}
                              >
                                {themeOpt === "dark"
                                  ? t("geometry.themeDark")
                                  : t("geometry.themeLight")}
                              </button>
                            );
                          },
                        )}
                      </div>
                    </div>

                    <div>
                      <div className="mb-1.5 text-[11px] font-medium text-ink-secondary">
                        {t("geometry.backgroundStyle")}
                      </div>
                      <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-4">
                        {(
                          [
                            "solid",
                            "gradient",
                            "grid",
                            "dots",
                          ] as GeometryBackgroundStyle[]
                        ).map((styleOpt) => {
                          const active =
                            settings.geometryDisplay.backgroundStyle ===
                            styleOpt;
                          return (
                            <button
                              key={styleOpt}
                              type="button"
                              onClick={() =>
                                onUpdateSettings({
                                  geometryDisplay:
                                    normalizeGeometryDisplaySettings({
                                      ...settings.geometryDisplay,
                                      backgroundStyle: styleOpt,
                                    }),
                                })
                              }
                              className={`rounded-md border px-2 py-1.5 text-xs transition-colors ${
                                active
                                  ? "border-blue-500/60 bg-blue-500/20 text-blue-300"
                                  : "border-border-control bg-surface-raised/60 text-ink-secondary hover:bg-surface-raised hover:text-ink-primary"
                              }`}
                            >
                              {t(`geometry.bgStyle_${styleOpt}`)}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  </div>
                </div>

                <div className="rounded-lg border border-border-subtle bg-surface-canvas/50 p-3.5">
                  <div className="flex items-start justify-between gap-4">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-xs font-medium text-ink-primary">
                          {t("preferences.display.gpuTitle")}
                        </span>
                        {gpuRestartRequired && (
                          <Badge tone="warning">
                            {t("preferences.display.gpuRestartBadge")}
                          </Badge>
                        )}
                      </div>
                      <p className="mt-1 text-[11px] leading-relaxed text-ink-muted">
                        {t("preferences.display.gpuDesc")}
                      </p>
                    </div>
                    <Switch
                      checked={settings.preferHighPerformanceGpu}
                      onCheckedChange={(checked) =>
                        onUpdateSettings({ preferHighPerformanceGpu: checked })
                      }
                      aria-label={t("preferences.display.gpuTitle")}
                    />
                  </div>
                </div>
              </div>
            )}

            {activeSection === "mcp" && (
              <div className="space-y-4">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <h3 className="text-xs font-semibold uppercase tracking-wider text-ink-secondary">
                      {t("preferences.mcp.heading")}
                    </h3>
                    <p className="mt-1 text-xs text-ink-subtle">
                      {t("preferences.mcp.subtitle")}
                    </p>
                  </div>
                  <Badge
                    tone={
                      mcpStatus?.lastError
                        ? "danger"
                        : mcpStatus?.running
                          ? "active"
                          : "neutral"
                    }
                    dot
                    className="shrink-0 font-mono"
                  >
                    {mcpStatus?.lastError
                      ? t("preferences.mcp.statusError")
                      : mcpStatus?.running
                        ? t("preferences.mcp.statusRunning")
                        : t("preferences.mcp.statusStopped")}
                  </Badge>
                </div>

                {mcpStatus?.lastError && (
                  <div className="rounded-lg border border-rose-500/40 bg-rose-500/10 p-2.5 text-[11px] text-rose-300">
                    <span className="font-mono">{mcpStatus.lastError}</span>
                  </div>
                )}

                <div className="rounded-lg border border-border-subtle bg-surface-canvas/50 p-3.5">
                  <div className="flex items-start justify-between gap-4">
                    <div className="min-w-0">
                      <div className="text-xs font-medium text-ink-primary">
                        {t("preferences.mcp.enableTitle")}
                      </div>
                      <p className="mt-1 text-[11px] leading-relaxed text-ink-muted">
                        {t("preferences.mcp.enableDesc")}
                      </p>
                    </div>
                    <Switch
                      checked={settings.mcp.enabled}
                      disabled={applyingMcp}
                      onCheckedChange={(checked) => {
                        void commitMcpSettings({
                          ...settings.mcp,
                          enabled: checked,
                        });
                      }}
                      aria-label={t("preferences.mcp.enableAria")}
                      className="mt-0.5"
                    />
                  </div>
                </div>

                <div className="space-y-3 rounded-lg border border-border-subtle bg-surface-canvas/50 p-3.5">
                  <div className="grid grid-cols-3 gap-2.5">
                    <label className="col-span-2 block">
                      <span className="block text-[11px] font-medium text-ink-secondary">
                        {t("preferences.mcp.listenHost")}
                      </span>
                      <Input
                        surface="on-canvas"
                        mono
                        value={mcpHostDraft}
                        onChange={(e) => setMcpHostDraft(e.target.value)}
                        placeholder="127.0.0.1"
                        className="mt-1"
                      />
                    </label>
                    <label className="block">
                      <span className="block text-[11px] font-medium text-ink-secondary">
                        {t("preferences.mcp.port")}
                      </span>
                      <Input
                        surface="on-canvas"
                        mono
                        inputMode="numeric"
                        value={mcpPortDraft}
                        onChange={(e) => setMcpPortDraft(e.target.value)}
                        placeholder="47891"
                        className={`mt-1 ${
                          !isDraftPortValid
                            ? "border-rose-500 focus:border-rose-400"
                            : ""
                        }`}
                      />
                    </label>
                  </div>

                  <div>
                    <div className="flex items-center justify-between">
                      <span className="text-[11px] font-medium text-ink-secondary">
                        {t("preferences.mcp.accessKey")}
                      </span>
                      <div className="flex items-center gap-1.5">
                        <Button
                          variant="ghost"
                          size="xs"
                          onClick={() => {
                            setMcpKeyDraft(generateMcpApiKey());
                            setShowApiKey(true);
                          }}
                        >
                          <KeyRound className="h-3 w-3" />
                          {t("preferences.mcp.generate")}
                        </Button>
                        {mcpKeyDraft.length > 0 && (
                          <Button
                            variant="ghost"
                            size="xs"
                            onClick={() => setMcpKeyDraft("")}
                          >
                            {t("common.clear")}
                          </Button>
                        )}
                      </div>
                    </div>
                    <div className="mt-1 flex items-center gap-1.5">
                      <Input
                        surface="on-canvas"
                        mono
                        type={showApiKey ? "text" : "password"}
                        value={mcpKeyDraft}
                        onChange={(e) => setMcpKeyDraft(e.target.value)}
                        placeholder={t("preferences.mcp.accessKeyPlaceholder")}
                      />
                      <Button
                        variant="secondary"
                        size="xs"
                        aria-label={
                          showApiKey
                            ? t("preferences.mcp.hideApiKey")
                            : t("preferences.mcp.showApiKey")
                        }
                        onClick={() => setShowApiKey((v) => !v)}
                        className="h-[26px] shrink-0 px-2"
                      >
                        {showApiKey ? (
                          <EyeOff className="h-3 w-3" />
                        ) : (
                          <Eye className="h-3 w-3" />
                        )}
                      </Button>
                    </div>
                    <p className="mt-1 text-[10px] text-ink-subtle">
                      {t("preferences.mcp.authHeaderHint")}
                    </p>
                  </div>

                  {!isLoopbackHost(normalizedDraftHost) &&
                    mcpKeyDraft.trim().length === 0 && (
                      <div className="flex items-start gap-2 rounded border border-amber-500/40 bg-amber-500/10 p-2 text-[11px] text-amber-300">
                        <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                        <span>{t("preferences.mcp.nonLoopbackWarning")}</span>
                      </div>
                    )}

                  <div className="flex items-center justify-between border-t border-border-subtle pt-2.5">
                    <span className="text-[10px] text-ink-subtle">
                      {t("preferences.mcp.restartHint")}
                    </span>
                    <Button
                      variant={hasMcpDraftChanges ? "primary" : "secondary"}
                      size="xs"
                      disabled={
                        applyingMcp || !isDraftPortValid || !hasMcpDraftChanges
                      }
                      onClick={() => {
                        void commitMcpSettings({
                          enabled: settings.mcp.enabled,
                          host: normalizedDraftHost,
                          port: parsedDraftPort,
                          apiKey: mcpKeyDraft,
                        });
                      }}
                    >
                      <RefreshCw
                        className={`h-3 w-3 ${applyingMcp ? "animate-spin" : ""}`}
                      />
                      {t("preferences.mcp.applyRestart")}
                    </Button>
                  </div>
                </div>

                <div className="space-y-2.5 rounded-lg border border-border-subtle bg-surface-canvas/50 p-3.5">
                  <div className="flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <div className="text-[11px] font-medium text-ink-secondary">
                        {t("preferences.mcp.endpointUrl")}
                      </div>
                      <div className="truncate font-mono text-[11px] text-ink-primary">
                        {activeEndpointUrl}
                      </div>
                    </div>
                    <Button
                      variant="secondary"
                      size="xs"
                      onClick={() =>
                        void handleCopyText("url", activeEndpointUrl)
                      }
                    >
                      {copiedTarget === "url" ? (
                        <Check className="h-3 w-3 text-emerald-400" />
                      ) : (
                        <Copy className="h-3 w-3" />
                      )}
                      {copiedTarget === "url"
                        ? t("common.copied")
                        : t("preferences.mcp.copyUrl")}
                    </Button>
                  </div>

                  <div className="border-t border-border-subtle pt-2.5">
                    <div className="mb-1.5 flex items-center justify-between">
                      <span className="text-[11px] font-medium text-ink-secondary">
                        {t("preferences.mcp.clientConfig")}
                      </span>
                      <Button
                        variant="secondary"
                        size="xs"
                        onClick={() =>
                          void handleCopyText("config", clientConfigSnippet)
                        }
                      >
                        {copiedTarget === "config" ? (
                          <Check className="h-3 w-3 text-emerald-400" />
                        ) : (
                          <Copy className="h-3 w-3" />
                        )}
                        {copiedTarget === "config"
                          ? t("common.copied")
                          : t("preferences.mcp.copyConfig")}
                      </Button>
                    </div>
                    <pre className="max-h-32 overflow-auto rounded border border-border-subtle bg-surface-chrome p-2 font-mono text-[10px] leading-relaxed text-ink-secondary">
                      {clientConfigSnippet}
                    </pre>
                  </div>
                </div>
              </div>
            )}

            {activeSection === "updates" && (
              <div className="space-y-5">
                <div>
                  <h3 className="text-xs font-semibold uppercase tracking-wider text-neutral-300">
                    {t("preferences.updates.heading")}
                  </h3>
                  <p className="mt-1 text-xs text-neutral-500">
                    {t("preferences.updates.subtitle")}
                  </p>
                </div>

                <div className="rounded-lg border border-neutral-800 bg-neutral-900/50 p-3.5">
                  <div className="flex items-start justify-between gap-4">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="text-xs font-medium text-neutral-100">
                          {t("preferences.updates.prereleaseTitle")}
                        </span>
                        <span className="rounded border border-amber-500/40 bg-amber-500/10 px-1.5 py-0.5 font-mono text-[9px] font-medium text-amber-300">
                          dev
                        </span>
                      </div>
                      <p className="mt-1 text-[11px] leading-relaxed text-neutral-400">
                        {t("preferences.updates.prereleaseDesc")}
                      </p>
                    </div>
                    <Switch
                      checked={settings.receivePreReleases}
                      onCheckedChange={(checked) =>
                        onUpdateSettings({ receivePreReleases: checked })
                      }
                      aria-label={t("preferences.updates.prereleaseAria")}
                      tone="warning"
                      className="mt-0.5"
                    />
                  </div>
                </div>

                <div className="rounded-lg border border-neutral-800 bg-neutral-900/50 p-3.5">
                  <div className="flex items-start justify-between gap-4">
                    <div className="min-w-0">
                      <div className="text-xs font-medium text-neutral-100">
                        {t("preferences.updates.autoDownloadTitle")}
                      </div>
                      <p className="mt-1 text-[11px] leading-relaxed text-neutral-400">
                        {t("preferences.updates.autoDownloadDesc")}
                      </p>
                    </div>
                    <Switch
                      checked={settings.autoDownloadUpdates}
                      onCheckedChange={(checked) =>
                        onUpdateSettings({ autoDownloadUpdates: checked })
                      }
                      aria-label={t("preferences.updates.autoDownloadAria")}
                      className="mt-0.5"
                    />
                  </div>
                </div>
              </div>
            )}

            <div className="mt-auto pt-4">
              <div className="flex items-center justify-between border-t border-neutral-800/80 pt-3 text-[10px] text-neutral-500">
                <span>{t("preferences.settingsFile")}</span>
                <span className="font-mono text-neutral-400">
                  ~/.config/qone/settings.json
                </span>
              </div>
            </div>
          </div>
        </div>
      </Modal>
  );
}

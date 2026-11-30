import { useEffect, useState } from "react";
import {
  AlertTriangle,
  Check,
  Copy,
  Download,
  Eye,
  EyeOff,
  KeyRound,
  Plug,
  RefreshCw,
  Save,
  Settings,
  SlidersHorizontal,
} from "lucide-react";
import type { AppSettings } from "../lib/tauriApi";
import {
  buildMcpClientConfigSnippet,
  buildMcpEndpointUrl,
  generateMcpApiKey,
  isLoopbackHost,
  normalizeMcpSettings,
  type McpServerStatus,
  type McpSettings,
} from "../lib/mcp";
import { Badge, Button, Input, Modal, Switch } from "./ui";

export type PreferenceSectionId = "saving" | "display" | "mcp" | "updates";

export interface PreferencesModalProps {
  open: boolean;
  settings: AppSettings;
  onUpdateSettings: (patch: Partial<AppSettings>) => void;
  mcpStatus?: McpServerStatus | null;
  onApplyMcpSettings?: (mcp: McpSettings) => Promise<void>;
  onClose: () => void;
}

const AUTO_SAVE_DELAY_OPTIONS = [
  { label: "3s", seconds: 3 },
  { label: "5s", seconds: 5 },
  { label: "10s", seconds: 10 },
  { label: "30s", seconds: 30 },
] as const;

const PREFERENCE_SECTIONS: Array<{
  id: PreferenceSectionId;
  label: string;
  description: string;
  icon: typeof Save;
}> = [
  {
    id: "saving",
    label: "Saving",
    description: "Auto-save & persistence",
    icon: Save,
  },
  {
    id: "display",
    label: "Display & Lists",
    description: "Sorting & viewer defaults",
    icon: SlidersHorizontal,
  },
  {
    id: "mcp",
    label: "MCP",
    description: "AI bridge & server",
    icon: Plug,
  },
  {
    id: "updates",
    label: "Updates",
    description: "Release channel & beta",
    icon: Download,
  },
];

export function PreferencesModal({
  open,
  settings,
  onUpdateSettings,
  mcpStatus,
  onApplyMcpSettings,
  onClose,
}: PreferencesModalProps) {
  const [activeSection, setActiveSection] =
    useState<PreferenceSectionId>("saving");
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
      title="Preferences"
      icon={<Settings className="h-4 w-4" />}
      size="lg"
      closeLabel="Close preferences"
    >
      {/* Two-column body: extensible category rail + scrollable settings pane */}
      <div className="flex min-h-0 flex-1">
          <nav
            aria-label="Preference categories"
            className="flex w-48 shrink-0 flex-col gap-1 border-r border-neutral-800/90 bg-neutral-950/90 p-2"
          >
            {PREFERENCE_SECTIONS.map((sec) => {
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
            {activeSection === "saving" && (
              <div className="space-y-5">
                <div>
                  <h3 className="text-xs font-semibold uppercase tracking-wider text-neutral-300">
                    Saving
                  </h3>
                  <p className="mt-1 text-xs text-neutral-500">
                    Configure how Q-One saves changes to your open{" "}
                    <span className="font-mono text-neutral-400">.qone</span>{" "}
                    project archive.
                  </p>
                </div>

                <div className="rounded-lg border border-neutral-800 bg-neutral-900/50 p-3.5">
                  <div className="flex items-start justify-between gap-4">
                    <div className="min-w-0">
                      <div className="text-xs font-medium text-neutral-100">
                        Auto-Save Project
                      </div>
                      <p className="mt-1 text-[11px] leading-relaxed text-neutral-400">
                        Automatically write changes to the current{" "}
                        <span className="font-mono text-neutral-300">
                          .qone
                        </span>{" "}
                        file after editing pauses. New unsaved projects still
                        require an initial Save.
                      </p>
                    </div>
                    <Switch
                      checked={settings.autoSaveEnabled}
                      onCheckedChange={(checked) =>
                        onUpdateSettings({ autoSaveEnabled: checked })
                      }
                      aria-label="Toggle auto-save"
                      className="mt-0.5"
                    />
                  </div>

                  {settings.autoSaveEnabled && (
                    <div className="mt-3 flex items-center justify-between border-t border-neutral-800/90 pt-3">
                      <div>
                        <div className="text-[11px] font-medium text-neutral-300">
                          Auto-Save Delay
                        </div>
                        <div className="text-[10px] text-neutral-500">
                          Wait after the last edit before saving
                        </div>
                      </div>
                      <div
                        role="group"
                        aria-label="Auto-save delay"
                        className="inline-flex items-center rounded border border-neutral-800 bg-neutral-950 p-0.5 font-mono text-[11px]"
                      >
                        {AUTO_SAVE_DELAY_OPTIONS.map((opt) => {
                          const selected =
                            settings.autoSaveDelaySeconds === opt.seconds;
                          return (
                            <button
                              key={opt.seconds}
                              type="button"
                              onClick={() =>
                                onUpdateSettings({
                                  autoSaveDelaySeconds: opt.seconds,
                                })
                              }
                              className={`rounded px-2 py-0.5 transition-colors ${
                                selected
                                  ? "bg-neutral-700 text-white"
                                  : "text-neutral-400 hover:text-neutral-200"
                              }`}
                            >
                              {opt.label}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </div>
              </div>
            )}

            {activeSection === "display" && (
              <div className="space-y-5">
                <div>
                  <h3 className="text-xs font-semibold uppercase tracking-wider text-neutral-300">
                    Display &amp; Lists
                  </h3>
                  <p className="mt-1 text-xs text-neutral-500">
                    Manage default list ordering and viewer display preferences.
                  </p>
                </div>

                <div className="rounded-lg border border-neutral-800 bg-neutral-900/50 p-3.5">
                  <div className="flex items-center justify-between gap-4">
                    <div>
                      <div className="text-xs font-medium text-neutral-100">
                        Drawings List Sort Mode
                      </div>
                      <p className="mt-0.5 text-[11px] text-neutral-400">
                        Default ordering for drawing versions in the left
                        sidebar.
                      </p>
                    </div>
                    <div
                      role="group"
                      aria-label="Drawings sort mode"
                      className="inline-flex shrink-0 items-center rounded border border-neutral-800 bg-neutral-950 p-0.5 text-[11px]"
                    >
                      {(
                        [
                          { id: "custom", label: "Custom" },
                          { id: "alpha_asc", label: "A–Z" },
                          { id: "alpha_desc", label: "Z–A" },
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

                <div className="rounded-lg border border-neutral-800/80 bg-neutral-900/30 p-3.5 text-[11px] text-neutral-400">
                  PDF Viewer theme, vector line weight, and high-contrast
                  settings can be adjusted live from the{" "}
                  <span className="font-medium text-neutral-200">Display</span>{" "}
                  popover in the Drawing toolbar and are automatically persisted
                  to the same configuration file.
                </div>
              </div>
            )}

            {activeSection === "mcp" && (
              <div className="space-y-4">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <h3 className="text-xs font-semibold uppercase tracking-wider text-ink-secondary">
                      MCP Server
                    </h3>
                    <p className="mt-1 text-xs text-ink-subtle">
                      Expose a local Streamable HTTP Model Context Protocol
                      bridge for AI-assisted review creation.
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
                      ? "Error"
                      : mcpStatus?.running
                        ? "Running"
                        : "Stopped"}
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
                        Enable MCP Server
                      </div>
                      <p className="mt-1 text-[11px] leading-relaxed text-ink-muted">
                        Allows external AI clients to read existing reviews and
                        create new{" "}
                        <span className="font-mono text-ink-secondary">
                          AI Generate -{" "}
                        </span>{" "}
                        reviews in the currently open project. Existing reviews
                        can never be modified or deleted via MCP.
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
                      aria-label="Enable MCP Server"
                      className="mt-0.5"
                    />
                  </div>
                </div>

                <div className="space-y-3 rounded-lg border border-border-subtle bg-surface-canvas/50 p-3.5">
                  <div className="grid grid-cols-3 gap-2.5">
                    <label className="col-span-2 block">
                      <span className="block text-[11px] font-medium text-ink-secondary">
                        Listen Host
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
                        Port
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
                        Access Key (Optional)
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
                          Generate
                        </Button>
                        {mcpKeyDraft.length > 0 && (
                          <Button
                            variant="ghost"
                            size="xs"
                            onClick={() => setMcpKeyDraft("")}
                          >
                            Clear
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
                        placeholder="Leave empty to allow unauthenticated local access"
                      />
                      <Button
                        variant="secondary"
                        size="xs"
                        aria-label={showApiKey ? "Hide API key" : "Show API key"}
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
                      When set, clients must send{" "}
                      <span className="font-mono text-ink-muted">
                        Authorization: Bearer &lt;key&gt;
                      </span>{" "}
                      or{" "}
                      <span className="font-mono text-ink-muted">
                        X-API-Key
                      </span>
                      .
                    </p>
                  </div>

                  {!isLoopbackHost(normalizedDraftHost) &&
                    mcpKeyDraft.trim().length === 0 && (
                      <div className="flex items-start gap-2 rounded border border-amber-500/40 bg-amber-500/10 p-2 text-[11px] text-amber-300">
                        <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                        <span>
                          Listening on a non-loopback host without an Access Key
                          exposes Q-One to your local network. Set an Access Key
                          before applying.
                        </span>
                      </div>
                    )}

                  <div className="flex items-center justify-between border-t border-border-subtle pt-2.5">
                    <span className="text-[10px] text-ink-subtle">
                      Changes restart the MCP listener immediately.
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
                      Apply &amp; Restart
                    </Button>
                  </div>
                </div>

                <div className="space-y-2.5 rounded-lg border border-border-subtle bg-surface-canvas/50 p-3.5">
                  <div className="flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <div className="text-[11px] font-medium text-ink-secondary">
                        Endpoint URL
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
                      {copiedTarget === "url" ? "Copied" : "Copy URL"}
                    </Button>
                  </div>

                  <div className="border-t border-border-subtle pt-2.5">
                    <div className="mb-1.5 flex items-center justify-between">
                      <span className="text-[11px] font-medium text-ink-secondary">
                        MCP Client Config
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
                        {copiedTarget === "config" ? "Copied" : "Copy Config"}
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
                    Updates
                  </h3>
                  <p className="mt-1 text-xs text-neutral-500">
                    Choose which GitHub release channels are checked when
                    running{" "}
                    <span className="font-medium text-neutral-400">
                      About &gt; Check for Updates
                    </span>
                    .
                  </p>
                </div>

                <div className="rounded-lg border border-neutral-800 bg-neutral-900/50 p-3.5">
                  <div className="flex items-start justify-between gap-4">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="text-xs font-medium text-neutral-100">
                          Receive Pre-release Builds
                        </span>
                        <span className="rounded border border-amber-500/40 bg-amber-500/10 px-1.5 py-0.5 font-mono text-[9px] font-medium text-amber-300">
                          dev
                        </span>
                      </div>
                      <p className="mt-1 text-[11px] leading-relaxed text-neutral-400">
                        Include{" "}
                        <span className="font-mono text-neutral-300">
                          alpha
                        </span>{" "}
                        and{" "}
                        <span className="font-mono text-neutral-300">beta</span>{" "}
                        pre-release builds published from the{" "}
                        <span className="font-mono text-neutral-300">dev</span>{" "}
                        branch when checking for updates. Leave off to receive
                        only stable{" "}
                        <span className="font-mono text-neutral-300">main</span>{" "}
                        releases.
                      </p>
                    </div>
                    <Switch
                      checked={settings.receivePreReleases}
                      onCheckedChange={(checked) =>
                        onUpdateSettings({ receivePreReleases: checked })
                      }
                      aria-label="Receive Pre-release Builds"
                      tone="warning"
                      className="mt-0.5"
                    />
                  </div>
                </div>
              </div>
            )}

            <div className="mt-auto pt-4">
              <div className="flex items-center justify-between border-t border-neutral-800/80 pt-3 text-[10px] text-neutral-500">
                <span>Settings file</span>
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

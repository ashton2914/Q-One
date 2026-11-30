import { useState } from "react";
import { Download, Save, Settings, SlidersHorizontal } from "lucide-react";
import type { AppSettings } from "../lib/tauriApi";
import { Modal, Switch } from "./ui";

export type PreferenceSectionId = "saving" | "display" | "updates";

export interface PreferencesModalProps {
  open: boolean;
  settings: AppSettings;
  onUpdateSettings: (patch: Partial<AppSettings>) => void;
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
  onClose,
}: PreferencesModalProps) {
  const [activeSection, setActiveSection] =
    useState<PreferenceSectionId>("saving");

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

import { useEffect, useMemo, useState } from "react";
import { FolderOpen, FolderPlus, Server, X } from "lucide-react";
import { useI18n } from "../contexts/I18nContext";
import {
  formatRecentOpenedAt,
  type RecentProjectEntry,
} from "../lib/recentProjects";
import {
  checkFilesExist,
  type SavedServerConnection,
} from "../lib/tauriApi";
import { probeServerConnectionStatus } from "./ServerConnectModal";
import { QOneLogo } from "./QOneLogo";
import { Badge, Button } from "./ui";

export interface WelcomeScreenProps {
  recentProjects: RecentProjectEntry[];
  savedServers: SavedServerConnection[];
  serverConnectOpen: boolean;
  onNewProject: () => void;
  onOpenProject: () => void;
  onOpenServerManager: () => void;
  onOpenRecentLocal: (entry: RecentProjectEntry) => Promise<void>;
  onOpenRecentRemote: (entry: RecentProjectEntry) => Promise<void>;
  onRemoveRecent: (id: string) => void;
}

export function WelcomeScreen({
  recentProjects,
  savedServers,
  serverConnectOpen,
  onNewProject,
  onOpenProject,
  onOpenServerManager,
  onOpenRecentLocal,
  onOpenRecentRemote,
  onRemoveRecent,
}: WelcomeScreenProps) {
  const { t } = useI18n();
  const [localExistsByPath, setLocalExistsByPath] = useState<
    Record<string, boolean>
  >({});
  const [serverOnlineById, setServerOnlineById] = useState<
    Record<string, boolean>
  >({});
  const [openingId, setOpeningId] = useState<string | null>(null);

  const serverById = useMemo(
    () => new Map(savedServers.map((s) => [s.id, s])),
    [savedServers],
  );

  useEffect(() => {
    let cancelled = false;

    const localPaths = Array.from(
      new Set(
        recentProjects
          .filter((e) => e.kind === "local" && e.filePath)
          .map((e) => e.filePath as string),
      ),
    );
    if (localPaths.length > 0) {
      void checkFilesExist(localPaths).then((map) => {
        if (!cancelled) {
          setLocalExistsByPath(map);
        }
      });
    } else {
      setLocalExistsByPath({});
    }

    const remoteServerIds = Array.from(
      new Set(
        recentProjects
          .filter((e) => e.kind === "remote" && e.serverId)
          .map((e) => e.serverId as string),
      ),
    );
    if (remoteServerIds.length > 0) {
      void Promise.all(
        remoteServerIds.map(async (serverId) => {
          const conn = serverById.get(serverId);
          if (!conn) return [serverId, false] as const;
          const ok = await probeServerConnectionStatus(conn);
          return [serverId, ok] as const;
        }),
      ).then((pairs) => {
        if (!cancelled) {
          setServerOnlineById(Object.fromEntries(pairs));
        }
      });
    } else {
      setServerOnlineById({});
    }

    return () => {
      cancelled = true;
    };
  }, [recentProjects, serverById, serverConnectOpen]);

  return (
    <div className="relative z-10 w-full max-w-2xl rounded-xl border border-border-subtle bg-surface-chrome/95 p-8 shadow-xl backdrop-blur-[2px]">
      <div className="text-center">
        <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-xl bg-surface-raised text-ink-secondary ring-1 ring-border-control">
          <QOneLogo className="h-7 w-7 text-ink-primary" />
        </div>
        <h2 className="text-lg font-semibold text-ink-primary">Q-One</h2>

        <div className="mt-6 flex flex-nowrap items-center justify-center gap-2.5">
          <Button
            variant="primary"
            size="md"
            className="whitespace-nowrap"
            onClick={onNewProject}
          >
            <FolderPlus className="h-4 w-4" />
            {t("app.newProject")}
          </Button>
          <Button
            variant="secondary"
            size="md"
            className="whitespace-nowrap"
            onClick={onOpenProject}
          >
            <FolderOpen className="h-4 w-4 text-accent-warning" />
            {t("app.openProjectFile")}
          </Button>
          <Button
            variant="secondary"
            size="md"
            className="whitespace-nowrap"
            onClick={onOpenServerManager}
          >
            <Server className="h-4 w-4 text-accent-active" />
            {t("menu.connectServer")}
          </Button>
        </div>
      </div>

      <div className="mt-6 border-t border-border-subtle pt-5 text-left">
        <div className="mb-2.5 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <h3 className="text-xs font-semibold tracking-wider text-ink-secondary uppercase">
              {t("app.recentProjects")}
            </h3>
            {recentProjects.length > 0 && (
              <Badge tone="neutral" className="font-mono">
                {recentProjects.length}
              </Badge>
            )}
          </div>
        </div>

        {recentProjects.length === 0 ? (
          <div className="rounded-lg border border-dashed border-border-subtle bg-surface-canvas/40 px-4 py-5 text-center text-xs text-ink-muted">
            {t("app.noRecentProjects")}
          </div>
        ) : (
          <div className="max-h-72 space-y-1 overflow-y-auto pr-0.5">
            {recentProjects.map((entry) => {
              const isLocal = entry.kind === "local";
              const isAvailable = isLocal
                ? Boolean(
                    entry.filePath &&
                      localExistsByPath[entry.filePath] !== false,
                  )
                : Boolean(
                    entry.serverId &&
                      serverById.has(entry.serverId) &&
                      serverOnlineById[entry.serverId] === true,
                  );
              const isOpening = openingId === entry.id;
              const serverLabel = isLocal
                ? null
                : (serverById.get(entry.serverId ?? "")?.label ??
                  entry.serverLabel ??
                  null);
              const subtitle = isLocal
                ? (entry.filePath ?? "")
                : (serverById.get(entry.serverId ?? "")?.url ??
                  entry.serverUrl ??
                  "");
              const unavailableLabel = isLocal
                ? t("app.recentFileMissing")
                : t("app.recentServerDisconnected");
              const formattedTime = formatRecentOpenedAt(entry.lastOpenedAt);

              return (
                <div
                  key={entry.id}
                  className={`group flex items-center gap-2 rounded-lg border border-transparent px-2.5 py-2 transition-colors ${
                    isAvailable
                      ? "hover:border-border-subtle hover:bg-surface-raised/70"
                      : "opacity-45"
                  }`}
                >
                  <button
                    type="button"
                    disabled={!isAvailable || openingId !== null}
                    title={subtitle || undefined}
                    onClick={() => {
                      if (!isAvailable || openingId !== null) return;
                      setOpeningId(entry.id);
                      const action = isLocal
                        ? onOpenRecentLocal(entry)
                        : onOpenRecentRemote(entry);
                      void action.finally(() => {
                        setOpeningId((cur) => (cur === entry.id ? null : cur));
                      });
                    }}
                    className={`flex min-w-0 flex-1 items-center gap-2.5 text-left ${
                      isAvailable
                        ? "cursor-pointer"
                        : "cursor-not-allowed text-ink-subtle"
                    }`}
                  >
                    <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-border-subtle bg-surface-canvas/70">
                      {isLocal ? (
                        <FolderOpen
                          className={`h-3.5 w-3.5 ${
                            isAvailable
                              ? "text-accent-warning"
                              : "text-ink-subtle"
                          }`}
                        />
                      ) : (
                        <Server
                          className={`h-3.5 w-3.5 ${
                            isAvailable
                              ? "text-accent-active"
                              : "text-ink-subtle"
                          }`}
                        />
                      )}
                    </div>

                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <span
                          className={`truncate text-xs font-medium ${
                            isAvailable ? "text-ink-primary" : "text-ink-subtle"
                          }`}
                        >
                          {entry.name}
                        </span>
                        {serverLabel && (
                          <span className="shrink-0 rounded bg-surface-raised px-1.5 py-0.5 text-[10px] text-ink-muted ring-1 ring-border-subtle">
                            {serverLabel}
                          </span>
                        )}
                        {!isAvailable && (
                          <span className="shrink-0 font-mono text-[10px] text-ink-subtle">
                            ({unavailableLabel})
                          </span>
                        )}
                      </div>
                      {subtitle && (
                        <div
                          title={subtitle}
                          dir="rtl"
                          className="overflow-hidden text-ellipsis whitespace-nowrap text-left font-mono text-[11px] text-ink-muted"
                        >
                          <bdi dir="ltr">{subtitle}</bdi>
                        </div>
                      )}
                    </div>

                    {formattedTime && (
                      <span className="shrink-0 font-mono text-[10px] text-ink-subtle">
                        {isOpening ? "..." : formattedTime}
                      </span>
                    )}
                  </button>

                  <button
                    type="button"
                    title={t("app.removeRecentProject")}
                    aria-label={t("app.removeRecentProject")}
                    onClick={(e) => {
                      e.stopPropagation();
                      onRemoveRecent(entry.id);
                    }}
                    className="shrink-0 rounded p-1 text-ink-subtle opacity-0 transition-opacity hover:bg-surface-hover hover:text-ink-primary group-hover:opacity-100 focus:opacity-100"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}

import { useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowUpRight,
  BookOpen,
  Check,
  ChevronDown,
  Clock,
  Copy,
  Download,
  Terminal,
} from "lucide-react";
import { BrandIcon, type BrandVariant } from "./BrandIcon";
import { buildHashRoute } from "../lib/router";
import {
  JSDELIVR_TAGS_API_URL,
  LATEST_RELEASE_API_URL,
  RELEASES_LIST_API_URL,
  RELEASES_PAGE_URL,
  detectPlatform,
  parseJsDelivrReleases,
  selectReleaseChannels,
  type GitHubRelease,
} from "../lib/releases";
import {
  getLocalizedPlatformButtonLabel,
  getSiteMessages,
  type SiteLocale,
  type SiteMessages,
} from "../lib/i18n";
import {
  getDesktopChapters,
  getDesktopTeamCard,
  getServerChapters,
} from "../lib/desktopChapters";
import { useChapterScroll } from "../hooks/useChapterScroll";
import { DesktopShowcase, HeroChapterSelector } from "./DesktopShowcase";

export type ProductTab = BrandVariant;

interface ProductStageProps {
  tab: ProductTab;
  locale: SiteLocale;
  deploymentDocSlug: string;
  onOpenDeploymentDoc: () => void;
  onOpenServer: () => void;
}

const PRODUCT_TITLES: Record<ProductTab, string> = {
  desktop: "Q-One Desktop",
  server: "Q-One Server",
  sfc: "Q-One SFC",
};

type InstallTab = "docker" | "unix" | "windows";
type ServerChannel = "stable" | "dev";

const INSTALL_COMMANDS: Record<
  InstallTab,
  { label: string; commands: Record<ServerChannel, string> }
> = {
  docker: {
    label: "Docker Compose",
    commands: {
      stable:
        "curl -fsSL https://raw.githubusercontent.com/ashton2914/Q-One/main/deploy/qone-server/docker-compose.yml -o docker-compose.yml && QONE_SERVER_TAG=stable docker compose up -d",
      dev: "curl -fsSL https://raw.githubusercontent.com/ashton2914/Q-One/dev/deploy/qone-server/docker-compose.yml -o docker-compose.yml && QONE_SERVER_TAG=dev docker compose up -d",
    },
  },
  unix: {
    label: "Linux / macOS",
    commands: {
      stable:
        "curl -fsSL https://raw.githubusercontent.com/ashton2914/Q-One/main/deploy/qone-server/install.sh | bash",
      dev: "curl -fsSL https://raw.githubusercontent.com/ashton2914/Q-One/dev/deploy/qone-server/install.sh | bash -s -- --channel dev",
    },
  },
  windows: {
    label: "Windows (PowerShell)",
    commands: {
      stable:
        "irm https://raw.githubusercontent.com/ashton2914/Q-One/main/deploy/qone-server/install.ps1 | iex",
      dev: "$env:QONE_SERVER_CHANNEL='dev'; irm https://raw.githubusercontent.com/ashton2914/Q-One/dev/deploy/qone-server/install.ps1 | iex",
    },
  },
};

const INSTALL_TABS: InstallTab[] = ["docker", "unix", "windows"];

const RELEASE_CACHE_KEY = "qone:releases:v1";
const RELEASE_CACHE_TTL_MS = 10 * 60 * 1000;

function getBuildTimeReleases(): {
  stable: GitHubRelease | null;
  prerelease: GitHubRelease | null;
} {
  if (typeof __INITIAL_RELEASES__ !== "undefined") {
    return __INITIAL_RELEASES__;
  }
  return { stable: null, prerelease: null };
}

function readCachedReleases(): {
  stable: GitHubRelease | null;
  recent: GitHubRelease[];
} | null {
  try {
    const raw = window.sessionStorage.getItem(RELEASE_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as {
      ts: number;
      stable: GitHubRelease | null;
      recent: GitHubRelease[];
    };
    if (Date.now() - parsed.ts > RELEASE_CACHE_TTL_MS) return null;
    return { stable: parsed.stable, recent: parsed.recent };
  } catch {
    return null;
  }
}

function DesktopAction({ messages }: { messages: SiteMessages }) {
  const [platform] = useState(() =>
    typeof navigator !== "undefined" ? detectPlatform(navigator.userAgent) : "other",
  );
  const [latestStable, setLatestStable] = useState<GitHubRelease | null>(() => {
    const cached = typeof window !== "undefined" ? readCachedReleases() : null;
    return cached?.stable ?? getBuildTimeReleases().stable;
  });
  const [recentReleases, setRecentReleases] = useState<GitHubRelease[]>(() => {
    const cached = typeof window !== "undefined" ? readCachedReleases() : null;
    if (cached?.recent?.length) return cached.recent;
    const initialPre = getBuildTimeReleases().prerelease;
    return initialPre ? [initialPre] : [];
  });
  const [menuOpen, setMenuOpen] = useState(false);
  const menuContainerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (readCachedReleases()) return;

    const controller = new AbortController();
    const headers = { Accept: "application/vnd.github+json" };

    Promise.allSettled([
      fetch(LATEST_RELEASE_API_URL, { signal: controller.signal, headers }).then(
        (res) => (res.ok ? (res.json() as Promise<GitHubRelease>) : null),
      ),
      fetch(RELEASES_LIST_API_URL, { signal: controller.signal, headers }).then(
        (res) => (res.ok ? (res.json() as Promise<GitHubRelease[]>) : []),
      ),
    ])
      .then(async ([stableRes, listRes]) => {
        let nextStable =
          stableRes.status === "fulfilled" && stableRes.value
            ? stableRes.value
            : null;
        let nextRecent =
          listRes.status === "fulfilled" &&
          Array.isArray(listRes.value) &&
          listRes.value.length > 0
            ? listRes.value
            : null;

        if (!nextStable && !nextRecent) {
          const cdnRes = await fetch(JSDELIVR_TAGS_API_URL, {
            signal: controller.signal,
            headers: { Accept: "application/json" },
          });
          if (cdnRes.ok) {
            const parsed = parseJsDelivrReleases(await cdnRes.json());
            nextStable = parsed.stable;
            nextRecent = parsed.recent.length > 0 ? parsed.recent : null;
          }
        }

        if (nextStable) setLatestStable(nextStable);
        if (nextRecent) setRecentReleases(nextRecent);

        if (nextStable || nextRecent) {
          try {
            window.sessionStorage.setItem(
              RELEASE_CACHE_KEY,
              JSON.stringify({
                ts: Date.now(),
                stable: nextStable,
                recent: nextRecent ?? [],
              }),
            );
          } catch {
            // Ignore sessionStorage quota errors
          }
        }
      })
      .catch(() => {
        // Retain build-time snapshot when offline or rate-limited
      });

    return () => controller.abort();
  }, []);

  useEffect(() => {
    if (!menuOpen) return;

    const handlePointerDown = (event: PointerEvent) => {
      if (
        menuContainerRef.current &&
        !menuContainerRef.current.contains(event.target as Node)
      ) {
        setMenuOpen(false);
      }
    };

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.isComposing) return;
      if (event.key === "Escape") {
        setMenuOpen(false);
      }
    };

    document.addEventListener("pointerdown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("pointerdown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [menuOpen]);

  const channels = selectReleaseChannels(latestStable, recentReleases, platform);
  const buttonLabel = getLocalizedPlatformButtonLabel(platform, messages);

  return (
    <div ref={menuContainerRef} className="relative inline-block">
      <button
        type="button"
        aria-haspopup="menu"
        aria-expanded={menuOpen}
        onClick={() => setMenuOpen((prev) => !prev)}
        className="inline-flex h-10 items-center gap-2 rounded-lg bg-neutral-100 px-5 text-xs font-semibold text-neutral-950 transition-colors hover:bg-white"
      >
        <Download className="h-4 w-4" />
        <span>{buttonLabel}</span>
        <ChevronDown
          className={`h-3.5 w-3.5 transition-transform duration-150 ${
            menuOpen ? "rotate-180" : ""
          }`}
        />
      </button>

      {menuOpen && (
        <div
          role="menu"
          aria-label={messages.downloadChannelsAria}
          className="absolute top-full left-1/2 z-50 mt-2 w-64 -translate-x-1/2 rounded-xl border border-border-control bg-surface-chrome p-1.5 text-left shadow-2xl"
        >
          <a
            role="menuitem"
            href={channels.stable.url}
            target="_blank"
            rel="noopener noreferrer"
            onClick={() => setMenuOpen(false)}
            className="flex items-center justify-between gap-3 rounded-lg px-3 py-2 transition-colors hover:bg-surface-raised"
          >
            <span className="flex items-center gap-2.5">
              <span
                aria-hidden="true"
                className="h-2 w-2 shrink-0 rounded-full bg-accent-active"
              />
              <span className="text-xs font-semibold text-ink-primary">
                {messages.channelStable}
              </span>
            </span>
            <span className="rounded bg-surface-canvas px-1.5 py-0.5 font-mono text-[10px] text-emerald-400">
              {channels.stable.versionLabel ?? messages.channelLatest}
            </span>
          </a>

          {channels.prerelease && (
            <a
              role="menuitem"
              href={channels.prerelease.url}
              target="_blank"
              rel="noopener noreferrer"
              onClick={() => setMenuOpen(false)}
              className="mt-0.5 flex items-center justify-between gap-3 rounded-lg px-3 py-2 transition-colors hover:bg-surface-raised"
            >
              <span className="flex items-center gap-2.5">
                <span
                  aria-hidden="true"
                  className="h-2 w-2 shrink-0 rounded-full bg-accent-warning"
                />
                <span className="text-xs font-semibold text-ink-primary">
                  {messages.channelPrerelease}
                </span>
              </span>
              <span className="rounded bg-surface-canvas px-1.5 py-0.5 font-mono text-[10px] text-amber-400">
                {channels.prerelease.versionLabel ?? messages.channelLatest}
              </span>
            </a>
          )}

          <div
            role="separator"
            className="my-1 border-t border-border-subtle"
          />

          <a
            role="menuitem"
            href={RELEASES_PAGE_URL}
            target="_blank"
            rel="noopener noreferrer"
            onClick={() => setMenuOpen(false)}
            className="flex items-center justify-between rounded-lg px-3 py-2 text-xs text-ink-muted transition-colors hover:bg-surface-raised hover:text-ink-primary"
          >
            <span>{messages.allReleases}</span>
            <ArrowUpRight className="h-3.5 w-3.5" />
          </a>
        </div>
      )}
    </div>
  );
}

function ServerAction({
  messages,
  deploymentDocSlug,
  onOpenDeploymentDoc,
}: {
  messages: SiteMessages;
  deploymentDocSlug: string;
  onOpenDeploymentDoc: () => void;
}) {
  const [activeScript, setActiveScript] = useState<InstallTab>("docker");
  const [channel, setChannel] = useState<ServerChannel>("stable");
  const [copied, setCopied] = useState(false);

  const currentCommand = INSTALL_COMMANDS[activeScript].commands[channel];
  const hint =
    activeScript === "unix"
      ? messages.installUnixHint
      : activeScript === "windows"
        ? messages.installWindowsHint
        : messages.installDockerHint;

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(currentCommand);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // Clipboard API may be unavailable in restricted contexts
    }
  };

  return (
    <div className="w-full max-w-2xl overflow-hidden rounded-xl border border-border-control bg-surface-chrome text-left">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border-subtle bg-surface-canvas px-3 py-2">
        <div className="flex items-center gap-1">
          <Terminal className="mr-1.5 h-3.5 w-3.5 text-ink-subtle" />
          {INSTALL_TABS.map((id) => {
            const selected = id === activeScript;
            return (
              <button
                key={id}
                type="button"
                onClick={() => {
                  setActiveScript(id);
                  setCopied(false);
                }}
                className={`rounded px-2.5 py-1 font-mono text-[11px] transition-colors ${
                  selected
                    ? "bg-surface-raised text-ink-primary"
                    : "text-ink-muted hover:bg-surface-raised/50 hover:text-ink-secondary"
                }`}
              >
                {INSTALL_COMMANDS[id].label}
              </button>
            );
          })}
        </div>

        <div className="flex items-center gap-2">
          <div className="inline-flex items-center rounded border border-border-subtle bg-surface-chrome p-0.5">
            {(
              [
                { id: "stable", label: "Stable (main)" },
                { id: "dev", label: "Dev (dev)" },
              ] as const
            ).map((opt) => {
              const selected = opt.id === channel;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => {
                    setChannel(opt.id);
                    setCopied(false);
                  }}
                  className={`rounded px-2 py-0.5 font-mono text-[10px] transition-colors ${
                    selected
                      ? "bg-surface-raised text-ink-primary"
                      : "text-ink-muted hover:text-ink-secondary"
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>

          <button
            type="button"
            onClick={handleCopy}
            className="inline-flex items-center gap-1.5 rounded border border-border-subtle bg-surface-chrome px-2.5 py-1 font-mono text-[11px] text-ink-secondary transition-colors hover:border-border-control hover:text-ink-primary"
          >
            {copied ? (
              <>
                <Check className="h-3 w-3 text-accent-active" />
                <span className="text-accent-active">{messages.copied}</span>
              </>
            ) : (
              <>
                <Copy className="h-3 w-3 text-ink-muted" />
                <span>{messages.copy}</span>
              </>
            )}
          </button>
        </div>
      </div>

      <div className="overflow-x-auto px-4 py-4">
        <code className="block whitespace-nowrap font-mono text-xs text-ink-primary">
          <span className="mr-2 select-none text-ink-subtle">$</span>
          {currentCommand}
        </code>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border-subtle bg-surface-canvas/50 px-4 py-2.5 text-[11px] text-ink-subtle">
        <span>{hint}</span>
        <a
          href={buildHashRoute("doc", deploymentDocSlug)}
          onClick={(e) => {
            e.preventDefault();
            onOpenDeploymentDoc();
          }}
          className="inline-flex items-center gap-1 font-mono text-ink-secondary transition-colors hover:text-ink-primary"
        >
          <BookOpen className="h-3 w-3" />
          <span>{messages.deploymentGuide}</span>
        </a>
      </div>
    </div>
  );
}

function SfcAction({ messages }: { messages: SiteMessages }) {
  return (
    <div className="inline-flex items-center gap-3 rounded-xl border border-border-control bg-surface-canvas px-6 py-4">
      <Clock className="h-4 w-4 text-purple-400" />
      <span className="font-mono text-sm font-medium tracking-wide text-ink-primary">
        {messages.comingSoon}
      </span>
    </div>
  );
}

export function ProductStage({
  tab,
  locale,
  deploymentDocSlug,
  onOpenDeploymentDoc,
  onOpenServer,
}: ProductStageProps) {
  const messages = getSiteMessages(locale);
  const title = PRODUCT_TITLES[tab];
  const description =
    tab === "desktop"
      ? messages.desktopDescription
      : tab === "server"
        ? messages.serverDescription
        : messages.sfcDescription;

  const desktopChapters = useMemo(() => getDesktopChapters(locale), [locale]);
  const serverChapters = useMemo(() => getServerChapters(locale), [locale]);
  const activeChapters = tab === "server" ? serverChapters : desktopChapters;
  const activeChapterIds = useMemo(
    () => activeChapters.map((ch) => ch.id),
    [activeChapters],
  );
  const teamCard = getDesktopTeamCard(locale);

  const {
    state: scrollState,
    registerSection,
    registerWalkthrough,
    registerBeat,
    jumpToSection,
    selectBeat,
  } = useChapterScroll(tab === "desktop" || tab === "server", activeChapterIds);

  if (tab === "desktop" || tab === "server") {
    return (
      <div className="relative">
        <section
          ref={registerSection("hero")}
          className="mx-auto flex min-h-[calc(100vh-3.5rem)] max-w-4xl flex-col items-center px-6 pt-24 pb-10 text-center sm:pt-32"
        >
          <BrandIcon variant={tab} className="h-24 w-24 shrink-0" />

          <h1
            key={`title-${tab}-${locale}`}
            className="qone-fade-enter mt-7 text-3xl font-semibold tracking-tight text-ink-primary sm:text-5xl"
          >
            {title}
          </h1>

          <p
            key={`desc-${tab}-${locale}`}
            className="qone-fade-enter mt-4 flex min-h-[3.25rem] max-w-xl items-start justify-center text-sm leading-relaxed text-ink-muted sm:text-base"
          >
            {description}
          </p>

          <div
            key={`action-${tab}-${locale}`}
            className="qone-fade-enter relative z-20 mt-9 flex w-full flex-col items-center"
          >
            {tab === "desktop" ? (
              <DesktopAction messages={messages} />
            ) : (
              <ServerAction
                messages={messages}
                deploymentDocSlug={deploymentDocSlug}
                onOpenDeploymentDoc={onOpenDeploymentDoc}
              />
            )}
          </div>

          <HeroChapterSelector
            chapters={activeChapters}
            onJump={jumpToSection}
            externalCard={
              tab === "desktop"
                ? {
                    label: teamCard.label,
                    tagline: teamCard.tagline,
                    onClick: onOpenServer,
                  }
                : undefined
            }
          />
        </section>

        <DesktopShowcase
          locale={locale}
          chapters={activeChapters}
          heroTickLabel={tab === "server" ? "Server" : undefined}
          scrollState={scrollState}
          registerSection={registerSection}
          registerWalkthrough={registerWalkthrough}
          registerBeat={registerBeat}
          jumpToSection={jumpToSection}
          selectBeat={selectBeat}
        />
      </div>
    );
  }

  return (
    <section className="mx-auto flex max-w-4xl flex-col items-center px-6 pt-24 pb-32 text-center sm:pt-32">
      <BrandIcon variant={tab} className="h-24 w-24 shrink-0" />

      <h1
        key={`title-${tab}-${locale}`}
        className="qone-fade-enter mt-7 text-3xl font-semibold tracking-tight text-ink-primary sm:text-5xl"
      >
        {title}
      </h1>

      <p
        key={`desc-${tab}-${locale}`}
        className="qone-fade-enter mt-4 flex min-h-[3.25rem] max-w-xl items-start justify-center text-sm leading-relaxed text-ink-muted sm:text-base"
      >
        {description}
      </p>

      <div
        key={`action-${tab}-${locale}`}
        className="qone-fade-enter mt-9 flex w-full flex-col items-center"
      >
        <SfcAction messages={messages} />
      </div>
    </section>
  );
}

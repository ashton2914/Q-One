import {
  ArrowUpRight,
  DraftingCompass,
  FileText,
  FolderKanban,
  Network,
  Ruler,
  ShieldCheck,
  Sparkles,
  Users,
} from "lucide-react";
import type { SiteLocale } from "../lib/i18n";
import {
  getDesktopShowcaseCopy,
  type ChapterIconName,
  type ShowcaseChapter,
} from "../lib/desktopChapters";
import {
  DEFAULT_SECTION_PROGRESS,
  type ChapterScrollState,
  type SectionKey,
} from "../hooks/useChapterScroll";
import { AiMcpArchitectureDiagram } from "./AiMcpArchitectureDiagram";
import { ChapterMediaFrame } from "./ChapterMediaFrame";

const ICON_BY_NAME: Record<ChapterIconName, typeof Network> = {
  network: Network,
  "file-text": FileText,
  "drafting-compass": DraftingCompass,
  ruler: Ruler,
  sparkles: Sparkles,
  "folder-kanban": FolderKanban,
  users: Users,
  "shield-check": ShieldCheck,
};

function getChapterIcon(chapter: ShowcaseChapter): typeof Network {
  if (chapter.icon) return ICON_BY_NAME[chapter.icon];
  switch (chapter.id) {
    case "project":
      return Network;
    case "drawing":
      return FileText;
    case "metrology":
      return DraftingCompass;
    case "measurement":
      return Ruler;
    case "ai-ready":
      return Sparkles;
    default:
      return FolderKanban;
  }
}

export interface ExternalChapterCard {
  label: string;
  tagline: string;
  onClick: () => void;
}

interface HeroChapterSelectorProps {
  chapters: ShowcaseChapter[];
  onJump: (id: SectionKey) => void;
  externalCard?: ExternalChapterCard;
}

export function HeroChapterSelector({
  chapters,
  onJump,
  externalCard,
}: HeroChapterSelectorProps) {
  const totalCards = chapters.length + (externalCard ? 1 : 0);
  const gridColsClass =
    totalCards === 3
      ? "grid-cols-1 sm:grid-cols-3"
      : totalCards === 6
        ? "grid-cols-1 sm:grid-cols-2 lg:grid-cols-3"
        : "grid-cols-1 sm:grid-cols-2 lg:grid-cols-5";

  return (
    <div className="my-auto flex w-full max-w-4xl flex-col items-center py-10">
      <div className={`grid w-full gap-2.5 ${gridColsClass}`}>
        {chapters.map((chapter) => {
          const Icon = getChapterIcon(chapter);
          return (
            <button
              key={chapter.id}
              type="button"
              onClick={() => onJump(chapter.id)}
              className="group flex flex-col items-start rounded-xl border border-border-subtle bg-surface-chrome/80 p-3.5 text-left backdrop-blur-sm transition-all duration-200 hover:-translate-y-0.5 hover:border-border-control hover:bg-surface-canvas"
            >
              <div className="flex w-full items-center gap-2">
                <Icon className="h-4 w-4 shrink-0 text-ink-muted transition-colors group-hover:text-ink-primary" />
                <span className="text-sm font-semibold tracking-tight text-ink-primary">
                  {chapter.label}
                </span>
              </div>
              <span className="mt-2 line-clamp-2 text-[11px] leading-relaxed text-ink-muted">
                {chapter.tagline}
              </span>
            </button>
          );
        })}

        {externalCard && (
          <button
            type="button"
            onClick={externalCard.onClick}
            className="group flex flex-col items-start rounded-xl border border-border-subtle bg-surface-chrome/80 p-3.5 text-left backdrop-blur-sm transition-all duration-200 hover:-translate-y-0.5 hover:border-border-control hover:bg-surface-canvas"
          >
            <div className="flex w-full items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Users className="h-4 w-4 shrink-0 text-ink-muted transition-colors group-hover:text-ink-primary" />
                <span className="text-sm font-semibold tracking-tight text-ink-primary">
                  {externalCard.label}
                </span>
              </div>
              <ArrowUpRight className="h-3.5 w-3.5 shrink-0 text-ink-subtle transition-colors group-hover:text-ink-primary" />
            </div>
            <span className="mt-2 line-clamp-2 text-[11px] leading-relaxed text-ink-muted">
              {externalCard.tagline}
            </span>
          </button>
        )}
      </div>
    </div>
  );
}

interface PrecisionRulerProps {
  chapters: ShowcaseChapter[];
  activeSection: SectionKey;
  isScrolling: boolean;
  heroTickLabel: string;
  onJump: (id: SectionKey) => void;
}

function PrecisionScrollRuler({
  chapters,
  activeSection,
  isScrolling,
  heroTickLabel,
  onJump,
}: PrecisionRulerProps) {
  const items: Array<{
    key: SectionKey;
    label: string;
  }> = [
    { key: "hero", label: heroTickLabel },
    ...chapters.map((ch) => ({
      key: ch.id as SectionKey,
      label: ch.label,
    })),
  ];

  return (
    <aside
      aria-label="Chapter scroll ruler"
      className={`fixed top-1/2 right-3 z-30 hidden -translate-y-1/2 flex-col items-end py-4 pl-6 transition-opacity duration-300 lg:flex ${
        isScrolling ? "opacity-100" : "opacity-0 hover:opacity-100"
      }`}
    >
      {items.map((item, idx) => {
        const isActive = activeSection === item.key;
        return (
          <div key={item.key} className="flex flex-col items-end">
            <button
              type="button"
              onClick={() => onJump(item.key)}
              aria-label={item.label}
              className="group relative flex items-center py-1.5 pl-3"
            >
              <span className="pointer-events-none mr-2.5 whitespace-nowrap rounded border border-border-subtle bg-surface-chrome/95 px-2 py-0.5 font-mono text-[10px] text-ink-primary opacity-0 shadow-lg transition-opacity duration-150 group-hover:opacity-100">
                {item.label}
              </span>

              <span
                aria-hidden="true"
                className={`h-[2px] rounded-full transition-all duration-150 ${
                  isActive
                    ? "w-5 bg-ink-primary"
                    : "w-2.5 bg-border-control group-hover:w-4 group-hover:bg-ink-muted"
                }`}
              />
            </button>

            {idx < items.length - 1 && (
              <div
                aria-hidden="true"
                className="my-0.5 flex flex-col items-end gap-1.5"
              >
                <span className="h-px w-1.5 bg-border-subtle" />
                <span className="h-px w-1 bg-border-subtle" />
                <span className="h-px w-1.5 bg-border-subtle" />
              </div>
            )}
          </div>
        );
      })}
    </aside>
  );
}

interface DesktopShowcaseProps {
  locale: SiteLocale;
  chapters: ShowcaseChapter[];
  heroTickLabel?: string;
  scrollState: ChapterScrollState;
  registerSection: (key: SectionKey) => (el: HTMLElement | null) => void;
  registerWalkthrough: (chapterId: string) => (el: HTMLElement | null) => void;
  registerBeat: (
    chapterId: string,
    index: number,
  ) => (el: HTMLElement | null) => void;
  jumpToSection: (id: SectionKey) => void;
  selectBeat: (chapterId: string, index: number) => void;
}

export function DesktopShowcase({
  locale,
  chapters,
  heroTickLabel,
  scrollState,
  registerSection,
  registerWalkthrough,
  registerBeat,
  jumpToSection,
  selectBeat,
}: DesktopShowcaseProps) {
  const copy = getDesktopShowcaseCopy(locale);
  const {
    activeSection,
    isScrolling,
    reducedMotion,
    progressByChapter,
    activeBeatByChapter,
    beatProgressByChapter,
  } = scrollState;

  return (
    <div className="relative">
      <PrecisionScrollRuler
        chapters={chapters}
        activeSection={activeSection}
        isScrolling={isScrolling}
        heroTickLabel={heroTickLabel ?? copy.heroTickLabel}
        onJump={jumpToSection}
      />

      {chapters.map((chapter) => {
        const progress =
          progressByChapter[chapter.id] ?? DEFAULT_SECTION_PROGRESS;
        const entry = reducedMotion ? 1 : progress.entryProgress;
        const activeBeatIdx = activeBeatByChapter[chapter.id] ?? 0;
        const activeBeatProgress = beatProgressByChapter[chapter.id] ?? 0;
        const activeBeat = chapter.beats[activeBeatIdx] ?? chapter.beats[0];
        const Icon = getChapterIcon(chapter);

        const heroTranslateY = reducedMotion ? 0 : (1 - entry) * 28;
        const heroScale = reducedMotion ? 1 : 0.96 + entry * 0.04;
        const heroOpacity = reducedMotion ? 1 : 0.35 + entry * 0.65;

        return (
          <section
            key={chapter.id}
            id={`chapter-${chapter.id}`}
            ref={registerSection(chapter.id)}
            className="qone-chapter-section relative border-t border-border-subtle"
          >
            {/* Full-viewport chapter opening stage */}
            <div className="mx-auto flex min-h-[calc(100vh-3.5rem)] max-w-7xl flex-col justify-center px-4 py-12 sm:px-6 lg:pr-14">
              <div
                style={{
                  transform: `translate3d(0, ${heroTranslateY}px, 0)`,
                  opacity: heroOpacity,
                }}
                className="flex flex-col gap-3"
              >
                <h2 className="max-w-3xl text-3xl font-semibold tracking-tight text-ink-primary sm:text-5xl">
                  <span className="inline-flex items-center gap-3">
                    <Icon className="h-7 w-7 text-ink-muted sm:h-9 sm:w-9" />
                    <span>{chapter.label}</span>
                  </span>
                  <span className="mt-2 block text-xl font-normal text-ink-muted sm:text-2xl">
                    {chapter.tagline}
                  </span>
                </h2>

                <p className="max-w-2xl text-sm leading-relaxed text-ink-muted sm:text-base">
                  {chapter.summary}
                </p>
              </div>

              {chapter.customVisual === "ai-mcp-architecture" ? (
                <div
                  style={{
                    transform: `scale(${heroScale})`,
                    opacity: heroOpacity,
                  }}
                  className="mt-10"
                >
                  <AiMcpArchitectureDiagram locale={locale} />
                </div>
              ) : chapter.placeholder ? (
                <div
                  style={{
                    transform: `scale(${heroScale})`,
                    opacity: heroOpacity,
                  }}
                  className="mt-10 grid grid-cols-1 gap-4 sm:grid-cols-2"
                >
                  {chapter.placeholderPillars?.map((pillar) => (
                    <div
                      key={pillar.code}
                      className="rounded-xl border border-border-subtle bg-surface-canvas/70 p-5"
                    >
                      <span className="font-mono text-[11px] text-ink-subtle">
                        {pillar.code}
                      </span>
                      <h3 className="mt-2 text-base font-semibold text-ink-primary">
                        {pillar.title}
                      </h3>
                      <p className="mt-1.5 text-xs leading-relaxed text-ink-muted">
                        {pillar.description}
                      </p>
                    </div>
                  ))}
                </div>
              ) : (
                chapter.heroMedia && (
                  <div
                    style={{
                      transform: `scale(${heroScale})`,
                      opacity: heroOpacity,
                    }}
                    className="mt-10"
                  >
                    <ChapterMediaFrame
                      asset={chapter.heroMedia}
                      playLabel={copy.playLabel}
                      pauseLabel={copy.pauseLabel}
                    />
                  </div>
                )
              )}
            </div>

            {/* Apple-style pinned sticky walkthrough for multi-beat chapters, or compact single-beat stage */}
            {chapter.beats.length > 0 && activeBeat && (
              <div
                ref={registerWalkthrough(chapter.id)}
                style={
                  chapter.beats.length >= 2
                    ? ({
                        "--qone-track-h": `${100 + chapter.beats.length * 40}vh`,
                      } as React.CSSProperties)
                    : undefined
                }
                className={
                  chapter.beats.length >= 2
                    ? "relative lg:h-[var(--qone-track-h)]"
                    : "relative"
                }
              >
                <div
                  className={
                    chapter.beats.length >= 2
                      ? "mx-auto flex w-full max-w-7xl flex-col justify-center px-4 py-14 sm:px-6 lg:sticky lg:top-14 lg:h-[calc(100vh-3.5rem)] lg:py-0 lg:pr-14"
                      : "mx-auto w-full max-w-7xl px-4 pt-6 pb-20 sm:px-6 lg:pr-14"
                  }
                >
                  <div className="grid grid-cols-1 gap-8 lg:grid-cols-12 lg:items-center">
                    {/* Left column: tight, Apple-style compact card stack */}
                    <div className="flex flex-col gap-2.5 lg:col-span-4">
                      {chapter.beats.map((beat, idx) => {
                        const isActive = idx === activeBeatIdx;
                        return (
                          <button
                            key={beat.id}
                            type="button"
                            ref={registerBeat(chapter.id, idx)}
                            onClick={() => selectBeat(chapter.id, idx)}
                            aria-pressed={isActive}
                            className={`group relative overflow-hidden rounded-xl border p-4 pl-5 text-left transition-all duration-200 ${
                              isActive
                                ? "border-border-focus bg-surface-canvas shadow-lg"
                                : "border-border-subtle bg-surface-chrome/60 opacity-55 hover:border-border-control hover:opacity-90"
                            }`}
                          >
                            {/* Subtle left progress rail for active beat */}
                            <span
                              aria-hidden="true"
                              className="absolute top-2.5 bottom-2.5 left-1.5 w-[2px] overflow-hidden rounded-full bg-border-subtle"
                            >
                              {isActive && (
                                <span
                                  className="block w-full rounded-full bg-ink-primary transition-[height] duration-75"
                                  style={{
                                    height: `${
                                      chapter.beats.length >= 2
                                        ? Math.max(
                                            10,
                                            Math.round(activeBeatProgress * 100),
                                          )
                                        : 100
                                    }%`,
                                  }}
                                />
                              )}
                            </span>

                            <div className="font-mono text-[11px] text-ink-subtle">
                              {beat.badge}
                            </div>

                            <h3 className="mt-1.5 text-sm font-semibold text-ink-primary sm:text-base">
                              {beat.title}
                            </h3>
                            <p className="mt-1 text-xs leading-relaxed text-ink-muted">
                              {beat.description}
                            </p>
                          </button>
                        );
                      })}
                    </div>

                    {/* Right column: frameless media stage pinned alongside cards */}
                    <div className="lg:col-span-8">
                      <ChapterMediaFrame
                        asset={activeBeat.media}
                        playLabel={copy.playLabel}
                        pauseLabel={copy.pauseLabel}
                      />
                    </div>
                  </div>
                </div>
              </div>
            )}
          </section>
        );
      })}
    </div>
  );
}

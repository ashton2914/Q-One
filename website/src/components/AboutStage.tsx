import { ArrowUpRight } from "lucide-react";
import { QOneMark } from "./BrandIcon";
import { getSiteMessages, type SiteLocale } from "../lib/i18n";
import type { TabId } from "../lib/router";

interface AboutStageProps {
  locale: SiteLocale;
  onNavigate: (tab: TabId) => void;
}

export function AboutStage({ locale, onNavigate }: AboutStageProps) {
  const messages = getSiteMessages(locale);

  const cards: Array<{ id: TabId; title: string; description: string }> = [
    {
      id: "desktop",
      title: messages.navDesktop,
      description: messages.desktopDescription,
    },
    {
      id: "server",
      title: messages.navServer,
      description: messages.serverDescription,
    },
    {
      id: "sfc",
      title: messages.navSfc,
      description: messages.sfcDescription,
    },
    {
      id: "doc",
      title: messages.navDoc,
      description: messages.docTitle,
    },
  ];

  return (
    <section className="relative flex min-h-[calc(100vh-3.5rem)] w-full items-center overflow-hidden">
      {/* Watermark-free CNC precision manufacturing background video */}
      <video
        src="./media/about-hero.webm"
        poster="./media/about-hero-poster.jpg"
        autoPlay
        muted
        loop
        playsInline
        preload="auto"
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 h-full w-full scale-[1.02] object-cover grayscale-[30%] contrast-[1.08]"
      />

      {/* Left-weighted dark translucent veil + vertical edge vignette */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 bg-gradient-to-r from-black/85 via-black/65 to-black/40"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 bg-gradient-to-b from-[#0a0a0a]/60 via-transparent to-[#0a0a0a]/85"
      />

      {/* Left-aligned editorial lockup */}
      <div className="relative z-10 mx-auto flex w-full max-w-6xl flex-col items-start px-6 py-16 text-left sm:px-10 sm:py-24">
        {/* Background-free logo + Q-One name at top-left */}
        <div className="qone-fade-enter flex items-center gap-3.5">
          <QOneMark className="h-9 w-9 shrink-0 text-white sm:h-11 sm:w-11" />
          <span className="text-2xl font-semibold tracking-[-0.025em] text-white sm:text-3xl">
            Q-One
          </span>
        </div>

        {/* Punchy headline + concise subheadline */}
        <h1
          key={`about-headline-${locale}`}
          className="qone-fade-enter mt-10 max-w-3xl text-3xl font-semibold leading-[1.2] tracking-[-0.025em] text-white sm:text-5xl lg:text-6xl"
        >
          {messages.aboutHeadline}
        </h1>

        <p
          key={`about-subheadline-${locale}`}
          className="qone-fade-enter mt-5 max-w-2xl text-base font-normal leading-relaxed text-neutral-300 sm:text-xl"
        >
          {messages.aboutSubheadline}
        </p>

        {/* 4 quick-navigation cards: Desktop, Server, SFC, Doc */}
        <div className="qone-fade-enter mt-14 grid w-full max-w-4xl grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {cards.map((card) => (
            <button
              key={card.id}
              type="button"
              onClick={() => onNavigate(card.id)}
              className="group flex flex-col items-start rounded-xl border border-white/15 bg-black/45 p-4 text-left backdrop-blur-md transition-all duration-200 hover:-translate-y-0.5 hover:border-white/35 hover:bg-black/65"
            >
              <div className="flex w-full items-center justify-between gap-2">
                <span className="text-sm font-semibold tracking-tight text-white">
                  {card.title}
                </span>
                <ArrowUpRight className="h-3.5 w-3.5 shrink-0 text-neutral-400 transition-colors group-hover:text-white" />
              </div>
              <span className="mt-2 line-clamp-2 text-[11px] leading-relaxed text-neutral-300/85">
                {card.description}
              </span>
            </button>
          ))}
        </div>
      </div>
    </section>
  );
}

import { useEffect, useRef, useState } from "react";
import { Pause, Play } from "lucide-react";
import type { ChapterMediaAsset } from "../lib/desktopChapters";

interface ChapterMediaFrameProps {
  asset: ChapterMediaAsset;
  playLabel: string;
  pauseLabel: string;
  className?: string;
}

export function ChapterMediaFrame({
  asset,
  playLabel,
  pauseLabel,
  className = "",
}: ChapterMediaFrameProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const [inView, setInView] = useState(false);
  const [userPaused, setUserPaused] = useState(false);
  const [isPlaying, setIsPlaying] = useState(false);
  const [videoProgress, setVideoProgress] = useState(0);

  useEffect(() => {
    setUserPaused(false);
    setVideoProgress(0);
  }, [asset.src]);

  useEffect(() => {
    const el = containerRef.current;
    if (!el || typeof IntersectionObserver === "undefined") {
      setInView(true);
      return;
    }

    const observer = new IntersectionObserver(
      (entries) => {
        const entry = entries[0];
        setInView(Boolean(entry?.isIntersecting));
      },
      { threshold: 0.25 },
    );

    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    const video = videoRef.current;
    if (!video || asset.kind !== "video") return;

    if (inView && !userPaused) {
      const playPromise = video.play();
      if (playPromise && typeof playPromise.catch === "function") {
        playPromise.catch(() => {
          // Ignore autoplay restrictions
        });
      }
    } else {
      video.pause();
    }
  }, [asset.kind, asset.src, inView, userPaused]);

  const togglePlayback = () => {
    if (asset.kind !== "video") return;
    setUserPaused((prev) => !prev);
  };

  if (asset.kind === "image") {
    return (
      <div ref={containerRef} className={`w-full ${className}`}>
        <img
          key={asset.src}
          src={asset.src}
          alt={asset.alt}
          loading="lazy"
          className="qone-fade-enter block h-auto w-full rounded-xl"
        />
      </div>
    );
  }

  return (
    <div
      ref={containerRef}
      className={`group relative w-full overflow-hidden rounded-xl shadow-2xl ${className}`}
    >
      <video
        ref={videoRef}
        key={asset.src}
        src={asset.src}
        poster={asset.poster}
        muted
        loop
        playsInline
        preload="metadata"
        onPlay={() => setIsPlaying(true)}
        onPause={() => setIsPlaying(false)}
        onTimeUpdate={(e) => {
          const v = e.currentTarget;
          if (v.duration > 0) {
            setVideoProgress(v.currentTime / v.duration);
          }
        }}
        onClick={togglePlayback}
        className="block h-auto w-full cursor-pointer"
      />

      <button
        type="button"
        onClick={togglePlayback}
        aria-label={isPlaying ? pauseLabel : playLabel}
        className="absolute right-3 bottom-3 inline-flex h-8 w-8 items-center justify-center rounded-full border border-white/15 bg-black/60 text-ink-primary opacity-0 backdrop-blur-sm transition-opacity duration-150 group-hover:opacity-100 hover:bg-black/80"
      >
        {isPlaying ? (
          <Pause className="h-3.5 w-3.5" />
        ) : (
          <Play className="h-3.5 w-3.5" />
        )}
      </button>

      <div className="pointer-events-none absolute right-0 bottom-0 left-0 h-[2px] bg-white/10">
        <div
          className="h-full bg-ink-primary transition-[width] duration-100"
          style={{ width: `${Math.round(videoProgress * 100)}%` }}
        />
      </div>
    </div>
  );
}

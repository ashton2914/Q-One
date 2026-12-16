import { Clock } from "lucide-react";
import { BrandIcon } from "./BrandIcon";

export function SfcPage() {
  return (
    <section className="mx-auto flex max-w-4xl flex-col items-center px-6 pt-20 pb-32 text-center sm:pt-28">
      <BrandIcon variant="sfc" className="h-24 w-24 shrink-0" />

      <div className="mt-6 inline-flex items-center gap-2 rounded-full border border-border-subtle bg-surface-canvas px-3 py-1 font-mono text-[11px] text-ink-muted">
        <span className="h-1.5 w-1.5 rounded-full bg-purple-400" />
        <span>Enterprise Shop-Floor Control</span>
      </div>

      <h1 className="mt-5 text-3xl font-semibold tracking-tight text-ink-primary sm:text-5xl">
        Q-One SFC
      </h1>

      <p className="mt-4 max-w-2xl text-sm leading-relaxed text-ink-muted sm:text-base">
        Shop-Floor Control system for production execution, in-process quality
        tracking, yield visibility, and enterprise manufacturing integration—built
        to connect engineering specifications directly to the line.
      </p>

      <div className="mt-10 inline-flex items-center gap-3 rounded-xl border border-border-control bg-surface-canvas px-6 py-4">
        <Clock className="h-4 w-4 text-purple-400" />
        <span className="font-mono text-sm font-medium tracking-wide text-ink-primary">
          Coming soon...
        </span>
      </div>
    </section>
  );
}

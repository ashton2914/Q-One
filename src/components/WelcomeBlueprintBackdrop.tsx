import { memo } from "react";

/**
 * Monochrome precision CAD / Metrology vector drafting backdrop for the Welcome screen.
 * Combines a seamless engineering grid + GD&T / dimension / balloon / datum / point motifs
 * with an ISO/ASME drawing sheet zone border.
 */
export const WelcomeBlueprintBackdrop = memo(function WelcomeBlueprintBackdrop() {
  return (
    <div
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 overflow-hidden select-none text-neutral-400"
    >
      {/* Seamless tiled CAD & Metrology vector pattern */}
      <svg className="h-full w-full" xmlns="http://www.w3.org/2000/svg">
        <defs>
          {/* Fine drafting grid */}
          <pattern
            id="qone-minor-grid"
            width="32"
            height="32"
            patternUnits="userSpaceOnUse"
          >
            <path
              d="M 32 0 L 0 0 0 32"
              fill="none"
              stroke="currentColor"
              strokeOpacity="0.035"
              strokeWidth="1"
            />
          </pattern>

          {/* Seamless 384x384 metrology & engineering drawing motif tile */}
          <pattern
            id="qone-cad-motifs"
            width="384"
            height="384"
            patternUnits="userSpaceOnUse"
          >
            {/* Major 192px grid lines */}
            <path
              d="M 192 0 V 384 M 0 192 H 384 M 384 0 V 384 M 0 384 H 384"
              fill="none"
              stroke="currentColor"
              strokeOpacity="0.055"
              strokeWidth="1"
            />

            {/* Registration crosshairs at major intersections */}
            <g
              stroke="currentColor"
              strokeOpacity="0.14"
              strokeWidth="1"
              fill="none"
            >
              <path d="M 186 192 H 198 M 192 186 V 198" />
              <path d="M 0 6 V 0 H 6 M 378 0 H 384 V 6" />
            </g>

            {/* Motif 1 (Top-Left): Concentric bore + centerlines + linear dimension + balloon */}
            <g
              stroke="currentColor"
              strokeOpacity="0.09"
              strokeWidth="1"
              fill="none"
            >
              {/* Concentric circles */}
              <circle cx="88" cy="96" r="34" />
              <circle cx="88" cy="96" r="18" />
              {/* Centerlines (dash-dot) */}
              <path
                d="M 42 96 H 134 M 88 50 V 142"
                strokeDasharray="10 3 2 3"
                strokeOpacity="0.075"
              />
              {/* Linear dimension above bore */}
              <path d="M 54 60 V 36 M 122 60 V 36" strokeOpacity="0.08" />
              <path d="M 54 42 H 122" />
              <path d="M 54 42 L 60 39.5 M 54 42 L 60 44.5" />
              <path d="M 122 42 L 116 39.5 M 122 42 L 116 44.5" />
              {/* Balloon callout */}
              <circle cx="144" cy="42" r="10" />
              <text
                x="88"
                y="37"
                textAnchor="middle"
                fill="currentColor"
                fillOpacity="0.11"
                stroke="none"
                fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
                fontSize="8.5"
              >
                Ø24.50 ±0.05
              </text>
              <text
                x="144"
                y="45"
                textAnchor="middle"
                fill="currentColor"
                fillOpacity="0.12"
                stroke="none"
                fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
                fontSize="8"
              >
                101
              </text>
            </g>

            {/* Motif 2 (Top-Right): GD&T Feature Control Frame + Datum A */}
            <g
              stroke="currentColor"
              strokeOpacity="0.09"
              strokeWidth="1"
              fill="none"
            >
              {/* FCF box */}
              <rect x="224" y="56" width="124" height="22" />
              <path d="M 248 56 V 78 M 304 56 V 78 M 326 56 V 78" />
              {/* Position symbol ⌖ */}
              <circle cx="236" cy="67" r="5" />
              <path d="M 229 67 H 243 M 236 60 V 74" />
              <text
                x="276"
                y="70"
                textAnchor="middle"
                fill="currentColor"
                fillOpacity="0.11"
                stroke="none"
                fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
                fontSize="9"
              >
                Ø0.05
              </text>
              <text
                x="315"
                y="70"
                textAnchor="middle"
                fill="currentColor"
                fillOpacity="0.11"
                stroke="none"
                fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
                fontSize="9"
              >
                A
              </text>
              <text
                x="337"
                y="70"
                textAnchor="middle"
                fill="currentColor"
                fillOpacity="0.11"
                stroke="none"
                fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
                fontSize="9"
              >
                B
              </text>
              {/* Leader line from FCF */}
              <path d="M 224 67 H 210 L 198 84" strokeOpacity="0.075" />

              {/* Datum target triangle + box */}
              <path d="M 246 138 H 336" strokeOpacity="0.08" />
              <path d="M 290 138 L 284 148 H 296 Z" />
              <path d="M 290 148 V 156" />
              <rect x="280" y="156" width="20" height="18" />
              <text
                x="290"
                y="168.5"
                textAnchor="middle"
                fill="currentColor"
                fillOpacity="0.12"
                stroke="none"
                fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
                fontSize="10"
              >
                A
              </text>
            </g>

            {/* Motif 3 (Bottom-Left): Inspection Points + coordinate leader */}
            <g
              stroke="currentColor"
              strokeOpacity="0.09"
              strokeWidth="1"
              fill="none"
            >
              {/* Part edge contour */}
              <path d="M 36 248 H 142 L 158 264 V 332 H 36 Z" />
              <path
                d="M 48 260 H 136 L 146 270 V 320 H 48 Z"
                strokeDasharray="4 4"
                strokeOpacity="0.06"
              />
              {/* Point markers F1, F2 */}
              <circle cx="72" cy="248" r="4" />
              <path d="M 65 248 H 79 M 72 241 V 255" />
              <path d="M 72 244 L 84 224 H 116" strokeOpacity="0.075" />
              <text
                x="120"
                y="227"
                fill="currentColor"
                fillOpacity="0.11"
                stroke="none"
                fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
                fontSize="8.5"
              >
                F1 (P1)
              </text>

              <circle cx="158" cy="296" r="4" />
              <path d="M 151 296 H 165 M 158 289 V 303" />
              {/* Vertical thickness dimension */}
              <path d="M 162 264 H 180 M 162 332 H 180" strokeOpacity="0.07" />
              <path d="M 174 264 V 332" strokeOpacity="0.08" />
            </g>

            {/* Motif 4 (Bottom-Right): Chamfer + Angular / Radius callout + Note tag */}
            <g
              stroke="currentColor"
              strokeOpacity="0.09"
              strokeWidth="1"
              fill="none"
            >
              {/* Rounded slot geometry */}
              <rect x="230" y="238" width="108" height="36" rx="18" />
              <path
                d="M 218 256 H 350 M 248 228 V 284 M 320 228 V 284"
                strokeDasharray="8 3 2 3"
                strokeOpacity="0.07"
              />
              {/* Radius leader */}
              <path d="M 332 244 L 348 226 H 370" />
              <text
                x="350"
                y="222"
                fill="currentColor"
                fillOpacity="0.11"
                stroke="none"
                fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
                fontSize="8"
              >
                R6.0
              </text>

              {/* Note callout box */}
              <rect x="230" y="310" width="24" height="16" />
              <text
                x="242"
                y="321"
                textAnchor="middle"
                fill="currentColor"
                fillOpacity="0.11"
                stroke="none"
                fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
                fontSize="8"
              >
                3-1
              </text>
              <path
                d="M 262 315 H 348 M 262 322 H 322"
                strokeOpacity="0.08"
              />
            </g>
          </pattern>
        </defs>

        <rect width="100%" height="100%" fill="url(#qone-minor-grid)" />
        <rect width="100%" height="100%" fill="url(#qone-cad-motifs)" />
      </svg>

      {/* Subtle ISO / ASME drafting sheet perimeter frame with zone markers */}
      <div className="absolute inset-4 rounded-sm border border-neutral-800/60">
        {/* Top zone ticks */}
        <div className="absolute inset-x-0 top-0 flex justify-around px-16 pt-1 font-mono text-[9px] text-neutral-700/70">
          <span>1</span>
          <span>2</span>
          <span>3</span>
          <span>4</span>
          <span>5</span>
          <span>6</span>
        </div>
        {/* Bottom zone ticks */}
        <div className="absolute inset-x-0 bottom-0 flex justify-around px-16 pb-1 font-mono text-[9px] text-neutral-700/70">
          <span>1</span>
          <span>2</span>
          <span>3</span>
          <span>4</span>
          <span>5</span>
          <span>6</span>
        </div>
        {/* Left zone ticks */}
        <div className="absolute inset-y-0 left-0 flex flex-col justify-around py-14 pl-1.5 font-mono text-[9px] text-neutral-700/70">
          <span>A</span>
          <span>B</span>
          <span>C</span>
          <span>D</span>
        </div>
        {/* Right zone ticks */}
        <div className="absolute inset-y-0 right-0 flex flex-col justify-around py-14 pr-1.5 font-mono text-[9px] text-neutral-700/70">
          <span>A</span>
          <span>B</span>
          <span>C</span>
          <span>D</span>
        </div>

        {/* Minimal corner engineering title-block mark */}
        <div className="absolute bottom-3 right-5 flex items-center gap-3 border border-neutral-800/70 bg-neutral-950/60 px-2.5 py-1 font-mono text-[9px] tracking-wider text-neutral-600">
          {/* Third-angle projection symbol */}
          <svg
            width="28"
            height="12"
            viewBox="0 0 28 12"
            fill="none"
            className="text-neutral-600"
          >
            <circle cx="6" cy="6" r="4.5" stroke="currentColor" strokeWidth="0.9" />
            <circle cx="6" cy="6" r="2" stroke="currentColor" strokeWidth="0.9" />
            <path
              d="M 15 3.5 L 25 1.5 V 10.5 L 15 8.5 Z"
              stroke="currentColor"
              strokeWidth="0.9"
            />
          </svg>
          <span>DIM: MM</span>
          <span className="text-neutral-800">|</span>
          <span>GD&amp;T · ISO / ASME</span>
        </div>
      </div>
    </div>
  );
});

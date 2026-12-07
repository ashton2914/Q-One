import { useMemo, useState } from "react";
import { SlidersHorizontal } from "lucide-react";
import type { MeasurementSampleRow } from "../types/project";
import type { MeasurementColumnSpec } from "../lib/measurements";
import { computeMultiBoxPlots } from "../lib/cpkDistribution";
import { useI18n } from "../contexts/I18nContext";
import { EmptyState } from "./ui";

export interface CpkBoxPlotChartProps {
  specs: readonly MeasurementColumnSpec[];
  rows: readonly MeasurementSampleRow[];
}

const SVG_W = 360;
const PAD_RIGHT = 14;
const PAD_TOP = 18;
const PAD_BOTTOM = 26;
const ROW_H = 30;

function formatAxisNumber(value: number, normalized: boolean): string {
  if (!Number.isFinite(value)) return "—";
  if (normalized) {
    return `${Math.round(value)}%`;
  }
  const abs = Math.abs(value);
  if (abs === 0) return "0";
  if (abs >= 1000) return Number(value.toFixed(1)).toString();
  if (abs >= 10) return Number(value.toFixed(3)).toString();
  return Number(value.toFixed(4)).toString();
}

export function CpkBoxPlotChart({ specs, rows }: CpkBoxPlotChartProps) {
  const { t } = useI18n();
  const [normalized, setNormalized] = useState(false);
  const [hoveredRowIdx, setHoveredRowIdx] = useState<number | null>(null);

  const numericSpecs = useMemo(
    () => specs.filter((s) => s.isNumeric),
    [specs],
  );

  const data = useMemo(
    () => computeMultiBoxPlots(numericSpecs, rows, { normalized }),
    [normalized, numericSpecs, rows],
  );

  const isMulti = numericSpecs.length > 1;
  const padLeft = isMulti ? 76 : 14;
  const plotW = SVG_W - padLeft - PAD_RIGHT;
  const rowCount = Math.max(1, data.series.length);
  const plotH = rowCount * ROW_H;
  const svgH = PAD_TOP + plotH + PAD_BOTTOM;

  const span = Math.max(1e-12, data.domainMax - data.domainMin);
  const toX = (val: number) =>
    padLeft + ((val - data.domainMin) / span) * plotW;

  const ticks = useMemo(() => {
    const count = 5;
    const result: Array<{ value: number; x: number }> = [];
    for (let i = 0; i < count; i += 1) {
      const value = data.domainMin + (span * i) / (count - 1);
      result.push({ value, x: toX(value) });
    }
    return result;
  }, [data.domainMin, padLeft, plotW, span]);

  const refLines = useMemo(() => {
    const lines: Array<{
      key: string;
      label: string;
      value: number;
      x: number;
      stroke: string;
      textColor: string;
      dashArray?: string;
    }> = [];
    if (data.sharedLsl !== null) {
      lines.push({
        key: "lsl",
        label: "LSL",
        value: data.sharedLsl,
        x: toX(data.sharedLsl),
        stroke: "#fb7185",
        textColor: "#fda4af",
        dashArray: "4 3",
      });
    }
    if (data.sharedNominal !== null) {
      lines.push({
        key: "nom",
        label: "Nom",
        value: data.sharedNominal,
        x: toX(data.sharedNominal),
        stroke: "#a3a3a3",
        textColor: "#d4d4d4",
        dashArray: "2 3",
      });
    }
    if (data.sharedUsl !== null) {
      lines.push({
        key: "usl",
        label: "USL",
        value: data.sharedUsl,
        x: toX(data.sharedUsl),
        stroke: "#fb7185",
        textColor: "#fda4af",
        dashArray: "4 3",
      });
    }
    return lines;
  }, [data.sharedLsl, data.sharedNominal, data.sharedUsl, padLeft, plotW, span]);

  const hoveredSeries =
    hoveredRowIdx !== null ? data.series[hoveredRowIdx] ?? null : null;
  const hasAnySamples = data.series.some((s) => s.sampleCount > 0);
  const hasUnnormalizable =
    normalized && data.series.some((s) => !s.normalizable);

  return (
    <section className="rounded-lg border border-border-subtle bg-surface-canvas/50 p-2.5">
      <div className="mb-2 flex items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-1.5">
          <span className="truncate text-[10px] font-semibold uppercase tracking-wider text-ink-muted">
            {t("measurement.detailSidebar.boxPlotTitle")}
          </span>
          {normalized && (
            <span className="rounded bg-blue-500/15 px-1 py-0.5 font-mono text-[9px] font-medium text-blue-300">
              % Tol
            </span>
          )}
        </div>

        <div className="flex shrink-0 items-center gap-1.5">
          {hoveredSeries && hoveredSeries.median !== null && (
            <span className="max-w-[140px] truncate font-mono text-[10px] text-ink-secondary">
              {isMulti ? `${hoveredSeries.spec.headerId} · ` : ""}
              Med {formatAxisNumber(hoveredSeries.median, normalized)}
            </span>
          )}
          <button
            type="button"
            aria-pressed={normalized}
            onClick={() => setNormalized((prev) => !prev)}
            title={t("measurement.detailSidebar.normalizedAxisHint")}
            className={`inline-flex items-center gap-1 rounded border px-1.5 py-0.5 font-mono text-[10px] transition-colors ${
              normalized
                ? "border-blue-500/50 bg-blue-500/15 text-blue-300"
                : "border-border-control bg-surface-chrome text-ink-muted hover:bg-surface-raised hover:text-ink-secondary"
            }`}
          >
            <SlidersHorizontal className="h-2.5 w-2.5" />
            <span>{t("measurement.detailSidebar.normalize")}</span>
          </button>
        </div>
      </div>

      {numericSpecs.length === 0 ? (
        <div className="py-4">
          <EmptyState
            size="sm"
            icon={<SlidersHorizontal className="h-4 w-4" />}
            title={t("measurement.detailSidebar.nonNumericTitle")}
            description={t("measurement.detailSidebar.nonNumericDesc")}
          />
        </div>
      ) : !hasAnySamples ? (
        <div className="py-4">
          <EmptyState
            size="sm"
            icon={<SlidersHorizontal className="h-4 w-4" />}
            title={t("measurement.detailSidebar.noSamplesTitle")}
            description={t("measurement.detailSidebar.noSamplesDesc")}
          />
        </div>
      ) : (
        <>
          <svg
            viewBox={`0 0 ${SVG_W} ${svgH}`}
            className="block h-auto w-full select-none"
            role="img"
            aria-label={t("measurement.detailSidebar.boxPlotTitle")}
          >
            {/* Vertical grid lines */}
            {ticks.map((tk, idx) => (
              <line
                key={idx}
                x1={tk.x}
                x2={tk.x}
                y1={PAD_TOP}
                y2={PAD_TOP + plotH}
                stroke="#262626"
                strokeWidth={1}
              />
            ))}

            {/* Reference spec lines */}
            {refLines.map((line) => (
              <g key={line.key} className="pointer-events-none">
                <line
                  x1={line.x}
                  x2={line.x}
                  y1={PAD_TOP - 3}
                  y2={PAD_TOP + plotH}
                  stroke={line.stroke}
                  strokeWidth={1.25}
                  strokeDasharray={line.dashArray}
                />
                <text
                  x={line.x}
                  y={PAD_TOP - 6}
                  textAnchor="middle"
                  fill={line.textColor}
                  fontSize="9"
                  fontFamily="ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace"
                  fontWeight={600}
                >
                  {line.label}
                </text>
              </g>
            ))}

            {/* Horizontal Box Plot Rows */}
            {data.series.map((s, idx) => {
              const rowTop = PAD_TOP + idx * ROW_H;
              const cy = rowTop + ROW_H / 2;
              const isHovered = hoveredRowIdx === idx;
              const boxH = 14;

              return (
                <g
                  key={s.spec.key}
                  onMouseEnter={() => setHoveredRowIdx(idx)}
                  onMouseLeave={() => setHoveredRowIdx(null)}
                  className="cursor-crosshair"
                >
                  {/* Hover hit band */}
                  <rect
                    x={0}
                    y={rowTop}
                    width={SVG_W}
                    height={ROW_H}
                    fill={isHovered ? "rgba(255,255,255,0.03)" : "transparent"}
                  />

                  {/* Row separator */}
                  {idx > 0 && (
                    <line
                      x1={0}
                      x2={SVG_W - PAD_RIGHT}
                      y1={rowTop}
                      y2={rowTop}
                      stroke="#262626"
                      strokeWidth={1}
                    />
                  )}

                  {/* Left label in multi mode */}
                  {isMulti && (
                    <text
                      x={4}
                      y={cy + 3}
                      fill={isHovered ? "#f5f5f5" : "#a3a3a3"}
                      fontSize="9.5"
                      fontFamily="ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace"
                      fontWeight={isHovered ? 600 : 500}
                    >
                      {s.spec.headerId.length > 10
                        ? `${s.spec.headerId.slice(0, 9)}…`
                        : s.spec.headerId}
                    </text>
                  )}

                  {/* Individual LSL/USL ticks when un-shared in raw multi mode */}
                  {isMulti && !data.normalized && s.lsl !== null && (
                    <line
                      x1={toX(s.lsl)}
                      x2={toX(s.lsl)}
                      y1={rowTop + 4}
                      y2={rowTop + ROW_H - 4}
                      stroke="#fb7185"
                      strokeWidth={1}
                      strokeDasharray="2 2"
                      opacity={0.7}
                    />
                  )}
                  {isMulti && !data.normalized && s.usl !== null && (
                    <line
                      x1={toX(s.usl)}
                      x2={toX(s.usl)}
                      y1={rowTop + 4}
                      y2={rowTop + ROW_H - 4}
                      stroke="#fb7185"
                      strokeWidth={1}
                      strokeDasharray="2 2"
                      opacity={0.7}
                    />
                  )}

                  {normalized && !s.normalizable ? (
                    <text
                      x={padLeft + 6}
                      y={cy + 3}
                      fill="#737373"
                      fontSize="9"
                      fontFamily="ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace"
                    >
                      {t("measurement.detailSidebar.unnormalizableHint")}
                    </text>
                  ) : (
                    s.q1 !== null &&
                    s.q3 !== null &&
                    s.median !== null &&
                    s.whiskerLow !== null &&
                    s.whiskerHigh !== null && (
                      <>
                        {/* Whisker horizontal line */}
                        <line
                          x1={toX(s.whiskerLow)}
                          x2={toX(s.whiskerHigh)}
                          y1={cy}
                          y2={cy}
                          stroke="#737373"
                          strokeWidth={1.25}
                        />
                        {/* Whisker end caps */}
                        <line
                          x1={toX(s.whiskerLow)}
                          x2={toX(s.whiskerLow)}
                          y1={cy - 4}
                          y2={cy + 4}
                          stroke="#a3a3a3"
                          strokeWidth={1.25}
                        />
                        <line
                          x1={toX(s.whiskerHigh)}
                          x2={toX(s.whiskerHigh)}
                          y1={cy - 4}
                          y2={cy + 4}
                          stroke="#a3a3a3"
                          strokeWidth={1.25}
                        />

                        {/* IQR Box (Q1 -> Q3) */}
                        <rect
                          x={toX(s.q1)}
                          y={cy - boxH / 2}
                          width={Math.max(2, toX(s.q3) - toX(s.q1))}
                          height={boxH}
                          fill={
                            isHovered
                              ? "rgba(59, 130, 246, 0.42)"
                              : "rgba(59, 130, 246, 0.25)"
                          }
                          stroke="#60a5fa"
                          strokeWidth={1.25}
                          rx={1.5}
                        />

                        {/* Median vertical line */}
                        <line
                          x1={toX(s.median)}
                          x2={toX(s.median)}
                          y1={cy - boxH / 2}
                          y2={cy + boxH / 2}
                          stroke="#f5f5f5"
                          strokeWidth={1.75}
                        />

                        {/* Mean diamond */}
                        {s.mean !== null && (
                          <polygon
                            points={`${toX(s.mean)},${cy - 3.5} ${toX(s.mean) + 3.5},${cy} ${toX(s.mean)},${cy + 3.5} ${toX(s.mean) - 3.5},${cy}`}
                            fill="#34d399"
                            stroke="#0a0a0a"
                            strokeWidth={0.75}
                          />
                        )}

                        {/* Outliers */}
                        {s.outliers.map((out, oIdx) => (
                          <circle
                            key={oIdx}
                            cx={toX(out.value)}
                            cy={cy}
                            r={2.5}
                            fill={out.isOutOfSpec ? "#f43f5e" : "#fbbf24"}
                            stroke="#0a0a0a"
                            strokeWidth={0.75}
                          />
                        ))}
                      </>
                    )
                  )}
                </g>
              );
            })}

            {/* X-axis baseline & ticks */}
            <line
              x1={padLeft}
              x2={SVG_W - PAD_RIGHT}
              y1={PAD_TOP + plotH}
              y2={PAD_TOP + plotH}
              stroke="#404040"
              strokeWidth={1}
            />
            {ticks.map((tk, idx) => {
              const anchor =
                idx === 0
                  ? "start"
                  : idx === ticks.length - 1
                    ? "end"
                    : "middle";
              return (
                <g key={idx} className="pointer-events-none">
                  <line
                    x1={tk.x}
                    x2={tk.x}
                    y1={PAD_TOP + plotH}
                    y2={PAD_TOP + plotH + 4}
                    stroke="#525252"
                    strokeWidth={1}
                  />
                  <text
                    x={tk.x}
                    y={PAD_TOP + plotH + 15}
                    textAnchor={anchor}
                    fill="#a3a3a3"
                    fontSize="9"
                    fontFamily="ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace"
                  >
                    {formatAxisNumber(tk.value, normalized)}
                  </text>
                </g>
              );
            })}
          </svg>

          {hasUnnormalizable && (
            <p className="mt-1 text-[10px] text-ink-subtle">
              {t("measurement.detailSidebar.unnormalizableHint")}
            </p>
          )}
        </>
      )}
    </section>
  );
}

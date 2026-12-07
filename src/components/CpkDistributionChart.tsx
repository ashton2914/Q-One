import { useMemo, useState } from "react";
import { BarChart3 } from "lucide-react";
import type { MeasurementSampleRow } from "../types/project";
import type { MeasurementColumnSpec } from "../lib/measurements";
import type { ColumnCpkStats } from "../lib/cpkStats";
import { computeCpkDistribution } from "../lib/cpkDistribution";
import { useI18n } from "../contexts/I18nContext";
import { EmptyState } from "./ui";

export interface CpkDistributionChartProps {
  spec: MeasurementColumnSpec;
  rows: readonly MeasurementSampleRow[];
  stats: ColumnCpkStats;
}

const SVG_W = 360;
const SVG_H = 192;
const PAD_LEFT = 14;
const PAD_RIGHT = 14;
const PAD_TOP = 22;
const PAD_BOTTOM = 28;
const PLOT_W = SVG_W - PAD_LEFT - PAD_RIGHT;
const PLOT_H = SVG_H - PAD_TOP - PAD_BOTTOM;

function formatAxisNumber(value: number): string {
  if (!Number.isFinite(value)) return "—";
  const abs = Math.abs(value);
  if (abs === 0) return "0";
  if (abs >= 1000) return Number(value.toFixed(1)).toString();
  if (abs >= 10) return Number(value.toFixed(3)).toString();
  return Number(value.toFixed(4)).toString();
}

export function CpkDistributionChart({
  spec,
  rows,
  stats,
}: CpkDistributionChartProps) {
  const { t } = useI18n();
  const [hoveredBinIdx, setHoveredBinIdx] = useState<number | null>(null);

  const dist = useMemo(
    () => computeCpkDistribution(spec, rows),
    [rows, spec],
  );

  const span = Math.max(1e-12, dist.domainMax - dist.domainMin);
  const toX = (val: number) =>
    PAD_LEFT + ((val - dist.domainMin) / span) * PLOT_W;
  const toY = (val: number) =>
    PAD_TOP + PLOT_H - (val / Math.max(1e-9, dist.maxY)) * PLOT_H;

  const curvePath = useMemo(() => {
    if (dist.curvePoints.length < 2) return "";
    return dist.curvePoints
      .map((pt, idx) => {
        const x = toX(pt.x).toFixed(2);
        const y = toY(pt.y).toFixed(2);
        return `${idx === 0 ? "M" : "L"}${x},${y}`;
      })
      .join(" ");
  }, [dist.curvePoints, dist.domainMax, dist.domainMin, dist.maxY]);

  const ticks = useMemo(() => {
    const count = 5;
    const result: Array<{ value: number; x: number }> = [];
    for (let i = 0; i < count; i += 1) {
      const value = dist.domainMin + (span * i) / (count - 1);
      result.push({ value, x: toX(value) });
    }
    return result;
  }, [dist.domainMax, dist.domainMin, span]);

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
    if (dist.lsl !== null) {
      lines.push({
        key: "lsl",
        label: "LSL",
        value: dist.lsl,
        x: toX(dist.lsl),
        stroke: "#fb7185",
        textColor: "#fda4af",
        dashArray: "4 3",
      });
    }
    if (dist.nominal !== null) {
      lines.push({
        key: "nom",
        label: "Nom",
        value: dist.nominal,
        x: toX(dist.nominal),
        stroke: "#a3a3a3",
        textColor: "#d4d4d4",
        dashArray: "2 3",
      });
    }
    if (dist.usl !== null) {
      lines.push({
        key: "usl",
        label: "USL",
        value: dist.usl,
        x: toX(dist.usl),
        stroke: "#fb7185",
        textColor: "#fda4af",
        dashArray: "4 3",
      });
    }
    if (dist.mean !== null) {
      lines.push({
        key: "mean",
        label: "μ",
        value: dist.mean,
        x: toX(dist.mean),
        stroke: "#60a5fa",
        textColor: "#93c5fd",
      });
    }
    return lines;
  }, [dist.domainMax, dist.domainMin, dist.lsl, dist.mean, dist.nominal, dist.usl, span]);

  const hoveredBin =
    hoveredBinIdx !== null ? dist.bins[hoveredBinIdx] ?? null : null;

  return (
    <section className="rounded-lg border border-border-subtle bg-surface-canvas/50 p-2.5">
      <div className="mb-2 flex items-center justify-between gap-2">
        <span className="text-[10px] font-semibold uppercase tracking-wider text-ink-muted">
          {t("measurement.detailSidebar.distributionTitle")}
        </span>
        {hoveredBin ? (
          <span className="truncate font-mono text-[10px] text-ink-secondary">
            [{formatAxisNumber(hoveredBin.x0)}, {formatAxisNumber(hoveredBin.x1)}]
            {" · "}n={hoveredBin.count} (
            {((hoveredBin.count / Math.max(1, dist.sampleCount)) * 100).toFixed(1)}
            %)
          </span>
        ) : (
          <span className="font-mono text-[10px] text-ink-subtle">
            n = {dist.sampleCount}
          </span>
        )}
      </div>

      {!spec.isNumeric ? (
        <div className="py-5">
          <EmptyState
            size="sm"
            icon={<BarChart3 className="h-4 w-4" />}
            title={t("measurement.detailSidebar.nonNumericTitle")}
            description={t("measurement.detailSidebar.nonNumericDesc")}
          />
        </div>
      ) : dist.sampleCount === 0 ? (
        <div className="py-5">
          <EmptyState
            size="sm"
            icon={<BarChart3 className="h-4 w-4" />}
            title={t("measurement.detailSidebar.noSamplesTitle")}
            description={t("measurement.detailSidebar.noSamplesDesc")}
          />
        </div>
      ) : (
        <>
          <svg
            viewBox={`0 0 ${SVG_W} ${SVG_H}`}
            className="block h-auto w-full select-none"
            role="img"
            aria-label={t("measurement.detailSidebar.distributionTitle")}
          >
            {/* Horizontal grid lines */}
            {[0.25, 0.5, 0.75, 1].map((ratio) => {
              const y = PAD_TOP + PLOT_H * (1 - ratio);
              return (
                <line
                  key={ratio}
                  x1={PAD_LEFT}
                  x2={SVG_W - PAD_RIGHT}
                  y1={y}
                  y2={y}
                  stroke="#262626"
                  strokeWidth={1}
                />
              );
            })}

            {/* Histogram bars */}
            {dist.bins.map((bin, idx) => {
              const x0 = toX(bin.x0);
              const x1 = toX(bin.x1);
              const barW = Math.max(4, x1 - x0 - 1.5);
              const barX =
                dist.bins.length === 1 ? x0 + (x1 - x0 - barW) / 2 : x0 + 0.75;
              const y = toY(bin.count);
              const barH = Math.max(0, PAD_TOP + PLOT_H - y);
              const isHovered = hoveredBinIdx === idx;

              const fill = bin.isOutOfSpec
                ? isHovered
                  ? "rgba(244, 63, 94, 0.55)"
                  : "rgba(244, 63, 94, 0.32)"
                : isHovered
                  ? "rgba(59, 130, 246, 0.52)"
                  : "rgba(59, 130, 246, 0.28)";
              const stroke = bin.isOutOfSpec
                ? "rgba(251, 113, 133, 0.8)"
                : "rgba(96, 165, 250, 0.65)";

              return (
                <rect
                  key={`${bin.x0}-${idx}`}
                  x={barX}
                  y={y}
                  width={barW}
                  height={barH}
                  fill={fill}
                  stroke={stroke}
                  strokeWidth={1}
                  rx={1}
                  onMouseEnter={() => setHoveredBinIdx(idx)}
                  onMouseLeave={() => setHoveredBinIdx(null)}
                  className="cursor-crosshair transition-colors"
                />
              );
            })}

            {/* Normal distribution bell curve */}
            {curvePath && (
              <path
                d={curvePath}
                fill="none"
                stroke="#60a5fa"
                strokeWidth={1.75}
                strokeLinejoin="round"
                strokeLinecap="round"
                className="pointer-events-none"
              />
            )}

            {/* Vertical spec & mean reference lines */}
            {refLines.map((line) => (
              <g key={line.key} className="pointer-events-none">
                <line
                  x1={line.x}
                  x2={line.x}
                  y1={PAD_TOP - 4}
                  y2={PAD_TOP + PLOT_H}
                  stroke={line.stroke}
                  strokeWidth={1.25}
                  strokeDasharray={line.dashArray}
                />
                <text
                  x={line.x}
                  y={PAD_TOP - 8}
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

            {/* X-axis baseline & ticks */}
            <line
              x1={PAD_LEFT}
              x2={SVG_W - PAD_RIGHT}
              y1={PAD_TOP + PLOT_H}
              y2={PAD_TOP + PLOT_H}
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
                    y1={PAD_TOP + PLOT_H}
                    y2={PAD_TOP + PLOT_H + 4}
                    stroke="#525252"
                    strokeWidth={1}
                  />
                  <text
                    x={tk.x}
                    y={PAD_TOP + PLOT_H + 16}
                    textAnchor={anchor}
                    fill="#a3a3a3"
                    fontSize="9"
                    fontFamily="ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace"
                  >
                    {formatAxisNumber(tk.value)}
                  </text>
                </g>
              );
            })}
          </svg>

          {/* Compact spec & mean legend strip */}
          {refLines.length > 0 && (
            <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 border-t border-border-subtle/70 pt-1.5 font-mono text-[10px]">
              {refLines.map((line) => (
                <span
                  key={line.key}
                  className="inline-flex items-center gap-1 text-ink-secondary"
                >
                  <span
                    className="inline-block h-2 w-2 rounded-full"
                    style={{ backgroundColor: line.stroke }}
                  />
                  <span className="text-ink-muted">{line.label}:</span>
                  <span>{formatAxisNumber(line.value)}</span>
                </span>
              ))}
            </div>
          )}

          {(dist.sampleCount < 2 || stats.stdDev === 0) && (
            <p className="mt-1.5 text-[10px] text-ink-subtle">
              {t("measurement.detailSidebar.bellCurveInsufficientHint")}
            </p>
          )}
        </>
      )}
    </section>
  );
}

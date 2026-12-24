import { useMemo, useState } from "react";
import { BarChart3, SlidersHorizontal } from "lucide-react";
import type { MeasurementSampleRow } from "../types/project";
import type { MeasurementColumnSpec } from "../lib/measurements";
import type { ColumnCpkStats } from "../lib/cpkStats";
import {
  computeCpkDistribution,
  computeMultiCpkDistributions,
} from "../lib/cpkDistribution";
import { useI18n } from "../contexts/I18nContext";
import { EmptyState } from "./ui";

export interface CpkDistributionChartProps {
  specs: readonly MeasurementColumnSpec[];
  rows: readonly MeasurementSampleRow[];
  statsByKey?: ReadonlyMap<string, ColumnCpkStats>;
}

const SVG_W = 360;
const SINGLE_SVG_H = 192;
const SINGLE_PAD_LEFT = 14;
const MULTI_PAD_LEFT = 76;
const PAD_RIGHT = 14;
const PAD_TOP = 22;
const PAD_BOTTOM = 28;
const MULTI_ROW_H = 54;
const MULTI_ROW_INNER_TOP = 6;
const MULTI_ROW_INNER_BOTTOM = 4;

function formatAxisNumber(value: number, normalized = false): string {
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

export function CpkDistributionChart({
  specs,
  rows,
  statsByKey,
}: CpkDistributionChartProps) {
  const { t } = useI18n();
  const [normalized, setNormalized] = useState(false);
  const [hoveredBinIdx, setHoveredBinIdx] = useState<number | null>(null);

  const numericSpecs = useMemo(
    () => specs.filter((s) => s.isNumeric),
    [specs],
  );
  const isMulti = numericSpecs.length > 1;
  const singleSpec = numericSpecs[0] ?? specs[0] ?? null;

  const singleDist = useMemo(
    () =>
      !isMulti && singleSpec
        ? computeCpkDistribution(singleSpec, rows, { normalized })
        : null,
    [isMulti, normalized, rows, singleSpec],
  );

  const multiDist = useMemo(
    () =>
      isMulti
        ? computeMultiCpkDistributions(numericSpecs, rows, { normalized })
        : null,
    [isMulti, normalized, numericSpecs, rows],
  );

  const renderNormalizeButton = () => (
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
  );

  if (numericSpecs.length === 0) {
    return (
      <section className="rounded-lg border border-border-subtle bg-surface-canvas/50 p-2.5">
        <div className="mb-2 flex items-center justify-between gap-2">
          <span className="text-[10px] font-semibold uppercase tracking-wider text-ink-muted">
            {t("measurement.detailSidebar.distributionTitle")}
          </span>
          {renderNormalizeButton()}
        </div>
        <div className="py-5">
          <EmptyState
            size="sm"
            icon={<BarChart3 className="h-4 w-4" />}
            title={t("measurement.detailSidebar.nonNumericTitle")}
            description={t("measurement.detailSidebar.nonNumericDesc")}
          />
        </div>
      </section>
    );
  }

  // Multi-row shared-X and shared-Y stacked histograms
  if (isMulti && multiDist) {
    const plotW = SVG_W - MULTI_PAD_LEFT - PAD_RIGHT;
    const rowCount = multiDist.rows.length;
    const plotH = rowCount * MULTI_ROW_H;
    const svgH = PAD_TOP + plotH + PAD_BOTTOM;
    const span = Math.max(1e-12, multiDist.domainMax - multiDist.domainMin);
    const toX = (val: number) =>
      MULTI_PAD_LEFT + ((val - multiDist.domainMin) / span) * plotW;

    const ticks = Array.from({ length: 5 }, (_, i) => {
      const value = multiDist.domainMin + (span * i) / 4;
      return { value, x: toX(value) };
    });

    const refLines: Array<{
      key: string;
      label: string;
      value: number;
      x: number;
      stroke: string;
      textColor: string;
      dashArray?: string;
    }> = [];
    if (multiDist.sharedLsl !== null) {
      refLines.push({
        key: "lsl",
        label: "LSL",
        value: multiDist.sharedLsl,
        x: toX(multiDist.sharedLsl),
        stroke: "#fb7185",
        textColor: "#fda4af",
        dashArray: "4 3",
      });
    }
    if (multiDist.sharedNominal !== null) {
      refLines.push({
        key: "nom",
        label: "Nom",
        value: multiDist.sharedNominal,
        x: toX(multiDist.sharedNominal),
        stroke: "#a3a3a3",
        textColor: "#d4d4d4",
        dashArray: "2 3",
      });
    }
    if (multiDist.sharedUsl !== null) {
      refLines.push({
        key: "usl",
        label: "USL",
        value: multiDist.sharedUsl,
        x: toX(multiDist.sharedUsl),
        stroke: "#fb7185",
        textColor: "#fda4af",
        dashArray: "4 3",
      });
    }

    const hasAnySamples = multiDist.rows.some((r) => r.sampleCount > 0);

    return (
      <section className="rounded-lg border border-border-subtle bg-surface-canvas/50 p-2.5">
        <div className="mb-2 flex items-center justify-between gap-2">
          <div className="flex min-w-0 items-center gap-1.5">
            <span className="truncate text-[10px] font-semibold uppercase tracking-wider text-ink-muted">
              {t("measurement.detailSidebar.distributionTitle")}
            </span>
            {multiDist.normalized && (
              <span className="rounded bg-blue-500/15 px-1 py-0.5 font-mono text-[9px] font-medium text-blue-300">
                % Tol
              </span>
            )}
          </div>
          {renderNormalizeButton()}
        </div>

        {!hasAnySamples ? (
          <div className="py-5">
            <EmptyState
              size="sm"
              icon={<BarChart3 className="h-4 w-4" />}
              title={t("measurement.detailSidebar.noSamplesTitle")}
              description={t("measurement.detailSidebar.noSamplesDesc")}
            />
          </div>
        ) : (
          <svg
            viewBox={`0 0 ${SVG_W} ${svgH}`}
            className="block h-auto w-full select-none"
            role="img"
            aria-label={t("measurement.detailSidebar.distributionTitle")}
          >
            {/* Shared vertical grid lines */}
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

            {/* Rows sharing exact X and Y scales */}
            {multiDist.rows.map((row, idx) => {
              const rowTop = PAD_TOP + idx * MULTI_ROW_H;
              const innerTop = rowTop + MULTI_ROW_INNER_TOP;
              const innerBottom = rowTop + MULTI_ROW_H - MULTI_ROW_INNER_BOTTOM;
              const innerH = innerBottom - innerTop;
              const toRowY = (val: number) =>
                innerBottom -
                (val / Math.max(1e-9, multiDist.sharedMaxY)) * innerH;

              const cpkVal = statsByKey?.get(row.spec.key)?.cpk ?? null;
              const cpkClass =
                cpkVal === null
                  ? "#737373"
                  : cpkVal >= 1.33
                    ? "#34d399"
                    : cpkVal >= 1.0
                      ? "#fbbf24"
                      : "#f43f5e";

              const curvePath =
                row.curvePoints.length >= 2
                  ? row.curvePoints
                      .map((pt, pIdx) => {
                        const x = toX(pt.x).toFixed(2);
                        const y = toRowY(pt.y).toFixed(2);
                        return `${pIdx === 0 ? "M" : "L"}${x},${y}`;
                      })
                      .join(" ")
                  : "";

              return (
                <g key={row.spec.key}>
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

                  {/* Row label + Cpk */}
                  <text
                    x={4}
                    y={rowTop + 22}
                    fill="#d4d4d4"
                    fontSize="9.5"
                    fontFamily="ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace"
                    fontWeight={600}
                  >
                    {row.spec.headerId.length > 10
                      ? `${row.spec.headerId.slice(0, 9)}…`
                      : row.spec.headerId}
                  </text>
                  <text
                    x={4}
                    y={rowTop + 34}
                    fill={cpkClass}
                    fontSize="8.5"
                    fontFamily="ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace"
                  >
                    {cpkVal !== null ? `Cpk ${cpkVal.toFixed(2)}` : "Cpk —"}
                  </text>

                  {/* Un-shared row LSL/USL markers when in raw mode */}
                  {!multiDist.normalized && row.lsl !== null && (
                    <line
                      x1={toX(row.lsl)}
                      x2={toX(row.lsl)}
                      y1={innerTop}
                      y2={innerBottom}
                      stroke="#fb7185"
                      strokeWidth={1}
                      strokeDasharray="2 2"
                      opacity={0.75}
                    />
                  )}
                  {!multiDist.normalized && row.usl !== null && (
                    <line
                      x1={toX(row.usl)}
                      x2={toX(row.usl)}
                      y1={innerTop}
                      y2={innerBottom}
                      stroke="#fb7185"
                      strokeWidth={1}
                      strokeDasharray="2 2"
                      opacity={0.75}
                    />
                  )}

                  {multiDist.normalized && !row.normalizable ? (
                    <text
                      x={MULTI_PAD_LEFT + 6}
                      y={rowTop + MULTI_ROW_H / 2 + 3}
                      fill="#737373"
                      fontSize="9"
                      fontFamily="ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace"
                    >
                      {t("measurement.detailSidebar.unnormalizableHint")}
                    </text>
                  ) : (
                    <>
                      {row.bins.map((bin, bIdx) => {
                        if (bin.count === 0) return null;
                        const x0 = toX(bin.x0);
                        const x1 = toX(bin.x1);
                        const barW = Math.max(2, x1 - x0 - 1);
                        const y = toRowY(bin.count);
                        const barH = Math.max(1, innerBottom - y);
                        return (
                          <rect
                            key={bIdx}
                            x={x0 + 0.5}
                            y={y}
                            width={barW}
                            height={barH}
                            fill={
                              bin.isOutOfSpec
                                ? "rgba(244, 63, 94, 0.35)"
                                : "rgba(59, 130, 246, 0.28)"
                            }
                            stroke={
                              bin.isOutOfSpec
                                ? "rgba(251, 113, 133, 0.75)"
                                : "rgba(96, 165, 250, 0.6)"
                            }
                            strokeWidth={0.75}
                            rx={0.5}
                          />
                        );
                      })}
                      {curvePath && (
                        <path
                          d={curvePath}
                          fill="none"
                          stroke="#60a5fa"
                          strokeWidth={1.35}
                          strokeLinejoin="round"
                          strokeLinecap="round"
                          className="pointer-events-none"
                        />
                      )}
                      {row.mean !== null && (
                        <line
                          x1={toX(row.mean)}
                          x2={toX(row.mean)}
                          y1={innerTop}
                          y2={innerBottom}
                          stroke="#60a5fa"
                          strokeWidth={1}
                          opacity={0.7}
                        />
                      )}
                    </>
                  )}
                </g>
              );
            })}

            {/* Shared vertical spec lines */}
            {refLines.map((line) => (
              <g key={line.key} className="pointer-events-none">
                <line
                  x1={line.x}
                  x2={line.x}
                  y1={PAD_TOP - 4}
                  y2={PAD_TOP + plotH}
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

            {/* Shared X-axis */}
            <line
              x1={MULTI_PAD_LEFT}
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
                    y={PAD_TOP + plotH + 16}
                    textAnchor={anchor}
                    fill="#a3a3a3"
                    fontSize="9"
                    fontFamily="ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace"
                  >
                    {formatAxisNumber(tk.value, multiDist.normalized)}
                  </text>
                </g>
              );
            })}
          </svg>
        )}
      </section>
    );
  }

  // Single-dimension histogram + bell curve
  const dist = singleDist!;
  const plotW = SVG_W - SINGLE_PAD_LEFT - PAD_RIGHT;
  const plotH = SINGLE_SVG_H - PAD_TOP - PAD_BOTTOM;
  const span = Math.max(1e-12, dist.domainMax - dist.domainMin);
  const toX = (val: number) =>
    SINGLE_PAD_LEFT + ((val - dist.domainMin) / span) * plotW;
  const toY = (val: number) =>
    PAD_TOP + plotH - (val / Math.max(1e-9, dist.maxY)) * plotH;

  const curvePath =
    dist.curvePoints.length >= 2
      ? dist.curvePoints
          .map((pt, idx) => {
            const x = toX(pt.x).toFixed(2);
            const y = toY(pt.y).toFixed(2);
            return `${idx === 0 ? "M" : "L"}${x},${y}`;
          })
          .join(" ")
      : "";

  const ticks = Array.from({ length: 5 }, (_, i) => {
    const value = dist.domainMin + (span * i) / 4;
    return { value, x: toX(value) };
  });

  const refLines: Array<{
    key: string;
    label: string;
    value: number;
    x: number;
    stroke: string;
    textColor: string;
    dashArray?: string;
  }> = [];
  if (dist.lsl !== null) {
    refLines.push({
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
    refLines.push({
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
    refLines.push({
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
    refLines.push({
      key: "mean",
      label: "μ",
      value: dist.mean,
      x: toX(dist.mean),
      stroke: "#60a5fa",
      textColor: "#93c5fd",
    });
  }

  const hoveredBin =
    hoveredBinIdx !== null ? dist.bins[hoveredBinIdx] ?? null : null;
  const singleStdDev = singleSpec
    ? statsByKey?.get(singleSpec.key)?.stdDev ?? null
    : null;

  return (
    <section className="rounded-lg border border-border-subtle bg-surface-canvas/50 p-2.5">
      <div className="mb-2 flex items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-1.5">
          <span className="truncate text-[10px] font-semibold uppercase tracking-wider text-ink-muted">
            {t("measurement.detailSidebar.distributionTitle")}
          </span>
          {dist.normalized && (
            <span className="rounded bg-blue-500/15 px-1 py-0.5 font-mono text-[9px] font-medium text-blue-300">
              % Tol
            </span>
          )}
        </div>
        <div className="flex shrink-0 items-center gap-1.5">
          {hoveredBin ? (
            <span className="max-w-[140px] truncate font-mono text-[10px] text-ink-secondary">
              [{formatAxisNumber(hoveredBin.x0, dist.normalized)},{" "}
              {formatAxisNumber(hoveredBin.x1, dist.normalized)}] · n=
              {hoveredBin.count}
            </span>
          ) : (
            <span className="font-mono text-[10px] text-ink-subtle">
              n = {dist.sampleCount}
            </span>
          )}
          {renderNormalizeButton()}
        </div>
      </div>

      {dist.sampleCount === 0 ? (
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
            viewBox={`0 0 ${SVG_W} ${SINGLE_SVG_H}`}
            className="block h-auto w-full select-none"
            role="img"
            aria-label={t("measurement.detailSidebar.distributionTitle")}
          >
            {[0.25, 0.5, 0.75, 1].map((ratio) => {
              const y = PAD_TOP + plotH * (1 - ratio);
              return (
                <line
                  key={ratio}
                  x1={SINGLE_PAD_LEFT}
                  x2={SVG_W - PAD_RIGHT}
                  y1={y}
                  y2={y}
                  stroke="#262626"
                  strokeWidth={1}
                />
              );
            })}

            {dist.bins.map((bin, idx) => {
              const x0 = toX(bin.x0);
              const x1 = toX(bin.x1);
              const barW = Math.max(4, x1 - x0 - 1.5);
              const barX =
                dist.bins.length === 1 ? x0 + (x1 - x0 - barW) / 2 : x0 + 0.75;
              const y = toY(bin.count);
              const barH = Math.max(0, PAD_TOP + plotH - y);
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

            {refLines.map((line) => (
              <g key={line.key} className="pointer-events-none">
                <line
                  x1={line.x}
                  x2={line.x}
                  y1={PAD_TOP - 4}
                  y2={PAD_TOP + plotH}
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

            <line
              x1={SINGLE_PAD_LEFT}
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
                    y={PAD_TOP + plotH + 16}
                    textAnchor={anchor}
                    fill="#a3a3a3"
                    fontSize="9"
                    fontFamily="ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace"
                  >
                    {formatAxisNumber(tk.value, dist.normalized)}
                  </text>
                </g>
              );
            })}
          </svg>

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
                  <span>{formatAxisNumber(line.value, dist.normalized)}</span>
                </span>
              ))}
            </div>
          )}

          {normalized && !dist.normalizable && (
            <p className="mt-1 text-[10px] text-ink-subtle">
              {t("measurement.detailSidebar.unnormalizableHint")}
            </p>
          )}

          {(dist.sampleCount < 2 || singleStdDev === 0) && (
            <p className="mt-1.5 text-[10px] text-ink-subtle">
              {t("measurement.detailSidebar.bellCurveInsufficientHint")}
            </p>
          )}
        </>
      )}
    </section>
  );
}

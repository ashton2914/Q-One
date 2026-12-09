import { useEffect, useMemo, useState } from "react";
import { BarChart3, FlaskConical, Wrench } from "lucide-react";
import type {
  Dimension,
  MetrologyChannel,
  MetrologyDesign,
  PointGroup,
} from "../types/project";
import { normalCdf } from "../lib/cpkStats";
import {
  buildMetrologyVerifyColumns,
  computeAnovaGrr,
  computeAttributeArr,
  extractToleranceWidth,
  getMetrologyChannelOutputType,
  getOrCreateArrStudy,
  getOrCreateGrrStudy,
  type AnovaGrrResult,
  type ArrLimitCapabilityResult,
  type AttributeArrResult,
  type MsaVerdict,
} from "../lib/metrologyMsa";
import { useI18n } from "../contexts/I18nContext";
import type { Translator } from "../lib/i18n";
import { Badge, EmptyState } from "./ui";

export interface MetrologyAnalyzeViewProps {
  design: MetrologyDesign;
  dimension: Dimension | null;
  allScopedDimensions: readonly Dimension[];
  allDimensions: readonly Dimension[];
  pointGroups: readonly PointGroup[];
  channel: MetrologyChannel;
  onChangeChannel: (channel: MetrologyChannel) => void;
}

const OP_COLORS = ["#60a5fa", "#34d399", "#fbbf24", "#c084fc", "#22d3ee"];

function verdictBadge(verdict: MsaVerdict, t: Translator) {
  switch (verdict) {
    case "pass":
      return <Badge tone="active">{t("metrology.verdictPass")}</Badge>;
    case "marginal":
      return <Badge tone="warning">{t("metrology.verdictMarginal")}</Badge>;
    case "fail":
      return <Badge tone="danger">{t("metrology.verdictFail")}</Badge>;
    case "insufficient":
      return <Badge tone="neutral">{t("metrology.verdictInsufficient")}</Badge>;
  }
}

function formatNum(n: number, digits = 4): string {
  if (!Number.isFinite(n)) return "—";
  return n.toFixed(digits);
}

function niceDomain(values: readonly number[]): [number, number] {
  if (values.length === 0) return [0, 1];
  let min = Math.min(...values);
  let max = Math.max(...values);
  if (min === max) {
    const pad = Math.abs(min) * 0.1 || 1;
    return [min - pad, max + pad];
  }
  const pad = (max - min) * 0.12;
  return [min - pad, max + pad];
}

function ChartCard({
  title,
  subtitle,
  children,
}: {
  title: string;
  subtitle?: string;
  children: React.ReactNode;
}) {
  return (
    <div className="flex flex-col rounded-lg border border-border-subtle bg-surface-chrome p-3">
      <div className="mb-2 flex items-center justify-between gap-2">
        <span className="text-xs font-semibold text-ink-primary">{title}</span>
        {subtitle && (
          <span className="font-mono text-[10px] text-ink-subtle">
            {subtitle}
          </span>
        )}
      </div>
      {children}
    </div>
  );
}

function ComponentsOfVariationChart({
  res,
  t,
}: {
  res: AnovaGrrResult;
  t: Translator;
}) {
  const categories = [
    { key: "grr", label: "GRR" },
    { key: "repeat", label: t("metrology.chartRepeat") },
    { key: "repro", label: t("metrology.chartRepro") },
    { key: "part", label: t("metrology.chartPartToPart") },
  ] as const;

  const w = 420;
  const h = 190;
  const padL = 36;
  const padR = 12;
  const padT = 16;
  const padB = 28;
  const plotW = w - padL - padR;
  const plotH = h - padT - padB;
  const groupW = plotW / categories.length;

  return (
    <svg viewBox={`0 0 ${w} ${h}`} className="h-44 w-full select-none">
      {[0, 25, 50, 75, 100].map((tick) => {
        const y = padT + plotH - (tick / 100) * plotH;
        return (
          <g key={tick}>
            <line
              x1={padL}
              y1={y}
              x2={w - padR}
              y2={y}
              stroke="#262626"
              strokeDasharray={tick === 0 ? undefined : "2 2"}
            />
            <text
              x={padL - 4}
              y={y + 3}
              textAnchor="end"
              className="fill-neutral-500 font-mono text-[9px]"
            >
              {tick}%
            </text>
          </g>
        );
      })}
      {categories.map((cat, idx) => {
        const gx = padL + idx * groupW + groupW * 0.15;
        const barW = (groupW * 0.7) / (res.pctTol ? 3 : 2);
        const vals = [
          { val: res.pctContrib[cat.key], color: "#60a5fa", label: "%Contrib" },
          { val: res.pctStudyVar[cat.key], color: "#34d399", label: "%SV" },
          ...(res.pctTol
            ? [{ val: res.pctTol[cat.key], color: "#fbbf24", label: "%Tol" }]
            : []),
        ];
        return (
          <g key={cat.key}>
            {vals.map((b, bIdx) => {
              const clamped = Math.max(0, Math.min(100, b.val));
              const bh = (clamped / 100) * plotH;
              const bx = gx + bIdx * (barW + 2);
              const by = padT + plotH - bh;
              return (
                <rect
                  key={b.label}
                  x={bx}
                  y={by}
                  width={Math.max(4, barW - 2)}
                  height={bh}
                  rx={1.5}
                  fill={b.color}
                  fillOpacity={0.85}
                >
                  <title>{`${cat.label} ${b.label}: ${b.val.toFixed(1)}%`}</title>
                </rect>
              );
            })}
            <text
              x={padL + idx * groupW + groupW / 2}
              y={h - 8}
              textAnchor="middle"
              className="fill-neutral-400 font-mono text-[9px]"
            >
              {cat.label}
            </text>
          </g>
        );
      })}
    </svg>
  );
}

function ByPartChart({ res }: { res: AnovaGrrResult }) {
  const allVals = res.byPart.flatMap((p) => p.values);
  const [yMin, yMax] = niceDomain(allVals);
  const w = 420;
  const h = 190;
  const padL = 48;
  const padR = 12;
  const padT = 14;
  const padB = 26;
  const plotW = w - padL - padR;
  const plotH = h - padT - padB;
  const mapY = (v: number) =>
    padT + plotH - ((v - yMin) / (yMax - yMin || 1)) * plotH;
  const mapX = (i: number) =>
    padL +
    (res.byPart.length <= 1
      ? plotW / 2
      : (i / (res.byPart.length - 1)) * plotW);

  const meanPath = res.byPart
    .map((p, i) => `${i === 0 ? "M" : "L"}${mapX(i).toFixed(1)},${mapY(p.mean).toFixed(1)}`)
    .join(" ");

  return (
    <svg viewBox={`0 0 ${w} ${h}`} className="h-44 w-full select-none">
      {[yMin, (yMin + yMax) / 2, yMax].map((tick, idx) => {
        const y = mapY(tick);
        return (
          <g key={idx}>
            <line
              x1={padL}
              y1={y}
              x2={w - padR}
              y2={y}
              stroke="#262626"
              strokeDasharray="2 2"
            />
            <text
              x={padL - 4}
              y={y + 3}
              textAnchor="end"
              className="fill-neutral-500 font-mono text-[9px]"
            >
              {tick.toFixed(2)}
            </text>
          </g>
        );
      })}
      {res.byPart.length > 1 && (
        <path d={meanPath} fill="none" stroke="#60a5fa" strokeWidth={1.5} />
      )}
      {res.byPart.map((p, i) => {
        const cx = mapX(i);
        return (
          <g key={p.part}>
            {p.values.map((v, vIdx) => (
              <circle
                key={vIdx}
                cx={cx}
                cy={mapY(v)}
                r={2.5}
                fill="#737373"
                fillOpacity={0.75}
              />
            ))}
            <circle cx={cx} cy={mapY(p.mean)} r={3.5} fill="#60a5fa" />
            <text
              x={cx}
              y={h - 7}
              textAnchor="middle"
              className="fill-neutral-400 font-mono text-[9px]"
            >
              {p.part}
            </text>
          </g>
        );
      })}
    </svg>
  );
}

function ByOperatorChart({ res }: { res: AnovaGrrResult }) {
  const allVals = res.byOperator.flatMap((o) => o.values);
  const [yMin, yMax] = niceDomain(allVals);
  const w = 420;
  const h = 190;
  const padL = 48;
  const padR = 12;
  const padT = 14;
  const padB = 26;
  const plotW = w - padL - padR;
  const plotH = h - padT - padB;
  const mapY = (v: number) =>
    padT + plotH - ((v - yMin) / (yMax - yMin || 1)) * plotH;
  const colW = plotW / Math.max(1, res.byOperator.length);

  return (
    <svg viewBox={`0 0 ${w} ${h}`} className="h-44 w-full select-none">
      {[yMin, (yMin + yMax) / 2, yMax].map((tick, idx) => {
        const y = mapY(tick);
        return (
          <g key={idx}>
            <line
              x1={padL}
              y1={y}
              x2={w - padR}
              y2={y}
              stroke="#262626"
              strokeDasharray="2 2"
            />
            <text
              x={padL - 4}
              y={y + 3}
              textAnchor="end"
              className="fill-neutral-500 font-mono text-[9px]"
            >
              {tick.toFixed(2)}
            </text>
          </g>
        );
      })}
      {res.byOperator.map((op, idx) => {
        const cx = padL + idx * colW + colW / 2;
        const color = OP_COLORS[idx % OP_COLORS.length];
        return (
          <g key={op.operator}>
            <line
              x1={cx}
              y1={mapY(op.min)}
              x2={cx}
              y2={mapY(op.max)}
              stroke={color}
              strokeOpacity={0.5}
              strokeWidth={1.5}
            />
            <line
              x1={cx - 12}
              y1={mapY(op.mean)}
              x2={cx + 12}
              y2={mapY(op.mean)}
              stroke={color}
              strokeWidth={2}
            />
            {op.values.map((v, vIdx) => (
              <circle
                key={vIdx}
                cx={cx + ((vIdx % 3) - 1) * 4}
                cy={mapY(v)}
                r={2.2}
                fill={color}
                fillOpacity={0.7}
              />
            ))}
            <text
              x={cx}
              y={h - 7}
              textAnchor="middle"
              className="fill-neutral-400 font-mono text-[9px]"
            >
              {op.operator}
            </text>
          </g>
        );
      })}
    </svg>
  );
}

function InteractionChart({ res }: { res: AnovaGrrResult }) {
  const allMeans = res.interaction.flatMap((o) =>
    o.points.map((p) => p.mean).filter((m): m is number => m !== null),
  );
  const [yMin, yMax] = niceDomain(allMeans);
  const w = 420;
  const h = 190;
  const padL = 48;
  const padR = 12;
  const padT = 14;
  const padB = 26;
  const plotW = w - padL - padR;
  const plotH = h - padT - padB;
  const mapY = (v: number) =>
    padT + plotH - ((v - yMin) / (yMax - yMin || 1)) * plotH;
  const mapX = (i: number) =>
    padL +
    (res.partLabels.length <= 1
      ? plotW / 2
      : (i / (res.partLabels.length - 1)) * plotW);

  return (
    <svg viewBox={`0 0 ${w} ${h}`} className="h-44 w-full select-none">
      {[yMin, (yMin + yMax) / 2, yMax].map((tick, idx) => {
        const y = mapY(tick);
        return (
          <g key={idx}>
            <line
              x1={padL}
              y1={y}
              x2={w - padR}
              y2={y}
              stroke="#262626"
              strokeDasharray="2 2"
            />
            <text
              x={padL - 4}
              y={y + 3}
              textAnchor="end"
              className="fill-neutral-500 font-mono text-[9px]"
            >
              {tick.toFixed(2)}
            </text>
          </g>
        );
      })}
      {res.interaction.map((series, opIdx) => {
        const color = OP_COLORS[opIdx % OP_COLORS.length];
        const pts = series.points
          .map((pt, i) => (pt.mean !== null ? { x: mapX(i), y: mapY(pt.mean), mean: pt.mean } : null))
          .filter((p): p is { x: number; y: number; mean: number } => p !== null);
        const path = pts
          .map((p, i) => `${i === 0 ? "M" : "L"}${p.x.toFixed(1)},${p.y.toFixed(1)}`)
          .join(" ");
        return (
          <g key={series.operator}>
            {pts.length > 1 && (
              <path d={path} fill="none" stroke={color} strokeWidth={1.5} />
            )}
            {pts.map((p, i) => (
              <circle key={i} cx={p.x} cy={p.y} r={2.5} fill={color} />
            ))}
          </g>
        );
      })}
      {res.partLabels.map((part, i) => (
        <text
          key={part}
          x={mapX(i)}
          y={h - 7}
          textAnchor="middle"
          className="fill-neutral-400 font-mono text-[9px]"
        >
          {part}
        </text>
      ))}
    </svg>
  );
}

function ControlChartSvg({
  points,
  center,
  ucl,
  lcl,
  centerLabel,
  lineColor,
}: {
  points: { label: string; value: number }[];
  center: number;
  ucl: number;
  lcl: number;
  centerLabel: string;
  lineColor: string;
}) {
  const [yMin, yMax] = niceDomain([
    ...points.map((p) => p.value),
    center,
    ucl,
    lcl,
  ]);
  const w = 420;
  const h = 190;
  const padL = 48;
  const padR = 36;
  const padT = 14;
  const padB = 20;
  const plotW = w - padL - padR;
  const plotH = h - padT - padB;
  const mapY = (v: number) =>
    padT + plotH - ((v - yMin) / (yMax - yMin || 1)) * plotH;
  const mapX = (i: number) =>
    padL +
    (points.length <= 1 ? plotW / 2 : (i / (points.length - 1)) * plotW);

  const path = points
    .map((p, i) => `${i === 0 ? "M" : "L"}${mapX(i).toFixed(1)},${mapY(p.value).toFixed(1)}`)
    .join(" ");

  return (
    <svg viewBox={`0 0 ${w} ${h}`} className="h-44 w-full select-none">
      {/* Control limits */}
      {[
        { v: ucl, label: "UCL", color: "#fb7185", dash: "3 3" },
        { v: center, label: centerLabel, color: "#34d399", dash: undefined },
        { v: lcl, label: "LCL", color: "#fb7185", dash: "3 3" },
      ].map((lim) => {
        const y = mapY(lim.v);
        return (
          <g key={lim.label}>
            <line
              x1={padL}
              y1={y}
              x2={w - padR}
              y2={y}
              stroke={lim.color}
              strokeOpacity={0.7}
              strokeDasharray={lim.dash}
            />
            <text
              x={w - padR + 4}
              y={y + 3}
              className="fill-neutral-400 font-mono text-[8px]"
            >
              {lim.label}
            </text>
            <text
              x={padL - 4}
              y={y + 3}
              textAnchor="end"
              className="fill-neutral-500 font-mono text-[8px]"
            >
              {lim.v.toFixed(2)}
            </text>
          </g>
        );
      })}
      {points.length > 1 && (
        <path d={path} fill="none" stroke={lineColor} strokeWidth={1.3} />
      )}
      {points.map((p, i) => {
        const out = p.value > ucl || p.value < lcl;
        return (
          <circle
            key={p.label}
            cx={mapX(i)}
            cy={mapY(p.value)}
            r={out ? 3 : 2}
            fill={out ? "#fb7185" : lineColor}
          >
            <title>{`${p.label}: ${p.value.toFixed(4)}`}</title>
          </circle>
        );
      })}
    </svg>
  );
}

function ArrAgreementChart({
  res,
  thresholdPct,
  t,
}: {
  res: AttributeArrResult;
  thresholdPct: number;
  t: Translator;
}) {
  const w = 460;
  const h = 190;
  const padL = 36;
  const padR = 16;
  const padT = 16;
  const padB = 28;
  const plotW = w - padL - padR;
  const plotH = h - padT - padB;
  const groupW = plotW / Math.max(1, res.withinByOperator.length);

  return (
    <svg viewBox={`0 0 ${w} ${h}`} className="h-44 w-full select-none">
      {[0, 25, 50, 75, 100].map((tick) => {
        const y = padT + plotH - (tick / 100) * plotH;
        return (
          <g key={tick}>
            <line
              x1={padL}
              y1={y}
              x2={w - padR}
              y2={y}
              stroke="#262626"
              strokeDasharray="2 2"
            />
            <text
              x={padL - 4}
              y={y + 3}
              textAnchor="end"
              className="fill-neutral-500 font-mono text-[9px]"
            >
              {tick}%
            </text>
          </g>
        );
      })}
      {/* Pass threshold dashed line */}
      <line
        x1={padL}
        y1={padT + plotH - (thresholdPct / 100) * plotH}
        x2={w - padR}
        y2={padT + plotH - (thresholdPct / 100) * plotH}
        stroke="#34d399"
        strokeDasharray="4 3"
        strokeOpacity={0.7}
      />
      {res.withinByOperator.map((wOp, idx) => {
        const stdOp = res.vsStandardByOperator[idx];
        const gx = padL + idx * groupW + groupW * 0.2;
        const barW = Math.min(24, (groupW * 0.6) / 2);
        const h1 = (wOp.pct / 100) * plotH;
        const h2 = ((stdOp?.pct ?? 0) / 100) * plotH;
        return (
          <g key={wOp.operator}>
            <rect
              x={gx}
              y={padT + plotH - h1}
              width={barW}
              height={h1}
              rx={1.5}
              fill="#60a5fa"
            >
              <title>{`${wOp.operator} ${t("metrology.arrWithinOp")}: ${wOp.pct.toFixed(1)}%`}</title>
            </rect>
            {stdOp && stdOp.total > 0 && (
              <rect
                x={gx + barW + 4}
                y={padT + plotH - h2}
                width={barW}
                height={h2}
                rx={1.5}
                fill="#34d399"
              >
                <title>{`${wOp.operator} ${t("metrology.arrVsStd")}: ${stdOp.pct.toFixed(1)}%`}</title>
              </rect>
            )}
            <text
              x={padL + idx * groupW + groupW / 2}
              y={h - 8}
              textAnchor="middle"
              className="fill-neutral-400 font-mono text-[9px]"
            >
              {wOp.operator}
            </text>
          </g>
        );
      })}
    </svg>
  );
}

function ArrDetectionCurveChart({
  limit,
}: {
  limit: ArrLimitCapabilityResult;
}) {
  const xs = [
    ...limit.points.map((p) => p.x),
    limit.specLimit,
    ...(limit.grayZoneLow !== null ? [limit.grayZoneLow] : []),
    ...(limit.grayZoneHigh !== null ? [limit.grayZoneHigh] : []),
  ];
  const [xMin, xMax] = niceDomain(xs);
  const w = 420;
  const h = 190;
  const padL = 44;
  const padR = 14;
  const padT = 16;
  const padB = 26;
  const plotW = w - padL - padR;
  const plotH = h - padT - padB;
  const mapX = (x: number) =>
    padL + ((x - xMin) / (xMax - xMin || 1)) * plotW;
  const mapY = (rate: number) => padT + plotH - rate * plotH;

  let probitPath = "";
  if (
    limit.probitStatus === "fitted" &&
    limit.mu50 !== null &&
    limit.repeatabilitySd !== null &&
    limit.repeatabilitySd > 0
  ) {
    const steps = 48;
    const pts: string[] = [];
    for (let i = 0; i <= steps; i += 1) {
      const x = xMin + (i / steps) * (xMax - xMin);
      const rate = normalCdf((x - limit.mu50) / limit.repeatabilitySd);
      pts.push(
        `${i === 0 ? "M" : "L"}${mapX(x).toFixed(1)},${mapY(rate).toFixed(1)}`,
      );
    }
    probitPath = pts.join(" ");
  }

  return (
    <svg viewBox={`0 0 ${w} ${h}`} className="h-44 w-full select-none">
      {[0, 0.5, 1].map((tick) => {
        const y = mapY(tick);
        return (
          <g key={tick}>
            <line
              x1={padL}
              y1={y}
              x2={w - padR}
              y2={y}
              stroke="#262626"
              strokeDasharray={tick === 0 ? undefined : "2 2"}
            />
            <text
              x={padL - 4}
              y={y + 3}
              textAnchor="end"
              className="fill-neutral-500 font-mono text-[9px]"
            >
              {(tick * 100).toFixed(0)}%
            </text>
          </g>
        );
      })}
      {limit.grayZoneLow !== null && limit.grayZoneHigh !== null && (
        <rect
          x={mapX(limit.grayZoneLow)}
          y={padT}
          width={Math.max(
            2,
            mapX(limit.grayZoneHigh) - mapX(limit.grayZoneLow),
          )}
          height={plotH}
          fill="#fbbf24"
          fillOpacity={0.14}
        />
      )}
      <line
        x1={mapX(limit.specLimit)}
        y1={padT}
        x2={mapX(limit.specLimit)}
        y2={padT + plotH}
        stroke="#60a5fa"
        strokeDasharray="4 3"
        strokeWidth={1.25}
      />
      <text
        x={mapX(limit.specLimit)}
        y={padT - 4}
        textAnchor="middle"
        className="fill-blue-400 font-mono text-[8px]"
      >
        {limit.side.toUpperCase()} {limit.specLimit}
      </text>
      {probitPath && (
        <path
          d={probitPath}
          fill="none"
          stroke="#60a5fa"
          strokeWidth={1.75}
        />
      )}
      {limit.points.map((pt) => {
        const yVal = limit.side === "usl" ? pt.ngRate : pt.okRate;
        return (
          <circle
            key={pt.part}
            cx={mapX(pt.x)}
            cy={mapY(yVal)}
            r={3}
            fill={pt.standard === "OK" ? "#34d399" : "#fb7185"}
            fillOpacity={0.9}
          >
            <title>{`${pt.part}: ref=${pt.x} (${pt.standard}), rate=${(yVal * 100).toFixed(0)}%`}</title>
          </circle>
        );
      })}
      <text
        x={padL}
        y={h - 6}
        textAnchor="start"
        className="fill-neutral-500 font-mono text-[9px]"
      >
        {xMin.toFixed(2)}
      </text>
      <text
        x={w - padR}
        y={h - 6}
        textAnchor="end"
        className="fill-neutral-500 font-mono text-[9px]"
      >
        {xMax.toFixed(2)}
      </text>
    </svg>
  );
}

export function MetrologyAnalyzeView({
  design,
  dimension,
  allScopedDimensions,
  allDimensions,
  pointGroups,
  channel,
  onChangeChannel,
}: MetrologyAnalyzeViewProps) {
  const { t } = useI18n();

  const entry = dimension ? design.entries[dimension.id] : undefined;
  const outputType = getMetrologyChannelOutputType(entry, channel);

  const columns = useMemo(() => {
    if (!dimension) return [];
    const cols = buildMetrologyVerifyColumns({
      design,
      allScopedDimensions,
      allDimensions,
      pointGroups,
      channel,
      outputType,
    });
    return cols.filter((c) => c.dimensionId === dimension.id);
  }, [
    allDimensions,
    allScopedDimensions,
    channel,
    design,
    dimension,
    outputType,
    pointGroups,
  ]);

  const [selectedColKey, setSelectedColKey] = useState<string>(
    columns[0]?.key ?? "",
  );
  useEffect(() => {
    if (columns.length > 0 && !columns.some((c) => c.key === selectedColKey)) {
      setSelectedColKey(columns[0].key);
    }
  }, [columns, selectedColKey]);

  const activeCol =
    columns.find((c) => c.key === selectedColKey) ?? columns[0] ?? null;

  const grrStudy = useMemo(
    () => getOrCreateGrrStudy(design, channel),
    [channel, design],
  );
  const arrStudy = useMemo(
    () => getOrCreateArrStudy(design, channel),
    [channel, design],
  );

  const grrResult = useMemo(() => {
    if (!activeCol || outputType !== "variable") return null;
    const tol = extractToleranceWidth(activeCol);
    return computeAnovaGrr(
      grrStudy.rows,
      activeCol.key,
      tol,
      grrStudy.settings,
    );
  }, [activeCol, grrStudy.rows, grrStudy.settings, outputType]);

  const arrResult = useMemo(() => {
    if (!activeCol || outputType !== "attribute") return null;
    return computeAttributeArr(
      arrStudy.rows,
      arrStudy.standards,
      activeCol.key,
      arrStudy.settings,
      activeCol,
    );
  }, [
    activeCol,
    arrStudy.rows,
    arrStudy.settings,
    arrStudy.standards,
    outputType,
  ]);

  if (!dimension || !activeCol) {
    return (
      <div className="flex flex-1 items-center justify-center p-6">
        <EmptyState
          icon={<BarChart3 className="h-6 w-6" />}
          title={t("metrology.analyzeNoDataTitle")}
          description={t("metrology.analyzeNoDataDescription")}
        />
      </div>
    );
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col bg-surface-canvas">
      {/* Header */}
      <div className="flex h-10 shrink-0 items-center justify-between gap-2 border-b border-border-subtle bg-surface-chrome/70 px-4">
        <div className="flex min-w-0 items-center gap-2.5">
          <span className="rounded border border-border-control bg-surface-chrome px-1.5 py-0.5 font-mono text-[11px] text-ink-primary">
            #{dimension.balloonNumber}
          </span>
          <span className="truncate text-xs font-semibold text-ink-primary">
            {dimension.name.trim() || dimension.nominal || activeCol.headerId}
          </span>
          {(activeCol.specPrimary || activeCol.specSecondary) && (
            <span className="font-mono text-[11px] text-ink-muted">
              {[activeCol.specPrimary, activeCol.specSecondary]
                .filter(Boolean)
                .join(" ")}
            </span>
          )}
          <Badge
            tone={outputType === "variable" ? "active" : "neutral"}
            className="font-mono text-[10px]"
          >
            {outputType === "variable"
              ? "GRR · ANOVA"
              : "ARR · Attribute"}
          </Badge>
        </div>

        <div className="flex items-center gap-2">
          {columns.length > 1 && (
            <select
              value={activeCol.key}
              onChange={(e) => setSelectedColKey(e.target.value)}
              className="h-7 rounded border border-border-control bg-surface-canvas px-2 font-mono text-xs text-ink-primary outline-none focus:border-border-focus"
            >
              {columns.map((c) => (
                <option key={c.key} value={c.key}>
                  {c.headerId}
                </option>
              ))}
            </select>
          )}
          <div className="flex items-center rounded-md border border-border-subtle bg-surface-canvas p-0.5 text-xs">
            <button
              type="button"
              onClick={() => onChangeChannel("lab")}
              className={`flex items-center gap-1 rounded px-2 py-0.5 text-[11px] font-medium transition-colors ${
                channel === "lab"
                  ? "bg-surface-raised text-ink-primary"
                  : "text-ink-muted hover:text-ink-secondary"
              }`}
            >
              <FlaskConical className="h-3 w-3" />
              {t("metrology.channelLab")}
            </button>
            <button
              type="button"
              onClick={() => onChangeChannel("gage")}
              className={`flex items-center gap-1 rounded px-2 py-0.5 text-[11px] font-medium transition-colors ${
                channel === "gage"
                  ? "bg-surface-raised text-ink-primary"
                  : "text-ink-muted hover:text-ink-secondary"
              }`}
            >
              <Wrench className="h-3 w-3" />
              {t("metrology.channelGage")}
            </button>
          </div>
        </div>
      </div>

      {/* Dashboard Body */}
      <div className="min-h-0 flex-1 overflow-y-auto p-4">
        {outputType === "variable" && grrResult ? (
          grrResult.verdict === "insufficient" ? (
            <div className="flex h-full items-center justify-center">
              <EmptyState
                icon={<BarChart3 className="h-6 w-6" />}
                title={t("metrology.analyzeInsufficientTitle")}
                description={t("metrology.analyzeInsufficientGrrDesc")}
              />
            </div>
          ) : (
            <div className="space-y-4">
              {/* KPI Strip */}
              <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4 lg:grid-cols-7">
                <div className="rounded-lg border border-border-subtle bg-surface-chrome p-2.5">
                  <div className="text-[10px] text-ink-muted uppercase">
                    {t("metrology.kpiVerdict")}
                  </div>
                  <div className="mt-1">{verdictBadge(grrResult.verdict, t)}</div>
                </div>
                <div className="rounded-lg border border-border-subtle bg-surface-chrome p-2.5">
                  <div className="text-[10px] text-ink-muted">%GRR / Tol</div>
                  <div className="mt-1 font-mono text-sm font-semibold text-ink-primary">
                    {grrResult.pctGrrTol !== null
                      ? `${grrResult.pctGrrTol.toFixed(2)}%`
                      : "—"}
                  </div>
                </div>
                <div className="rounded-lg border border-border-subtle bg-surface-chrome p-2.5">
                  <div className="text-[10px] text-ink-muted">%GRR / TV</div>
                  <div className="mt-1 font-mono text-sm font-semibold text-ink-primary">
                    {grrResult.pctGrrTv.toFixed(2)}%
                  </div>
                </div>
                <div className="rounded-lg border border-border-subtle bg-surface-chrome p-2.5">
                  <div className="text-[10px] text-ink-muted">EV (Repeat)</div>
                  <div className="mt-1 font-mono text-sm font-semibold text-ink-primary">
                    {formatNum(grrResult.ev)}
                  </div>
                </div>
                <div className="rounded-lg border border-border-subtle bg-surface-chrome p-2.5">
                  <div className="text-[10px] text-ink-muted">AV (Repro)</div>
                  <div className="mt-1 font-mono text-sm font-semibold text-ink-primary">
                    {formatNum(grrResult.av)}
                  </div>
                </div>
                <div className="rounded-lg border border-border-subtle bg-surface-chrome p-2.5">
                  <div className="text-[10px] text-ink-muted">ndc</div>
                  <div className="mt-1 font-mono text-sm font-semibold text-ink-primary">
                    {grrResult.ndc}
                  </div>
                </div>
                <div className="rounded-lg border border-border-subtle bg-surface-chrome p-2.5">
                  <div className="text-[10px] text-ink-muted">
                    Int. p-val {grrResult.pooled ? "(Pooled)" : ""}
                  </div>
                  <div className="mt-1 font-mono text-sm font-semibold text-ink-primary">
                    {grrResult.interactionP.toFixed(3)}
                  </div>
                </div>
              </div>

              {/* 6-Chart Grid */}
              <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
                <ChartCard
                  title={t("metrology.chartComponentsTitle")}
                  subtitle="blue=%Contrib · green=%SV · amber=%Tol"
                >
                  <ComponentsOfVariationChart res={grrResult} t={t} />
                </ChartCard>
                <ChartCard
                  title={t("metrology.chartByPartTitle")}
                  subtitle={`${grrResult.partsCount} parts`}
                >
                  <ByPartChart res={grrResult} />
                </ChartCard>
                <ChartCard
                  title={t("metrology.chartByOperatorTitle")}
                  subtitle={`${grrResult.operatorsCount} operators`}
                >
                  <ByOperatorChart res={grrResult} />
                </ChartCard>
                <ChartCard
                  title={t("metrology.chartInteractionTitle")}
                  subtitle={grrResult.operatorLabels.join(" / ")}
                >
                  <InteractionChart res={grrResult} />
                </ChartCard>
                <ChartCard
                  title={t("metrology.chartRTitle")}
                  subtitle={`R̄=${grrResult.rChart.rBar.toFixed(3)} · UCL=${grrResult.rChart.uclR.toFixed(3)}`}
                >
                  <ControlChartSvg
                    points={grrResult.rChart.points.map((p) => ({
                      label: p.label,
                      value: p.range,
                    }))}
                    center={grrResult.rChart.rBar}
                    ucl={grrResult.rChart.uclR}
                    lcl={grrResult.rChart.lclR}
                    centerLabel="R̄"
                    lineColor="#60a5fa"
                  />
                </ChartCard>
                <ChartCard
                  title={t("metrology.chartXBarTitle")}
                  subtitle={`X̄̄=${grrResult.xBarChart.xDoubleBar.toFixed(3)}`}
                >
                  <ControlChartSvg
                    points={grrResult.xBarChart.points.map((p) => ({
                      label: p.label,
                      value: p.mean,
                    }))}
                    center={grrResult.xBarChart.xDoubleBar}
                    ucl={grrResult.xBarChart.uclX}
                    lcl={grrResult.xBarChart.lclX}
                    centerLabel="X̄̄"
                    lineColor="#22d3ee"
                  />
                </ChartCard>
              </div>
            </div>
          )
        ) : arrResult ? (
          arrResult.verdict === "insufficient" ? (
            <div className="flex h-full items-center justify-center">
              <EmptyState
                icon={<BarChart3 className="h-6 w-6" />}
                title={t("metrology.analyzeInsufficientTitle")}
                description={t("metrology.analyzeInsufficientArrDesc")}
              />
            </div>
          ) : (
            <div className="space-y-4">
              {/* Numeric Reference Capability Diagnostic Banner */}
              {arrResult.numericAnalysis && (
                <div
                  className={`flex flex-wrap items-center justify-between gap-2 rounded-lg border px-3 py-2 text-xs ${
                    arrResult.numericAnalysis.diagnosis === "strong_capability"
                      ? "border-emerald-500/40 bg-emerald-950/35 text-emerald-200"
                      : arrResult.numericAnalysis.diagnosis ===
                          "wide_sample_spread"
                        ? "border-amber-500/40 bg-amber-950/35 text-amber-200"
                        : arrResult.numericAnalysis.diagnosis ===
                            "weak_capability"
                          ? "border-rose-500/40 bg-rose-950/35 text-rose-200"
                          : "border-border-subtle bg-surface-chrome text-ink-muted"
                  }`}
                >
                  <span className="font-medium">
                    {arrResult.numericAnalysis.diagnosis === "strong_capability"
                      ? t("metrology.arrDiagStrongCapability")
                      : arrResult.numericAnalysis.diagnosis ===
                          "wide_sample_spread"
                        ? t("metrology.arrDiagWideSpread")
                        : arrResult.numericAnalysis.diagnosis ===
                            "weak_capability"
                          ? t("metrology.arrDiagWeakCapability")
                          : t("metrology.arrDiagInsufficientNumeric")}
                  </span>
                  <span className="font-mono text-[10px] opacity-80">
                    {arrResult.numericAnalysis.probitFitted
                      ? `Probit Analytic · n=${arrResult.numericAnalysis.numericPartCount}`
                      : `Gray Zone · n=${arrResult.numericAnalysis.numericPartCount}`}
                  </span>
                </div>
              )}

              {/* ARR KPI Strip */}
              <div
                className={`grid grid-cols-2 gap-2.5 ${
                  arrResult.numericAnalysis ? "sm:grid-cols-4 lg:grid-cols-8" : "sm:grid-cols-5"
                }`}
              >
                <div className="rounded-lg border border-border-subtle bg-surface-chrome p-2.5">
                  <div className="text-[10px] text-ink-muted uppercase">
                    {t("metrology.kpiVerdict")}
                  </div>
                  <div className="mt-1">{verdictBadge(arrResult.verdict, t)}</div>
                </div>
                <div className="rounded-lg border border-border-subtle bg-surface-chrome p-2.5">
                  <div className="text-[10px] text-ink-muted">
                    {t("metrology.arrAllVsStd")}
                  </div>
                  <div className="mt-1 font-mono text-sm font-semibold text-ink-primary">
                    {arrResult.allVsStandardPct.toFixed(1)}%
                  </div>
                </div>
                <div className="rounded-lg border border-border-subtle bg-surface-chrome p-2.5">
                  <div className="text-[10px] text-ink-muted">
                    {t("metrology.arrWithinOp")}
                  </div>
                  <div className="mt-1 font-mono text-sm font-semibold text-ink-primary">
                    {arrResult.withinAvgPct.toFixed(1)}%
                  </div>
                </div>
                <div className="rounded-lg border border-border-subtle bg-surface-chrome p-2.5">
                  <div className="text-[10px] text-ink-muted">
                    {t("metrology.arrBetweenOps")}
                  </div>
                  <div className="mt-1 font-mono text-sm font-semibold text-ink-primary">
                    {arrResult.betweenOperatorsPct.toFixed(1)}%
                  </div>
                </div>
                <div className="rounded-lg border border-border-subtle bg-surface-chrome p-2.5">
                  <div className="text-[10px] text-ink-muted">Fleiss&apos; κ</div>
                  <div className="mt-1 font-mono text-sm font-semibold text-ink-primary">
                    {arrResult.fleissKappa.toFixed(3)}
                  </div>
                </div>
                {arrResult.numericAnalysis && (
                  <>
                    <div className="rounded-lg border border-border-subtle bg-surface-chrome p-2.5">
                      <div className="text-[10px] text-ink-muted">
                        {t("metrology.statArrGrayZone")}
                      </div>
                      <div className="mt-1 font-mono text-sm font-semibold text-ink-primary">
                        {arrResult.numericAnalysis.grayZonePctTol !== null
                          ? `${arrResult.numericAnalysis.grayZonePctTol.toFixed(1)}%`
                          : "—"}
                      </div>
                    </div>
                    <div className="rounded-lg border border-border-subtle bg-surface-chrome p-2.5">
                      <div className="text-[10px] text-ink-muted">
                        {t("metrology.statArrBoundaryGap")}
                      </div>
                      <div className="mt-1 font-mono text-sm font-semibold text-ink-primary">
                        {arrResult.numericAnalysis.boundaryGapPctTol !== null
                          ? `${arrResult.numericAnalysis.boundaryGapPctTol.toFixed(1)}%`
                          : "—"}
                      </div>
                    </div>
                    <div className="rounded-lg border border-border-subtle bg-surface-chrome p-2.5">
                      <div className="text-[10px] text-ink-muted">
                        {t("metrology.statArrAnalyticGrr")}
                      </div>
                      <div className="mt-1 font-mono text-sm font-semibold text-ink-primary">
                        {arrResult.numericAnalysis.analyticGrrPctTol !== null
                          ? `${arrResult.numericAnalysis.analyticGrrPctTol.toFixed(1)}%`
                          : "—"}
                      </div>
                    </div>
                  </>
                )}
              </div>

              <div
                className={`grid grid-cols-1 gap-3 ${
                  arrResult.numericAnalysis &&
                  arrResult.numericAnalysis.limits.length > 0
                    ? "lg:grid-cols-2"
                    : ""
                }`}
              >
                <ChartCard
                  title={t("metrology.chartArrAgreementTitle")}
                  subtitle="blue=Within · green=vs Standard"
                >
                  <ArrAgreementChart
                    res={arrResult}
                    thresholdPct={arrStudy.settings.passThresholdPct}
                    t={t}
                  />
                </ChartCard>
                {arrResult.numericAnalysis?.limits.map((lim) => (
                  <ChartCard
                    key={lim.side}
                    title={`${t("metrology.chartArrDetectionTitle")} (${lim.side.toUpperCase()})`}
                    subtitle={
                      lim.probitStatus === "fitted" &&
                      lim.bias !== null &&
                      lim.analyticGrrPctTol !== null
                        ? `Bias=${lim.bias.toFixed(4)} · 6σ/Tol=${lim.analyticGrrPctTol.toFixed(1)}%`
                        : lim.grayZonePctTol !== null
                          ? `GrayZone=${lim.grayZonePctTol.toFixed(1)}% Tol · ${lim.probitStatus === "step_separation" ? "Step" : "No transition"}`
                          : `Spec=${lim.specLimit}`
                    }
                  >
                    <ArrDetectionCurveChart limit={lim} />
                  </ChartCard>
                ))}
              </div>

              {/* Part-by-Part Agreement Matrix */}
              <div className="rounded-lg border border-border-subtle bg-surface-chrome p-3">
                <div className="mb-2 text-xs font-semibold text-ink-primary">
                  {t("metrology.arrPartMatrixTitle")}
                </div>
                <div className="relative">
                  <div className="pointer-events-none absolute -top-px right-0 left-0 z-20 h-[3px] bg-surface-chrome" />
                  <div className="max-h-72 overflow-auto">
                    <table className="w-full border-separate border-spacing-0 text-xs">
                    <thead>
                      <tr>
                        <th className="sticky top-0 z-10 border-b border-border-subtle bg-surface-chrome px-2 py-1.5 text-left font-mono text-[10px] text-ink-secondary">
                          {t("metrology.colPart")}
                        </th>
                        {arrResult.numericAnalysis && (
                          <th className="sticky top-0 z-10 border-b border-border-subtle bg-surface-chrome px-2 py-1.5 text-right font-mono text-[10px] text-ink-secondary">
                            Ref
                          </th>
                        )}
                        <th className="sticky top-0 z-10 border-b border-border-subtle bg-surface-chrome px-2 py-1.5 text-center font-mono text-[10px] text-ink-secondary">
                          Std
                        </th>
                        {arrResult.withinByOperator.map((op) => (
                          <th
                            key={op.operator}
                            className="sticky top-0 z-10 border-b border-border-subtle bg-surface-chrome px-2 py-1.5 text-center font-mono text-[10px] text-ink-secondary"
                          >
                            {op.operator}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {arrResult.partMatrix.map((row) => (
                        <tr key={row.part}>
                          <td className="border-b border-border-subtle px-2 py-1 font-mono text-ink-primary">
                            {row.part}
                          </td>
                          {arrResult.numericAnalysis && (
                            <td className="border-b border-border-subtle px-2 py-1 text-right font-mono text-ink-secondary tabular-nums">
                              {row.numericRef !== null ? row.numericRef : "—"}
                            </td>
                          )}
                          <td className="border-b border-border-subtle px-2 py-1 text-center font-mono">
                            <span
                              className={
                                row.standard === "OK"
                                  ? "text-emerald-300"
                                  : row.standard === "NG"
                                    ? "text-rose-300"
                                    : "text-ink-subtle"
                              }
                            >
                              {row.standard ?? "—"}
                            </span>
                          </td>
                          {row.byOperator.map((opCell) => (
                            <td
                              key={opCell.operator}
                              className="border-b border-border-subtle px-2 py-1 text-center font-mono"
                            >
                              <div className="flex items-center justify-center gap-1">
                                {opCell.trials.map((val, idx) => {
                                  const match =
                                    row.standard !== null && val === row.standard;
                                  return (
                                    <span
                                      key={idx}
                                      className={`rounded px-1 text-[10px] ${
                                        row.standard !== null
                                          ? match
                                            ? "bg-emerald-950/60 text-emerald-300"
                                            : "bg-rose-950/60 text-rose-300"
                                          : "bg-surface-canvas text-ink-secondary"
                                      }`}
                                    >
                                      {val ?? "—"}
                                    </span>
                                  );
                                })}
                              </div>
                            </td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  </div>
                </div>
              </div>
            </div>
          )
        ) : null}
      </div>
    </div>
  );
}

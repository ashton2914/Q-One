import { memo, useMemo, useRef, useState } from "react";
import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  ArrowUpRight,
  BarChart3,
  RotateCcw,
} from "lucide-react";
import type { MeasurementSampleRow } from "../types/project";
import type { MeasurementColumnSpec } from "../lib/measurements";
import { formatCpkStatValue } from "../lib/cpkStats";
import {
  computeCpkSummary,
  filterAndSortCpkSummaryRows,
  type CpkSummarySortField,
  type CpkTier,
} from "../lib/cpkSummary";
import { useI18n } from "../contexts/I18nContext";
import { Badge, Button, EmptyState, IconButton, type BadgeTone } from "./ui";

export interface MeasurementCpkSummaryViewProps {
  columns: readonly MeasurementColumnSpec[];
  rows: readonly MeasurementSampleRow[];
  selectedColumnKeys: readonly string[];
  onSelectColumns: (columns: MeasurementColumnSpec[]) => void;
  onJumpToColumn: (columnKey: string) => void;
  onConfigureScope?: () => void;
}

type EvaluatedTier = Exclude<CpkTier, "na">;

interface TierVisualConfig {
  tier: EvaluatedTier;
  stroke: string;
  barClass: string;
  dotClass: string;
  textClass: string;
}

const EVALUATED_TIERS: readonly TierVisualConfig[] = [
  {
    tier: "capable",
    stroke: "#34d399",
    barClass: "bg-emerald-400",
    dotClass: "bg-emerald-400",
    textClass: "text-emerald-400",
  },
  {
    tier: "marginal",
    stroke: "#fbbf24",
    barClass: "bg-amber-400",
    dotClass: "bg-amber-400",
    textClass: "text-amber-400",
  },
  {
    tier: "incapable",
    stroke: "#f43f5e",
    barClass: "bg-rose-500",
    dotClass: "bg-rose-400",
    textClass: "text-rose-400",
  },
] as const;

const DONUT_SIZE = 148;
const DONUT_CENTER = DONUT_SIZE / 2;
const DONUT_RADIUS = 54;
const DONUT_STROKE = 14;
const DONUT_CIRCUMFERENCE = 2 * Math.PI * DONUT_RADIUS;

function formatPercent(ratio: number): string {
  if (!Number.isFinite(ratio)) return "0.0%";
  return `${(ratio * 100).toFixed(1)}%`;
}

function getTierTextClass(tier: CpkTier): string {
  switch (tier) {
    case "capable":
      return "text-emerald-400";
    case "marginal":
      return "text-amber-400";
    case "incapable":
      return "text-rose-400";
    case "na":
      return "text-ink-disabled";
  }
}

function getKindBadgeProps(kind: MeasurementColumnSpec["kind"]): {
  label: string;
  tone: BadgeTone;
  className?: string;
} {
  switch (kind) {
    case "linear":
      return { label: "LIN", tone: "active" };
    case "gdt":
      return {
        label: "GD&T",
        tone: "neutral",
        className: "bg-cyan-500/15 text-cyan-300 ring-cyan-500/40",
      };
    case "point":
      return { label: "PT", tone: "point" };
    case "requirement":
      return { label: "REQ", tone: "neutral" };
  }
}

export const MeasurementCpkSummaryView = memo(function MeasurementCpkSummaryView({
  columns,
  rows,
  selectedColumnKeys,
  onSelectColumns,
  onJumpToColumn,
  onConfigureScope,
}: MeasurementCpkSummaryViewProps) {
  const { t } = useI18n();
  const [tierFilter, setTierFilter] = useState<CpkTier | "all">("all");
  const [hoveredTier, setHoveredTier] = useState<EvaluatedTier | null>(null);
  const [sortField, setSortField] = useState<CpkSummarySortField>("id");
  const [sortDirection, setSortDirection] = useState<"asc" | "desc">("asc");
  const selectionAnchorKeyRef = useRef<string | null>(null);

  const selectedKeySet = useMemo(
    () => new Set(selectedColumnKeys),
    [selectedColumnKeys],
  );

  const summary = useMemo(
    () => computeCpkSummary(columns, rows),
    [columns, rows],
  );

  const displayedRows = useMemo(
    () =>
      filterAndSortCpkSummaryRows(summary.rows, {
        tierFilter,
        sortField,
        sortDirection,
      }),
    [summary.rows, tierFilter, sortField, sortDirection],
  );

  const toggleTierFilter = (tier: CpkTier) => {
    setTierFilter((prev) => (prev === tier ? "all" : tier));
  };

  const handleSortColumn = (field: CpkSummarySortField) => {
    if (sortField === field) {
      setSortDirection((prev) => (prev === "asc" ? "desc" : "asc"));
      return;
    }
    setSortField(field);
    setSortDirection(field === "id" ? "asc" : "desc");
  };

  const getTierLabel = (tier: CpkTier): string => {
    switch (tier) {
      case "capable":
        return t("measurement.summary.tierCapable");
      case "marginal":
        return t("measurement.summary.tierMarginal");
      case "incapable":
        return t("measurement.summary.tierIncapable");
      case "na":
        return t("measurement.summary.tierNa");
    }
  };

  const getTierCountAndRatio = (
    tier: EvaluatedTier,
  ): { count: number; ratio: number } => {
    switch (tier) {
      case "capable":
        return { count: summary.capableCount, ratio: summary.capableRatio };
      case "marginal":
        return { count: summary.marginalCount, ratio: summary.marginalRatio };
      case "incapable":
        return {
          count: summary.incapableCount,
          ratio: summary.incapableRatio,
        };
    }
  };

  const donutSegments = useMemo(() => {
    if (summary.evaluatedCount === 0) return [];
    const nonZeroTiers = EVALUATED_TIERS.filter(
      (cfg) => getTierCountAndRatio(cfg.tier).count > 0,
    );
    const gapPx = nonZeroTiers.length > 1 ? 2.5 : 0;

    let offset = 0;
    return nonZeroTiers.map((cfg) => {
      const { count, ratio } = getTierCountAndRatio(cfg.tier);
      const rawLength = ratio * DONUT_CIRCUMFERENCE;
      const arcLength = Math.max(0, rawLength - gapPx);
      const segment = {
        ...cfg,
        count,
        ratio,
        arcLength,
        dashOffset: -offset,
      };
      offset += rawLength;
      return segment;
    });
  }, [
    summary.capableCount,
    summary.capableRatio,
    summary.evaluatedCount,
    summary.incapableCount,
    summary.incapableRatio,
    summary.marginalCount,
    summary.marginalRatio,
  ]);

  if (columns.length === 0) {
    return (
      <div className="flex min-h-0 flex-1 items-center justify-center p-6">
        <EmptyState
          size="sm"
          icon={<BarChart3 className="h-5 w-5" />}
          title={t("measurement.summary.emptyTitle")}
          description={t("measurement.summary.emptyDesc")}
          actions={
            onConfigureScope ? (
              <Button variant="secondary" size="xs" onClick={onConfigureScope}>
                {t("measurement.scopeConfigureAction")}
              </Button>
            ) : undefined
          }
        />
      </div>
    );
  }

  const centerTier: EvaluatedTier = hoveredTier ?? "capable";
  const centerStats = getTierCountAndRatio(centerTier);

  const renderSortHeader = (
    field: CpkSummarySortField,
    label: string,
    align: "left" | "right" = "right",
  ) => {
    const active = sortField === field;
    const Icon = !active
      ? ArrowUpDown
      : sortDirection === "asc"
        ? ArrowUp
        : ArrowDown;
    return (
      <th
        className={`sticky top-0 z-10 border-b border-border-subtle bg-surface-chrome px-2 py-2 text-[10px] font-semibold uppercase tracking-wider whitespace-nowrap ${
          align === "right" ? "text-right" : "text-left"
        }`}
      >
        <button
          type="button"
          onClick={() => handleSortColumn(field)}
          className={`inline-flex items-center gap-1 transition-colors ${
            active
              ? "text-ink-primary"
              : "text-ink-muted hover:text-ink-secondary"
          }`}
        >
          <span>{label}</span>
          <Icon
            className={`h-3 w-3 shrink-0 ${
              active ? "text-blue-400" : "opacity-45"
            }`}
          />
        </button>
      </th>
    );
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-hidden p-3">
      {/* Upper Visualization Card */}
      <section className="shrink-0 rounded-lg border border-border-subtle bg-surface-canvas/50 p-3.5">
        <div className="flex flex-wrap items-center gap-5">
          {/* Interactive SVG Donut */}
          <div className="relative flex shrink-0 items-center justify-center">
            <svg
              width={DONUT_SIZE}
              height={DONUT_SIZE}
              viewBox={`0 0 ${DONUT_SIZE} ${DONUT_SIZE}`}
              className="select-none"
              role="img"
              aria-label={t("measurement.summary.overviewTitle")}
            >
              {/* Base Track */}
              <circle
                cx={DONUT_CENTER}
                cy={DONUT_CENTER}
                r={DONUT_RADIUS}
                fill="none"
                stroke="#262626"
                strokeWidth={DONUT_STROKE}
              />

              {/* Capability Tier Arcs */}
              <g
                transform={`rotate(-90 ${DONUT_CENTER} ${DONUT_CENTER})`}
              >
                {donutSegments.map((seg) => {
                  const isActive =
                    hoveredTier === seg.tier || tierFilter === seg.tier;
                  const isDimmed =
                    (hoveredTier !== null && hoveredTier !== seg.tier) ||
                    (tierFilter !== "all" &&
                      tierFilter !== "na" &&
                      tierFilter !== seg.tier);

                  return (
                    <circle
                      key={seg.tier}
                      cx={DONUT_CENTER}
                      cy={DONUT_CENTER}
                      r={DONUT_RADIUS}
                      fill="none"
                      stroke={seg.stroke}
                      strokeWidth={isActive ? DONUT_STROKE + 2 : DONUT_STROKE}
                      strokeDasharray={`${seg.arcLength} ${DONUT_CIRCUMFERENCE}`}
                      strokeDashoffset={seg.dashOffset}
                      strokeLinecap="butt"
                      opacity={isDimmed ? 0.35 : 0.92}
                      className="cursor-pointer transition-all duration-150"
                      onMouseEnter={() => setHoveredTier(seg.tier)}
                      onMouseLeave={() => setHoveredTier(null)}
                      onClick={() => toggleTierFilter(seg.tier)}
                    />
                  );
                })}
              </g>
            </svg>

            {/* Center Readout */}
            <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center">
              <span className="text-[10px] font-medium text-ink-muted">
                {getTierLabel(centerTier)}
              </span>
              <span
                className={`mt-0.5 font-mono text-lg font-semibold leading-none ${
                  summary.evaluatedCount === 0
                    ? "text-ink-disabled"
                    : getTierTextClass(centerTier)
                }`}
              >
                {summary.evaluatedCount === 0
                  ? "—"
                  : formatPercent(centerStats.ratio)}
              </span>
              <span className="mt-1 font-mono text-[10px] text-ink-subtle">
                {centerStats.count}/{summary.evaluatedCount}
              </span>
            </div>
          </div>

          {/* Right: Stacked Bar + Filter Breakdown Cards */}
          <div className="flex min-w-[260px] flex-1 flex-col gap-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <h2 className="text-xs font-semibold uppercase tracking-wider text-ink-secondary">
                  {t("measurement.summary.overviewTitle")}
                </h2>
                <span className="font-mono text-[11px] text-ink-subtle">
                  {t("measurement.summary.evaluatedCoverage", {
                    evaluated: summary.evaluatedCount,
                    total: summary.totalCount,
                  })}
                </span>
              </div>
              {summary.naCount > 0 && (
                <Badge tone="neutral">
                  <span className="font-mono">
                    {t("measurement.summary.naBadge", {
                      count: summary.naCount,
                    })}
                  </span>
                </Badge>
              )}
            </div>

            {/* Horizontal Proportional Stacked Bar */}
            <div
              className="flex h-2.5 w-full overflow-hidden rounded-full bg-surface-raised"
              role="presentation"
            >
              {summary.evaluatedCount > 0 &&
                EVALUATED_TIERS.map((cfg) => {
                  const { count, ratio } = getTierCountAndRatio(cfg.tier);
                  if (count === 0) return null;
                  const pct = ratio * 100;
                  const isDimmed =
                    tierFilter !== "all" &&
                    tierFilter !== "na" &&
                    tierFilter !== cfg.tier;
                  return (
                    <button
                      key={cfg.tier}
                      type="button"
                      title={`${getTierLabel(cfg.tier)}: ${count}/${summary.evaluatedCount} (${formatPercent(ratio)})`}
                      onClick={() => toggleTierFilter(cfg.tier)}
                      onMouseEnter={() => setHoveredTier(cfg.tier)}
                      onMouseLeave={() => setHoveredTier(null)}
                      style={{ width: `${pct}%` }}
                      className={`h-full transition-opacity ${cfg.barClass} ${
                        isDimmed ? "opacity-30" : "opacity-90 hover:opacity-100"
                      }`}
                    />
                  );
                })}
            </div>

            {/* 4 Clickable Tier Filter Cards */}
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              {EVALUATED_TIERS.map((cfg) => {
                const { count, ratio } = getTierCountAndRatio(cfg.tier);
                const isSelected = tierFilter === cfg.tier;
                return (
                  <button
                    key={cfg.tier}
                    type="button"
                    aria-pressed={isSelected}
                    onClick={() => toggleTierFilter(cfg.tier)}
                    onMouseEnter={() => setHoveredTier(cfg.tier)}
                    onMouseLeave={() => setHoveredTier(null)}
                    className={`flex flex-col gap-1 rounded-md border px-2.5 py-2 text-left transition-colors ${
                      isSelected
                        ? "border-blue-500/70 bg-surface-raised"
                        : "border-border-subtle bg-surface-chrome/70 hover:border-border-control hover:bg-surface-raised/60"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-1.5">
                      <span className="flex items-center gap-1.5 truncate text-[11px] font-medium text-ink-secondary">
                        <span
                          className={`h-2 w-2 shrink-0 rounded-full ${cfg.dotClass}`}
                        />
                        <span className="truncate">
                          {getTierLabel(cfg.tier)}
                        </span>
                      </span>
                    </div>
                    <div className="flex items-baseline justify-between gap-2">
                      <span
                        className={`font-mono text-sm font-semibold ${
                          summary.evaluatedCount === 0
                            ? "text-ink-disabled"
                            : cfg.textClass
                        }`}
                      >
                        {summary.evaluatedCount === 0
                          ? "—"
                          : formatPercent(ratio)}
                      </span>
                      <span className="font-mono text-[11px] text-ink-subtle">
                        {count}
                      </span>
                    </div>
                  </button>
                );
              })}

              {/* N/A Card (Excluded from percentage denominator) */}
              <button
                type="button"
                aria-pressed={tierFilter === "na"}
                onClick={() => toggleTierFilter("na")}
                className={`flex flex-col gap-1 rounded-md border px-2.5 py-2 text-left transition-colors ${
                  tierFilter === "na"
                    ? "border-blue-500/70 bg-surface-raised"
                    : "border-border-subtle bg-surface-chrome/70 hover:border-border-control hover:bg-surface-raised/60"
                }`}
              >
                <div className="flex items-center justify-between gap-1.5">
                  <span className="flex items-center gap-1.5 truncate text-[11px] font-medium text-ink-muted">
                    <span className="h-2 w-2 shrink-0 rounded-full bg-neutral-600" />
                    <span className="truncate">{getTierLabel("na")}</span>
                  </span>
                </div>
                <div className="flex items-baseline justify-between gap-2">
                  <span className="font-mono text-sm font-semibold text-ink-secondary">
                    {summary.naCount}
                  </span>
                  <span className="truncate text-[10px] text-ink-subtle">
                    {t("measurement.summary.naExcludedHint")}
                  </span>
                </div>
              </button>
            </div>
          </div>
        </div>
      </section>

      {/* Lower Dimension Summary Table */}
      <section className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-lg border border-border-subtle bg-surface-chrome/70">
        {/* Table Sub-header */}
        <div className="flex shrink-0 items-center justify-between gap-2 border-b border-border-subtle bg-surface-chrome px-3 py-2">
          <div className="flex items-center gap-2">
            <span className="text-xs font-semibold text-ink-primary">
              {t("measurement.summary.tableTitle")}
            </span>
            <span className="rounded bg-surface-raised px-1.5 py-0.5 font-mono text-[10px] text-ink-muted">
              {displayedRows.length}/{summary.totalCount}
            </span>
            {tierFilter !== "all" && (
              <button
                type="button"
                onClick={() => setTierFilter("all")}
                className="inline-flex items-center gap-1 rounded border border-blue-500/40 bg-blue-500/10 px-1.5 py-0.5 text-[10px] font-medium text-blue-300 hover:bg-blue-500/20"
              >
                <span>{getTierLabel(tierFilter)}</span>
                <RotateCcw className="h-2.5 w-2.5" />
              </button>
            )}
          </div>
          <span className="hidden text-[11px] text-ink-subtle md:inline">
            {t("measurement.summary.tableHint")}
          </span>
        </div>

        {displayedRows.length === 0 ? (
          <div className="flex min-h-0 flex-1 items-center justify-center p-6">
            <EmptyState
              size="sm"
              icon={<BarChart3 className="h-5 w-5" />}
              title={t("measurement.summary.noMatchTitle")}
              description={t("measurement.summary.noMatchDesc")}
              actions={
                <Button
                  variant="secondary"
                  size="xs"
                  onClick={() => setTierFilter("all")}
                >
                  {t("measurement.summary.showAllAction")}
                </Button>
              }
            />
          </div>
        ) : (
          <div className="relative flex min-h-0 flex-1 flex-col">
            <div
              aria-hidden="true"
              className="pointer-events-none absolute -top-px right-0 left-0 z-20 h-[3px] border-t border-border-subtle bg-surface-chrome"
            />
            <div className="min-h-0 flex-1 overflow-auto">
              <table className="w-full select-none border-separate border-spacing-0 text-xs">
                <thead>
                  <tr>
                    {renderSortHeader("id", t("measurement.summary.colId"), "left")}
                    <th className="sticky top-0 z-10 border-b border-border-subtle bg-surface-chrome px-2 py-2 text-left text-[10px] font-semibold uppercase tracking-wider text-ink-muted whitespace-nowrap">
                      {t("measurement.summary.colSpec")}
                    </th>
                    {renderSortHeader(
                      "sampleCount",
                      t("measurement.summary.colSamples"),
                    )}
                    <th className="sticky top-0 z-10 border-b border-border-subtle bg-surface-chrome px-2 py-2 text-right text-[10px] font-semibold uppercase tracking-wider text-ink-muted whitespace-nowrap">
                      {t("measurement.statMin")}
                    </th>
                    <th className="sticky top-0 z-10 border-b border-border-subtle bg-surface-chrome px-2 py-2 text-right text-[10px] font-semibold uppercase tracking-wider text-ink-muted whitespace-nowrap">
                      {t("measurement.statMax")}
                    </th>
                    {renderSortHeader("mean", t("measurement.statMean"))}
                    {renderSortHeader("stdDev", t("measurement.statStdDev"))}
                    {renderSortHeader("cp", t("measurement.statCp"))}
                    <th className="sticky top-0 z-10 border-b border-border-subtle bg-surface-chrome px-2 py-2 text-right text-[10px] font-semibold uppercase tracking-wider text-ink-muted whitespace-nowrap">
                      {t("measurement.statCpkU")}
                    </th>
                    <th className="sticky top-0 z-10 border-b border-border-subtle bg-surface-chrome px-2 py-2 text-right text-[10px] font-semibold uppercase tracking-wider text-ink-muted whitespace-nowrap">
                      {t("measurement.statCpkL")}
                    </th>
                    {renderSortHeader("cpk", t("measurement.statCpk"))}
                    {renderSortHeader(
                      "actualYield",
                      t("measurement.statActualYield"),
                    )}
                    {renderSortHeader("estYield", t("measurement.statEstYield"))}
                    <th className="sticky top-0 z-10 border-b border-border-subtle bg-surface-chrome px-2 py-2 text-right text-[10px] font-semibold uppercase tracking-wider text-ink-muted whitespace-nowrap">
                      {t("measurement.summary.colJump")}
                    </th>
                  </tr>
                </thead>
              <tbody>
                {displayedRows.map((row) => {
                  const isSelected = selectedKeySet.has(row.column.key);
                  const kindBadge = getKindBadgeProps(row.column.kind);
                  const specText = row.column.specSecondary
                    ? `${row.column.specPrimary} ${row.column.specSecondary}`
                    : row.column.specPrimary;

                  const handleRowClick = (
                    e: React.MouseEvent<HTMLTableRowElement>,
                  ) => {
                    const clickedKey = row.column.key;
                    if (e.shiftKey) {
                      const anchorKey =
                        selectionAnchorKeyRef.current ??
                        selectedColumnKeys[0] ??
                        clickedKey;
                      const anchorIdx = displayedRows.findIndex(
                        (r) => r.column.key === anchorKey,
                      );
                      const clickedIdx = displayedRows.findIndex(
                        (r) => r.column.key === clickedKey,
                      );
                      if (anchorIdx !== -1 && clickedIdx !== -1) {
                        const start = Math.min(anchorIdx, clickedIdx);
                        const end = Math.max(anchorIdx, clickedIdx);
                        onSelectColumns(
                          displayedRows
                            .slice(start, end + 1)
                            .map((r) => r.column),
                        );
                        return;
                      }
                    }

                    if (e.metaKey || e.ctrlKey) {
                      selectionAnchorKeyRef.current = clickedKey;
                      const nextSet = new Set(selectedColumnKeys);
                      if (nextSet.has(clickedKey)) {
                        if (nextSet.size > 1) {
                          nextSet.delete(clickedKey);
                        }
                      } else {
                        nextSet.add(clickedKey);
                      }
                      onSelectColumns(
                        displayedRows
                          .filter((r) => nextSet.has(r.column.key))
                          .map((r) => r.column),
                      );
                      return;
                    }

                    selectionAnchorKeyRef.current = clickedKey;
                    onSelectColumns([row.column]);
                  };

                  return (
                    <tr
                      key={row.column.key}
                      onMouseDown={(e) => {
                        if (e.shiftKey || e.metaKey || e.ctrlKey) {
                          e.preventDefault();
                        }
                      }}
                      onClick={handleRowClick}
                      onDoubleClick={() => onJumpToColumn(row.column.key)}
                      className={`group cursor-pointer transition-colors ${
                        isSelected
                          ? "bg-blue-500/10"
                          : "hover:bg-surface-raised/40"
                      }`}
                    >
                      <td className="border-b border-border-subtle/70 px-2 py-1.5 whitespace-nowrap">
                        <div className="flex items-center gap-1.5">
                          <span
                            className={`font-mono font-semibold ${
                              isSelected ? "text-blue-300" : "text-ink-primary"
                            }`}
                          >
                            {row.column.headerId}
                          </span>
                          {row.column.instanceLabel && (
                            <span className="font-mono text-[10px] text-ink-subtle">
                              {row.column.instanceLabel}
                            </span>
                          )}
                          <Badge
                            tone={kindBadge.tone}
                            className={kindBadge.className}
                          >
                            {kindBadge.label}
                          </Badge>
                        </div>
                      </td>

                      <td
                        className="max-w-[160px] truncate border-b border-border-subtle/70 px-2 py-1.5 font-mono text-[11px] text-ink-secondary"
                        title={specText}
                      >
                        {specText || "—"}
                      </td>

                      <td className="border-b border-border-subtle/70 px-2 py-1.5 text-right font-mono text-ink-secondary whitespace-nowrap">
                        {row.sampleCount}
                      </td>

                      <td className="border-b border-border-subtle/70 px-2 py-1.5 text-right font-mono text-ink-secondary whitespace-nowrap">
                        {formatCpkStatValue("min", row.stats)}
                      </td>

                      <td className="border-b border-border-subtle/70 px-2 py-1.5 text-right font-mono text-ink-secondary whitespace-nowrap">
                        {formatCpkStatValue("max", row.stats)}
                      </td>

                      <td className="border-b border-border-subtle/70 px-2 py-1.5 text-right font-mono text-ink-secondary whitespace-nowrap">
                        {formatCpkStatValue("mean", row.stats)}
                      </td>

                      <td className="border-b border-border-subtle/70 px-2 py-1.5 text-right font-mono text-ink-secondary whitespace-nowrap">
                        {formatCpkStatValue("stdDev", row.stats)}
                      </td>

                      <td className="border-b border-border-subtle/70 px-2 py-1.5 text-right font-mono text-ink-secondary whitespace-nowrap">
                        {formatCpkStatValue("cp", row.stats)}
                      </td>

                      <td className="border-b border-border-subtle/70 px-2 py-1.5 text-right font-mono text-ink-secondary whitespace-nowrap">
                        {formatCpkStatValue("cpkU", row.stats)}
                      </td>

                      <td className="border-b border-border-subtle/70 px-2 py-1.5 text-right font-mono text-ink-secondary whitespace-nowrap">
                        {formatCpkStatValue("cpkL", row.stats)}
                      </td>

                      <td className="border-b border-border-subtle/70 px-2 py-1.5 text-right font-mono font-semibold whitespace-nowrap">
                        <span className={getTierTextClass(row.tier)}>
                          {formatCpkStatValue("cpk", row.stats)}
                        </span>
                      </td>

                      <td className="border-b border-border-subtle/70 px-2 py-1.5 text-right font-mono text-ink-secondary whitespace-nowrap">
                        {formatCpkStatValue("actualYield", row.stats)}
                      </td>

                      <td className="border-b border-border-subtle/70 px-2 py-1.5 text-right font-mono text-ink-secondary whitespace-nowrap">
                        {formatCpkStatValue("estYield", row.stats)}
                      </td>

                      <td className="border-b border-border-subtle/70 px-2 py-1 text-right whitespace-nowrap">
                        <IconButton
                          variant="ghost"
                          size="xs"
                          aria-label={t("measurement.summary.jumpToTableAria", {
                            id: row.column.headerId,
                          })}
                          title={t("measurement.summary.jumpToTableTooltip")}
                          onClick={(e) => {
                            e.stopPropagation();
                            onJumpToColumn(row.column.key);
                          }}
                        >
                          <ArrowUpRight className="h-3.5 w-3.5" />
                        </IconButton>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            </div>
          </div>
        )}
      </section>
    </div>
  );
});

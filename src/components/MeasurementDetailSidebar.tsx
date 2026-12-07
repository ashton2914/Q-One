import { memo, useMemo, useRef } from "react";
import { Crosshair, Layers, PanelRightClose, Ruler, X } from "lucide-react";
import type {
  Dimension,
  MeasurementSampleRow,
  MeasurementType,
} from "../types/project";
import type { MeasurementColumnSpec } from "../lib/measurements";
import {
  computeColumnCpkStats,
  formatCpkStatValue,
  resolveColumnSpecLimits,
  type ColumnCpkStats,
} from "../lib/cpkStats";
import { extractNumericColumnSamples } from "../lib/cpkDistribution";
import { useI18n } from "../contexts/I18nContext";
import { MeasurementDimensionPdfPreview } from "./MeasurementDimensionPdfPreview";
import { CpkDistributionChart } from "./CpkDistributionChart";
import { CpkBoxPlotChart } from "./CpkBoxPlotChart";
import { Badge, Button, EmptyState, IconButton, type BadgeTone } from "./ui";

export interface MeasurementDetailSidebarProps {
  open: boolean;
  width: number;
  onWidthChange: (width: number) => void;
  onClose: () => void;
  datasetType: MeasurementType;
  drawingId: string;
  selectedColumns: readonly MeasurementColumnSpec[];
  siblingColumns?: readonly MeasurementColumnSpec[];
  onSelectColumnKeys?: (keys: string[]) => void;
  rows: readonly MeasurementSampleRow[];
  dimensions: readonly Dimension[];
  onViewInDrawing?: (dimensionId: string) => void;
}

const MIN_SIDEBAR_WIDTH = 300;
const MAX_SIDEBAR_WIDTH = 620;

function formatLimit(value: number | null): string {
  if (value === null || !Number.isFinite(value)) return "—";
  return Number(value.toFixed(4)).toString();
}

function getCapabilityValueClass(value: number | null): string {
  if (value === null || !Number.isFinite(value)) return "text-ink-disabled";
  if (value >= 1.33) return "text-emerald-400";
  if (value >= 1.0) return "text-amber-400";
  return "text-rose-400";
}

function getKindBadgeProps(kind: MeasurementColumnSpec["kind"]): {
  label: string;
  tone: BadgeTone;
  className?: string;
} {
  switch (kind) {
    case "linear":
      return { label: "LINEAR", tone: "active" };
    case "gdt":
      return {
        label: "GD&T",
        tone: "neutral",
        className: "bg-cyan-500/15 text-cyan-300 ring-cyan-500/40",
      };
    case "point":
      return { label: "POINT", tone: "point" };
    case "requirement":
      return { label: "REQ", tone: "neutral" };
  }
}

function StatCell({
  label,
  value,
  valueClassName = "text-ink-primary",
}: {
  label: string;
  value: string;
  valueClassName?: string;
}) {
  return (
    <div className="flex items-center justify-between gap-2 rounded border border-border-subtle/70 bg-surface-chrome/70 px-2 py-1.5">
      <span className="truncate text-[11px] text-ink-muted">{label}</span>
      <span
        className={`shrink-0 font-mono text-xs font-medium ${valueClassName}`}
      >
        {value}
      </span>
    </div>
  );
}

export const MeasurementDetailSidebar = memo(function MeasurementDetailSidebar({
  open,
  width,
  onWidthChange,
  onClose,
  datasetType,
  drawingId,
  selectedColumns,
  siblingColumns = [],
  onSelectColumnKeys,
  rows,
  dimensions,
  onViewInDrawing,
}: MeasurementDetailSidebarProps) {
  const { t } = useI18n();
  const resizeDragRef = useRef<{
    pointerId: number;
    startX: number;
    startWidth: number;
  } | null>(null);

  const isMultiMode = selectedColumns.length > 1;
  const primaryColumn = selectedColumns[0] ?? null;

  const statsByKey = useMemo(() => {
    const map = new Map<string, ColumnCpkStats>();
    if (!open) return map;
    for (const col of selectedColumns) {
      map.set(col.key, computeColumnCpkStats(col, rows));
    }
    return map;
  }, [open, rows, selectedColumns]);

  const sampleCountByKey = useMemo(() => {
    const map = new Map<string, number>();
    if (!open) return map;
    for (const col of selectedColumns) {
      if (col.isNumeric) {
        map.set(col.key, extractNumericColumnSamples(col, rows).length);
      } else {
        map.set(
          col.key,
          rows.filter((r) => (r.values[col.key] ?? "").trim() !== "").length,
        );
      }
    }
    return map;
  }, [open, rows, selectedColumns]);

  const primaryStats = primaryColumn
    ? statsByKey.get(primaryColumn.key) ?? null
    : null;
  const primarySampleCount = primaryColumn
    ? sampleCountByKey.get(primaryColumn.key) ?? 0
    : 0;

  const limits = useMemo(() => {
    if (!open || !primaryColumn) return { usl: null, lsl: null };
    return resolveColumnSpecLimits(primaryColumn);
  }, [open, primaryColumn]);

  const handleResizePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    resizeDragRef.current = {
      pointerId: e.pointerId,
      startX: e.clientX,
      startWidth: width,
    };
  };

  const handleResizePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const drag = resizeDragRef.current;
    if (!drag || drag.pointerId !== e.pointerId) return;
    const delta = drag.startX - e.clientX;
    const nextWidth = Math.max(
      MIN_SIDEBAR_WIDTH,
      Math.min(MAX_SIDEBAR_WIDTH, drag.startWidth + delta),
    );
    onWidthChange(nextWidth);
  };

  const handleResizePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    const drag = resizeDragRef.current;
    if (!drag || drag.pointerId !== e.pointerId) return;
    resizeDragRef.current = null;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
  };

  const kindBadge = primaryColumn
    ? getKindBadgeProps(primaryColumn.kind)
    : null;
  const showExpandAllPrompt =
    !isMultiMode &&
    primaryColumn !== null &&
    siblingColumns.length > 1 &&
    Boolean(onSelectColumnKeys);
  const parentBaseLabel = primaryColumn
    ? primaryColumn.dimension.name.trim() ||
      `#${primaryColumn.dimension.balloonNumber}`
    : "";

  return (
    <aside
      style={open ? { width } : undefined}
      aria-hidden={!open}
      className={
        open
          ? "relative flex min-h-0 shrink-0 flex-col border-l border-border-subtle bg-surface-chrome"
          : "hidden"
      }
      aria-label={t("measurement.detailSidebar.title")}
    >
      {/* Left-edge pointer resize handle */}
      <div
        role="separator"
        aria-orientation="vertical"
        aria-label={t("measurement.detailSidebar.resizeAria")}
        onPointerDown={handleResizePointerDown}
        onPointerMove={handleResizePointerMove}
        onPointerUp={handleResizePointerUp}
        onPointerCancel={handleResizePointerUp}
        className="absolute inset-y-0 left-0 z-20 w-1.5 -translate-x-1/2 cursor-col-resize transition-colors hover:bg-blue-500/50 active:bg-blue-500/70"
      />

      {/* Sidebar Header */}
      <div className="flex shrink-0 items-start justify-between gap-2 border-b border-border-subtle px-3 py-2.5">
        {isMultiMode ? (
          <div className="min-w-0 flex-1 space-y-1.5">
            <div className="flex items-center gap-1.5">
              <Badge tone="accent">
                <span className="font-mono">
                  {t("measurement.detailSidebar.multiSelectedTitle", {
                    count: selectedColumns.length,
                  })}
                </span>
              </Badge>
              {onSelectColumnKeys && primaryColumn && (
                <button
                  type="button"
                  onClick={() => onSelectColumnKeys([primaryColumn.key])}
                  className="text-[11px] text-ink-muted hover:text-ink-primary"
                >
                  {t("measurement.detailSidebar.resetView")}
                </button>
              )}
            </div>
            <div className="flex items-center gap-1 overflow-x-auto pb-0.5">
              {selectedColumns.map((col) => (
                <button
                  key={col.key}
                  type="button"
                  title={t("measurement.detailSidebar.soloDimensionTooltip")}
                  onClick={() => onSelectColumnKeys?.([col.key])}
                  className="shrink-0 rounded border border-border-subtle bg-surface-canvas px-1.5 py-0.5 font-mono text-[10px] text-ink-secondary hover:border-blue-500/60 hover:text-ink-primary"
                >
                  {col.headerId}
                </button>
              ))}
            </div>
          </div>
        ) : primaryColumn && kindBadge ? (
          <div className="min-w-0 flex-1 space-y-1">
            <div className="flex items-center gap-1.5">
              <span className="font-mono text-xs font-semibold text-ink-primary">
                #{primaryColumn.headerId}
              </span>
              {primaryColumn.instanceLabel && (
                <span className="rounded bg-surface-raised px-1 py-0.5 font-mono text-[10px] text-ink-secondary">
                  {primaryColumn.instanceLabel}
                </span>
              )}
              <Badge tone={kindBadge.tone} className={kindBadge.className}>
                {kindBadge.label}
              </Badge>
              {primaryColumn.dimensionType && (
                <span className="truncate font-mono text-[10px] text-ink-subtle">
                  {primaryColumn.dimensionType}
                </span>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 font-mono text-[11px] text-ink-secondary">
              <span className="truncate">
                {primaryColumn.specPrimary || "—"}
              </span>
              {primaryColumn.specSecondary && (
                <span className="truncate text-ink-muted">
                  {primaryColumn.specSecondary}
                </span>
              )}
              {primaryColumn.unit && (
                <span className="text-ink-subtle">{primaryColumn.unit}</span>
              )}
            </div>
          </div>
        ) : (
          <div className="flex items-center gap-1.5 py-0.5 text-xs font-semibold text-ink-secondary">
            <PanelRightClose className="h-3.5 w-3.5 text-ink-muted" />
            <span>{t("measurement.detailSidebar.title")}</span>
          </div>
        )}

        <div className="flex shrink-0 items-center gap-0.5">
          {!isMultiMode && primaryColumn && onViewInDrawing && (
            <IconButton
              variant="ghost"
              size="xs"
              aria-label={t("measurement.viewInDrawing")}
              title={t("measurement.viewInDrawing")}
              onClick={() => onViewInDrawing(primaryColumn.dimensionId)}
            >
              <Crosshair className="h-3.5 w-3.5" />
            </IconButton>
          )}
          <IconButton
            variant="ghost"
            size="xs"
            aria-label={t("measurement.detailSidebar.closeAria")}
            title={t("measurement.detailSidebar.closeAria")}
            onClick={onClose}
          >
            <X className="h-3.5 w-3.5" />
          </IconButton>
        </div>
      </div>

      {/* Expand-All-Points Prompt for multi-quantity / multi-point dimensions */}
      {showExpandAllPrompt && (
        <div className="flex shrink-0 items-center justify-between gap-2 border-b border-border-subtle bg-blue-500/10 px-3 py-1.5">
          <div className="flex min-w-0 items-center gap-1.5 text-[11px] text-blue-200">
            <Layers className="h-3.5 w-3.5 shrink-0 text-blue-400" />
            <span className="truncate">
              {t("measurement.detailSidebar.expandAllPointsPrompt", {
                id: parentBaseLabel,
                count: siblingColumns.length,
              })}
            </span>
          </div>
          <Button
            variant="secondary"
            size="xs"
            onClick={() =>
              onSelectColumnKeys?.(siblingColumns.map((c) => c.key))
            }
          >
            {t("measurement.detailSidebar.expandAllPointsAction")}
          </Button>
        </div>
      )}

      {/* Scrollable Content */}
      {selectedColumns.length === 0 ? (
        <div className="flex min-h-0 flex-1 items-center justify-center p-4">
          <EmptyState
            size="sm"
            icon={<Ruler className="h-5 w-5" />}
            title={t("measurement.detailSidebar.emptyTitle")}
            description={t("measurement.detailSidebar.emptyDesc")}
          />
        </div>
      ) : (
        <div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-3">
          {/* 1. PDF Graphical Definition */}
          <MeasurementDimensionPdfPreview
            active={open}
            drawingId={drawingId}
            columns={selectedColumns}
            allDimensions={dimensions}
            onViewInDrawing={onViewInDrawing}
          />

          {/* 2. Statistics Panel (Single) or Horizontal Comparison Table (Multi) */}
          {isMultiMode ? (
            <section className="overflow-hidden rounded-lg border border-border-subtle bg-surface-canvas/50">
              <div className="flex items-center justify-between gap-2 border-b border-border-subtle px-2.5 py-2">
                <span className="text-[10px] font-semibold uppercase tracking-wider text-ink-muted">
                  {t("measurement.detailSidebar.comparisonTitle")}
                </span>
                <span className="font-mono text-[10px] text-ink-subtle">
                  {selectedColumns.length}
                </span>
              </div>
              <div className="relative flex max-h-[220px] flex-col">
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute -top-px right-0 left-0 z-20 h-[3px] border-t border-border-subtle bg-surface-chrome"
                />
                <div className="min-h-0 flex-1 overflow-auto">
                  <table className="w-full border-separate border-spacing-0 text-[11px]">
                    <thead>
                      <tr>
                        <th className="sticky top-0 z-10 border-b border-border-subtle bg-surface-chrome px-2 py-1.5 text-left text-[10px] font-semibold uppercase tracking-wider text-ink-muted whitespace-nowrap">
                          {t("measurement.summary.colId")}
                        </th>
                        <th className="sticky top-0 z-10 border-b border-border-subtle bg-surface-chrome px-2 py-1.5 text-right text-[10px] font-semibold uppercase tracking-wider text-ink-muted whitespace-nowrap">
                          n
                        </th>
                        <th className="sticky top-0 z-10 border-b border-border-subtle bg-surface-chrome px-2 py-1.5 text-right text-[10px] font-semibold uppercase tracking-wider text-ink-muted whitespace-nowrap">
                          {t("measurement.statMean")}
                        </th>
                        <th className="sticky top-0 z-10 border-b border-border-subtle bg-surface-chrome px-2 py-1.5 text-right text-[10px] font-semibold uppercase tracking-wider text-ink-muted whitespace-nowrap">
                          {t("measurement.statStdDev")}
                        </th>
                        {datasetType === "cpk" ? (
                          <>
                            <th className="sticky top-0 z-10 border-b border-border-subtle bg-surface-chrome px-2 py-1.5 text-right text-[10px] font-semibold uppercase tracking-wider text-ink-muted whitespace-nowrap">
                              Cp
                            </th>
                            <th className="sticky top-0 z-10 border-b border-border-subtle bg-surface-chrome px-2 py-1.5 text-right text-[10px] font-semibold uppercase tracking-wider text-ink-muted whitespace-nowrap">
                              Cpk
                            </th>
                            <th className="sticky top-0 z-10 border-b border-border-subtle bg-surface-chrome px-2 py-1.5 text-right text-[10px] font-semibold uppercase tracking-wider text-ink-muted whitespace-nowrap">
                              {t("measurement.statActualYield")}
                            </th>
                          </>
                        ) : (
                          <>
                            <th className="sticky top-0 z-10 border-b border-border-subtle bg-surface-chrome px-2 py-1.5 text-right text-[10px] font-semibold uppercase tracking-wider text-ink-muted whitespace-nowrap">
                              {t("measurement.statMin")}
                            </th>
                            <th className="sticky top-0 z-10 border-b border-border-subtle bg-surface-chrome px-2 py-1.5 text-right text-[10px] font-semibold uppercase tracking-wider text-ink-muted whitespace-nowrap">
                              {t("measurement.statMax")}
                            </th>
                          </>
                        )}
                      </tr>
                    </thead>
                    <tbody>
                      {selectedColumns.map((col) => {
                        const st = statsByKey.get(col.key);
                        const nCount = sampleCountByKey.get(col.key) ?? 0;
                        if (!st) return null;
                        return (
                          <tr
                            key={col.key}
                            onClick={() => onSelectColumnKeys?.([col.key])}
                            title={t(
                              "measurement.detailSidebar.soloDimensionTooltip",
                            )}
                            className="cursor-pointer hover:bg-surface-raised/40"
                          >
                            <td className="border-b border-border-subtle/70 px-2 py-1 font-mono font-medium text-ink-primary whitespace-nowrap">
                              {col.headerId}
                            </td>
                            <td className="border-b border-border-subtle/70 px-2 py-1 text-right font-mono text-ink-secondary whitespace-nowrap">
                              {nCount}
                            </td>
                            <td className="border-b border-border-subtle/70 px-2 py-1 text-right font-mono text-ink-secondary whitespace-nowrap">
                              {formatCpkStatValue("mean", st)}
                            </td>
                            <td className="border-b border-border-subtle/70 px-2 py-1 text-right font-mono text-ink-secondary whitespace-nowrap">
                              {formatCpkStatValue("stdDev", st)}
                            </td>
                            {datasetType === "cpk" ? (
                              <>
                                <td className="border-b border-border-subtle/70 px-2 py-1 text-right font-mono text-ink-secondary whitespace-nowrap">
                                  {formatCpkStatValue("cp", st)}
                                </td>
                                <td
                                  className={`border-b border-border-subtle/70 px-2 py-1 text-right font-mono font-semibold whitespace-nowrap ${getCapabilityValueClass(st.cpk)}`}
                                >
                                  {formatCpkStatValue("cpk", st)}
                                </td>
                                <td className="border-b border-border-subtle/70 px-2 py-1 text-right font-mono text-ink-secondary whitespace-nowrap">
                                  {formatCpkStatValue("actualYield", st)}
                                </td>
                              </>
                            ) : (
                              <>
                                <td className="border-b border-border-subtle/70 px-2 py-1 text-right font-mono text-ink-secondary whitespace-nowrap">
                                  {formatCpkStatValue("min", st)}
                                </td>
                                <td className="border-b border-border-subtle/70 px-2 py-1 text-right font-mono text-ink-secondary whitespace-nowrap">
                                  {formatCpkStatValue("max", st)}
                                </td>
                              </>
                            )}
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            </section>
          ) : (
            primaryStats && (
              <section className="rounded-lg border border-border-subtle bg-surface-canvas/50 p-2.5">
                <div className="mb-2 flex items-center justify-between gap-2">
                  <span className="text-[10px] font-semibold uppercase tracking-wider text-ink-muted">
                    {datasetType === "cpk"
                      ? t("measurement.detailSidebar.cpkStatsTitle")
                      : datasetType === "fai"
                        ? t("measurement.detailSidebar.faiStatsTitle")
                        : t("measurement.detailSidebar.generalStatsTitle")}
                  </span>
                  <span className="font-mono text-[10px] text-ink-subtle">
                    n = {primarySampleCount}
                  </span>
                </div>

                {datasetType === "cpk" && (
                  <div className="space-y-1.5">
                    <div className="grid grid-cols-2 gap-1.5">
                      <StatCell
                        label="Cpk"
                        value={formatCpkStatValue("cpk", primaryStats)}
                        valueClassName={getCapabilityValueClass(
                          primaryStats.cpk,
                        )}
                      />
                      <StatCell
                        label="Cp"
                        value={formatCpkStatValue("cp", primaryStats)}
                        valueClassName={getCapabilityValueClass(
                          primaryStats.cp,
                        )}
                      />
                      <StatCell
                        label="CpkU"
                        value={formatCpkStatValue("cpkU", primaryStats)}
                        valueClassName={getCapabilityValueClass(
                          primaryStats.cpkU,
                        )}
                      />
                      <StatCell
                        label="CpkL"
                        value={formatCpkStatValue("cpkL", primaryStats)}
                        valueClassName={getCapabilityValueClass(
                          primaryStats.cpkL,
                        )}
                      />
                    </div>

                    <div className="grid grid-cols-2 gap-1.5">
                      <StatCell
                        label={t("measurement.statMean")}
                        value={formatCpkStatValue("mean", primaryStats)}
                      />
                      <StatCell
                        label={t("measurement.statStdDev")}
                        value={formatCpkStatValue("stdDev", primaryStats)}
                      />
                      <StatCell
                        label={t("measurement.statMin")}
                        value={formatCpkStatValue("min", primaryStats)}
                      />
                      <StatCell
                        label={t("measurement.statMax")}
                        value={formatCpkStatValue("max", primaryStats)}
                      />
                      <StatCell label="LSL" value={formatLimit(limits.lsl)} />
                      <StatCell label="USL" value={formatLimit(limits.usl)} />
                      <StatCell
                        label={t("measurement.statActualYield")}
                        value={formatCpkStatValue("actualYield", primaryStats)}
                      />
                      <StatCell
                        label={t("measurement.statEstYield")}
                        value={formatCpkStatValue("estYield", primaryStats)}
                      />
                    </div>
                  </div>
                )}

                {datasetType === "fai" && (
                  <div className="space-y-1.5">
                    <div className="grid grid-cols-2 gap-1.5">
                      <StatCell
                        label={t("measurement.statMax")}
                        value={formatCpkStatValue("max", primaryStats)}
                      />
                      <StatCell
                        label={t("measurement.statMin")}
                        value={formatCpkStatValue("min", primaryStats)}
                      />
                      <StatCell
                        label={t("measurement.statMean")}
                        value={formatCpkStatValue("mean", primaryStats)}
                      />
                      <StatCell
                        label={t("measurement.statStdDev")}
                        value={formatCpkStatValue("stdDev", primaryStats)}
                      />
                      <StatCell
                        label={t("measurement.statMaxTolPct")}
                        value={formatCpkStatValue("maxTolPct", primaryStats)}
                      />
                      <StatCell
                        label={t("measurement.statMinTolPct")}
                        value={formatCpkStatValue("minTolPct", primaryStats)}
                      />
                    </div>
                    <div className="flex items-center justify-between gap-2 rounded border border-border-subtle/70 bg-surface-chrome/70 px-2 py-1.5">
                      <span className="text-[11px] text-ink-muted">
                        {t("measurement.statFaiJudgment")}
                      </span>
                      {primaryStats.faiJudgment ? (
                        <Badge
                          tone={
                            primaryStats.faiJudgment === "PASS"
                              ? "active"
                              : primaryStats.faiJudgment === "ALERT"
                                ? "warning"
                                : "danger"
                          }
                        >
                          {primaryStats.faiJudgment}
                        </Badge>
                      ) : (
                        <span className="font-mono text-xs text-ink-disabled">
                          —
                        </span>
                      )}
                    </div>
                  </div>
                )}

                {datasetType === "general" && (
                  <div className="grid grid-cols-2 gap-1.5">
                    <StatCell
                      label={t("measurement.statMax")}
                      value={formatCpkStatValue("max", primaryStats)}
                    />
                    <StatCell
                      label={t("measurement.statMin")}
                      value={formatCpkStatValue("min", primaryStats)}
                    />
                    <StatCell
                      label={t("measurement.statMean")}
                      value={formatCpkStatValue("mean", primaryStats)}
                    />
                    <StatCell
                      label={t("measurement.statStdDev")}
                      value={formatCpkStatValue("stdDev", primaryStats)}
                    />
                  </div>
                )}
              </section>
            )
          )}

          {/* 3. Histogram + Bell Curve (CPK only) */}
          {datasetType === "cpk" && (
            <CpkDistributionChart
              specs={selectedColumns}
              rows={rows}
              statsByKey={statsByKey}
            />
          )}

          {/* 4. Horizontal Box Plot (always includes Normalize button) */}
          <CpkBoxPlotChart specs={selectedColumns} rows={rows} />
        </div>
      )}
    </aside>
  );
});

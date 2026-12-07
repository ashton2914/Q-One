import { useMemo, useRef } from "react";
import { Crosshair, PanelRightClose, Ruler, X } from "lucide-react";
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
} from "../lib/cpkStats";
import { extractNumericColumnSamples } from "../lib/cpkDistribution";
import { useI18n } from "../contexts/I18nContext";
import { MeasurementDimensionPdfPreview } from "./MeasurementDimensionPdfPreview";
import { CpkDistributionChart } from "./CpkDistributionChart";
import { Badge, EmptyState, IconButton, type BadgeTone } from "./ui";

export interface MeasurementDetailSidebarProps {
  open: boolean;
  width: number;
  onWidthChange: (width: number) => void;
  onClose: () => void;
  datasetType: MeasurementType;
  drawingId: string;
  selectedColumn: MeasurementColumnSpec | null;
  rows: readonly MeasurementSampleRow[];
  dimensions: readonly Dimension[];
  onViewInDrawing?: (dimensionId: string) => void;
}

const MIN_SIDEBAR_WIDTH = 300;
const MAX_SIDEBAR_WIDTH = 560;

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

export function MeasurementDetailSidebar({
  open,
  width,
  onWidthChange,
  onClose,
  datasetType,
  drawingId,
  selectedColumn,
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

  const stats = useMemo(() => {
    if (!selectedColumn) return null;
    return computeColumnCpkStats(selectedColumn, rows);
  }, [rows, selectedColumn]);

  const limits = useMemo(() => {
    if (!selectedColumn) return { usl: null, lsl: null };
    return resolveColumnSpecLimits(selectedColumn);
  }, [selectedColumn]);

  const sampleCount = useMemo(() => {
    if (!selectedColumn) return 0;
    if (selectedColumn.isNumeric) {
      return extractNumericColumnSamples(selectedColumn, rows).length;
    }
    return rows.filter((r) => (r.values[selectedColumn.key] ?? "").trim() !== "")
      .length;
  }, [rows, selectedColumn]);

  if (!open) return null;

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

  const kindBadge = selectedColumn
    ? getKindBadgeProps(selectedColumn.kind)
    : null;

  return (
    <aside
      style={{ width }}
      className="relative flex min-h-0 shrink-0 flex-col border-l border-border-subtle bg-surface-chrome"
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
        {selectedColumn && kindBadge ? (
          <div className="min-w-0 flex-1 space-y-1">
            <div className="flex items-center gap-1.5">
              <span className="font-mono text-xs font-semibold text-ink-primary">
                #{selectedColumn.headerId}
              </span>
              {selectedColumn.instanceLabel && (
                <span className="rounded bg-surface-raised px-1 py-0.5 font-mono text-[10px] text-ink-secondary">
                  {selectedColumn.instanceLabel}
                </span>
              )}
              <Badge tone={kindBadge.tone} className={kindBadge.className}>
                {kindBadge.label}
              </Badge>
              {selectedColumn.dimensionType && (
                <span className="truncate font-mono text-[10px] text-ink-subtle">
                  {selectedColumn.dimensionType}
                </span>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 font-mono text-[11px] text-ink-secondary">
              <span className="truncate">{selectedColumn.specPrimary || "—"}</span>
              {selectedColumn.specSecondary && (
                <span className="truncate text-ink-muted">
                  {selectedColumn.specSecondary}
                </span>
              )}
              {selectedColumn.unit && (
                <span className="text-ink-subtle">{selectedColumn.unit}</span>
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
          {selectedColumn && onViewInDrawing && (
            <IconButton
              variant="ghost"
              size="xs"
              aria-label={t("measurement.viewInDrawing")}
              title={t("measurement.viewInDrawing")}
              onClick={() => onViewInDrawing(selectedColumn.dimensionId)}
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

      {/* Scrollable Content */}
      {!selectedColumn || !stats ? (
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
            drawingId={drawingId}
            dimension={selectedColumn.dimension}
            allDimensions={dimensions}
            onViewInDrawing={onViewInDrawing}
          />

          {/* 2. Statistics Panel */}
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
                n = {sampleCount}
              </span>
            </div>

            {datasetType === "cpk" && (
              <div className="space-y-1.5">
                <div className="grid grid-cols-2 gap-1.5">
                  <StatCell
                    label="Cpk"
                    value={formatCpkStatValue("cpk", stats)}
                    valueClassName={getCapabilityValueClass(stats.cpk)}
                  />
                  <StatCell
                    label="Cp"
                    value={formatCpkStatValue("cp", stats)}
                    valueClassName={getCapabilityValueClass(stats.cp)}
                  />
                  <StatCell
                    label="CpkU"
                    value={formatCpkStatValue("cpkU", stats)}
                    valueClassName={getCapabilityValueClass(stats.cpkU)}
                  />
                  <StatCell
                    label="CpkL"
                    value={formatCpkStatValue("cpkL", stats)}
                    valueClassName={getCapabilityValueClass(stats.cpkL)}
                  />
                </div>

                <div className="grid grid-cols-2 gap-1.5">
                  <StatCell
                    label={t("measurement.statMean")}
                    value={formatCpkStatValue("mean", stats)}
                  />
                  <StatCell
                    label={t("measurement.statStdDev")}
                    value={formatCpkStatValue("stdDev", stats)}
                  />
                  <StatCell
                    label={t("measurement.statMin")}
                    value={formatCpkStatValue("min", stats)}
                  />
                  <StatCell
                    label={t("measurement.statMax")}
                    value={formatCpkStatValue("max", stats)}
                  />
                  <StatCell label="LSL" value={formatLimit(limits.lsl)} />
                  <StatCell label="USL" value={formatLimit(limits.usl)} />
                  <StatCell
                    label={t("measurement.statActualYield")}
                    value={formatCpkStatValue("actualYield", stats)}
                  />
                  <StatCell
                    label={t("measurement.statEstYield")}
                    value={formatCpkStatValue("estYield", stats)}
                  />
                </div>
              </div>
            )}

            {datasetType === "fai" && (
              <div className="space-y-1.5">
                <div className="grid grid-cols-2 gap-1.5">
                  <StatCell
                    label={t("measurement.statMax")}
                    value={formatCpkStatValue("max", stats)}
                  />
                  <StatCell
                    label={t("measurement.statMin")}
                    value={formatCpkStatValue("min", stats)}
                  />
                  <StatCell
                    label={t("measurement.statMean")}
                    value={formatCpkStatValue("mean", stats)}
                  />
                  <StatCell
                    label={t("measurement.statStdDev")}
                    value={formatCpkStatValue("stdDev", stats)}
                  />
                  <StatCell
                    label={t("measurement.statMaxTolPct")}
                    value={formatCpkStatValue("maxTolPct", stats)}
                  />
                  <StatCell
                    label={t("measurement.statMinTolPct")}
                    value={formatCpkStatValue("minTolPct", stats)}
                  />
                </div>
                <div className="flex items-center justify-between gap-2 rounded border border-border-subtle/70 bg-surface-chrome/70 px-2 py-1.5">
                  <span className="text-[11px] text-ink-muted">
                    {t("measurement.statFaiJudgment")}
                  </span>
                  {stats.faiJudgment ? (
                    <Badge
                      tone={
                        stats.faiJudgment === "PASS"
                          ? "active"
                          : stats.faiJudgment === "ALERT"
                            ? "warning"
                            : "danger"
                      }
                    >
                      {stats.faiJudgment}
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
                  value={formatCpkStatValue("max", stats)}
                />
                <StatCell
                  label={t("measurement.statMin")}
                  value={formatCpkStatValue("min", stats)}
                />
                <StatCell
                  label={t("measurement.statMean")}
                  value={formatCpkStatValue("mean", stats)}
                />
                <StatCell
                  label={t("measurement.statStdDev")}
                  value={formatCpkStatValue("stdDev", stats)}
                />
              </div>
            )}
          </section>

          {/* 3. Horizontal Histogram + Bell Curve + Spec Lines (CPK only) */}
          {datasetType === "cpk" && (
            <CpkDistributionChart
              spec={selectedColumn}
              rows={rows}
              stats={stats}
            />
          )}
        </div>
      )}
    </aside>
  );
}

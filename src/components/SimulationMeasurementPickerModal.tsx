import { useEffect, useMemo, useState } from "react";
import { Check, Ruler, Search } from "lucide-react";
import type {
  Dimension,
  MeasurementDataset,
  PointGroup,
  ToleranceAnnotsetRef,
  ToleranceMeasurementAggregation,
  ToleranceMeasurementRef,
} from "../types/project";
import {
  collectLinkableMeasurementReportsForAnnotsetRef,
  formatNumber,
  type LinkableMeasurementReport,
} from "../lib/toleranceAnalysis";
import { useI18n } from "../contexts/I18nContext";
import { Badge, Button, Input, Modal } from "./ui";

export interface SimulationMeasurementPickerModalProps {
  open: boolean;
  onClose: () => void;
  annotsetRef: ToleranceAnnotsetRef | null;
  dimensions: readonly Dimension[];
  pointGroups: readonly PointGroup[];
  datasets: readonly MeasurementDataset[];
  currentRefs?: readonly ToleranceMeasurementRef[];
  currentAggregation?: ToleranceMeasurementAggregation;
  onApply: (payload: {
    refs: ToleranceMeasurementRef[];
    aggregation: ToleranceMeasurementAggregation;
  }) => void;
}

export function SimulationMeasurementPickerModal({
  open,
  onClose,
  annotsetRef,
  dimensions,
  pointGroups,
  datasets,
  currentRefs,
  currentAggregation = "pooled",
  onApply,
}: SimulationMeasurementPickerModalProps) {
  const { t } = useI18n();
  const [query, setQuery] = useState("");
  const [aggregation, setAggregation] =
    useState<ToleranceMeasurementAggregation>(currentAggregation);
  const [selectedDatasetIds, setSelectedDatasetIds] = useState<Set<string>>(new Set());

  useEffect(() => {
    if (!open) return;
    setAggregation(currentAggregation || "pooled");
    setSelectedDatasetIds(new Set((currentRefs ?? []).map((r) => r.datasetId)));
    setQuery("");
  }, [open, currentRefs, currentAggregation]);

  const allReports = useMemo(() => {
    if (!open) return [];
    return collectLinkableMeasurementReportsForAnnotsetRef(
      datasets,
      dimensions,
      pointGroups,
      annotsetRef,
    );
  }, [open, datasets, dimensions, pointGroups, annotsetRef]);

  const filteredReports = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return allReports;
    return allReports.filter(
      (r) =>
        r.datasetName.toLowerCase().includes(q) ||
        r.datasetType.toLowerCase().includes(q),
    );
  }, [allReports, query]);

  const toggleReport = (report: LinkableMeasurementReport) => {
    setSelectedDatasetIds((prev) => {
      const next = new Set(prev);
      if (next.has(report.datasetId)) next.delete(report.datasetId);
      else next.add(report.datasetId);
      return next;
    });
  };

  const handleConfirm = () => {
    const refs: ToleranceMeasurementRef[] = allReports
      .filter((r) => selectedDatasetIds.has(r.datasetId))
      .map((r) => ({
        partId: r.partId,
        datasetId: r.datasetId,
        columnKey: r.columnKey,
        datasetName: r.datasetName,
        useEmpiricalMean: true,
      }));
    onApply({ refs, aggregation });
    onClose();
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={t("simulation.measurementModalTitle")}
      icon={<Ruler className="h-4 w-4 text-ink-muted" />}
      size="lg"
      className="h-[520px] w-[760px]"
    >
      <div className="flex min-h-0 flex-1 flex-col">
        <div className="space-y-2.5 border-b border-border-subtle px-5 py-3">
          <div className="flex items-center gap-3">
            <div className="relative flex-1">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-ink-subtle" />
              <Input
                surface="on-chrome"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={t("simulation.measurementSearchPlaceholder")}
                className="w-full pl-8 text-xs"
              />
            </div>

            {/* Pooled vs Individual Aggregation Toggle */}
            <div
              role="group"
              aria-label="Aggregation mode"
              className="inline-flex shrink-0 items-center rounded-md border border-border-control bg-surface-canvas p-0.5 text-[11px]"
            >
              <button
                type="button"
                aria-pressed={aggregation === "pooled"}
                onClick={() => setAggregation("pooled")}
                className={`rounded px-2.5 py-1 transition-colors ${
                  aggregation === "pooled"
                    ? "bg-surface-hover font-medium text-ink-primary"
                    : "text-ink-muted hover:text-ink-secondary"
                }`}
              >
                {t("simulation.aggPooled")}
              </button>
              <button
                type="button"
                aria-pressed={aggregation === "individual"}
                onClick={() => setAggregation("individual")}
                className={`rounded px-2.5 py-1 transition-colors ${
                  aggregation === "individual"
                    ? "bg-surface-hover font-medium text-ink-primary"
                    : "text-ink-muted hover:text-ink-secondary"
                }`}
              >
                {t("simulation.aggIndividual")}
              </button>
            </div>
          </div>
          <div className="text-[11px] text-ink-subtle">
            {aggregation === "pooled"
              ? t("simulation.aggPooledHint")
              : t("simulation.aggIndividualHint")}
          </div>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto px-5 py-3">
          {filteredReports.length === 0 ? (
            <div className="flex h-full items-center justify-center text-xs text-ink-subtle">
              {t("simulation.noMeasurementColumns")}
            </div>
          ) : (
            <div className="space-y-1">
              {filteredReports.map((report) => {
                const checked = selectedDatasetIds.has(report.datasetId);
                const valid =
                  report.sampleCount >= 2 &&
                  report.stdDev !== null &&
                  report.stdDev > 0;
                return (
                  <button
                    key={report.datasetId}
                    type="button"
                    onClick={() => toggleReport(report)}
                    className={`flex w-full items-center gap-3 rounded-md border px-3 py-2 text-left transition-colors ${
                      checked
                        ? "border-blue-500/70 bg-blue-500/10"
                        : "border-border-subtle bg-surface-canvas/40 hover:bg-surface-raised/60"
                    }`}
                  >
                    <span
                      className={`flex h-4 w-4 shrink-0 items-center justify-center rounded border ${
                        checked
                          ? "border-blue-400 bg-blue-500 text-white"
                          : "border-border-control bg-surface-chrome"
                      }`}
                    >
                      {checked && <Check className="h-3 w-3" />}
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5">
                        <span className="truncate text-xs font-medium text-ink-primary">
                          {report.datasetName}
                        </span>
                        <Badge tone="neutral">
                          {report.datasetType.toUpperCase()}
                        </Badge>
                        <Badge tone={valid ? "active" : "warning"}>
                          n={report.sampleCount}
                        </Badge>
                      </div>
                    </div>
                    <div className="grid shrink-0 grid-cols-3 gap-3 text-right font-mono text-[11px]">
                      <div>
                        <div className="text-[9px] text-ink-subtle">Mean</div>
                        <div className="text-ink-secondary">
                          {formatNumber(report.mean, 4)}
                        </div>
                      </div>
                      <div>
                        <div className="text-[9px] text-ink-subtle">s</div>
                        <div className="text-ink-primary">
                          {formatNumber(report.stdDev, 4)}
                        </div>
                      </div>
                      <div>
                        <div className="text-[9px] text-ink-subtle">σ eff</div>
                        <div
                          className={
                            valid ? "text-emerald-400" : "text-ink-disabled"
                          }
                        >
                          {formatNumber(report.effectiveSigma, 2)}
                        </div>
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        <div className="flex shrink-0 items-center justify-between border-t border-border-subtle bg-surface-chrome/60 px-5 py-3">
          <span className="font-mono text-[11px] text-ink-subtle">
            {t("simulation.selectedCount", { count: selectedDatasetIds.size })}
          </span>
          <div className="flex items-center gap-2">
            <Button variant="secondary" size="sm" onClick={onClose}>
              {t("common.cancel")}
            </Button>
            <Button
              variant="primary"
              size="sm"
              onClick={handleConfirm}
              disabled={selectedDatasetIds.size === 0}
            >
              {t("simulation.applyMeasurementSigma")} ({selectedDatasetIds.size})
            </Button>
          </div>
        </div>
      </div>
    </Modal>
  );
}

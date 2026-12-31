import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowRight,
  BarChart3,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Copy,
  Crosshair,
  FilePlus2,
  GripVertical,
  Info,
  Link2,
  Network,
  Pencil,
  Plus,
  RefreshCw,
  RotateCcw,
  Ruler,
  Sigma,
  SlidersHorizontal,
  Trash2,
} from "lucide-react";
import type {
  Dimension,
  DrawingEntry,
  MeasurementDataset,
  Part,
  PointGroup,
  ToleranceAnalysis,
  ToleranceAnalysisCase,
  ToleranceAnalysisMethod,
  ToleranceContributor,
  ToleranceDistributionType,
  ToleranceMeasurementAggregation,
  ToleranceMeasurementRef,
  ToleranceTaInputMode,
} from "../types/project";
import {
  TOLERANCE_DISTRIBUTIONS,
  TOLERANCE_METHODS,
  computeToleranceAnalysis,
  createCaseFromDimension,
  createContributorFromDimension,
  createManualContributor,
  createToleranceAnalysisCase,
  duplicateToleranceAnalysisCase,
  formatNumber,
  formatSigned,
  getDimensionCode,
  getDimensionDescription,
  linkCaseToDimension,
  solveBidirectionalToleranceAllocation,
  type ImportableAnnotsetDimension,
  type ToleranceAllocationStrategy,
  type ToleranceAnalysisResult,
} from "../lib/toleranceAnalysis";
import { evaluateFormulaInput } from "../lib/mathEval";
import { confirmAction } from "../lib/confirm";
import {
  SIMULATION_LEFT_SIDEBAR_CONFIG,
  loadSidebarWidth,
  saveSidebarWidth,
} from "../lib/sidebarWidth";
import { useI18n } from "../contexts/I18nContext";
import {
  Badge,
  Button,
  EmptyState,
  FloatingMenu,
  IconButton,
  Input,
  Modal,
  PanelHeader,
  SidebarResizeHandle,
} from "./ui";
import { SimulationImportAnnotsetModal } from "./SimulationImportAnnotsetModal";
import { SimulationMeasurementPickerModal } from "./SimulationMeasurementPickerModal";

export interface SimulationWorkspaceProps {
  isActive?: boolean;
  readOnly?: boolean;
  activePart: Part | null;
  parts: readonly Part[];
  drawings: readonly DrawingEntry[];
  dimensions: readonly Dimension[];
  pointGroups: readonly PointGroup[];
  datasets: readonly MeasurementDataset[];
  analyses: readonly ToleranceAnalysis[];
  activeAnalysisId: string | null;
  onSelectAnalysis: (analysisId: string | null) => void;
  onCreateAnalysis: (name: string) => void;
  onUpdateAnalysis: (analysis: ToleranceAnalysis) => void;
  onDuplicateAnalysis: (analysisId: string) => void;
  onDeleteAnalysis: (analysisId: string) => void;
  onGoToProject: () => void;
  onLocateDimensionInDrawing?: (
    partId: string,
    drawingId: string,
    annotsetId: string,
    dimensionId: string,
  ) => void;
}

const SUMMARY_CASE_ID = "__summary__";

const METHOD_SHORT: Record<ToleranceAnalysisMethod, string> = {
  worst_case: "WC",
  rss: "RSS",
  modified_rss: "M-RSS",
  monte_carlo: "MC",
};

function applyFormulaOnCommit(raw: string): string {
  const evaluated = evaluateFormulaInput(raw);
  return evaluated !== null ? evaluated : raw;
}

function FormulaInput({
  value,
  onCommit,
  placeholder,
  disabled,
  className = "",
  ariaLabel,
}: {
  value: string;
  onCommit: (next: string) => void;
  placeholder?: string;
  disabled?: boolean;
  className?: string;
  ariaLabel: string;
}) {
  const [draft, setDraft] = useState(value);
  const [focused, setFocused] = useState(false);

  useEffect(() => {
    if (!focused) setDraft(value);
  }, [value, focused]);

  const commit = (raw: string) => {
    const resolved = applyFormulaOnCommit(raw);
    setDraft(resolved);
    if (resolved !== value) onCommit(resolved);
  };

  return (
    <Input
      surface="on-canvas"
      mono
      value={draft}
      disabled={disabled}
      placeholder={placeholder}
      aria-label={ariaLabel}
      onFocus={() => setFocused(true)}
      onBlur={() => {
        setFocused(false);
        commit(draft);
      }}
      onChange={(e) => setDraft(e.target.value)}
      onKeyDown={(e) => {
        if (e.nativeEvent.isComposing) return;
        if (e.key === "Enter") {
          e.preventDefault();
          commit(draft);
          (e.target as HTMLInputElement).blur();
        } else if (e.key === "Escape") {
          setDraft(value);
          (e.target as HTMLInputElement).blur();
        }
      }}
      className={`h-7 px-1.5 text-right text-xs ${className}`}
    />
  );
}

const SIGMA_PRESETS: readonly { value: number; label: string; meta: string }[] = [
  { value: 3, label: "3σ", meta: "Cp 1.00" },
  { value: 4, label: "4σ", meta: "Cp 1.33" },
  { value: 4.5, label: "4.5σ", meta: "Cp 1.50" },
  { value: 5, label: "5σ", meta: "Cp 1.67" },
  { value: 6, label: "6σ", meta: "Cp 2.00" },
] as const;

function SigmaComboInput({
  value,
  onCommit,
  disabled,
  ariaLabel,
  compact = false,
}: {
  value: number;
  onCommit: (next: number) => void;
  disabled?: boolean;
  ariaLabel: string;
  compact?: boolean;
}) {
  const [anchor, setAnchor] = useState<{ x: number; y: number } | null>(null);

  useEffect(() => {
    if (!anchor) return;
    const onDown = (e: MouseEvent) => {
      if ((e.target as HTMLElement | null)?.closest('[data-floating-menu="true"]')) return;
      setAnchor(null);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setAnchor(null);
    };
    window.addEventListener("mousedown", onDown);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("mousedown", onDown);
      window.removeEventListener("keydown", onKey);
    };
  }, [anchor]);

  return (
    <>
      <div
        className={`inline-flex shrink-0 items-center rounded border border-border-control bg-surface-chrome focus-within:border-border-focus ${
          compact ? "h-6" : "h-7"
        }`}
      >
        <FormulaInput
          value={String(value)}
          disabled={disabled}
          ariaLabel={ariaLabel}
          onCommit={(v) => {
            const n = Number(v);
            if (Number.isFinite(n) && n > 0) onCommit(n);
          }}
          className={`${compact ? "!h-5 !w-10" : "!h-6 !w-11"} !border-0 !bg-transparent px-1 text-center focus:!border-0`}
        />
        <span className="pointer-events-none select-none font-mono text-[11px] text-ink-muted">
          σ
        </span>
        <button
          type="button"
          disabled={disabled}
          aria-label={ariaLabel}
          aria-haspopup="menu"
          aria-expanded={Boolean(anchor)}
          onClick={(e) => {
            e.stopPropagation();
            if (anchor) {
              setAnchor(null);
              return;
            }
            const rect = e.currentTarget.getBoundingClientRect();
            setAnchor({ x: rect.left - 80, y: rect.bottom + 4 });
          }}
          className={`flex items-center justify-center px-1 text-ink-muted transition-colors hover:text-ink-primary disabled:opacity-50 ${
            compact ? "h-5" : "h-6"
          }`}
        >
          <ChevronDown className="h-3 w-3" />
        </button>
      </div>

      {anchor && (
        <FloatingMenu
          x={anchor.x}
          y={anchor.y}
          role="menu"
          className="min-w-[140px] rounded-md border border-border-control bg-surface-chrome py-1 text-xs text-ink-primary shadow-2xl"
        >
          {SIGMA_PRESETS.map((preset) => {
            const active = Math.abs(value - preset.value) < 1e-9;
            return (
              <button
                key={preset.value}
                type="button"
                role="menuitemradio"
                aria-checked={active}
                onClick={() => {
                  setAnchor(null);
                  onCommit(preset.value);
                }}
                className={`flex w-full items-center justify-between px-3 py-1.5 text-left transition-colors hover:bg-surface-hover ${
                  active ? "bg-surface-raised font-medium text-white" : "text-ink-secondary"
                }`}
              >
                <span className="font-mono">{preset.label}</span>
                <span className="font-mono text-[10px] text-ink-subtle">
                  {preset.meta}
                </span>
              </button>
            );
          })}
        </FloatingMenu>
      )}
    </>
  );
}

function ToleranceRangeChart({
  result,
  unit,
  activeLabel,
  title,
}: {
  result: ToleranceAnalysisResult;
  unit: string;
  activeLabel: string;
  title: string;
}) {
  const { active, lsl, usl } = result;

  const points: number[] = [active.min, active.max, active.mean];
  if (lsl !== null) points.push(lsl);
  if (usl !== null) points.push(usl);
  const rawMin = Math.min(...points);
  const rawMax = Math.max(...points);
  const span = Math.max(rawMax - rawMin, 0.01);
  const pad = span * 0.12;
  const lo = rawMin - pad;
  const hi = rawMax + pad;
  const toPct = (v: number) => Math.max(0, Math.min(100, ((v - lo) / (hi - lo)) * 100));

  const ticks = [0, 0.25, 0.5, 0.75, 1].map((f) => lo + f * (hi - lo));
  const activeColorClass =
    active.pass === false
      ? "border-rose-400 bg-rose-500/45"
      : active.pass === true
        ? "border-emerald-400 bg-emerald-500/45"
        : "border-blue-400 bg-blue-500/45";
  const legendColorClass =
    active.pass === false
      ? "bg-rose-400"
      : active.pass === true
        ? "bg-emerald-400"
        : "bg-blue-400";

  const actLeft = toPct(active.min);
  const actWidth = Math.max(0.6, toPct(active.max) - actLeft);

  return (
    <div className="select-none rounded-md border border-border-subtle bg-surface-chrome/70 px-3.5 py-2.5">
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2 text-[10px]">
        <span className="font-semibold uppercase tracking-wider text-ink-muted">
          {title} ({unit})
        </span>
        <div className="flex flex-wrap items-center gap-3 font-mono text-ink-subtle">
          <span className="inline-flex items-center gap-1.5">
            <span className={`inline-block h-2 w-3 rounded-[2px] ${legendColorClass}`} />
            {activeLabel}
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="inline-block h-3 w-[2px] bg-neutral-100" />
            Mean {formatNumber(active.mean, 3)}
          </span>
          {(lsl !== null || usl !== null) && (
            <span className="inline-flex items-center gap-1.5 text-amber-300">
              <span className="inline-block h-3 w-0 border-l border-dashed border-amber-400" />
              {lsl !== null ? `LSL ${formatNumber(lsl, 3)}` : ""}
              {lsl !== null && usl !== null ? " / " : ""}
              {usl !== null ? `USL ${formatNumber(usl, 3)}` : ""}
            </span>
          )}
        </div>
      </div>

      <div className="relative h-14 w-full overflow-hidden rounded-sm border border-border-subtle/80 bg-surface-canvas/50">
        {[25, 50, 75].map((pct) => (
          <div
            key={pct}
            style={{ left: `${pct}%` }}
            className="pointer-events-none absolute top-0 bottom-0 w-px bg-border-subtle/50"
          />
        ))}
        <div className="pointer-events-none absolute right-0 left-0 top-1/2 h-px -translate-y-1/2 bg-border-subtle" />

        {lsl !== null && usl !== null && usl > lsl && (
          <div
            style={{
              left: `${toPct(lsl)}%`,
              width: `${Math.max(0.4, toPct(usl) - toPct(lsl))}%`,
            }}
            className="pointer-events-none absolute top-0 bottom-0 bg-amber-400/10"
          />
        )}

        <div
          style={{ left: `${actLeft}%`, width: `${actWidth}%` }}
          className={`absolute top-1/2 h-4 -translate-y-1/2 rounded-[2px] border ${activeColorClass}`}
        />

        <div
          style={{ left: `${toPct(active.mean)}%` }}
          className="pointer-events-none absolute top-1/2 h-8 w-[2px] -translate-x-1/2 -translate-y-1/2 bg-neutral-100"
        />

        {lsl !== null && (
          <div
            style={{ left: `${toPct(lsl)}%` }}
            className="pointer-events-none absolute top-0 bottom-0 border-l border-dashed border-amber-400"
          />
        )}
        {usl !== null && (
          <div
            style={{ left: `${toPct(usl)}%` }}
            className="pointer-events-none absolute top-0 bottom-0 border-l border-dashed border-amber-400"
          />
        )}
      </div>

      <div className="mt-1 flex justify-between font-mono text-[10px] text-ink-subtle">
        {ticks.map((val, i) => (
          <span key={i}>{formatNumber(val, 3)}</span>
        ))}
      </div>
    </div>
  );
}

function MonteCarloHistogramChart({
  result,
  unit,
  activeLabel,
  title,
  fallbackTitle,
}: {
  result: ToleranceAnalysisResult;
  unit: string;
  activeLabel: string;
  title: string;
  fallbackTitle: string;
}) {
  const mc = result.monteCarlo;
  if (!mc || mc.histogram.length === 0) {
    return (
      <ToleranceRangeChart
        result={result}
        unit={unit}
        activeLabel={activeLabel}
        title={fallbackTitle}
      />
    );
  }
  const maxCount = Math.max(1, ...mc.histogram.map((b) => b.count));
  const lo = mc.sampleMin;
  const hi = mc.sampleMax;
  const span = Math.max(hi - lo, 1e-6);
  const toPct = (v: number) => Math.max(0, Math.min(100, ((v - lo) / span) * 100));
  const ticks = [0, 0.25, 0.5, 0.75, 1].map((f) => lo + f * (hi - lo));

  return (
    <div className="select-none rounded-md border border-border-subtle bg-surface-chrome/70 px-3.5 py-2.5">
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2 text-[10px]">
        <span className="font-semibold uppercase tracking-wider text-ink-muted">
          {title} ({unit})
        </span>
        <div className="flex flex-wrap items-center gap-3 font-mono text-ink-subtle">
          <span>N={mc.samples.toLocaleString()}</span>
          <span>p50 {formatNumber(mc.p50, 3)}</span>
          <span>Mean {formatNumber(result.active.mean, 3)}</span>
          {(result.lsl !== null || result.usl !== null) && (
            <span className="text-amber-300">
              {result.lsl !== null ? `LSL ${formatNumber(result.lsl, 3)}` : ""}
              {result.lsl !== null && result.usl !== null ? " / " : ""}
              {result.usl !== null ? `USL ${formatNumber(result.usl, 3)}` : ""}
            </span>
          )}
        </div>
      </div>

      <div className="relative flex h-24 w-full items-end gap-[2px] overflow-hidden rounded-sm border border-border-subtle/80 bg-surface-canvas/50 px-0.5 pt-2">
        {mc.histogram.map((bin, idx) => {
          const heightPct = Math.max(bin.count > 0 ? 2 : 0, (bin.count / maxCount) * 100);
          return (
            <div
              key={idx}
              style={{ height: `${heightPct}%` }}
              title={`${formatNumber(bin.binStart, 3)} ~ ${formatNumber(bin.binEnd, 3)}: ${bin.count}`}
              className={`flex-1 rounded-t-[1px] ${
                bin.outOfSpec ? "bg-rose-500/75" : "bg-neutral-300/70"
              }`}
            />
          );
        })}

        <div
          style={{ left: `${toPct(result.active.mean)}%` }}
          className="pointer-events-none absolute top-0 bottom-0 w-px bg-neutral-100"
        />

        {result.lsl !== null && result.lsl >= lo && result.lsl <= hi && (
          <div
            style={{ left: `${toPct(result.lsl)}%` }}
            className="pointer-events-none absolute top-0 bottom-0 border-l border-dashed border-amber-400"
          />
        )}
        {result.usl !== null && result.usl >= lo && result.usl <= hi && (
          <div
            style={{ left: `${toPct(result.usl)}%` }}
            className="pointer-events-none absolute top-0 bottom-0 border-l border-dashed border-amber-400"
          />
        )}
      </div>

      <div className="mt-1 flex justify-between font-mono text-[10px] text-ink-subtle">
        {ticks.map((val, i) => (
          <span key={i}>{formatNumber(val, 3)}</span>
        ))}
      </div>
    </div>
  );
}

export const SimulationWorkspace = memo(function SimulationWorkspace({
  readOnly = false,
  activePart,
  parts,
  drawings,
  dimensions,
  pointGroups,
  datasets,
  analyses,
  activeAnalysisId,
  onSelectAnalysis,
  onCreateAnalysis,
  onUpdateAnalysis,
  onDuplicateAnalysis,
  onDeleteAnalysis,
  onGoToProject,
  onLocateDimensionInDrawing,
}: SimulationWorkspaceProps) {
  const { t } = useI18n();
  const [sidebarWidth, setSidebarWidth] = useState(() =>
    loadSidebarWidth(SIMULATION_LEFT_SIDEBAR_CONFIG),
  );
  const [sidebarLevel, setSidebarLevel] = useState<"studies" | "cases">("studies");
  const [activeCaseId, setActiveCaseId] = useState<string | null>(null);
  const [newMenuAnchor, setNewMenuAnchor] = useState<{ x: number; y: number } | null>(null);
  const [createModalOpen, setCreateModalOpen] = useState(false);
  const [createNameDraft, setCreateNameDraft] = useState("");
  const createInputRef = useRef<HTMLInputElement | null>(null);
  const [renamingStudyId, setRenamingStudyId] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState("");
  const renameInputRef = useRef<HTMLInputElement | null>(null);
  const [methodMenuAnchor, setMethodMenuAnchor] = useState<{ x: number; y: number } | null>(null);
  const [sourceInfoPopover, setSourceInfoPopover] = useState<
    | { kind: "contributor"; contributorId: string; x: number; y: number }
    | { kind: "target"; x: number; y: number }
    | null
  >(null);
  const [caseContextMenu, setCaseContextMenu] = useState<{
    caseId: string;
    idx: number;
    x: number;
    y: number;
  } | null>(null);
  const [addCaseModalOpen, setAddCaseModalOpen] = useState(false);
  const [addContribModalOpen, setAddContribModalOpen] = useState(false);
  const [importModalPurpose, setImportModalPurpose] = useState<
    "contributors" | "new_case" | "link_target" | null
  >(null);
  const [measurementPickerState, setMeasurementPickerState] = useState<{
    contributorId: string;
    previousMode: ToleranceTaInputMode;
  } | null>(null);
  const [dragState, setDragState] = useState<{ fromIdx: number; overIdx: number } | null>(null);
  const dragRowRef = useRef<{ fromIdx: number; startY: number; active: boolean } | null>(null);
  const tableBodyRef = useRef<HTMLTableSectionElement | null>(null);

  const dimensionsById = useMemo(
    () => new Map(dimensions.map((d) => [d.id, d])),
    [dimensions],
  );

  const partAnalyses = useMemo(
    () => (activePart ? analyses.filter((a) => a.partId === activePart.id) : []),
    [analyses, activePart],
  );

  const activeAnalysis = useMemo(
    () =>
      partAnalyses.find((a) => a.id === activeAnalysisId) ??
      partAnalyses[0] ??
      null,
    [partAnalyses, activeAnalysisId],
  );

  // Keep activeCaseId valid (preserving pinned Summary selection) and return to Level 1 if no active study
  useEffect(() => {
    if (!activeAnalysis) {
      setActiveCaseId(null);
      setSidebarLevel("studies");
      return;
    }
    const cases = activeAnalysis.cases ?? [];
    setActiveCaseId((cur) => {
      if (cur === SUMMARY_CASE_ID) return cur;
      return cur && cases.some((c) => c.id === cur) ? cur : (cases[0]?.id ?? null);
    });
  }, [activeAnalysis?.id, activeAnalysis?.cases.length]);

  const isSummaryView = Boolean(activeAnalysis) && activeCaseId === SUMMARY_CASE_ID;

  const activeCase = useMemo(() => {
    if (!activeAnalysis || isSummaryView) return null;
    const cases = activeAnalysis.cases ?? [];
    return cases.find((c) => c.id === activeCaseId) ?? cases[0] ?? null;
  }, [activeAnalysis, activeCaseId, isSummaryView]);

  const activeResult = useMemo(() => {
    if (!activeCase) return null;
    return computeToleranceAnalysis(activeCase, datasets, dimensions, pointGroups);
  }, [activeCase, datasets, dimensions, pointGroups]);

  const studyCaseSummaries = useMemo(() => {
    const cases = activeAnalysis?.cases ?? [];
    let passCount = 0;
    let failCount = 0;
    let pendingCount = 0;
    const items = cases.map((tc, idx) => {
      const result = computeToleranceAnalysis(tc, datasets, dimensions, pointGroups);
      if (result.active.pass === true) passCount += 1;
      else if (result.active.pass === false) failCount += 1;
      else pendingCount += 1;
      const linkedTarget = tc.targetAnnotsetRef
        ? dimensionsById.get(tc.targetAnnotsetRef.dimensionId)
        : undefined;
      const code = linkedTarget
        ? getDimensionCode(linkedTarget)
        : tc.targetId?.trim() || `#${idx + 1}`;
      const desc = linkedTarget
        ? getDimensionDescription(linkedTarget)
        : tc.description?.trim() || "";
      const top =
        result.contributions.length > 0
          ? result.contributions
              .map((c, cIdx) => ({ c, cIdx }))
              .sort((a, b) => b.c.sharePct - a.c.sharePct)[0]
          : null;
      let topLabel = "—";
      let topPct = 0;
      if (top) {
        const rawC = tc.contributors[top.cIdx];
        const linkedC = rawC?.annotsetRef
          ? dimensionsById.get(rawC.annotsetRef.dimensionId)
          : undefined;
        topLabel = linkedC
          ? getDimensionCode(linkedC)
          : rawC?.code?.trim() || rawC?.name?.trim() || `#${top.cIdx + 1}`;
        topPct = top.c.sharePct;
      }
      return { tc, idx, code, desc, result, topLabel, topPct };
    });
    return { items, total: cases.length, passCount, failCount, pendingCount };
  }, [activeAnalysis?.cases, datasets, dimensions, pointGroups, dimensionsById]);

  // Bidirectional Tolerance Allocation Calculator state (blank = auto-computed gray suggestion)
  const [calcTargetUpper, setCalcTargetUpper] = useState("");
  const [calcTargetLower, setCalcTargetLower] = useState("");
  const [calcTargetSigma, setCalcTargetSigma] = useState(3);
  const [calcStrategy, setCalcStrategy] =
    useState<ToleranceAllocationStrategy>("equal_share");
  const [calcRowUpper, setCalcRowUpper] = useState<Record<string, string>>({});
  const [calcRowLower, setCalcRowLower] = useState<Record<string, string>>({});
  const [calcRowSigmas, setCalcRowSigmas] = useState<Record<string, number>>({});

  const resetCalculator = useCallback(() => {
    setCalcTargetUpper("");
    setCalcTargetLower("");
    setCalcTargetSigma(activeCase?.targetSigma || 3);
    setCalcRowUpper({});
    setCalcRowLower({});
    setCalcRowSigmas({});
  }, [activeCase?.targetSigma]);

  useEffect(() => {
    if (!activeCase) return;
    setCalcTargetUpper("");
    setCalcTargetLower("");
    setCalcTargetSigma(activeCase.targetSigma || 3);
    setCalcRowUpper({});
    setCalcRowLower({});
    setCalcRowSigmas({});
  }, [activeCase?.id]);

  const biAllocResult = useMemo(() => {
    if (!activeCase || !activeResult || activeCase.contributors.length === 0) {
      return null;
    }
    const parsePin = (raw: string | undefined): number | null => {
      if (raw === undefined) return null;
      const trimmed = raw.trim();
      if (!trimmed) return null;
      const n = Number(trimmed);
      return Number.isFinite(n) && n >= 0 ? n : null;
    };
    return solveBidirectionalToleranceAllocation({
      method: activeCase.method,
      modifiedRssFactor: activeCase.modifiedRssFactor,
      strategy: calcStrategy,
      target: {
        upper: parsePin(calcTargetUpper),
        lower: parsePin(calcTargetLower),
        sigma: calcTargetSigma,
      },
      contributors: activeCase.contributors.map((c, idx) => {
        const resolved = activeResult.contributions[idx].resolved;
        return {
          id: c.id,
          sign: resolved.sign,
          sensitivity: resolved.sensitivity,
          meanShift: resolved.meanShift,
          currentUpper: resolved.upperTol,
          currentLower: resolved.lowerTol,
          upper: parsePin(calcRowUpper[c.id]),
          lower: parsePin(calcRowLower[c.id]),
          sigma: calcRowSigmas[c.id] ?? c.manualSigma,
        };
      }),
    });
  }, [
    activeCase,
    activeResult,
    calcTargetUpper,
    calcTargetLower,
    calcTargetSigma,
    calcStrategy,
    calcRowUpper,
    calcRowLower,
    calcRowSigmas,
  ]);

  const methodLabel = useCallback(
    (m: ToleranceAnalysisMethod) => {
      switch (m) {
        case "worst_case":
          return t("simulation.methodWorstCase");
        case "rss":
          return t("simulation.methodRss");
        case "modified_rss":
          return t("simulation.methodModifiedRss");
        case "monte_carlo":
          return t("simulation.methodMonteCarlo");
      }
    },
    [t],
  );

  const distLabel = useCallback(
    (d: ToleranceDistributionType) => {
      switch (d) {
        case "normal":
          return t("simulation.distNormal");
        case "uniform":
          return t("simulation.distUniform");
        case "triangular":
          return t("simulation.distTriangular");
      }
    },
    [t],
  );

  useEffect(() => {
    if (!methodMenuAnchor && !newMenuAnchor && !sourceInfoPopover && !caseContextMenu) return;
    const onDown = (e: MouseEvent) => {
      if ((e.target as HTMLElement | null)?.closest('[data-floating-menu="true"]')) return;
      setMethodMenuAnchor(null);
      setNewMenuAnchor(null);
      setSourceInfoPopover(null);
      setCaseContextMenu(null);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setMethodMenuAnchor(null);
        setNewMenuAnchor(null);
        setSourceInfoPopover(null);
        setCaseContextMenu(null);
      }
    };
    window.addEventListener("mousedown", onDown);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("mousedown", onDown);
      window.removeEventListener("keydown", onKey);
    };
  }, [methodMenuAnchor, newMenuAnchor, sourceInfoPopover, caseContextMenu]);

  useEffect(() => {
    if (!createModalOpen) return;
    const id = window.requestAnimationFrame(() => {
      createInputRef.current?.focus();
      createInputRef.current?.select();
    });
    return () => window.cancelAnimationFrame(id);
  }, [createModalOpen]);

  useEffect(() => {
    if (!renamingStudyId) return;
    const id = window.requestAnimationFrame(() => {
      renameInputRef.current?.focus();
      renameInputRef.current?.select();
    });
    return () => window.cancelAnimationFrame(id);
  }, [renamingStudyId]);

  const startRenameStudy = useCallback((study: ToleranceAnalysis) => {
    setRenamingStudyId(study.id);
    setRenameDraft(study.name);
  }, []);

  const commitRenameStudy = useCallback(
    (study: ToleranceAnalysis) => {
      const trimmed = renameDraft.trim();
      setRenamingStudyId(null);
      if (!trimmed || trimmed === study.name || readOnly) return;
      onUpdateAnalysis({
        ...study,
        name: trimmed,
        updatedAt: new Date().toISOString(),
      });
    },
    [renameDraft, readOnly, onUpdateAnalysis],
  );

  const cancelRenameStudy = useCallback(() => {
    setRenamingStudyId(null);
  }, []);

  const openCreateTaModal = useCallback(() => {
    setNewMenuAnchor(null);
    setCreateNameDraft(`Tolerance Analysis ${partAnalyses.length + 1}`);
    setCreateModalOpen(true);
  }, [partAnalyses.length]);

  const handleConfirmCreateTa = useCallback(() => {
    const trimmed = createNameDraft.trim();
    if (!trimmed) return;
    setCreateModalOpen(false);
    onCreateAnalysis(trimmed);
    setSidebarLevel("cases");
  }, [createNameDraft, onCreateAnalysis]);

  const patchStudy = useCallback(
    (study: ToleranceAnalysis, patch: Partial<ToleranceAnalysis>) => {
      if (readOnly) return;
      onUpdateAnalysis({
        ...study,
        ...patch,
        updatedAt: new Date().toISOString(),
      });
    },
    [readOnly, onUpdateAnalysis],
  );

  const patchActiveCase = useCallback(
    (patch: Partial<ToleranceAnalysisCase>) => {
      if (!activeAnalysis || !activeCase || readOnly) return;
      patchStudy(activeAnalysis, {
        cases: activeAnalysis.cases.map((tc) =>
          tc.id === activeCase.id ? { ...tc, ...patch } : tc,
        ),
      });
    },
    [activeAnalysis, activeCase, readOnly, patchStudy],
  );

  const handleAddCase = useCallback(
    (study: ToleranceAnalysis, presetCase?: ToleranceAnalysisCase) => {
      if (readOnly) return;
      const newCase = presetCase ?? createToleranceAnalysisCase();
      patchStudy(study, { cases: [...(study.cases ?? []), newCase] });
      onSelectAnalysis(study.id);
      setActiveCaseId(newCase.id);
      setSidebarLevel("cases");
    },
    [readOnly, patchStudy, onSelectAnalysis],
  );

  const handleDuplicateCase = useCallback(
    (study: ToleranceAnalysis, tc: ToleranceAnalysisCase) => {
      if (readOnly) return;
      const dup = duplicateToleranceAnalysisCase(tc);
      patchStudy(study, { cases: [...(study.cases ?? []), dup] });
      onSelectAnalysis(study.id);
      setActiveCaseId(dup.id);
    },
    [readOnly, patchStudy, onSelectAnalysis],
  );

  const handleDeleteCase = useCallback(
    async (study: ToleranceAnalysis, tc: ToleranceAnalysisCase, idx: number) => {
      if (readOnly) return;
      const label = tc.targetId?.trim() || tc.description?.trim() || `#${idx + 1}`;
      const ok = await confirmAction(
        t("simulation.deleteCaseConfirmMessage", {
          name: label,
          count: tc.contributors.length,
        }),
        { title: t("simulation.deleteCaseConfirmTitle"), kind: "warning" },
      );
      if (!ok) return;
      const remaining = (study.cases ?? []).filter((c) => c.id !== tc.id);
      patchStudy(study, { cases: remaining });
      if (activeCaseId === tc.id) {
        setActiveCaseId(remaining[0]?.id ?? null);
      }
    },
    [readOnly, t, patchStudy, activeCaseId],
  );

  const patchContributor = useCallback(
    (contribId: string, patch: Partial<ToleranceContributor>) => {
      if (!activeCase || readOnly) return;
      patchActiveCase({
        contributors: activeCase.contributors.map((c) =>
          c.id === contribId ? { ...c, ...patch } : c,
        ),
      });
    },
    [activeCase, readOnly, patchActiveCase],
  );

  const handleAddContributor = useCallback(() => {
    if (!activeCase || readOnly) return;
    const next = createManualContributor(activeCase.contributors.length + 1);
    patchActiveCase({ contributors: [...activeCase.contributors, next] });
  }, [activeCase, readOnly, patchActiveCase]);

  const handleDeleteContributor = useCallback(
    async (contrib: ToleranceContributor, idx: number) => {
      if (!activeCase || readOnly) return;
      const linkedDim = contrib.annotsetRef
        ? dimensionsById.get(contrib.annotsetRef.dimensionId)
        : undefined;
      const label = linkedDim
        ? [getDimensionCode(linkedDim), getDimensionDescription(linkedDim)]
            .filter(Boolean)
            .join(" ")
        : [contrib.code?.trim(), contrib.name?.trim()].filter(Boolean).join(" ") ||
          `#${idx + 1}`;
      const ok = await confirmAction(
        t("simulation.deleteContributorConfirmMessage", { name: label }),
        { title: t("simulation.deleteContributorConfirmTitle"), kind: "warning" },
      );
      if (!ok) return;
      patchActiveCase({
        contributors: activeCase.contributors.filter((c) => c.id !== contrib.id),
      });
    },
    [activeCase, readOnly, dimensionsById, t, patchActiveCase],
  );

  const handleImportDimensions = useCallback(
    (items: ImportableAnnotsetDimension[]) => {
      if (readOnly || items.length === 0) return;
      if (importModalPurpose === "new_case") {
        if (!activeAnalysis) return;
        handleAddCase(activeAnalysis, createCaseFromDimension(items[0]));
        return;
      }
      if (importModalPurpose === "link_target") {
        if (!activeCase) return;
        patchActiveCase(linkCaseToDimension(activeCase, items[0]));
        return;
      }
      if (!activeCase) return;
      const added = items.map(createContributorFromDimension);
      patchActiveCase({ contributors: [...activeCase.contributors, ...added] });
    },
    [
      readOnly,
      importModalPurpose,
      activeAnalysis,
      activeCase,
      handleAddCase,
      patchActiveCase,
    ],
  );

  const handleApplyMeasurements = useCallback(
    (payload: {
      refs: ToleranceMeasurementRef[];
      aggregation: ToleranceMeasurementAggregation;
    }) => {
      if (!measurementPickerState || !activeCase || readOnly) return;
      patchContributor(measurementPickerState.contributorId, {
        taInputMode: "measurement",
        sigmaSource: "measurement",
        measurementRefs: payload.refs,
        measurementRef: payload.refs[0] ?? null,
        measurementAggregation: payload.aggregation,
      });
      setMeasurementPickerState(null);
    },
    [measurementPickerState, activeCase, readOnly, patchContributor],
  );

  const handleDeleteAnalysisClick = useCallback(
    async (ta: ToleranceAnalysis) => {
      if (readOnly) return;
      const totalContribs = (ta.cases ?? []).reduce(
        (sum, c) => sum + c.contributors.length,
        0,
      );
      const ok = await confirmAction(
        t("simulation.deleteConfirmMessage", {
          name: ta.name,
          count: totalContribs,
        }),
        { title: t("simulation.deleteConfirmTitle"), kind: "warning" },
      );
      if (ok) onDeleteAnalysis(ta.id);
    },
    [readOnly, t, onDeleteAnalysis],
  );

  const startRowDrag = useCallback(
    (e: React.PointerEvent, fromIdx: number) => {
      if (readOnly || e.button !== 0) return;
      e.preventDefault();
      dragRowRef.current = { fromIdx, startY: e.clientY, active: false };

      const onMove = (ev: PointerEvent) => {
        const state = dragRowRef.current;
        if (!state) return;
        if (!state.active && Math.abs(ev.clientY - state.startY) >= 5) {
          state.active = true;
        }
        if (!state.active || !tableBodyRef.current) return;
        const rows = Array.from(tableBodyRef.current.querySelectorAll("tr[data-row-idx]"));
        let overIdx = state.fromIdx;
        for (const row of rows) {
          const rect = row.getBoundingClientRect();
          if (ev.clientY >= rect.top && ev.clientY <= rect.bottom) {
            overIdx = Number(row.getAttribute("data-row-idx"));
            break;
          }
        }
        setDragState({ fromIdx: state.fromIdx, overIdx });
      };

      const onUp = () => {
        window.removeEventListener("pointermove", onMove);
        window.removeEventListener("pointerup", onUp);
        window.removeEventListener("pointercancel", onUp);
        const state = dragRowRef.current;
        dragRowRef.current = null;
        setDragState((cur) => {
          if (state?.active && cur && cur.fromIdx !== cur.overIdx && activeCase) {
            const next = [...activeCase.contributors];
            const [moved] = next.splice(cur.fromIdx, 1);
            next.splice(cur.overIdx, 0, moved);
            patchActiveCase({ contributors: next });
          }
          return null;
        });
      };

      window.addEventListener("pointermove", onMove);
      window.addEventListener("pointerup", onUp);
      window.addEventListener("pointercancel", onUp);
    },
    [readOnly, activeCase, patchActiveCase],
  );

  const measurementTarget = useMemo(
    () =>
      measurementPickerState
        ? activeCase?.contributors.find((c) => c.id === measurementPickerState.contributorId) ??
          null
        : null,
    [activeCase, measurementPickerState],
  );

  const handleSidebarWidthChange = useCallback((w: number) => {
    setSidebarWidth(w);
    saveSidebarWidth(SIMULATION_LEFT_SIDEBAR_CONFIG, w);
  }, []);

  const openNewAnalysisMenu = useCallback(
    (e: React.MouseEvent<HTMLElement>) => {
      const rect = e.currentTarget.getBoundingClientRect();
      setNewMenuAnchor({ x: rect.left, y: rect.bottom + 4 });
    },
    [],
  );

  if (!activePart) {
    return (
      <div className="flex h-full w-full items-center justify-center bg-surface-canvas p-6">
        <EmptyState
          size="lg"
          icon={<Network className="h-6 w-6" />}
          title={t("simulation.noActivePartTitle")}
          description={t("simulation.noActivePartDesc")}
          actions={
            <Button variant="primary" size="sm" onClick={onGoToProject}>
              {t("simulation.goToProject")}
            </Button>
          }
        />
      </div>
    );
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col bg-surface-canvas">
      {/* Top Sub-Toolbar (unified with Metrology) */}
      <div className="flex h-10 shrink-0 items-center justify-between border-b border-border-subtle bg-surface-chrome/90 px-3">
        <div className="flex min-w-0 items-center gap-2.5">
          <div className="flex shrink-0 items-center gap-1.5 text-xs font-semibold tracking-wider text-ink-secondary uppercase">
            <Sigma className="h-3.5 w-3.5 text-ink-muted" />
            <span>{t("activity.simulation")}</span>
          </div>

          {activeAnalysis && (
            <div className="flex min-w-0 items-center gap-2 border-l border-border-subtle pl-2.5 text-xs">
              <span className="truncate font-medium text-ink-primary">
                {activeAnalysis.name}
              </span>
              <Badge tone="neutral" className="shrink-0 font-mono text-[10px]">
                TA
              </Badge>
            </div>
          )}
        </div>
      </div>

      <div className="flex min-h-0 flex-1 overflow-hidden">
      {/* Left Sidebar: Metrology-style 2-Level Horizontal Slide Menu */}
      <aside
        style={{ width: sidebarWidth }}
        className="relative flex shrink-0 flex-col border-r border-border-subtle bg-surface-chrome"
      >
        <div className="flex h-full min-h-0 w-full flex-col overflow-clip">
          {(() => {
            const isLevel2 = sidebarLevel === "cases" && Boolean(activeAnalysis);
            const activeCases = activeAnalysis?.cases ?? [];
            return (
              <div
                className={`flex h-full min-h-0 w-[200%] transition-transform duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] ${
                  isLevel2 ? "translate-none" : "-translate-x-1/2"
                }`}
              >
                {/* Level 2 (left slot): Target Dimension Cases inside active TA Study */}
                <div
                  aria-hidden={!isLevel2}
                  inert={!isLevel2}
                  className={`flex h-full min-h-0 w-1/2 shrink-0 flex-col ${
                    isLevel2 ? "" : "pointer-events-none"
                  }`}
                >
                  <div className="flex items-center justify-between gap-2 border-b border-border-subtle bg-surface-canvas/70 px-2.5 py-1.5">
                    <button
                      type="button"
                      onClick={() => setSidebarLevel("studies")}
                      className="inline-flex shrink-0 items-center gap-1 rounded px-1.5 py-0.5 text-[11px] font-medium text-ink-secondary transition-colors hover:bg-surface-raised hover:text-ink-primary"
                    >
                      <ChevronLeft className="h-3.5 w-3.5" />
                      {t("simulation.backToStudies")}
                    </button>
                    {activeAnalysis && (
                      <span
                        title={activeAnalysis.name}
                        className="truncate font-mono text-[10px] text-ink-muted"
                      >
                        {activeAnalysis.name}
                      </span>
                    )}
                  </div>

                  <div className="flex items-center justify-between border-b border-border-subtle px-3 py-2.5">
                    <div className="flex items-center gap-2">
                      <span className="text-xs font-semibold uppercase tracking-wider text-ink-secondary">
                        {t("simulation.casesTitle")}
                      </span>
                      <span className="rounded-full bg-surface-raised px-2 py-0.5 font-mono text-[11px] text-ink-muted">
                        {activeCases.length}
                      </span>
                    </div>
                    {activeAnalysis && !readOnly && (
                      <IconButton
                        variant="ghost"
                        size="xs"
                        aria-label={t("simulation.addCase")}
                        title={t("simulation.addCase")}
                        onClick={() => setAddCaseModalOpen(true)}
                      >
                        <Plus className="h-3.5 w-3.5" />
                      </IconButton>
                    )}
                  </div>

                  {/* Pinned Summary Item */}
                  {activeAnalysis && (
                    <div className="border-b border-border-subtle px-2 py-1.5">
                      <button
                        type="button"
                        onClick={() => setActiveCaseId(SUMMARY_CASE_ID)}
                        className={`flex w-full items-center gap-2 rounded-md border px-2.5 py-2 text-left text-xs transition-colors ${
                          isSummaryView
                            ? "border-blue-500/60 bg-surface-raised font-medium text-ink-primary"
                            : "border-transparent text-ink-secondary hover:bg-surface-canvas"
                        }`}
                      >
                        <BarChart3 className="h-3.5 w-3.5 shrink-0 text-ink-muted" />
                        <span className="min-w-0 flex-1 truncate">
                          {t("simulation.summaryTitle")}
                        </span>
                        <span className="shrink-0 rounded bg-surface-canvas/80 px-1.5 py-0.5 font-mono text-[10px] text-ink-muted">
                          {studyCaseSummaries.passCount}/{studyCaseSummaries.total}
                        </span>
                      </button>
                    </div>
                  )}

                  <div className="min-h-0 flex-1 overflow-y-auto p-2">
                    {!activeAnalysis || activeCases.length === 0 ? (
                      <div className="px-2 py-8 text-center text-xs text-ink-subtle">
                        {t("simulation.noCasesInStudy")}
                      </div>
                    ) : (
                      <div className="space-y-1">
                        {activeCases.map((tc, idx) => {
                          const isSelectedCase = activeCase?.id === tc.id;
                          const summary = computeToleranceAnalysis(
                            tc,
                            datasets,
                            dimensions,
                            pointGroups,
                          ).active;
                          const linkedTarget = tc.targetAnnotsetRef
                            ? dimensionsById.get(tc.targetAnnotsetRef.dimensionId)
                            : undefined;
                          const displayId = linkedTarget
                            ? getDimensionCode(linkedTarget)
                            : tc.targetId?.trim();
                          const displayDesc = linkedTarget
                            ? getDimensionDescription(linkedTarget)
                            : tc.description?.trim();
                          const tolText =
                            tc.contributors.length > 0
                              ? `±${formatNumber(summary.halfTol, 3)} [${formatNumber(summary.min, 2)}~${formatNumber(summary.max, 2)}]`
                              : t("simulation.noContributorsShort");
                          return (
                            <div
                              key={tc.id}
                              role="button"
                              tabIndex={0}
                              onClick={() => setActiveCaseId(tc.id)}
                              onContextMenu={(e) => {
                                if (readOnly) return;
                                e.preventDefault();
                                setCaseContextMenu({
                                  caseId: tc.id,
                                  idx,
                                  x: e.clientX,
                                  y: e.clientY,
                                });
                              }}
                              onKeyDown={(e) => {
                                if (e.key === "Enter" || e.key === " ") {
                                  e.preventDefault();
                                  setActiveCaseId(tc.id);
                                }
                              }}
                              className={`group flex cursor-pointer items-center gap-1.5 rounded-md border px-2.5 py-2 transition-colors ${
                                isSelectedCase
                                  ? "border-blue-500/60 bg-surface-raised text-ink-primary"
                                  : "border-transparent text-ink-secondary hover:bg-surface-canvas"
                              }`}
                            >
                              <div className="min-w-0 flex-1">
                                <div className="flex items-center gap-1.5">
                                  <span
                                    className={`shrink-0 font-mono text-[11px] font-medium ${
                                      displayId ? "text-ink-primary" : "text-ink-subtle"
                                    }`}
                                  >
                                    {displayId || `#${idx + 1}`}
                                  </span>
                                  {displayDesc && (
                                    <span className="min-w-0 flex-1 truncate text-[11px] text-ink-secondary">
                                      {displayDesc}
                                    </span>
                                  )}
                                </div>
                                <div className="mt-0.5 flex items-center gap-1.5 font-mono text-[10px] text-ink-subtle">
                                  <span className="truncate">{tolText}</span>
                                  {summary.pass !== null && (
                                    <span
                                      className={`h-1.5 w-1.5 shrink-0 rounded-full ${
                                        summary.pass ? "bg-emerald-400" : "bg-rose-400"
                                      }`}
                                    />
                                  )}
                                </div>
                              </div>
                              {!readOnly && (
                                <div className="flex shrink-0 items-center gap-0.5 opacity-0 transition-opacity group-hover:opacity-100 focus-within:opacity-100">
                                  <IconButton
                                    size="xs"
                                    variant="ghost"
                                    aria-label={t("simulation.duplicateCase")}
                                    title={t("simulation.duplicateCase")}
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      handleDuplicateCase(activeAnalysis, tc);
                                    }}
                                  >
                                    <Copy className="h-3 w-3" />
                                  </IconButton>
                                  <IconButton
                                    size="xs"
                                    variant="danger"
                                    aria-label={t("simulation.deleteCase")}
                                    title={t("simulation.deleteCase")}
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      void handleDeleteCase(activeAnalysis, tc, idx);
                                    }}
                                  >
                                    <Trash2 className="h-3 w-3" />
                                  </IconButton>
                                </div>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                </div>

                {/* Level 1 (right slot): Simulation Studies list */}
                <div
                  aria-hidden={isLevel2}
                  inert={isLevel2}
                  className={`flex h-full min-h-0 w-1/2 shrink-0 flex-col ${
                    isLevel2 ? "pointer-events-none" : ""
                  }`}
                >
                  <PanelHeader
                    title={t("activity.simulation")}
                    count={partAnalyses.length}
                    subtitle={activePart.name}
                  />

                  <div className="border-b border-border-subtle px-3 py-2">
                    <button
                      type="button"
                      disabled={readOnly}
                      onClick={openNewAnalysisMenu}
                      className="flex w-full items-center justify-center gap-1.5 rounded-md border border-dashed border-border-control bg-surface-canvas/70 px-3 py-2 text-xs font-medium text-ink-primary transition-colors hover:border-ink-subtle hover:bg-surface-raised hover:text-white disabled:cursor-not-allowed disabled:opacity-40"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      <span>{t("simulation.newAnalysis")}</span>
                      <ChevronDown className="h-3 w-3 opacity-80" />
                    </button>
                  </div>

                  <div className="min-h-0 flex-1 overflow-y-auto p-2">
                    {partAnalyses.length === 0 ? (
                      <div className="px-2 py-8 text-center text-xs text-ink-subtle">
                        {t("simulation.emptyListHint")}
                      </div>
                    ) : (
                      <div className="space-y-1">
                        {partAnalyses.map((study) => {
                          const cases = study.cases ?? [];
                          const isActiveStudy = activeAnalysis?.id === study.id;
                          const isRenaming = renamingStudyId === study.id;
                          return (
                            <div
                              key={study.id}
                              role="button"
                              tabIndex={0}
                              onClick={() => {
                                if (isRenaming) return;
                                onSelectAnalysis(study.id);
                                setSidebarLevel("cases");
                              }}
                              onKeyDown={(e) => {
                                if (isRenaming) return;
                                if (e.key === "Enter" || e.key === " ") {
                                  e.preventDefault();
                                  onSelectAnalysis(study.id);
                                  setSidebarLevel("cases");
                                }
                              }}
                              className={`group flex cursor-pointer items-center gap-2 rounded-md border px-2.5 py-2 transition-colors ${
                                isActiveStudy
                                  ? "border-blue-500/50 bg-surface-raised/80 text-ink-primary"
                                  : "border-transparent text-ink-secondary hover:bg-surface-canvas"
                              }`}
                            >
                              <span className="shrink-0 rounded bg-surface-raised px-1.5 py-0.5 font-mono text-[9px] font-semibold text-ink-secondary">
                                TA
                              </span>
                              <div className="min-w-0 flex-1">
                                {isRenaming ? (
                                  <Input
                                    ref={renameInputRef}
                                    surface="on-canvas"
                                    value={renameDraft}
                                    aria-label={t("simulation.renameAnalysis")}
                                    onClick={(e) => e.stopPropagation()}
                                    onChange={(e) => setRenameDraft(e.target.value)}
                                    onBlur={() => commitRenameStudy(study)}
                                    onKeyDown={(e) => {
                                      if (e.nativeEvent.isComposing) return;
                                      e.stopPropagation();
                                      if (e.key === "Enter") {
                                        e.preventDefault();
                                        commitRenameStudy(study);
                                      } else if (e.key === "Escape") {
                                        e.preventDefault();
                                        cancelRenameStudy();
                                      }
                                    }}
                                    className="h-6 w-full px-1.5 text-xs font-medium text-ink-primary"
                                  />
                                ) : (
                                  <div className="truncate text-xs font-medium">
                                    {study.name}
                                  </div>
                                )}
                                <div className="mt-0.5 font-mono text-[10px] text-ink-subtle">
                                  {cases.length} {t("simulation.casesTitle")}
                                </div>
                              </div>
                              {!readOnly && !isRenaming && (
                                <div className="hidden shrink-0 items-center gap-0.5 group-hover:flex">
                                  <IconButton
                                    size="xs"
                                    variant="ghost"
                                    aria-label={t("simulation.renameAnalysis")}
                                    title={t("simulation.renameAnalysis")}
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      startRenameStudy(study);
                                    }}
                                  >
                                    <Pencil className="h-3 w-3" />
                                  </IconButton>
                                  <IconButton
                                    size="xs"
                                    variant="ghost"
                                    aria-label={t("simulation.duplicateAnalysis")}
                                    title={t("simulation.duplicateAnalysis")}
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      onDuplicateAnalysis(study.id);
                                    }}
                                  >
                                    <Copy className="h-3 w-3" />
                                  </IconButton>
                                  <IconButton
                                    size="xs"
                                    variant="danger"
                                    aria-label={t("simulation.deleteAnalysis")}
                                    title={t("simulation.deleteAnalysis")}
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      void handleDeleteAnalysisClick(study);
                                    }}
                                  >
                                    <Trash2 className="h-3 w-3" />
                                  </IconButton>
                                </div>
                              )}
                              {!isRenaming && (
                                <ChevronRight className="h-3.5 w-3.5 shrink-0 text-ink-subtle group-hover:hidden" />
                              )}
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                </div>
              </div>
            );
          })()}
        </div>
      </aside>

      <SidebarResizeHandle
        edge="right"
        width={sidebarWidth}
        minWidth={SIMULATION_LEFT_SIDEBAR_CONFIG.minWidth}
        maxWidth={SIMULATION_LEFT_SIDEBAR_CONFIG.maxWidth}
        defaultWidth={SIMULATION_LEFT_SIDEBAR_CONFIG.defaultWidth}
        onWidthChange={handleSidebarWidthChange}
        ariaLabel={t("simulation.resizeSidebar")}
      />

      {/* Main Content */}
      <main className="flex min-w-0 flex-1 flex-col overflow-hidden">
        {!activeAnalysis ? (
          <div className="flex h-full items-center justify-center p-6">
            <EmptyState
              size="lg"
              icon={<Sigma className="h-6 w-6" />}
              title={t("simulation.noAnalysisTitle")}
              description={t("simulation.noAnalysisDesc")}
              actions={
                !readOnly ? (
                  <Button variant="primary" size="sm" onClick={openCreateTaModal}>
                    <Plus className="mr-1.5 h-3.5 w-3.5" />
                    {t("simulation.newAnalysis")}
                  </Button>
                ) : undefined
              }
            />
          </div>
        ) : isSummaryView ? (
          <div className="min-h-0 flex-1 overflow-y-auto p-4 space-y-4">
            {/* Summary KPI Cards */}
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              <div className="rounded-lg border border-border-subtle bg-surface-chrome/60 px-4 py-3">
                <div className="text-[10px] font-semibold uppercase tracking-wider text-ink-subtle">
                  {t("simulation.summaryTotalCases")}
                </div>
                <div className="mt-1 font-mono text-2xl font-semibold text-ink-primary">
                  {studyCaseSummaries.total}
                </div>
              </div>
              <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/5 px-4 py-3">
                <div className="text-[10px] font-semibold uppercase tracking-wider text-emerald-400">
                  {t("simulation.summaryPassCount")}
                </div>
                <div className="mt-1 font-mono text-2xl font-semibold text-emerald-300">
                  {studyCaseSummaries.passCount}
                </div>
              </div>
              <div className="rounded-lg border border-rose-500/30 bg-rose-500/5 px-4 py-3">
                <div className="text-[10px] font-semibold uppercase tracking-wider text-rose-400">
                  {t("simulation.summaryFailCount")}
                </div>
                <div className="mt-1 font-mono text-2xl font-semibold text-rose-300">
                  {studyCaseSummaries.failCount}
                </div>
              </div>
              <div className="rounded-lg border border-border-subtle bg-surface-chrome/60 px-4 py-3">
                <div className="text-[10px] font-semibold uppercase tracking-wider text-ink-subtle">
                  {t("simulation.summaryPendingCount")}
                </div>
                <div className="mt-1 font-mono text-2xl font-semibold text-ink-secondary">
                  {studyCaseSummaries.pendingCount}
                </div>
              </div>
            </div>

            {/* Study Overview Table */}
            <section className="flex flex-col rounded-lg border border-border-subtle bg-surface-chrome/40">
              <div className="flex items-center justify-between border-b border-border-subtle px-3 py-2">
                <div className="flex items-center gap-2">
                  <BarChart3 className="h-3.5 w-3.5 text-ink-muted" />
                  <h2 className="text-[11px] font-semibold uppercase tracking-wider text-ink-secondary">
                    {activeAnalysis.name} — {t("simulation.summaryTitle")}
                  </h2>
                </div>
                <span className="font-mono text-[10px] text-ink-subtle">
                  {studyCaseSummaries.total} {t("simulation.casesTitle")} · {activeAnalysis.unit}
                </span>
              </div>

              <div className="relative flex min-h-0 flex-col">
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute -top-px right-0 left-0 z-20 h-[3px] border-t border-border-subtle bg-surface-chrome"
                />
                <div className="max-h-[540px] overflow-auto">
                  <table className="w-full min-w-[920px] border-separate border-spacing-0 text-xs">
                    <thead>
                      <tr className="text-[10px] uppercase tracking-wider text-ink-muted">
                        <th className="sticky top-0 z-10 w-10 border-b border-border-subtle bg-surface-chrome px-2 py-2 text-center font-mono">
                          #
                        </th>
                        <th className="sticky top-0 z-10 w-24 border-b border-border-subtle bg-surface-chrome px-2 py-2 text-left font-mono">
                          {t("simulation.targetIdLabel")}
                        </th>
                        <th className="sticky top-0 z-10 min-w-[160px] border-b border-border-subtle bg-surface-chrome px-2 py-2 text-left">
                          {t("simulation.targetDescLabel")}
                        </th>
                        <th className="sticky top-0 z-10 w-24 border-b border-border-subtle bg-surface-chrome px-2 py-2 text-center font-mono">
                          Method
                        </th>
                        <th className="sticky top-0 z-10 w-32 border-b border-border-subtle bg-surface-chrome px-2 py-2 text-right font-mono">
                          {t("simulation.summaryTargetSpec")}
                        </th>
                        <th className="sticky top-0 z-10 w-44 border-b border-border-subtle bg-surface-chrome px-2 py-2 text-right font-mono">
                          {t("simulation.summaryResult")}
                        </th>
                        <th className="sticky top-0 z-10 w-24 border-b border-border-subtle bg-surface-chrome px-2 py-2 text-right font-mono">
                          Cp / Cpk
                        </th>
                        <th className="sticky top-0 z-10 w-20 border-b border-border-subtle bg-surface-chrome px-2 py-2 text-center">
                          {t("simulation.summaryStatus")}
                        </th>
                        <th className="sticky top-0 z-10 w-36 border-b border-border-subtle bg-surface-chrome px-2 py-2 text-left">
                          {t("simulation.summaryTopContributor")}
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {studyCaseSummaries.items.length === 0 ? (
                        <tr>
                          <td
                            colSpan={9}
                            className="border-b border-border-subtle/70 py-8 text-center text-xs text-ink-subtle"
                          >
                            {t("simulation.noCasesInStudy")}
                          </td>
                        </tr>
                      ) : (
                        studyCaseSummaries.items.map(
                          ({ tc, idx, code, desc, result, topLabel, topPct }) => (
                            <tr
                              key={tc.id}
                              onClick={() => setActiveCaseId(tc.id)}
                              className="cursor-pointer transition-colors hover:bg-surface-raised/50"
                            >
                              <td className="border-b border-border-subtle/70 px-2 py-2 text-center font-mono text-[11px] text-ink-subtle">
                                {idx + 1}
                              </td>
                              <td className="border-b border-border-subtle/70 px-2 py-2 font-mono text-xs font-medium text-ink-primary">
                                {code}
                              </td>
                              <td
                                className="max-w-[260px] truncate border-b border-border-subtle/70 px-2 py-2 text-xs text-ink-secondary"
                                title={desc || undefined}
                              >
                                {desc || "—"}
                              </td>
                              <td className="border-b border-border-subtle/70 px-2 py-2 text-center font-mono text-[11px] text-ink-muted">
                                {METHOD_SHORT[tc.method]}
                                {tc.method !== "worst_case" ? ` ${tc.targetSigma}σ` : ""}
                              </td>
                              <td className="border-b border-border-subtle/70 px-2 py-2 text-right font-mono text-[11px] text-ink-muted">
                                {result.lsl !== null && result.usl !== null
                                  ? `[${formatNumber(result.lsl, 3)}, ${formatNumber(result.usl, 3)}]`
                                  : "—"}
                              </td>
                              <td className="border-b border-border-subtle/70 px-2 py-2 text-right font-mono text-[11px] text-ink-primary">
                                {tc.contributors.length > 0
                                  ? `${formatNumber(result.active.mean, 3)} ± ${formatNumber(result.active.halfTol, 3)}`
                                  : "—"}
                              </td>
                              <td className="border-b border-border-subtle/70 px-2 py-2 text-right font-mono text-[11px] text-ink-secondary">
                                {result.active.cp !== null || result.active.cpk !== null
                                  ? `${formatNumber(result.active.cp, 2)} / ${formatNumber(result.active.cpk, 2)}`
                                  : "—"}
                              </td>
                              <td className="border-b border-border-subtle/70 px-2 py-2 text-center">
                                {result.active.pass === true ? (
                                  <Badge tone="active" dot>
                                    PASS
                                  </Badge>
                                ) : result.active.pass === false ? (
                                  <Badge tone="danger" dot>
                                    FAIL
                                  </Badge>
                                ) : (
                                  <span className="font-mono text-[11px] text-ink-subtle">
                                    —
                                  </span>
                                )}
                              </td>
                              <td className="border-b border-border-subtle/70 px-2 py-2 font-mono text-[11px] text-ink-secondary">
                                {tc.contributors.length > 0 ? (
                                  <span className="inline-flex items-center gap-1.5">
                                    <span className="max-w-[90px] truncate">{topLabel}</span>
                                    <span className="text-ink-subtle">
                                      {formatNumber(topPct, 0)}%
                                    </span>
                                  </span>
                                ) : (
                                  "—"
                                )}
                              </td>
                            </tr>
                          ),
                        )
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </section>
          </div>
        ) : !activeCase || !activeResult ? (
          <div className="flex h-full items-center justify-center p-6">
            <EmptyState
              size="lg"
              icon={<Sigma className="h-6 w-6" />}
              title={activeAnalysis.name}
              description={t("simulation.noCasesInStudy")}
              actions={
                !readOnly ? (
                  <Button
                    variant="primary"
                    size="sm"
                    onClick={() => setAddCaseModalOpen(true)}
                  >
                    <Plus className="mr-1.5 h-3.5 w-3.5" />
                    {t("simulation.addCase")}
                  </Button>
                ) : undefined
              }
            />
          </div>
        ) : (
          <>
            {/* Scrollable Body */}
            <div className="min-h-0 flex-1 overflow-y-auto p-4 space-y-4">
              {/* Target Result Summary Card */}
              <section className="rounded-lg border border-border-subtle bg-surface-chrome/60 p-4 space-y-3">
                {/* Row 1: Target Dimension Definition (Single Compact Line) */}
                {(() => {
                  const isTargetLinked = Boolean(activeCase.targetAnnotsetRef);
                  const linkedTargetDim = activeCase.targetAnnotsetRef
                    ? dimensionsById.get(activeCase.targetAnnotsetRef.dimensionId)
                    : undefined;
                  const targetCode = isTargetLinked
                    ? linkedTargetDim
                      ? getDimensionCode(linkedTargetDim)
                      : activeCase.targetId || activeCase.targetAnnotsetRef?.dimensionLabel || "—"
                    : activeCase.targetId ?? "";
                  const targetDesc = isTargetLinked
                    ? linkedTargetDim
                      ? getDimensionDescription(linkedTargetDim) || "—"
                      : activeCase.description || "—"
                    : activeCase.description ?? "";
                  const targetNom = isTargetLinked
                    ? (linkedTargetDim ? linkedTargetDim.nominal : activeCase.targetSpec?.nominal) || "0"
                    : activeCase.targetSpec?.nominal ?? "";
                  const targetUpper = isTargetLinked
                    ? (linkedTargetDim ? linkedTargetDim.upperTol : activeCase.targetSpec?.upperTol) || "0"
                    : activeCase.targetSpec?.upperTol ?? "";
                  const targetLower = isTargetLinked
                    ? (linkedTargetDim ? linkedTargetDim.lowerTol : activeCase.targetSpec?.lowerTol) || "0"
                    : activeCase.targetSpec?.lowerTol ?? "";
                  const targetTooltip = activeCase.targetAnnotsetRef
                    ? `${activeCase.targetAnnotsetRef.partName ?? ""} / ${activeCase.targetAnnotsetRef.annotsetName ?? ""}`
                    : undefined;
                  return (
                <div className="flex flex-wrap items-center gap-2.5 border-b border-border-subtle pb-3 text-xs">
                  <div className="flex shrink-0 items-center gap-1.5 whitespace-nowrap text-ink-muted">
                    <span>{t("simulation.targetIdLabel")}</span>
                    {isTargetLinked ? (
                      <div
                        title={targetTooltip}
                        className="inline-flex h-7 w-24 items-center overflow-hidden rounded border border-border-subtle/70 bg-surface-chrome/40"
                      >
                        <span className="min-w-0 flex-1 truncate px-2 font-mono text-xs text-ink-secondary">
                          {targetCode}
                        </span>
                        <button
                          type="button"
                          aria-label={t("simulation.locateInDrawing")}
                          title={targetTooltip}
                          onClick={(e) => {
                            e.stopPropagation();
                            const rect = e.currentTarget.getBoundingClientRect();
                            setSourceInfoPopover((cur) =>
                              cur?.kind === "target"
                                ? null
                                : { kind: "target", x: rect.left, y: rect.bottom + 4 },
                            );
                          }}
                          className="flex h-full w-6 shrink-0 items-center justify-center border-l border-border-subtle/70 text-ink-muted transition-colors hover:bg-surface-raised hover:text-ink-primary"
                        >
                          <Info className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    ) : (
                      <div className="inline-flex h-7 w-24 items-center overflow-hidden rounded border border-border-control bg-surface-canvas focus-within:border-border-focus">
                        <Input
                          surface="on-canvas"
                          mono
                          disabled={readOnly}
                          value={targetCode}
                          placeholder={t("simulation.targetIdPlaceholder")}
                          aria-label={t("simulation.targetIdLabel")}
                          onChange={(e) => patchActiveCase({ targetId: e.target.value })}
                          className="!h-6 min-w-0 flex-1 !border-0 !bg-transparent px-1.5 text-xs focus:!border-0"
                        />
                        {!readOnly && (
                          <button
                            type="button"
                            aria-label={t("simulation.linkTargetAnnotset")}
                            title={t("simulation.linkTargetAnnotset")}
                            onClick={() => setImportModalPurpose("link_target")}
                            className="flex h-full w-6 shrink-0 items-center justify-center border-l border-border-control text-ink-muted transition-colors hover:bg-surface-raised hover:text-ink-primary"
                          >
                            <Link2 className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                  <div className="flex min-w-[140px] flex-1 items-center gap-1.5 whitespace-nowrap text-ink-muted">
                    <span>{t("simulation.targetDescLabel")}</span>
                    {isTargetLinked ? (
                      <div
                        title={targetDesc !== "—" ? targetDesc : undefined}
                        className="flex h-7 w-full items-center rounded border border-border-subtle/70 bg-surface-chrome/40 px-2 text-xs text-ink-secondary"
                      >
                        <span className="truncate">{targetDesc}</span>
                      </div>
                    ) : (
                      <Input
                        surface="on-canvas"
                        disabled={readOnly}
                        value={targetDesc}
                        title={targetDesc || undefined}
                        placeholder={t("simulation.targetDescPlaceholder")}
                        aria-label={t("simulation.targetDescLabel")}
                        onChange={(e) => patchActiveCase({ description: e.target.value })}
                        className="h-7 w-full text-xs"
                      />
                    )}
                  </div>
                  <div className="flex shrink-0 items-center gap-1.5 whitespace-nowrap font-mono text-ink-muted">
                    <span>Nom</span>
                    {isTargetLinked ? (
                      <div
                        title={targetTooltip}
                        className="flex h-7 w-16 items-center justify-end rounded border border-border-subtle/70 bg-surface-chrome/40 px-2 font-mono text-xs text-ink-secondary select-text"
                      >
                        {targetNom}
                      </div>
                    ) : (
                      <FormulaInput
                        value={targetNom}
                        disabled={readOnly}
                        placeholder="—"
                        ariaLabel={t("simulation.targetNominal")}
                        onCommit={(v) =>
                          patchActiveCase({
                            targetSpec: { ...activeCase.targetSpec, nominal: v },
                          })
                        }
                        className="!w-16"
                      />
                    )}
                  </div>
                  <div className="flex shrink-0 items-center gap-1.5 whitespace-nowrap font-mono text-amber-400">
                    <span>+Tol</span>
                    {isTargetLinked ? (
                      <div
                        title={targetTooltip}
                        className="flex h-7 w-16 items-center justify-end rounded border border-border-subtle/70 bg-surface-chrome/40 px-2 font-mono text-xs text-ink-secondary select-text"
                      >
                        {targetUpper}
                      </div>
                    ) : (
                      <FormulaInput
                        value={targetUpper}
                        disabled={readOnly}
                        placeholder="—"
                        ariaLabel="+Tol"
                        onCommit={(v) =>
                          patchActiveCase({
                            targetSpec: {
                              nominal: activeCase.targetSpec?.nominal ?? "",
                              upperTol: v,
                              lowerTol: activeCase.targetSpec?.lowerTol ?? "",
                            },
                          })
                        }
                        className="!w-16"
                      />
                    )}
                  </div>
                  <div className="flex shrink-0 items-center gap-1.5 whitespace-nowrap font-mono text-amber-400">
                    <span>-Tol</span>
                    {isTargetLinked ? (
                      <div
                        title={targetTooltip}
                        className="flex h-7 w-16 items-center justify-end rounded border border-border-subtle/70 bg-surface-chrome/40 px-2 font-mono text-xs text-ink-secondary select-text"
                      >
                        {targetLower}
                      </div>
                    ) : (
                      <FormulaInput
                        value={targetLower}
                        disabled={readOnly}
                        placeholder="—"
                        ariaLabel="-Tol"
                        onCommit={(v) =>
                          patchActiveCase({
                            targetSpec: {
                              nominal: activeCase.targetSpec?.nominal ?? "",
                              upperTol: activeCase.targetSpec?.upperTol ?? "",
                              lowerTol: v,
                            },
                          })
                        }
                        className="!w-16"
                      />
                    )}
                  </div>
                  <label className="flex shrink-0 items-center gap-1.5 whitespace-nowrap text-ink-muted">
                    <span>{t("simulation.unitLabel")}</span>
                    <Input
                      surface="on-canvas"
                      mono
                      disabled={readOnly}
                      aria-label={t("simulation.unitLabel")}
                      value={activeAnalysis.unit}
                      onChange={(e) => patchStudy(activeAnalysis, { unit: e.target.value })}
                      className="h-7 !w-14 text-center text-xs"
                    />
                  </label>
                </div>
                  );
                })()}

                {/* Row 2: [Method · Sigma/Params] → Result | Detailed KPIs */}
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex flex-wrap items-center gap-2.5">
                    <div className="inline-flex shrink-0 items-center gap-1.5 rounded-md border border-border-subtle bg-surface-canvas/70 px-1.5 py-1">
                      <button
                        type="button"
                        disabled={readOnly}
                        onClick={(e) => {
                          const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
                          setMethodMenuAnchor({ x: rect.left, y: rect.bottom + 4 });
                        }}
                        aria-haspopup="menu"
                        aria-expanded={Boolean(methodMenuAnchor)}
                        className="flex h-6 shrink-0 items-center gap-1 whitespace-nowrap rounded px-2 text-xs font-medium text-ink-primary transition-colors hover:bg-surface-raised disabled:opacity-50"
                      >
                        <span>{methodLabel(activeCase.method)}</span>
                        <ChevronDown className="h-3 w-3 shrink-0 text-ink-muted" />
                      </button>

                      {activeCase.method !== "worst_case" && (
                        <SigmaComboInput
                          value={activeCase.targetSigma}
                          disabled={readOnly}
                          ariaLabel={t("simulation.targetSigma")}
                          onCommit={(n) => patchActiveCase({ targetSigma: n })}
                          compact
                        />
                      )}

                      {activeCase.method === "modified_rss" && (
                        <label className="flex shrink-0 items-center gap-1 whitespace-nowrap text-xs text-ink-muted">
                          <span className="text-ink-subtle">×</span>
                          <FormulaInput
                            value={String(activeCase.modifiedRssFactor)}
                            disabled={readOnly}
                            ariaLabel={t("simulation.modifiedRssFactor")}
                            onCommit={(v) => {
                              const n = Number(v);
                              if (Number.isFinite(n) && n > 0) {
                                patchActiveCase({ modifiedRssFactor: n });
                              }
                            }}
                            className="!h-6 !w-12 text-center"
                          />
                          <span className="font-mono">Cf</span>
                        </label>
                      )}

                      {activeCase.method === "monte_carlo" && (
                        <>
                          <label className="flex shrink-0 items-center gap-1 whitespace-nowrap text-xs text-ink-muted">
                            <span className="font-mono text-ink-subtle">N=</span>
                            <FormulaInput
                              value={String(activeCase.monteCarloSamples)}
                              disabled={readOnly}
                              ariaLabel={t("simulation.monteCarloSamples")}
                              onCommit={(v) => {
                                const n = Math.round(Number(v));
                                if (Number.isFinite(n) && n >= 1000) {
                                  patchActiveCase({ monteCarloSamples: Math.min(200000, n) });
                                }
                              }}
                              className="!h-6 !w-16"
                            />
                          </label>
                          <IconButton
                            size="xs"
                            variant="ghost"
                            disabled={readOnly}
                            aria-label={t("simulation.rerun")}
                            title={t("simulation.rerun")}
                            onClick={() =>
                              patchActiveCase({
                                monteCarloSeed: (activeCase.monteCarloSeed || 1) + 1,
                              })
                            }
                          >
                            <RefreshCw className="h-3 w-3" />
                          </IconButton>
                        </>
                      )}
                    </div>

                    <ArrowRight
                      className="h-4 w-4 shrink-0 text-ink-secondary"
                      aria-hidden="true"
                    />

                    <div className="flex flex-wrap items-baseline gap-3">
                      <div className="font-mono text-xl font-semibold tracking-tight text-ink-primary">
                        {formatNumber(activeResult.active.mean, 4)}{" "}
                        <span className="text-ink-muted">
                          ± {formatNumber(activeResult.active.halfTol, 4)}
                        </span>{" "}
                        <span className="text-sm font-normal text-ink-subtle">
                          {activeAnalysis.unit}
                        </span>
                      </div>
                      <div className="font-mono text-sm text-ink-secondary">
                        [{formatNumber(activeResult.active.min, 4)},{" "}
                        {formatNumber(activeResult.active.max, 4)}]
                      </div>
                      {activeResult.active.pass !== null && (
                        <Badge tone={activeResult.active.pass ? "active" : "danger"} dot>
                          {activeResult.active.pass ? "PASS" : "FAIL"}
                        </Badge>
                      )}
                      {activeResult.hasWarnings && (
                        <Badge tone="warning">{t("simulation.sigmaFallbackWarning")}</Badge>
                      )}
                    </div>
                  </div>

                  {activeResult.active.stdDev !== null && (
                    <div className="flex flex-wrap items-center gap-3.5 font-mono text-xs">
                      <div>
                        <span className="text-ink-subtle">σ_total: </span>
                        <span className="text-ink-primary">
                          {formatNumber(activeResult.active.stdDev, 5)}
                        </span>
                      </div>
                      <div>
                        <span className="text-ink-subtle">Cp: </span>
                        <span className="text-ink-primary">
                          {formatNumber(activeResult.active.cp, 3)}
                        </span>
                      </div>
                      <div>
                        <span className="text-ink-subtle">Cpk: </span>
                        <span className="text-ink-primary">
                          {formatNumber(activeResult.active.cpk, 3)}
                        </span>
                      </div>
                      <div>
                        <span className="text-ink-subtle">
                          {activeCase.method === "monte_carlo"
                            ? t("simulation.simYield")
                            : t("simulation.estYield")}
                          :{" "}
                        </span>
                        <span className="text-ink-primary">
                          {activeResult.active.estYield !== null
                            ? `${(activeResult.active.estYield * 100).toFixed(3)}%`
                            : "—"}
                        </span>
                      </div>
                    </div>
                  )}
                </div>

                {/* Visual Range / Histogram */}
                {activeCase.method === "monte_carlo" ? (
                  <MonteCarloHistogramChart
                    result={activeResult}
                    unit={activeAnalysis.unit}
                    activeLabel={methodLabel(activeCase.method)}
                    title={t("simulation.chartHistogramTitle")}
                    fallbackTitle={t("simulation.chartRangeTitle")}
                  />
                ) : (
                  <ToleranceRangeChart
                    result={activeResult}
                    unit={activeAnalysis.unit}
                    activeLabel={methodLabel(activeCase.method)}
                    title={t("simulation.chartRangeTitle")}
                  />
                )}
              </section>

              {/* Contributors Stackup Table */}
              <section className="flex flex-col rounded-lg border border-border-subtle bg-surface-chrome/40">
                <div className="flex items-center justify-between border-b border-border-subtle px-3 py-2">
                  <div className="flex items-center gap-2">
                    <h2 className="text-[11px] font-semibold uppercase tracking-wider text-ink-secondary">
                      {t("simulation.contributorsTitle")}
                    </h2>
                    <span className="rounded bg-surface-raised px-1.5 py-0.5 font-mono text-[10px] text-ink-subtle">
                      {activeCase.contributors.length}
                    </span>
                  </div>
                </div>

                {/* Sticky Table Contract wrapper */}
                <div className="relative flex min-h-0 flex-col">
                  <div
                    aria-hidden="true"
                    className="pointer-events-none absolute -top-px right-0 left-0 z-20 h-[3px] border-t border-border-subtle bg-surface-chrome"
                  />
                  <div className="max-h-[420px] overflow-auto">
                    <table className="w-full min-w-[1040px] border-separate border-spacing-0 text-xs">
                      <thead>
                        <tr className="text-[10px] uppercase tracking-wider text-ink-muted">
                          <th className="sticky top-0 z-10 w-7 border-b border-border-subtle bg-surface-chrome px-1 py-2 text-center" />
                          <th className="sticky top-0 z-10 w-8 border-b border-border-subtle bg-surface-chrome px-1 py-2 text-center font-mono">
                            #
                          </th>
                          <th className="sticky top-0 z-10 w-12 border-b border-border-subtle bg-surface-chrome px-1 py-2 text-center">
                            {t("simulation.colDir")}
                          </th>
                          <th className="sticky top-0 z-10 w-24 border-b border-border-subtle bg-surface-chrome px-1.5 py-2 text-left font-mono">
                            {t("simulation.colCode")}
                          </th>
                          <th className="sticky top-0 z-10 min-w-[160px] border-b border-border-subtle bg-surface-chrome px-2 py-2 text-left">
                            {t("simulation.colDesc")}
                          </th>
                          <th className="sticky top-0 z-10 w-20 border-b border-border-subtle bg-surface-chrome px-1.5 py-2 text-right font-mono">
                            {t("simulation.colNominal")}
                          </th>
                          <th className="sticky top-0 z-10 w-18 border-b border-border-subtle bg-surface-chrome px-1.5 py-2 text-right font-mono">
                            +Tol
                          </th>
                          <th className="sticky top-0 z-10 w-18 border-b border-border-subtle bg-surface-chrome px-1.5 py-2 text-right font-mono">
                            -Tol
                          </th>
                          <th
                            title={t("simulation.colSensitivityTip")}
                            className="sticky top-0 z-10 w-14 border-b border-border-subtle bg-surface-chrome px-1.5 py-2 text-right font-mono cursor-help"
                          >
                            S
                          </th>
                          <th className="sticky top-0 z-10 w-28 border-b border-l border-border-subtle bg-surface-chrome px-2 py-2 text-left">
                            {t("simulation.colTaMode")}
                          </th>
                          <th className="sticky top-0 z-10 w-24 border-b border-border-subtle bg-surface-chrome px-1.5 py-2 text-right font-mono">
                            {t("simulation.colTolBand")}
                          </th>
                          <th
                            title={t("simulation.colMeanShiftTip")}
                            className="sticky top-0 z-10 w-20 border-b border-border-subtle bg-surface-chrome px-1.5 py-2 text-right font-mono cursor-help"
                          >
                            {t("simulation.colMeanShift")}
                          </th>
                          <th className="sticky top-0 z-10 w-24 border-b border-border-subtle bg-surface-chrome px-1.5 py-2 text-center">
                            {t("simulation.colSigma")}
                          </th>
                          {activeCase.method === "monte_carlo" && (
                            <th className="sticky top-0 z-10 w-24 border-b border-border-subtle bg-surface-chrome px-1.5 py-2 text-center">
                              {t("simulation.colDist")}
                            </th>
                          )}
                          <th className="sticky top-0 z-10 w-8 border-b border-border-subtle bg-surface-chrome px-1 py-2" />
                        </tr>
                      </thead>
                      <tbody ref={tableBodyRef}>
                        {activeCase.contributors.length === 0 ? (
                          <tr>
                            <td
                              colSpan={activeCase.method === "monte_carlo" ? 15 : 14}
                              className="border-b border-border-subtle/70 py-8 text-center text-xs text-ink-subtle"
                            >
                              {t("simulation.emptyContributors")}
                            </td>
                          </tr>
                        ) : (
                          activeCase.contributors.map((c, idx) => {
                            const contrib = activeResult.contributions[idx];
                            const resolved = contrib.resolved;
                            const isDragTarget = dragState && dragState.overIdx === idx;
                            const isAnnotsetLinked = Boolean(c.annotsetRef);
                            const linkedDim = c.annotsetRef
                              ? dimensionsById.get(c.annotsetRef.dimensionId)
                              : undefined;
                            const displayCode = isAnnotsetLinked
                              ? linkedDim
                                ? getDimensionCode(linkedDim)
                                : c.code || c.annotsetRef?.dimensionLabel || "—"
                              : c.code ?? "";
                            const displayDesc = isAnnotsetLinked
                              ? linkedDim
                                ? getDimensionDescription(linkedDim) || "—"
                                : c.name || "—"
                              : c.name;
                            const linkedTooltip = c.annotsetRef
                              ? `${c.annotsetRef.partName ?? ""} / ${c.annotsetRef.annotsetName ?? ""}`
                              : undefined;
                            return (
                              <tr
                                key={c.id}
                                data-row-idx={idx}
                                className={`group transition-colors hover:bg-surface-raised/40 ${
                                  isDragTarget ? "outline outline-1 outline-blue-500" : ""
                                }`}
                              >
                                <td className="border-b border-border-subtle/70 px-1 py-1.5 text-center">
                                  <button
                                    type="button"
                                    disabled={readOnly}
                                    onPointerDown={(e) => startRowDrag(e, idx)}
                                    aria-label={t("simulation.dragReorder")}
                                    className="cursor-grab text-ink-subtle hover:text-ink-primary active:cursor-grabbing disabled:cursor-default"
                                  >
                                    <GripVertical className="h-3.5 w-3.5" />
                                  </button>
                                </td>
                                <td className="border-b border-border-subtle/70 px-1.5 py-1.5 text-center font-mono text-[11px] text-ink-subtle">
                                  {idx + 1}
                                </td>
                                <td className="border-b border-border-subtle/70 px-1.5 py-1.5 text-center">
                                  <button
                                    type="button"
                                    disabled={readOnly}
                                    onClick={() =>
                                      patchContributor(c.id, { sign: c.sign === 1 ? -1 : 1 })
                                    }
                                    aria-label={t("simulation.toggleDirection")}
                                    className={`h-6 w-8 rounded border font-mono text-xs font-semibold transition-colors ${
                                      c.sign === 1
                                        ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-400"
                                        : "border-rose-500/40 bg-rose-500/10 text-rose-400"
                                    }`}
                                  >
                                    {c.sign === 1 ? "+" : "−"}
                                  </button>
                                </td>
                                <td className="border-b border-border-subtle/70 px-1.5 py-1.5">
                                  {isAnnotsetLinked ? (
                                    <div
                                      title={linkedTooltip}
                                      className="inline-flex h-7 w-full items-center overflow-hidden rounded border border-border-subtle/70 bg-surface-chrome/40"
                                    >
                                      <span className="min-w-0 flex-1 truncate px-2 font-mono text-xs text-ink-secondary">
                                        {displayCode}
                                      </span>
                                      <button
                                        type="button"
                                        aria-label={t("simulation.locateInDrawing")}
                                        title={linkedTooltip}
                                        onClick={(e) => {
                                          e.stopPropagation();
                                          const rect = e.currentTarget.getBoundingClientRect();
                                          setSourceInfoPopover((cur) =>
                                            cur?.kind === "contributor" &&
                                            cur.contributorId === c.id
                                              ? null
                                              : {
                                                  kind: "contributor",
                                                  contributorId: c.id,
                                                  x: rect.left,
                                                  y: rect.bottom + 4,
                                                },
                                          );
                                        }}
                                        className="flex h-full w-6 shrink-0 items-center justify-center border-l border-border-subtle/70 text-ink-muted transition-colors hover:bg-surface-raised hover:text-ink-primary"
                                      >
                                        <Info className="h-3.5 w-3.5" />
                                      </button>
                                    </div>
                                  ) : (
                                    <Input
                                      surface="on-canvas"
                                      mono
                                      disabled={readOnly}
                                      value={c.code ?? ""}
                                      placeholder="—"
                                      aria-label={t("simulation.colCode")}
                                      onChange={(e) =>
                                        patchContributor(c.id, { code: e.target.value })
                                      }
                                      className="h-7 w-full text-xs"
                                    />
                                  )}
                                </td>
                                <td className="border-b border-border-subtle/70 px-2 py-1.5">
                                  {isAnnotsetLinked ? (
                                    <div
                                      title={displayDesc !== "—" ? displayDesc : undefined}
                                      className="flex h-7 items-center rounded border border-border-subtle/70 bg-surface-chrome/40 px-2 text-xs text-ink-secondary"
                                    >
                                      <span className="truncate">{displayDesc}</span>
                                    </div>
                                  ) : (
                                    <Input
                                      surface="on-canvas"
                                      disabled={readOnly}
                                      value={c.name}
                                      title={c.name || undefined}
                                      aria-label={t("simulation.colDesc")}
                                      onChange={(e) =>
                                        patchContributor(c.id, { name: e.target.value })
                                      }
                                      className="h-7 w-full text-xs"
                                    />
                                  )}
                                </td>
                                <td className="border-b border-border-subtle/70 px-1.5 py-1.5">
                                  {isAnnotsetLinked ? (
                                    <div
                                      title={linkedTooltip}
                                      className="flex h-7 items-center justify-end rounded border border-border-subtle/70 bg-surface-chrome/40 px-2 font-mono text-xs text-ink-secondary select-text"
                                    >
                                      {(linkedDim ? linkedDim.nominal : c.nominal) || "0"}
                                    </div>
                                  ) : (
                                    <FormulaInput
                                      value={c.nominal}
                                      disabled={readOnly}
                                      ariaLabel={`${c.name} nominal`}
                                      onCommit={(v) => patchContributor(c.id, { nominal: v })}
                                      className="w-full"
                                    />
                                  )}
                                </td>
                                <td className="border-b border-border-subtle/70 px-1.5 py-1.5">
                                  {isAnnotsetLinked ? (
                                    <div
                                      title={linkedTooltip}
                                      className="flex h-7 items-center justify-end rounded border border-border-subtle/70 bg-surface-chrome/40 px-2 font-mono text-xs text-ink-secondary select-text"
                                    >
                                      {(linkedDim ? linkedDim.upperTol : c.upperTol) || "0"}
                                    </div>
                                  ) : (
                                    <FormulaInput
                                      value={c.upperTol}
                                      disabled={readOnly}
                                      ariaLabel={`${c.name} upper tolerance`}
                                      onCommit={(v) => patchContributor(c.id, { upperTol: v })}
                                      className="w-full"
                                    />
                                  )}
                                </td>
                                <td className="border-b border-border-subtle/70 px-1.5 py-1.5">
                                  {isAnnotsetLinked ? (
                                    <div
                                      title={linkedTooltip}
                                      className="flex h-7 items-center justify-end rounded border border-border-subtle/70 bg-surface-chrome/40 px-2 font-mono text-xs text-ink-secondary select-text"
                                    >
                                      {(linkedDim ? linkedDim.lowerTol : c.lowerTol) || "0"}
                                    </div>
                                  ) : (
                                    <FormulaInput
                                      value={c.lowerTol}
                                      disabled={readOnly}
                                      ariaLabel={`${c.name} lower tolerance`}
                                      onCommit={(v) => patchContributor(c.id, { lowerTol: v })}
                                      className="w-full"
                                    />
                                  )}
                                </td>
                                <td className="border-b border-border-subtle/70 px-1.5 py-1.5">
                                  <FormulaInput
                                    value={String(c.sensitivity)}
                                    disabled={readOnly}
                                    ariaLabel={`${c.name} sensitivity`}
                                    onCommit={(v) => {
                                      const n = Number(v);
                                      if (Number.isFinite(n) && n > 0) {
                                        patchContributor(c.id, { sensitivity: n });
                                      }
                                    }}
                                    className="w-full"
                                  />
                                </td>
                                <td className="border-b border-l border-border-subtle/70 px-2 py-1.5">
                                  <div className="inline-flex h-7 w-full items-center overflow-hidden rounded border border-border-control bg-surface-chrome focus-within:border-border-focus">
                                    <select
                                      disabled={readOnly}
                                      value={resolved.taInputMode}
                                      aria-label={t("simulation.colTaMode")}
                                      onChange={(e) => {
                                        const nextMode = e.target.value as ToleranceTaInputMode;
                                        if (nextMode === "measurement") {
                                          if (!isAnnotsetLinked) return;
                                          setMeasurementPickerState({
                                            contributorId: c.id,
                                            previousMode: resolved.taInputMode,
                                          });
                                        } else if (nextMode === "manual") {
                                          patchContributor(c.id, {
                                            taInputMode: "manual",
                                            sigmaSource: "manual",
                                            manualTolBand:
                                              c.manualTolBand ??
                                              String(resolved.effectiveTolBand),
                                          });
                                        } else {
                                          patchContributor(c.id, {
                                            taInputMode: "dimension",
                                            sigmaSource: "manual",
                                          });
                                        }
                                      }}
                                      className="h-full min-w-0 flex-1 bg-transparent px-1.5 text-[11px] text-ink-primary focus:outline-none disabled:opacity-50"
                                    >
                                      <option value="dimension">
                                        {t("simulation.modeDimension")}
                                      </option>
                                      <option value="measurement" disabled={!isAnnotsetLinked}>
                                        {t("simulation.modeMeasurement")}
                                      </option>
                                      <option value="manual">
                                        {t("simulation.modeManual")}
                                      </option>
                                    </select>
                                    {resolved.taInputMode === "measurement" && !readOnly && (
                                      <button
                                        type="button"
                                        onClick={() =>
                                          setMeasurementPickerState({
                                            contributorId: c.id,
                                            previousMode: resolved.taInputMode,
                                          })
                                        }
                                        aria-label={t("simulation.pickMeasurementData")}
                                        title={
                                          resolved.measurementWarning ||
                                          (c.measurementRefs && c.measurementRefs.length > 0
                                            ? `${c.measurementRefs.length} — ${c.measurementRefs
                                                .map((r) => r.datasetName || r.datasetId)
                                                .join(", ")}`
                                            : c.measurementRef
                                              ? c.measurementRef.datasetName ||
                                                c.measurementRef.datasetId
                                              : t("simulation.pickMeasurementData"))
                                        }
                                        className="flex h-full w-6 shrink-0 items-center justify-center border-l border-border-control text-ink-secondary transition-colors hover:bg-surface-raised hover:text-ink-primary"
                                      >
                                        <Ruler className="h-3.5 w-3.5" />
                                      </button>
                                    )}
                                  </div>
                                </td>
                                <td className="border-b border-border-subtle/70 px-1.5 py-1.5">
                                  {resolved.taInputMode === "manual" ? (
                                    <FormulaInput
                                      value={c.manualTolBand ?? String(resolved.effectiveTolBand)}
                                      disabled={readOnly}
                                      ariaLabel={`${c.name} tolerance band`}
                                      onCommit={(v) =>
                                        patchContributor(c.id, { manualTolBand: v })
                                      }
                                      className="w-full"
                                    />
                                  ) : (
                                    <div
                                      title={resolved.measurementWarning || undefined}
                                      className={`flex h-7 items-center justify-end rounded border px-2 font-mono text-xs select-text ${
                                        resolved.taInputMode === "measurement" &&
                                        resolved.sigmaSourceUsed === "measurement"
                                          ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-300"
                                          : resolved.taInputMode === "measurement" &&
                                              resolved.measurementWarning
                                            ? "border-amber-500/40 bg-amber-500/10 text-amber-300"
                                            : "border-border-subtle/70 bg-surface-chrome/40 text-ink-secondary"
                                      }`}
                                    >
                                      {formatNumber(resolved.effectiveTolBand, 4)}
                                    </div>
                                  )}
                                </td>
                                <td className="border-b border-border-subtle/70 px-1.5 py-1.5">
                                  {resolved.taInputMode === "measurement" ? (
                                    <div
                                      title={resolved.measurementWarning || undefined}
                                      className={`flex h-7 items-center justify-end rounded border px-2 font-mono text-xs select-text ${
                                        resolved.sigmaSourceUsed === "measurement"
                                          ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-300"
                                          : "border-amber-500/40 bg-amber-500/10 text-amber-300"
                                      }`}
                                    >
                                      {formatNumber(resolved.meanShift, 3)}
                                    </div>
                                  ) : (
                                    <FormulaInput
                                      value={String(c.meanShift ?? 0)}
                                      disabled={readOnly}
                                      ariaLabel={`${c.name} mean shift`}
                                      onCommit={(v) => {
                                        const n = Number(v);
                                        if (Number.isFinite(n)) {
                                          patchContributor(c.id, {
                                            meanShift: Math.max(0, Math.min(1, n)),
                                          });
                                        }
                                      }}
                                      className="w-full"
                                    />
                                  )}
                                </td>
                                <td className="border-b border-border-subtle/70 px-1.5 py-1.5 text-center">
                                  <SigmaComboInput
                                    value={c.manualSigma}
                                    disabled={readOnly}
                                    ariaLabel={`${c.name} manual sigma`}
                                    onCommit={(n) =>
                                      patchContributor(c.id, { manualSigma: n })
                                    }
                                  />
                                </td>
                                {activeCase.method === "monte_carlo" && (
                                  <td className="border-b border-border-subtle/70 px-1.5 py-1.5 text-center">
                                    <select
                                      disabled={readOnly}
                                      value={c.distribution}
                                      onChange={(e) =>
                                        patchContributor(c.id, {
                                          distribution: e.target.value as ToleranceDistributionType,
                                        })
                                      }
                                      className="h-7 w-full rounded border border-border-control bg-surface-canvas px-1 text-[11px] text-ink-primary"
                                    >
                                      {TOLERANCE_DISTRIBUTIONS.map((d) => (
                                        <option key={d} value={d}>
                                          {distLabel(d)}
                                        </option>
                                      ))}
                                    </select>
                                  </td>
                                )}
                                <td className="border-b border-border-subtle/70 px-1 py-1.5 text-center">
                                  {!readOnly && (
                                    <IconButton
                                      size="xs"
                                      variant="danger"
                                      aria-label={t("simulation.deleteContributor")}
                                      title={t("simulation.deleteContributor")}
                                      onClick={() => void handleDeleteContributor(c, idx)}
                                      className="opacity-0 transition-opacity group-hover:opacity-100 focus:opacity-100"
                                    >
                                      <Trash2 className="h-3 w-3" />
                                    </IconButton>
                                  )}
                                </td>
                              </tr>
                            );
                          })
                        )}
                        {!readOnly && (
                          <tr>
                            <td
                              colSpan={activeCase.method === "monte_carlo" ? 15 : 14}
                              className="px-2 py-2"
                            >
                              <button
                                type="button"
                                onClick={() => setAddContribModalOpen(true)}
                                className="flex h-8 w-full items-center justify-center gap-1.5 rounded-md border border-dashed border-border-control bg-transparent text-xs font-medium text-ink-muted transition-colors hover:border-border-focus hover:bg-surface-raised/50 hover:text-ink-primary"
                              >
                                <Plus className="h-3.5 w-3.5" />
                                <span>{t("simulation.addContributor")}</span>
                              </button>
                            </td>
                          </tr>
                        )}
                      </tbody>
                    </table>
                  </div>
                </div>
              </section>

              {/* Contribution Breakdown Card */}
              {activeResult.contributions.length > 0 && (
                <section className="rounded-lg border border-border-subtle bg-surface-chrome/40 p-4 space-y-2.5">
                  <div className="flex items-center justify-between">
                    <h2 className="text-[11px] font-semibold uppercase tracking-wider text-ink-secondary">
                      {t("simulation.contributionTitle")}
                    </h2>
                    <span className="font-mono text-[10px] text-ink-subtle">
                      {activeCase.method === "worst_case"
                        ? t("simulation.contributionLinear")
                        : t("simulation.contributionVariance")}
                    </span>
                  </div>
                  <div className="space-y-1.5">
                    {activeResult.contributions
                      .map((c, idx) => ({ c, rowNum: idx + 1 }))
                      .sort((a, b) => b.c.sharePct - a.c.sharePct)
                      .map(({ c, rowNum }) => {
                        const raw = activeCase.contributors[rowNum - 1];
                        const linkedDim = raw?.annotsetRef
                          ? dimensionsById.get(raw.annotsetRef.dimensionId)
                          : undefined;
                        const code = linkedDim
                          ? getDimensionCode(linkedDim)
                          : raw?.code?.trim() || "—";
                        const desc = linkedDim
                          ? getDimensionDescription(linkedDim)
                          : raw?.name?.trim() || "";
                        return (
                          <div key={c.id} className="flex items-center gap-3 text-xs">
                            <span className="w-6 shrink-0 text-center font-mono text-[11px] text-ink-subtle">
                              {rowNum}
                            </span>
                            <span
                              className="w-20 shrink-0 truncate font-mono text-[11px] text-ink-primary"
                              title={code !== "—" ? code : undefined}
                            >
                              {code}
                            </span>
                            <span
                              className="min-w-0 flex-1 truncate text-xs text-ink-secondary"
                              title={desc || undefined}
                            >
                              {desc || "—"}
                            </span>
                            <div className="h-2.5 w-40 shrink-0 overflow-hidden rounded-sm bg-surface-raised">
                              <div
                                style={{ width: `${Math.max(0, Math.min(100, c.sharePct))}%` }}
                                className="h-full bg-neutral-300"
                              />
                            </div>
                            <span className="w-14 shrink-0 text-right font-mono text-[11px] text-ink-primary">
                              {formatNumber(c.sharePct, 1)}%
                            </span>
                            <span className="w-18 shrink-0 text-right font-mono text-[10px] text-ink-subtle">
                              {formatSigned(c.resolved.signedSensitivity * c.resolved.halfTol, 3)}
                            </span>
                          </div>
                        );
                      })}
                  </div>
                </section>
              )}

              {/* Unified Bidirectional Tolerance Allocation Calculator Card */}
              {biAllocResult && activeCase.contributors.length > 0 && (
                <section className="rounded-lg border border-border-subtle bg-surface-chrome/40 p-4 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2.5">
                    <div className="flex items-center gap-2">
                      <SlidersHorizontal className="h-3.5 w-3.5 text-ink-muted" />
                      <h2 className="text-[11px] font-semibold uppercase tracking-wider text-ink-secondary">
                        {t("simulation.allocatorTitle")}
                      </h2>
                      <Badge tone="neutral" className="font-mono text-[10px]">
                        {METHOD_SHORT[activeCase.method]}
                      </Badge>
                      <Badge
                        tone={biAllocResult.feasible ? "active" : "danger"}
                        dot
                      >
                        {biAllocResult.feasible
                          ? t("simulation.allocatorFeasible")
                          : `${t("simulation.allocatorOverBudget")} +${formatNumber(biAllocResult.overBudgetBy, 4)}`}
                      </Badge>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <div
                        role="group"
                        className="inline-flex items-center rounded-md border border-border-control bg-surface-canvas p-0.5 text-[11px]"
                      >
                        <button
                          type="button"
                          aria-pressed={calcStrategy === "equal_share"}
                          onClick={() => setCalcStrategy("equal_share")}
                          className={`rounded px-2 py-0.5 transition-colors ${
                            calcStrategy === "equal_share"
                              ? "bg-surface-hover font-medium text-ink-primary"
                              : "text-ink-muted hover:text-ink-secondary"
                          }`}
                        >
                          {t("simulation.allocatorEqualShare")}
                        </button>
                        <button
                          type="button"
                          aria-pressed={calcStrategy === "proportional"}
                          onClick={() => setCalcStrategy("proportional")}
                          className={`rounded px-2 py-0.5 transition-colors ${
                            calcStrategy === "proportional"
                              ? "bg-surface-hover font-medium text-ink-primary"
                              : "text-ink-muted hover:text-ink-secondary"
                          }`}
                        >
                          {t("simulation.allocatorProportional")}
                        </button>
                      </div>

                      <Button
                        variant="ghost"
                        size="xs"
                        onClick={resetCalculator}
                        title={t("simulation.allocatorReset")}
                      >
                        <RotateCcw className="mr-1 h-3 w-3" />
                        {t("simulation.allocatorReset")}
                      </Button>
                    </div>
                  </div>

                  {/* Unified Target + Contributors Table */}
                  <div className="overflow-x-auto">
                    <table className="w-full min-w-[680px] border-separate border-spacing-0 text-xs">
                      <thead>
                        <tr className="text-[10px] uppercase tracking-wider text-ink-muted">
                          <th className="w-20 border-b border-border-subtle px-2 py-1.5 text-center font-mono">
                            #
                          </th>
                          <th className="w-24 border-b border-border-subtle px-1.5 py-1.5 text-left font-mono">
                            {t("simulation.colCode")}
                          </th>
                          <th className="min-w-[160px] border-b border-border-subtle px-2 py-1.5 text-left">
                            {t("simulation.colDesc")}
                          </th>
                          <th className="w-28 border-b border-border-subtle px-1.5 py-1.5 text-right font-mono">
                            +Tol ({activeAnalysis.unit})
                          </th>
                          <th className="w-28 border-b border-border-subtle px-1.5 py-1.5 text-right font-mono">
                            -Tol ({activeAnalysis.unit})
                          </th>
                          {activeCase.method !== "worst_case" && (
                            <th className="w-28 border-b border-border-subtle px-1.5 py-1.5 text-center">
                              {t("simulation.colSigma")}
                            </th>
                          )}
                        </tr>
                      </thead>
                      <tbody>
                        {/* Row 0: Target Dimension Row */}
                        {(() => {
                          const linkedTgt = activeCase.targetAnnotsetRef
                            ? dimensionsById.get(activeCase.targetAnnotsetRef.dimensionId)
                            : undefined;
                          const tgtCode = linkedTgt
                            ? getDimensionCode(linkedTgt)
                            : activeCase.targetId?.trim() || "—";
                          const tgtDesc = linkedTgt
                            ? getDimensionDescription(linkedTgt)
                            : activeCase.description?.trim() || "";
                          const tgtU = biAllocResult.target.upper;
                          const tgtL = biAllocResult.target.lower;
                          return (
                            <tr className="bg-surface-canvas/70">
                              <td className="border-b border-border-subtle px-2 py-2 text-center">
                                <Badge tone="neutral" className="font-mono text-[10px]">
                                  Target
                                </Badge>
                              </td>
                              <td className="border-b border-border-subtle px-1.5 py-2 font-mono text-[11px] font-medium text-ink-primary">
                                {tgtCode}
                              </td>
                              <td
                                className="max-w-[260px] truncate border-b border-border-subtle px-2 py-2 text-xs text-ink-secondary"
                                title={tgtDesc || undefined}
                              >
                                {tgtDesc || "—"}
                              </td>
                              <td className="border-b border-border-subtle px-1.5 py-2">
                                <Input
                                  surface="on-canvas"
                                  mono
                                  value={calcTargetUpper}
                                  placeholder={tgtU !== null ? formatNumber(tgtU, 4) : "—"}
                                  aria-label="Target +Tol"
                                  onChange={(e) => setCalcTargetUpper(e.target.value)}
                                  className={`h-7 w-full text-right text-xs placeholder:text-ink-subtle ${
                                    biAllocResult.target.upperPinned
                                      ? "!border-blue-500/70 text-ink-primary"
                                      : ""
                                  }`}
                                />
                              </td>
                              <td className="border-b border-border-subtle px-1.5 py-2">
                                <Input
                                  surface="on-canvas"
                                  mono
                                  value={calcTargetLower}
                                  placeholder={tgtL !== null ? formatNumber(tgtL, 4) : "—"}
                                  aria-label="Target -Tol"
                                  onChange={(e) => setCalcTargetLower(e.target.value)}
                                  className={`h-7 w-full text-right text-xs placeholder:text-ink-subtle ${
                                    biAllocResult.target.lowerPinned
                                      ? "!border-blue-500/70 text-ink-primary"
                                      : ""
                                  }`}
                                />
                              </td>
                              {activeCase.method !== "worst_case" && (
                                <td className="border-b border-border-subtle px-1.5 py-2 text-center">
                                  <SigmaComboInput
                                    value={calcTargetSigma}
                                    ariaLabel={t("simulation.targetSigma")}
                                    onCommit={(n) => setCalcTargetSigma(n)}
                                    compact
                                  />
                                </td>
                              )}
                            </tr>
                          );
                        })()}

                        {/* Rows 1..N: Contributor Rows */}
                        {activeCase.contributors.map((c, idx) => {
                          const row = biAllocResult.contributors[idx];
                          if (!row) return null;
                          const linkedDim = c.annotsetRef
                            ? dimensionsById.get(c.annotsetRef.dimensionId)
                            : undefined;
                          const code = linkedDim
                            ? getDimensionCode(linkedDim)
                            : c.code?.trim() || "—";
                          const desc = linkedDim
                            ? getDimensionDescription(linkedDim)
                            : c.name?.trim() || "";
                          const upperVal = calcRowUpper[c.id] ?? "";
                          const lowerVal = calcRowLower[c.id] ?? "";
                          const infeasiblePlaceholder =
                            !biAllocResult.feasible && !row.upperPinned && !row.lowerPinned;
                          return (
                            <tr
                              key={c.id}
                              className="transition-colors hover:bg-surface-raised/30"
                            >
                              <td className="border-b border-border-subtle/60 px-2 py-1.5 text-center">
                                <span className="inline-flex items-center gap-1.5 font-mono text-[11px]">
                                  <span className="text-ink-subtle">{idx + 1}</span>
                                  <span
                                    className={
                                      c.sign === 1 ? "text-emerald-400" : "text-rose-400"
                                    }
                                  >
                                    {c.sign === 1 ? "+" : "−"}
                                  </span>
                                </span>
                              </td>
                              <td className="border-b border-border-subtle/60 px-1.5 py-1.5 font-mono text-[11px] text-ink-primary">
                                {code}
                              </td>
                              <td
                                className="max-w-[260px] truncate border-b border-border-subtle/60 px-2 py-1.5 text-xs text-ink-secondary"
                                title={desc || undefined}
                              >
                                {desc || "—"}
                              </td>
                              <td className="border-b border-border-subtle/60 px-1.5 py-1.5">
                                <Input
                                  surface="on-canvas"
                                  mono
                                  value={upperVal}
                                  placeholder={
                                    row.upper !== null ? formatNumber(row.upper, 4) : "—"
                                  }
                                  aria-label={`${code} +Tol`}
                                  onChange={(e) =>
                                    setCalcRowUpper((prev) => ({
                                      ...prev,
                                      [c.id]: e.target.value,
                                    }))
                                  }
                                  className={`h-7 w-full text-right text-xs ${
                                    row.upperPinned
                                      ? "!border-blue-500/70 text-ink-primary"
                                      : infeasiblePlaceholder
                                        ? "placeholder:text-rose-400"
                                        : "placeholder:text-ink-subtle"
                                  }`}
                                />
                              </td>
                              <td className="border-b border-border-subtle/60 px-1.5 py-1.5">
                                <Input
                                  surface="on-canvas"
                                  mono
                                  value={lowerVal}
                                  placeholder={
                                    row.lower !== null ? formatNumber(row.lower, 4) : "—"
                                  }
                                  aria-label={`${code} -Tol`}
                                  onChange={(e) =>
                                    setCalcRowLower((prev) => ({
                                      ...prev,
                                      [c.id]: e.target.value,
                                    }))
                                  }
                                  className={`h-7 w-full text-right text-xs ${
                                    row.lowerPinned
                                      ? "!border-blue-500/70 text-ink-primary"
                                      : infeasiblePlaceholder
                                        ? "placeholder:text-rose-400"
                                        : "placeholder:text-ink-subtle"
                                  }`}
                                />
                              </td>
                              {activeCase.method !== "worst_case" && (
                                <td className="border-b border-border-subtle/60 px-1.5 py-1.5 text-center">
                                  <SigmaComboInput
                                    value={row.sigma}
                                    ariaLabel={`${code} target sigma`}
                                    onCommit={(n) =>
                                      setCalcRowSigmas((prev) => ({
                                        ...prev,
                                        [c.id]: n,
                                      }))
                                    }
                                    compact
                                  />
                                </td>
                              )}
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </section>
              )}
            </div>
          </>
        )}
      </main>

      {/* New Analysis Type Menu */}
      {newMenuAnchor && (
        <FloatingMenu
          x={newMenuAnchor.x}
          y={newMenuAnchor.y}
          role="menu"
          className="min-w-[200px] rounded-md border border-border-control bg-surface-chrome py-1 text-xs text-ink-primary shadow-2xl"
        >
          <button
            type="button"
            role="menuitem"
            onClick={openCreateTaModal}
            className="flex w-full items-center gap-2 px-3 py-1.5 text-left transition-colors hover:bg-surface-hover hover:text-white"
          >
            <Sigma className="h-3.5 w-3.5 text-ink-muted" />
            <span>{t("simulation.typeToleranceAnalysis")}</span>
          </button>
        </FloatingMenu>
      )}

      {/* Create TA Study Modal */}
      <Modal
        open={createModalOpen}
        onClose={() => setCreateModalOpen(false)}
        title={t("simulation.createModalTitle")}
        icon={<Sigma className="h-4 w-4 text-ink-muted" />}
        size="sm"
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            handleConfirmCreateTa();
          }}
        >
          <div className="space-y-4 px-5 py-4">
            <label className="block space-y-1.5">
              <span className="text-xs font-medium text-ink-secondary">
                {t("simulation.createModalNameLabel")}
              </span>
              <Input
                ref={createInputRef}
                surface="on-chrome"
                value={createNameDraft}
                placeholder={t("simulation.createModalNamePlaceholder")}
                onChange={(e) => setCreateNameDraft(e.target.value)}
                className="w-full text-xs"
              />
            </label>
          </div>
          <div className="flex items-center justify-end gap-2 border-t border-border-subtle bg-surface-chrome/60 px-5 py-3">
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={() => setCreateModalOpen(false)}
            >
              {t("common.cancel")}
            </Button>
            <Button
              type="submit"
              variant="primary"
              size="sm"
              disabled={!createNameDraft.trim()}
            >
              {t("simulation.createConfirm")}
            </Button>
          </div>
        </form>
      </Modal>

      {/* Method Selector FloatingMenu */}
      {methodMenuAnchor && activeCase && (
        <FloatingMenu
          x={methodMenuAnchor.x}
          y={methodMenuAnchor.y}
          role="menu"
          className="min-w-[200px] rounded-md border border-border-control bg-surface-chrome py-1 text-xs text-ink-primary shadow-2xl"
        >
          {TOLERANCE_METHODS.map((m) => {
            const active = activeCase.method === m;
            return (
              <button
                key={m}
                type="button"
                role="menuitemradio"
                aria-checked={active}
                onClick={() => {
                  setMethodMenuAnchor(null);
                  patchActiveCase({ method: m });
                }}
                className={`flex w-full items-center justify-between px-3 py-1.5 text-left transition-colors hover:bg-surface-hover ${
                  active ? "bg-surface-raised font-medium text-white" : "text-ink-secondary"
                }`}
              >
                <span>{methodLabel(m)}</span>
                <span className="font-mono text-[10px] text-ink-subtle">
                  {METHOD_SHORT[m]}
                </span>
              </button>
            );
          })}
        </FloatingMenu>
      )}

      {/* Add Contributor Choice Modal */}
      <Modal
        open={addContribModalOpen}
        onClose={() => setAddContribModalOpen(false)}
        title={t("simulation.addContributor")}
        icon={<Plus className="h-4 w-4 text-ink-muted" />}
        size="sm"
      >
        <div className="space-y-2.5 px-5 py-4">
          <button
            type="button"
            onClick={() => {
              setAddContribModalOpen(false);
              setImportModalPurpose("contributors");
            }}
            className="flex w-full items-start gap-3 rounded-lg border border-border-subtle bg-surface-canvas/60 p-3.5 text-left transition-colors hover:border-border-focus hover:bg-surface-raised/60"
          >
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md border border-border-control bg-surface-chrome text-ink-secondary">
              <FilePlus2 className="h-4 w-4" />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block text-xs font-semibold text-ink-primary">
                {t("simulation.importFromAnnotset")}
              </span>
              <span className="mt-0.5 block text-[11px] text-ink-muted">
                {t("simulation.importFromAnnotsetDesc")}
              </span>
            </span>
          </button>

          <button
            type="button"
            onClick={() => {
              setAddContribModalOpen(false);
              handleAddContributor();
            }}
            className="flex w-full items-start gap-3 rounded-lg border border-border-subtle bg-surface-canvas/60 p-3.5 text-left transition-colors hover:border-border-focus hover:bg-surface-raised/60"
          >
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md border border-border-control bg-surface-chrome text-ink-secondary">
              <Plus className="h-4 w-4" />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block text-xs font-semibold text-ink-primary">
                {t("simulation.addContributorManual")}
              </span>
              <span className="mt-0.5 block text-[11px] text-ink-muted">
                {t("simulation.addContributorManualDesc")}
              </span>
            </span>
          </button>
        </div>
        <div className="flex items-center justify-end border-t border-border-subtle bg-surface-chrome/60 px-5 py-3">
          <Button
            variant="secondary"
            size="sm"
            onClick={() => setAddContribModalOpen(false)}
          >
            {t("common.cancel")}
          </Button>
        </div>
      </Modal>

      {/* Add Target Case Choice Modal */}
      <Modal
        open={addCaseModalOpen}
        onClose={() => setAddCaseModalOpen(false)}
        title={t("simulation.addCase")}
        icon={<Plus className="h-4 w-4 text-ink-muted" />}
        size="sm"
      >
        <div className="space-y-2.5 px-5 py-4">
          <button
            type="button"
            onClick={() => {
              setAddCaseModalOpen(false);
              setImportModalPurpose("new_case");
            }}
            className="flex w-full items-start gap-3 rounded-lg border border-border-subtle bg-surface-canvas/60 p-3.5 text-left transition-colors hover:border-border-focus hover:bg-surface-raised/60"
          >
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md border border-border-control bg-surface-chrome text-ink-secondary">
              <FilePlus2 className="h-4 w-4" />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block text-xs font-semibold text-ink-primary">
                {t("simulation.addCaseFromAnnotset")}
              </span>
              <span className="mt-0.5 block text-[11px] text-ink-muted">
                {t("simulation.addCaseFromAnnotsetDesc")}
              </span>
            </span>
          </button>

          <button
            type="button"
            onClick={() => {
              setAddCaseModalOpen(false);
              if (activeAnalysis) handleAddCase(activeAnalysis);
            }}
            className="flex w-full items-start gap-3 rounded-lg border border-border-subtle bg-surface-canvas/60 p-3.5 text-left transition-colors hover:border-border-focus hover:bg-surface-raised/60"
          >
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md border border-border-control bg-surface-chrome text-ink-secondary">
              <Plus className="h-4 w-4" />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block text-xs font-semibold text-ink-primary">
                {t("simulation.addCaseManual")}
              </span>
              <span className="mt-0.5 block text-[11px] text-ink-muted">
                {t("simulation.addCaseManualDesc")}
              </span>
            </span>
          </button>
        </div>
        <div className="flex items-center justify-end border-t border-border-subtle bg-surface-chrome/60 px-5 py-3">
          <Button
            variant="secondary"
            size="sm"
            onClick={() => setAddCaseModalOpen(false)}
          >
            {t("common.cancel")}
          </Button>
        </div>
      </Modal>

      {/* Import from Annotset Modal */}
      <SimulationImportAnnotsetModal
        open={importModalPurpose !== null}
        onClose={() => setImportModalPurpose(null)}
        activePartId={activePart.id}
        parts={parts}
        drawings={drawings}
        dimensions={dimensions}
        onImport={handleImportDimensions}
        selectionMode={
          importModalPurpose === "new_case" || importModalPurpose === "link_target"
            ? "single"
            : "multiple"
        }
        title={
          importModalPurpose === "link_target"
            ? t("simulation.linkTargetAnnotset")
            : importModalPurpose === "new_case"
              ? t("simulation.addCaseFromAnnotset")
              : undefined
        }
      />

      {/* Source Info Popover (integrated `i` button on Annotset-linked code or target) */}
      {sourceInfoPopover && (() => {
        const isTarget = sourceInfoPopover.kind === "target";
        const contrib = !isTarget
          ? activeCase?.contributors.find(
              (item) => item.id === sourceInfoPopover.contributorId,
            )
          : undefined;
        const ref = isTarget ? activeCase?.targetAnnotsetRef : contrib?.annotsetRef;
        if (!ref) return null;
        const linkedDim = dimensionsById.get(ref.dimensionId);
        const code = linkedDim
          ? getDimensionCode(linkedDim)
          : (isTarget ? activeCase?.targetId : contrib?.code) ||
            ref.dimensionLabel ||
            "—";
        const desc = linkedDim
          ? getDimensionDescription(linkedDim)
          : (isTarget ? activeCase?.description : contrib?.name) || "";
        return (
          <FloatingMenu
            x={sourceInfoPopover.x}
            y={sourceInfoPopover.y}
            role="dialog"
            className="w-64 rounded-md border border-border-control bg-surface-chrome p-3 text-xs text-ink-primary shadow-2xl"
          >
            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <span className="font-mono text-xs font-semibold text-ink-primary">
                  {code}
                </span>
                <span className="rounded bg-surface-raised px-1.5 py-0.5 font-mono text-[10px] text-ink-muted">
                  {ref.drawingLabel || "—"}
                </span>
              </div>
              {desc && (
                <div className="text-[11px] leading-snug text-ink-secondary">
                  {desc}
                </div>
              )}
              <div className="space-y-0.5 border-t border-border-subtle pt-1.5 text-[11px] text-ink-muted">
                <div className="flex justify-between gap-2">
                  <span>Part</span>
                  <span className="truncate font-medium text-ink-secondary">
                    {ref.partName || "—"}
                  </span>
                </div>
                <div className="flex justify-between gap-2">
                  <span>Annotset</span>
                  <span className="truncate font-mono text-ink-secondary">
                    {ref.annotsetName || "—"}
                  </span>
                </div>
              </div>
              {onLocateDimensionInDrawing && (
                <Button
                  variant="secondary"
                  size="xs"
                  className="mt-1 w-full justify-center"
                  onClick={() => {
                    setSourceInfoPopover(null);
                    onLocateDimensionInDrawing(
                      ref.partId,
                      ref.drawingId,
                      ref.annotsetId,
                      ref.dimensionId,
                    );
                  }}
                >
                  <Crosshair className="mr-1.5 h-3 w-3" />
                  {t("simulation.locateInDrawing")}
                </Button>
              )}
            </div>
          </FloatingMenu>
        );
      })()}

      {/* Level 2 Target Case Context Menu */}
      {caseContextMenu && activeAnalysis && !readOnly && (() => {
        const tc = activeAnalysis.cases.find(
          (item) => item.id === caseContextMenu.caseId,
        );
        if (!tc) return null;
        return (
          <FloatingMenu
            x={caseContextMenu.x}
            y={caseContextMenu.y}
            role="menu"
            className="min-w-[180px] rounded-md border border-border-control bg-surface-chrome py-1 text-xs text-ink-primary shadow-2xl"
          >
            {!tc.targetAnnotsetRef && (
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setCaseContextMenu(null);
                  setActiveCaseId(tc.id);
                  setImportModalPurpose("link_target");
                }}
                className="flex w-full items-center gap-2 px-3 py-1.5 text-left transition-colors hover:bg-surface-hover hover:text-white"
              >
                <Link2 className="h-3.5 w-3.5 text-ink-muted" />
                <span>{t("simulation.linkTargetAnnotset")}</span>
              </button>
            )}
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                setCaseContextMenu(null);
                handleDuplicateCase(activeAnalysis, tc);
              }}
              className="flex w-full items-center gap-2 px-3 py-1.5 text-left transition-colors hover:bg-surface-hover hover:text-white"
            >
              <Copy className="h-3.5 w-3.5 text-ink-muted" />
              <span>{t("simulation.duplicateCase")}</span>
            </button>
            <div className="my-1 border-t border-border-subtle" />
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                const { idx } = caseContextMenu;
                setCaseContextMenu(null);
                void handleDeleteCase(activeAnalysis, tc, idx);
              }}
              className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-rose-400 transition-colors hover:bg-rose-500/15 hover:text-rose-300"
            >
              <Trash2 className="h-3.5 w-3.5" />
              <span>{t("simulation.deleteCase")}</span>
            </button>
          </FloatingMenu>
        );
      })()}

      {/* Measurement Sigma Picker Modal */}
      <SimulationMeasurementPickerModal
        open={Boolean(measurementPickerState)}
        onClose={() => setMeasurementPickerState(null)}
        annotsetRef={measurementTarget?.annotsetRef ?? null}
        dimensions={dimensions}
        pointGroups={pointGroups}
        datasets={datasets}
        currentRefs={
          measurementTarget?.measurementRefs && measurementTarget.measurementRefs.length > 0
            ? measurementTarget.measurementRefs
            : measurementTarget?.measurementRef
              ? [measurementTarget.measurementRef]
              : []
        }
        currentAggregation={measurementTarget?.measurementAggregation ?? "pooled"}
        onApply={handleApplyMeasurements}
      />
      </div>
    </div>
  );
});

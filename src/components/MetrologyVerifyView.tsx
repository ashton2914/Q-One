import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import {
  Check,
  ChevronDown,
  FlaskConical,
  Pin,
  Plus,
  Settings2,
  Trash2,
  Wrench,
  X,
} from "lucide-react";
import type {
  Dimension,
  MetrologyArrStudy,
  MetrologyChannel,
  MetrologyDesign,
  MetrologyGrrStudy,
  MetrologyVerifyCellValue,
  MetrologyVerifyRow,
  PointGroup,
} from "../types/project";
import { parseClipboardTsv } from "../lib/annotationTable";
import {
  DEFAULT_ARR_SETTINGS,
  DEFAULT_GRR_SETTINGS,
  attributeValueToBoolean,
  buildMetrologyVerifyColumns,
  computeAnovaGrr,
  computeAttributeArr,
  extractToleranceWidth,
  generateVerifyStudyRows,
  getOrCreateArrStudy,
  getOrCreateGrrStudy,
  normalizeAttributeValue,
  updateDesignArrStudy,
  updateDesignGrrStudy,
  type AnovaGrrResult,
  type AttributeArrResult,
  type MsaVerdict,
} from "../lib/metrologyMsa";
import { useI18n } from "../contexts/I18nContext";
import {
  Badge,
  Button,
  EmptyState,
  FloatingMenu,
  IconButton,
  Input,
  Modal,
} from "./ui";

export interface MetrologyVerifyViewProps {
  design: MetrologyDesign;
  allDesigns: readonly MetrologyDesign[];
  allScopedDimensions: readonly Dimension[];
  allDimensions: readonly Dimension[];
  pointGroups: readonly PointGroup[];
  verifyKind: "grr" | "arr";
  channel: MetrologyChannel;
  openSettingsTrigger?: number;
  onChangeChannel: (channel: MetrologyChannel) => void;
  onUpdateDesign: (next: MetrologyDesign) => void;
  onNotify?: (kind: "info" | "error", text: string) => void;
}

type GrrStatKey =
  | "pctGrrTol"
  | "pctGrrTv"
  | "ndc"
  | "pctTolObserved"
  | "pctRepeatValues";

type ArrStatKey =
  | "withinAvgPct"
  | "betweenOperatorsPct"
  | "allVsStandardPct"
  | "fleissKappa"
  | "missRatePct"
  | "falseAlarmRatePct";

const GRR_STAT_KEYS: GrrStatKey[] = [
  "pctGrrTol",
  "pctGrrTv",
  "ndc",
  "pctTolObserved",
  "pctRepeatValues",
];

const ARR_STAT_KEYS: ArrStatKey[] = [
  "withinAvgPct",
  "betweenOperatorsPct",
  "allVsStandardPct",
  "fleissKappa",
  "missRatePct",
  "falseAlarmRatePct",
];

const STAT_ROW_HEIGHT = 28;

function verdictPillClass(verdict: MsaVerdict): string {
  switch (verdict) {
    case "pass":
      return "border-emerald-500/40 bg-emerald-950/60 text-emerald-300";
    case "marginal":
      return "border-amber-500/40 bg-amber-950/60 text-amber-300";
    case "fail":
      return "border-rose-500/40 bg-rose-950/60 text-rose-300";
    case "insufficient":
      return "border-border-subtle bg-surface-canvas text-ink-subtle";
  }
}

export function MetrologyVerifyView({
  design,
  allScopedDimensions,
  allDimensions,
  pointGroups,
  verifyKind,
  channel,
  openSettingsTrigger,
  onChangeChannel,
  onUpdateDesign,
}: MetrologyVerifyViewProps) {
  const { t } = useI18n();
  const outputType = verifyKind === "grr" ? "variable" : "attribute";

  const labCols = useMemo(
    () =>
      buildMetrologyVerifyColumns({
        design,
        allScopedDimensions,
        allDimensions,
        pointGroups,
        channel: "lab",
        outputType,
      }),
    [allDimensions, allScopedDimensions, design, outputType, pointGroups],
  );

  const gageCols = useMemo(
    () =>
      buildMetrologyVerifyColumns({
        design,
        allScopedDimensions,
        allDimensions,
        pointGroups,
        channel: "gage",
        outputType,
      }),
    [allDimensions, allScopedDimensions, design, outputType, pointGroups],
  );

  // Auto-switch to the channel that has columns if active channel has 0
  useEffect(() => {
    if (channel === "lab" && labCols.length === 0 && gageCols.length > 0) {
      onChangeChannel("gage");
    } else if (
      channel === "gage" &&
      gageCols.length === 0 &&
      labCols.length > 0
    ) {
      onChangeChannel("lab");
    }
  }, [channel, gageCols.length, labCols.length, onChangeChannel]);

  const columns = channel === "lab" ? labCols : gageCols;

  const grrStudy: MetrologyGrrStudy = useMemo(
    () => getOrCreateGrrStudy(design, channel),
    [channel, design],
  );
  const arrStudy: MetrologyArrStudy = useMemo(
    () => getOrCreateArrStudy(design, channel),
    [channel, design],
  );

  const rows: MetrologyVerifyRow[] =
    verifyKind === "grr" ? grrStudy.rows : arrStudy.rows;

  const commitRows = (nextRows: MetrologyVerifyRow[]) => {
    if (verifyKind === "grr") {
      onUpdateDesign(
        updateDesignGrrStudy(design, channel, {
          ...grrStudy,
          rows: nextRows,
        }),
      );
    } else {
      onUpdateDesign(
        updateDesignArrStudy(design, channel, {
          ...arrStudy,
          rows: nextRows,
        }),
      );
    }
  };

  // Full per-column MSA results for summary statistics rows & header badges
  const grrResultsMap = useMemo(() => {
    const map = new Map<string, AnovaGrrResult>();
    if (verifyKind !== "grr") return map;
    for (const col of columns) {
      const tol = extractToleranceWidth(col);
      map.set(col.key, computeAnovaGrr(rows, col.key, tol, grrStudy.settings));
    }
    return map;
  }, [columns, grrStudy.settings, rows, verifyKind]);

  const arrResultsMap = useMemo(() => {
    const map = new Map<string, AttributeArrResult>();
    if (verifyKind !== "arr") return map;
    for (const col of columns) {
      map.set(
        col.key,
        computeAttributeArr(rows, arrStudy.standards, col.key, arrStudy.settings),
      );
    }
    return map;
  }, [arrStudy.settings, arrStudy.standards, columns, rows, verifyKind]);

  const colStats = useMemo(() => {
    const map = new Map<string, { verdict: MsaVerdict; label: string }>();
    if (verifyKind === "grr") {
      for (const col of columns) {
        const res = grrResultsMap.get(col.key);
        if (!res) continue;
        const primary = res.pctGrrTol ?? res.pctGrrTv;
        map.set(col.key, {
          verdict: res.verdict,
          label:
            res.verdict === "insufficient" ? "—" : `${primary.toFixed(1)}%`,
        });
      }
    } else {
      for (const col of columns) {
        const res = arrResultsMap.get(col.key);
        if (!res) continue;
        map.set(col.key, {
          verdict: res.verdict,
          label:
            res.verdict === "insufficient"
              ? "—"
              : `${(res.hasStandards ? res.allVsStandardPct : res.betweenOperatorsPct).toFixed(0)}%`,
        });
      }
    }
    return map;
  }, [arrResultsMap, columns, grrResultsMap, verifyKind]);

  const summaryCounts = useMemo(() => {
    let pass = 0;
    let marginal = 0;
    let fail = 0;
    for (const s of colStats.values()) {
      if (s.verdict === "pass") pass += 1;
      else if (s.verdict === "marginal") marginal += 1;
      else if (s.verdict === "fail") fail += 1;
    }
    return { pass, marginal, fail };
  }, [colStats]);

  // Distinct parts for ARR Reference Standard rows inside the grid
  const arrParts = useMemo(() => {
    const seen = new Set<string>();
    const list: string[] = [];
    for (const r of rows) {
      const p = r.part.trim();
      if (p && !seen.has(p)) {
        seen.add(p);
        list.push(p);
      }
    }
    return list;
  }, [rows]);

  // Measure thead height so pinned summary stat rows stick cleanly right below thead
  const theadRef = useRef<HTMLTableSectionElement | null>(null);
  const [headerHeight, setHeaderHeight] = useState(56);
  useLayoutEffect(() => {
    const el = theadRef.current;
    if (!el) return;
    const update = () => {
      const h = el.getBoundingClientRect().height;
      if (h > 0) setHeaderHeight(h);
    };
    update();
    if (typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, [columns.length, verifyKind]);

  const [pinnedStatKeys, setPinnedStatKeys] = useState<string[]>([]);
  const togglePinStat = (key: string) => {
    setPinnedStatKeys((prev) =>
      prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key],
    );
  };

  const activeStatKeys: readonly string[] =
    verifyKind === "grr" ? GRR_STAT_KEYS : ARR_STAT_KEYS;
  const pinnedStatTopOffsetMap = useMemo(() => {
    const map = new Map<string, number>();
    let top = headerHeight;
    for (const key of activeStatKeys) {
      if (pinnedStatKeys.includes(key)) {
        map.set(key, top);
        top += STAT_ROW_HEIGHT;
      }
    }
    return map;
  }, [activeStatKeys, headerHeight, pinnedStatKeys]);

  // ARR Boolean Dropdown Menu State
  const [arrMenu, setArrMenu] = useState<{
    x: number;
    y: number;
    kind: "standard" | "trial";
    part?: string;
    rowIndex?: number;
    colKey: string;
  } | null>(null);

  useEffect(() => {
    if (!arrMenu) return;
    const onPointerDown = () => setArrMenu(null);
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setArrMenu(null);
    };
    window.addEventListener("pointerdown", onPointerDown);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("pointerdown", onPointerDown);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [arrMenu]);

  // Study Settings Modal
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [draftParts, setDraftParts] = useState(10);
  const [draftOperators, setDraftOperators] = useState(3);
  const [draftTrials, setDraftTrials] = useState(3);
  const [draftPassPct, setDraftPassPct] = useState(10);
  const [draftMarginalPct, setDraftMarginalPct] = useState(30);
  const [draftKappa, setDraftKappa] = useState(0.75);
  const [draftMaxMissPct, setDraftMaxMissPct] = useState(2);
  const [draftMaxFalseAlarmPct, setDraftMaxFalseAlarmPct] = useState(5);

  const openSettingsModal = () => {
    if (verifyKind === "grr") {
      setDraftParts(grrStudy.settings.parts);
      setDraftOperators(grrStudy.settings.operators);
      setDraftTrials(grrStudy.settings.trials);
      setDraftPassPct(grrStudy.settings.passThresholdPct);
      setDraftMarginalPct(grrStudy.settings.marginalThresholdPct);
    } else {
      setDraftParts(arrStudy.settings.parts);
      setDraftOperators(arrStudy.settings.operators);
      setDraftTrials(arrStudy.settings.trials);
      setDraftPassPct(arrStudy.settings.passThresholdPct);
      setDraftKappa(arrStudy.settings.kappaThreshold);
      setDraftMaxMissPct(
        arrStudy.settings.maxMissRatePct ?? DEFAULT_ARR_SETTINGS.maxMissRatePct ?? 2,
      );
      setDraftMaxFalseAlarmPct(
        arrStudy.settings.maxFalseAlarmRatePct ??
          DEFAULT_ARR_SETTINGS.maxFalseAlarmRatePct ??
          5,
      );
    }
    setSettingsOpen(true);
  };

  useEffect(() => {
    if (openSettingsTrigger && openSettingsTrigger > 0) {
      openSettingsModal();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [openSettingsTrigger]);

  const handleCellChange = (
    rowIndex: number,
    fieldKey: string,
    val: MetrologyVerifyCellValue | null,
  ) => {
    const nextRows = rows.map((r, idx) => {
      if (idx !== rowIndex) return r;
      if (fieldKey === "__part") return { ...r, part: String(val ?? "") };
      if (fieldKey === "__operator") {
        return { ...r, operator: String(val ?? "") };
      }
      if (fieldKey === "__trial") return { ...r, trial: String(val ?? "") };
      const nextValues = { ...r.values };
      if (val === null || val === "") {
        delete nextValues[fieldKey];
      } else {
        nextValues[fieldKey] = val;
      }
      return { ...r, values: nextValues };
    });
    commitRows(nextRows);
  };

  const handleStandardChange = (
    part: string,
    colKey: string,
    val: boolean | null,
  ) => {
    const prevPart = arrStudy.standards[part] ?? {};
    const nextPart = { ...prevPart };
    if (val === null) {
      delete nextPart[colKey];
    } else {
      nextPart[colKey] = val;
    }
    const nextStandards = { ...arrStudy.standards };
    if (Object.keys(nextPart).length === 0) {
      delete nextStandards[part];
    } else {
      nextStandards[part] = nextPart;
    }
    onUpdateDesign(
      updateDesignArrStudy(design, channel, {
        ...arrStudy,
        standards: nextStandards,
      }),
    );
  };

  const handleAppendRow = () => {
    commitRows([
      ...rows,
      {
        id: `vrow-${Date.now().toString(36)}`,
        part: `P${rows.length + 1}`,
        operator: "Op1",
        trial: "1",
        values: {},
      },
    ]);
  };

  // Multi-cell Excel TSV paste handler starting at (startRow, startColIdx)
  // Note: in ARR mode, visual rowIdx 0..arrParts.length-1 are Reference Standard rows,
  // and trial rows start at visualRowOffset = arrParts.length.
  const visualRefCount = verifyKind === "arr" ? arrParts.length : 0;

  const orderedFieldKeys = useMemo(
    () => ["__part", "__operator", "__trial", ...columns.map((c) => c.key)],
    [columns],
  );

  const handleTrialGridPaste = (
    e: React.ClipboardEvent<HTMLElement>,
    startRowIdx: number,
    startFieldIdx: number,
  ) => {
    const text = e.clipboardData?.getData("text/plain") ?? "";
    if (!text.includes("\t") && !text.includes("\n") && verifyKind !== "arr") {
      return;
    }
    e.preventDefault();
    const matrix = parseClipboardTsv(text);
    if (matrix.length === 0) return;

    const nextRows = rows.map((r) => ({ ...r, values: { ...r.values } }));
    while (nextRows.length < startRowIdx + matrix.length) {
      nextRows.push({
        id: `vrow-${Date.now().toString(36)}-${nextRows.length}`,
        part: `P${nextRows.length + 1}`,
        operator: "Op1",
        trial: "1",
        values: {},
      });
    }

    for (let rOff = 0; rOff < matrix.length; rOff += 1) {
      const targetRow = nextRows[startRowIdx + rOff];
      const cells = matrix[rOff];
      for (let cOff = 0; cOff < cells.length; cOff += 1) {
        const fieldKey = orderedFieldKeys[startFieldIdx + cOff];
        if (!fieldKey) continue;
        const val = cells[cOff].trim();
        if (fieldKey === "__part") targetRow.part = val;
        else if (fieldKey === "__operator") targetRow.operator = val;
        else if (fieldKey === "__trial") targetRow.trial = val;
        else if (verifyKind === "arr") {
          const boolVal = attributeValueToBoolean(val);
          if (boolVal === null) delete targetRow.values[fieldKey];
          else targetRow.values[fieldKey] = boolVal;
        } else {
          targetRow.values[fieldKey] = val;
        }
      }
    }
    commitRows(nextRows);
  };

  const handleStandardPaste = (
    e: React.ClipboardEvent<HTMLElement>,
    startPartIdx: number,
    startFieldIdx: number,
  ) => {
    const text = e.clipboardData?.getData("text/plain") ?? "";
    if (!text) return;
    e.preventDefault();
    const matrix = parseClipboardTsv(text);
    if (matrix.length === 0) return;

    const nextStandards: Record<string, Record<string, MetrologyVerifyCellValue>> =
      { ...arrStudy.standards };
    for (let rOff = 0; rOff < matrix.length; rOff += 1) {
      const part = arrParts[startPartIdx + rOff];
      if (!part) continue;
      const nextPart = { ...(nextStandards[part] ?? {}) };
      const cells = matrix[rOff];
      for (let cOff = 0; cOff < cells.length; cOff += 1) {
        const fieldKey = orderedFieldKeys[startFieldIdx + cOff];
        if (!fieldKey || fieldKey.startsWith("__")) continue;
        const boolVal = attributeValueToBoolean(cells[cOff]);
        if (boolVal === null) delete nextPart[fieldKey];
        else nextPart[fieldKey] = boolVal;
      }
      if (Object.keys(nextPart).length === 0) delete nextStandards[part];
      else nextStandards[part] = nextPart;
    }
    onUpdateDesign(
      updateDesignArrStudy(design, channel, {
        ...arrStudy,
        standards: nextStandards,
      }),
    );
  };

  const totalVisualRows = visualRefCount + rows.length;

  const focusVisualCell = (visualR: number, colIdx: number) => {
    const clampedR = Math.max(0, Math.min(totalVisualRows - 1, visualR));
    const clampedC = Math.max(0, Math.min(orderedFieldKeys.length - 1, colIdx));
    const targetEl = document.querySelector<HTMLElement>(
      `[data-verify-cell="${clampedR}-${clampedC}"]`,
    );
    targetEl?.focus();
    if (targetEl instanceof HTMLInputElement) {
      targetEl.select();
    }
  };

  const handleCellKeyDown = (
    e: React.KeyboardEvent<HTMLInputElement>,
    visualRowIdx: number,
    colIdx: number,
  ) => {
    if (e.nativeEvent.isComposing) return;
    if (e.key === "ArrowDown" || e.key === "Enter") {
      e.preventDefault();
      focusVisualCell(visualRowIdx + 1, colIdx);
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      focusVisualCell(visualRowIdx - 1, colIdx);
    } else if (
      e.key === "ArrowRight" &&
      e.currentTarget.selectionStart === e.currentTarget.value.length
    ) {
      focusVisualCell(visualRowIdx, colIdx + 1);
    } else if (e.key === "ArrowLeft" && e.currentTarget.selectionStart === 0) {
      focusVisualCell(visualRowIdx, colIdx - 1);
    }
  };

  const handleBooleanCellKeyDown = (
    e: React.KeyboardEvent<HTMLDivElement>,
    opts: {
      visualRowIdx: number;
      fieldIdx: number;
      kind: "standard" | "trial";
      part?: string;
      rowIndex?: number;
      colKey: string;
    },
  ) => {
    if (e.nativeEvent.isComposing) return;
    if (e.metaKey || e.ctrlKey || e.altKey) return;

    const commitBool = (val: boolean | null) => {
      if (opts.kind === "standard" && opts.part) {
        handleStandardChange(opts.part, opts.colKey, val);
      } else if (opts.kind === "trial" && opts.rowIndex !== undefined) {
        handleCellChange(opts.rowIndex, opts.colKey, val);
      }
    };

    const k = e.key.toLowerCase();
    if (k === "1" || k === "o" || k === "y") {
      e.preventDefault();
      commitBool(true);
      focusVisualCell(opts.visualRowIdx + 1, opts.fieldIdx);
      return;
    }
    if (k === "0" || k === "n") {
      e.preventDefault();
      commitBool(false);
      focusVisualCell(opts.visualRowIdx + 1, opts.fieldIdx);
      return;
    }
    if (e.key === "Backspace" || e.key === "Delete") {
      e.preventDefault();
      commitBool(null);
      return;
    }
    if (e.key === " ") {
      e.preventDefault();
      const rect = e.currentTarget.getBoundingClientRect();
      setArrMenu({
        x: rect.left,
        y: rect.bottom + 2,
        kind: opts.kind,
        part: opts.part,
        rowIndex: opts.rowIndex,
        colKey: opts.colKey,
      });
      return;
    }
    if (e.key === "ArrowDown" || e.key === "Enter") {
      e.preventDefault();
      focusVisualCell(opts.visualRowIdx + 1, opts.fieldIdx);
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      focusVisualCell(opts.visualRowIdx - 1, opts.fieldIdx);
    } else if (e.key === "ArrowRight") {
      e.preventDefault();
      focusVisualCell(opts.visualRowIdx, opts.fieldIdx + 1);
    } else if (e.key === "ArrowLeft") {
      e.preventDefault();
      focusVisualCell(opts.visualRowIdx, opts.fieldIdx - 1);
    }
  };

  const getGrrStatDisplay = (
    statKey: GrrStatKey,
    res: AnovaGrrResult | undefined,
  ): { text: string; toneClass: string } => {
    if (!res) return { text: "—", toneClass: "text-ink-disabled" };
    const passThr = grrStudy.settings.passThresholdPct;
    const margThr = grrStudy.settings.marginalThresholdPct;
    const ready = res.verdict !== "insufficient";

    switch (statKey) {
      case "pctGrrTol": {
        if (!ready || res.pctGrrTol === null) {
          return { text: "—", toneClass: "text-ink-disabled" };
        }
        const v = res.pctGrrTol;
        return {
          text: `${v.toFixed(1)}%`,
          toneClass:
            v <= passThr
              ? "text-emerald-400"
              : v <= margThr
                ? "text-amber-400"
                : "text-rose-400",
        };
      }
      case "pctGrrTv": {
        if (!ready) return { text: "—", toneClass: "text-ink-disabled" };
        const v = res.pctGrrTv;
        return {
          text: `${v.toFixed(1)}%`,
          toneClass:
            v <= passThr
              ? "text-emerald-400"
              : v <= margThr
                ? "text-amber-400"
                : "text-rose-400",
        };
      }
      case "ndc": {
        if (!ready) return { text: "—", toneClass: "text-ink-disabled" };
        const v = res.ndc;
        return {
          text: String(v),
          toneClass:
            v >= 5
              ? "text-emerald-400"
              : v >= 2
                ? "text-amber-400"
                : "text-rose-400",
        };
      }
      case "pctTolObserved": {
        if (res.pctTolObserved === null) {
          return { text: "—", toneClass: "text-ink-disabled" };
        }
        const v = res.pctTolObserved;
        return {
          text: `${v.toFixed(1)}%`,
          toneClass: v <= 100 ? "text-emerald-400" : "text-rose-400",
        };
      }
      case "pctRepeatValues": {
        if (res.pctRepeatValues === null) {
          return { text: "—", toneClass: "text-ink-disabled" };
        }
        return {
          text: `${res.pctRepeatValues.toFixed(1)}%`,
          toneClass: "text-ink-primary",
        };
      }
    }
  };

  const getArrStatDisplay = (
    statKey: ArrStatKey,
    res: AttributeArrResult | undefined,
  ): { text: string; toneClass: string } => {
    if (!res || res.verdict === "insufficient") {
      return { text: "—", toneClass: "text-ink-disabled" };
    }
    const passThr = arrStudy.settings.passThresholdPct;
    const kappaThr = arrStudy.settings.kappaThreshold;
    const maxMiss =
      arrStudy.settings.maxMissRatePct ?? DEFAULT_ARR_SETTINGS.maxMissRatePct ?? 2;
    const maxFalseAlarm =
      arrStudy.settings.maxFalseAlarmRatePct ??
      DEFAULT_ARR_SETTINGS.maxFalseAlarmRatePct ??
      5;

    const pctTone = (v: number) =>
      v >= passThr
        ? "text-emerald-400"
        : v >= passThr * 0.8
          ? "text-amber-400"
          : "text-rose-400";

    switch (statKey) {
      case "withinAvgPct":
        return {
          text: `${res.withinAvgPct.toFixed(1)}%`,
          toneClass: pctTone(res.withinAvgPct),
        };
      case "betweenOperatorsPct":
        return {
          text: `${res.betweenOperatorsPct.toFixed(1)}%`,
          toneClass: pctTone(res.betweenOperatorsPct),
        };
      case "allVsStandardPct":
        if (!res.hasStandards) {
          return { text: "—", toneClass: "text-ink-disabled" };
        }
        return {
          text: `${res.allVsStandardPct.toFixed(1)}%`,
          toneClass: pctTone(res.allVsStandardPct),
        };
      case "fleissKappa": {
        const k = res.fleissKappa;
        return {
          text: k.toFixed(3),
          toneClass:
            k >= kappaThr
              ? "text-emerald-400"
              : k >= 0.4
                ? "text-amber-400"
                : "text-rose-400",
        };
      }
      case "missRatePct": {
        if (res.missRatePct === null) {
          return { text: "—", toneClass: "text-ink-disabled" };
        }
        const v = res.missRatePct;
        return {
          text: `${v.toFixed(1)}%`,
          toneClass: v <= maxMiss ? "text-emerald-400" : "text-rose-400",
        };
      }
      case "falseAlarmRatePct": {
        if (res.falseAlarmRatePct === null) {
          return { text: "—", toneClass: "text-ink-disabled" };
        }
        const v = res.falseAlarmRatePct;
        return {
          text: `${v.toFixed(1)}%`,
          toneClass: v <= maxFalseAlarm ? "text-emerald-400" : "text-rose-400",
        };
      }
    }
  };

  const getStatLabel = (key: string): string => {
    switch (key) {
      case "pctGrrTol":
        return t("metrology.statGrrPctTol");
      case "pctGrrTv":
        return t("metrology.statGrrPctSv");
      case "ndc":
        return t("metrology.statNdc");
      case "pctTolObserved":
        return t("metrology.statPctTolObserved");
      case "pctRepeatValues":
        return t("metrology.statPctRepeatValues");
      case "withinAvgPct":
        return t("metrology.statArrWithin");
      case "betweenOperatorsPct":
        return t("metrology.statArrBetween");
      case "allVsStandardPct":
        return t("metrology.statArrAllVsStd");
      case "fleissKappa":
        return t("metrology.statArrKappa");
      case "missRatePct":
        return t("metrology.statArrMissRate");
      case "falseAlarmRatePct":
        return t("metrology.statArrFalseAlarm");
      default:
        return key;
    }
  };

  const renderBooleanCell = (opts: {
    visualRowIdx: number;
    fieldIdx: number;
    kind: "standard" | "trial";
    part?: string;
    rowIndex?: number;
    colKey: string;
    rawVal: MetrologyVerifyCellValue | undefined;
  }) => {
    const norm = normalizeAttributeValue(opts.rawVal);
    return (
      <div
        role="button"
        tabIndex={0}
        data-verify-cell={`${opts.visualRowIdx}-${opts.fieldIdx}`}
        onKeyDown={(e) => handleBooleanCellKeyDown(e, opts)}
        onPaste={(e) => {
          if (opts.kind === "standard") {
            handleStandardPaste(e, opts.visualRowIdx, opts.fieldIdx);
          } else if (opts.rowIndex !== undefined) {
            handleTrialGridPaste(e, opts.rowIndex, opts.fieldIdx);
          }
        }}
        onDoubleClick={(e) => {
          const rect = e.currentTarget.getBoundingClientRect();
          setArrMenu({
            x: rect.left,
            y: rect.bottom + 2,
            kind: opts.kind,
            part: opts.part,
            rowIndex: opts.rowIndex,
            colKey: opts.colKey,
          });
        }}
        className="group/bool flex h-7 w-full items-center justify-between gap-1 px-2 font-mono text-xs outline-none focus:bg-surface-raised focus:ring-1 focus:ring-blue-500/60"
      >
        <span
          className={
            norm === "OK"
              ? "font-semibold text-emerald-300"
              : norm === "NG"
                ? "font-semibold text-rose-300"
                : "text-ink-disabled"
          }
        >
          {norm ?? "—"}
        </span>
        <button
          type="button"
          tabIndex={-1}
          aria-label="OK / NG"
          onClick={(e) => {
            e.stopPropagation();
            const cellRect =
              e.currentTarget.parentElement?.getBoundingClientRect();
            const r = cellRect ?? e.currentTarget.getBoundingClientRect();
            setArrMenu({
              x: r.left,
              y: r.bottom + 2,
              kind: opts.kind,
              part: opts.part,
              rowIndex: opts.rowIndex,
              colKey: opts.colKey,
            });
          }}
          className="flex h-4 w-4 shrink-0 items-center justify-center rounded text-ink-subtle opacity-0 transition-opacity group-hover/bool:opacity-100 group-focus/bool:opacity-100 hover:bg-surface-canvas hover:text-ink-primary"
        >
          <ChevronDown className="h-3 w-3" />
        </button>
      </div>
    );
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col bg-surface-canvas">
      {/* Toolbar */}
      <div className="flex h-10 shrink-0 items-center justify-between gap-2 border-b border-border-subtle bg-surface-chrome/70 px-3">
        <div className="flex items-center gap-2">
          {/* Channel Switcher */}
          <div className="flex items-center rounded-md border border-border-subtle bg-surface-canvas p-0.5 text-xs">
            <button
              type="button"
              onClick={() => onChangeChannel("lab")}
              className={`flex items-center gap-1.5 rounded px-2 py-0.5 text-[11px] font-medium transition-colors ${
                channel === "lab"
                  ? "bg-surface-raised text-ink-primary"
                  : "text-ink-muted hover:text-ink-secondary"
              }`}
            >
              <FlaskConical className="h-3 w-3" />
              <span>{t("metrology.channelLab")}</span>
              <span className="font-mono text-[10px] text-ink-subtle">
                {labCols.length}
              </span>
            </button>
            <button
              type="button"
              onClick={() => onChangeChannel("gage")}
              className={`flex items-center gap-1.5 rounded px-2 py-0.5 text-[11px] font-medium transition-colors ${
                channel === "gage"
                  ? "bg-surface-raised text-ink-primary"
                  : "text-ink-muted hover:text-ink-secondary"
              }`}
            >
              <Wrench className="h-3 w-3" />
              <span>{t("metrology.channelGage")}</span>
              <span className="font-mono text-[10px] text-ink-subtle">
                {gageCols.length}
              </span>
            </button>
          </div>

          {columns.length > 0 && (
            <div className="flex items-center gap-1.5 font-mono text-[10px]">
              <Badge tone="active">{summaryCounts.pass} PASS</Badge>
              {summaryCounts.marginal > 0 && (
                <Badge tone="warning">{summaryCounts.marginal} MARG</Badge>
              )}
              {summaryCounts.fail > 0 && (
                <Badge tone="danger">{summaryCounts.fail} FAIL</Badge>
              )}
            </div>
          )}
        </div>

        <div className="flex items-center gap-1.5">
          <Button variant="secondary" size="xs" onClick={openSettingsModal}>
            <Settings2 className="h-3.5 w-3.5" />
            {t("metrology.studySettings")}
          </Button>
        </div>
      </div>

      {/* Empty State when no columns match this channel + outputType */}
      {columns.length === 0 ? (
        <div className="flex flex-1 items-center justify-center p-6">
          <EmptyState
            icon={
              channel === "lab" ? (
                <FlaskConical className="h-6 w-6" />
              ) : (
                <Wrench className="h-6 w-6" />
              )
            }
            title={t("metrology.verifyNoColumnsTitle", {
              kind: verifyKind.toUpperCase(),
              channel:
                channel === "lab"
                  ? t("metrology.channelLab")
                  : t("metrology.channelGage"),
            })}
            description={t("metrology.verifyNoColumnsDescription")}
          />
        </div>
      ) : (
        <div className="relative min-h-0 flex-1">
          <div className="pointer-events-none absolute -top-px right-0 left-0 z-40 h-[3px] bg-surface-chrome" />
          <div className="h-full w-full overflow-auto">
            <table className="w-max min-w-full border-separate border-spacing-0 text-xs">
              <thead ref={theadRef}>
                <tr>
                  <th className="sticky top-0 left-0 z-30 w-10 min-w-10 border-r border-b border-border-subtle bg-surface-chrome px-2 py-2 text-center font-mono text-[10px] text-ink-subtle">
                    #
                  </th>
                  <th className="sticky top-0 left-10 z-30 w-20 min-w-20 border-r border-b border-border-subtle bg-surface-chrome px-2 py-2 text-left font-mono text-[10px] font-semibold text-ink-secondary">
                    {t("metrology.colPart")}
                  </th>
                  <th className="sticky top-0 left-[120px] z-30 w-24 min-w-24 border-r border-b border-border-subtle bg-surface-chrome px-2 py-2 text-left font-mono text-[10px] font-semibold text-ink-secondary">
                    {t("metrology.colOperator")}
                  </th>
                  <th className="sticky top-0 left-[216px] z-30 w-16 min-w-16 border-r border-b border-border-subtle bg-surface-chrome px-2 py-2 text-center font-mono text-[10px] font-semibold text-ink-secondary">
                    {t("metrology.colTrial")}
                  </th>
                  {columns.map((col) => {
                    const stat = colStats.get(col.key);
                    return (
                      <th
                        key={col.key}
                        className="sticky top-0 z-20 min-w-[132px] border-r border-b border-border-subtle bg-surface-chrome px-2.5 py-2 text-left align-top"
                      >
                        <div className="flex items-center justify-between gap-1.5">
                          <span className="font-mono text-[11px] font-semibold text-ink-primary">
                            {col.headerId}
                          </span>
                          {stat && (
                            <span
                              className={`rounded border px-1 py-0.2 font-mono text-[9px] ${verdictPillClass(
                                stat.verdict,
                              )}`}
                            >
                              {stat.label}
                            </span>
                          )}
                        </div>
                        <div className="mt-0.5 truncate text-[10px] font-normal text-ink-muted">
                          {col.dimension.name || col.specPrimary}
                        </div>
                        {(col.specPrimary || col.specSecondary) && (
                          <div className="truncate font-mono text-[10px] font-normal text-ink-subtle">
                            {[col.specPrimary, col.specSecondary]
                              .filter(Boolean)
                              .join(" ")}
                          </div>
                        )}
                      </th>
                    );
                  })}
                  <th className="sticky top-0 z-20 w-9 border-b border-border-subtle bg-surface-chrome px-1 py-2" />
                </tr>
              </thead>

              {/* Measurement-style Summary Statistics Rows */}
              <tbody>
                {activeStatKeys.map((statKey, statIdx) => {
                  const pinnedTop = pinnedStatTopOffsetMap.get(statKey);
                  const isPinned = pinnedTop !== undefined;
                  const isLastStat = statIdx === activeStatKeys.length - 1;
                  const rowBgClass = isPinned
                    ? "bg-[#1a2232]"
                    : "bg-[#19191b] group-hover/stat:bg-[#222226]";
                  const bottomBorderClass = isLastStat
                    ? "border-b-2 border-b-border-control"
                    : "border-b border-b-border-subtle/70";
                  const sectionTag = verifyKind === "grr" ? "GRR" : "ARR";
                  return (
                    <tr key={statKey} className="group/stat">
                      <td
                        style={{
                          height: STAT_ROW_HEIGHT,
                          left: 0,
                          ...(isPinned ? { top: pinnedTop } : {}),
                        }}
                        className={`sticky ${
                          isPinned ? "z-[29]" : "z-10"
                        } box-border ${bottomBorderClass} border-r border-r-border-subtle ${rowBgClass} px-1.5 py-0.5 text-center font-mono text-[10px] text-ink-subtle/75`}
                      >
                        {isPinned ? (
                          <span
                            className="inline-block h-1.5 w-1.5 rounded-full bg-blue-400"
                            aria-hidden="true"
                          />
                        ) : statIdx === 0 ? (
                          "Σ"
                        ) : null}
                      </td>
                      <td
                        colSpan={3}
                        style={{
                          height: STAT_ROW_HEIGHT,
                          left: 40,
                          ...(isPinned ? { top: pinnedTop } : {}),
                        }}
                        className={`sticky ${
                          isPinned ? "z-[29]" : "z-10"
                        } box-border ${bottomBorderClass} border-r border-r-border-control ${rowBgClass} px-2.5 py-1 text-[11px] font-medium text-ink-secondary`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          {statIdx === 0 ? (
                            <span className="shrink-0 font-mono text-[9px] font-semibold tracking-wider text-ink-subtle/75 uppercase">
                              {sectionTag}
                            </span>
                          ) : (
                            <span />
                          )}
                          <div className="ml-auto flex min-w-0 items-center gap-1.5">
                            <button
                              type="button"
                              aria-pressed={isPinned}
                              title={
                                isPinned
                                  ? t("measurement.unpinStatRow")
                                  : t("measurement.pinStatRow")
                              }
                              onClick={() => togglePinStat(statKey)}
                              className={`inline-flex h-4 w-4 shrink-0 items-center justify-center rounded transition-all ${
                                isPinned
                                  ? "text-blue-400 opacity-100 hover:bg-surface-raised"
                                  : "text-ink-subtle opacity-0 group-hover/stat:opacity-75 hover:bg-surface-raised hover:text-ink-primary hover:!opacity-100"
                              }`}
                            >
                              <Pin className="h-3 w-3" />
                            </button>
                            <span className="truncate">
                              {getStatLabel(statKey)}
                            </span>
                          </div>
                        </div>
                      </td>
                      {columns.map((col) => {
                        const disp =
                          verifyKind === "grr"
                            ? getGrrStatDisplay(
                                statKey as GrrStatKey,
                                grrResultsMap.get(col.key),
                              )
                            : getArrStatDisplay(
                                statKey as ArrStatKey,
                                arrResultsMap.get(col.key),
                              );
                        return (
                          <td
                            key={`${col.key}-${statKey}`}
                            style={{
                              height: STAT_ROW_HEIGHT,
                              ...(isPinned ? { top: pinnedTop } : {}),
                            }}
                            className={`${
                              isPinned ? "sticky z-[27]" : ""
                            } box-border ${bottomBorderClass} border-r border-border-subtle ${rowBgClass} px-2.5 py-0.5 text-right font-mono text-[11px] tabular-nums ${disp.toneClass}`}
                          >
                            {disp.text}
                          </td>
                        );
                      })}
                      <td
                        style={{
                          height: STAT_ROW_HEIGHT,
                          ...(isPinned ? { top: pinnedTop } : {}),
                        }}
                        className={`${
                          isPinned ? "sticky z-[27]" : ""
                        } box-border ${bottomBorderClass} ${rowBgClass}`}
                      />
                    </tr>
                  );
                })}
              </tbody>

              {/* Data Rows (ARR Reference Standard rows first, then Op × Trial rows) */}
              <tbody>
                {verifyKind === "arr" &&
                  arrParts.map((part, pIdx) => {
                    const isLastRef = pIdx === arrParts.length - 1;
                    const borderBottom = isLastRef
                      ? "border-b-2 border-b-border-control"
                      : "border-b border-b-border-subtle";
                    return (
                      <tr
                        key={`ref-${part}`}
                        className="group bg-surface-chrome/40 hover:bg-surface-raised/30"
                      >
                        <td
                          className={`sticky left-0 z-10 border-r ${borderBottom} border-border-subtle bg-surface-chrome px-2 py-1 text-center font-mono text-[10px] text-amber-400/90`}
                        >
                          R{pIdx + 1}
                        </td>
                        <td
                          className={`sticky left-10 z-10 border-r ${borderBottom} border-border-subtle bg-surface-chrome px-2 py-1 font-mono text-xs font-medium text-ink-primary`}
                        >
                          {part}
                        </td>
                        <td
                          className={`sticky left-[120px] z-10 border-r ${borderBottom} border-border-subtle bg-surface-chrome px-2 py-1`}
                        >
                          <Badge tone="warning" className="font-mono text-[9px]">
                            {t("metrology.refStandardBadge")}
                          </Badge>
                        </td>
                        <td
                          className={`sticky left-[216px] z-10 border-r ${borderBottom} border-border-subtle bg-surface-chrome px-2 py-1 text-center font-mono text-xs text-ink-disabled`}
                        >
                          —
                        </td>
                        {columns.map((col, cIdx) => {
                          const fieldIdx = cIdx + 3;
                          return (
                            <td
                              key={col.key}
                              className={`border-r ${borderBottom} border-border-subtle p-0`}
                            >
                              {renderBooleanCell({
                                visualRowIdx: pIdx,
                                fieldIdx,
                                kind: "standard",
                                part,
                                colKey: col.key,
                                rawVal: arrStudy.standards[part]?.[col.key],
                              })}
                            </td>
                          );
                        })}
                        <td className={`${borderBottom} border-border-subtle`} />
                      </tr>
                    );
                  })}

                {rows.map((row, rowIdx) => {
                  const visualRowIdx = visualRefCount + rowIdx;
                  return (
                    <tr
                      key={row.id}
                      className="group hover:bg-surface-raised/30"
                    >
                      <td className="sticky left-0 z-10 border-r border-b border-border-subtle bg-surface-chrome px-2 py-1 text-center font-mono text-[10px] text-ink-subtle">
                        {rowIdx + 1}
                      </td>
                      <td className="sticky left-10 z-10 border-r border-b border-border-subtle bg-surface-chrome p-0">
                        <input
                          data-verify-cell={`${visualRowIdx}-0`}
                          value={row.part}
                          onChange={(e) =>
                            handleCellChange(rowIdx, "__part", e.target.value)
                          }
                          onPaste={(e) => handleTrialGridPaste(e, rowIdx, 0)}
                          onKeyDown={(e) =>
                            handleCellKeyDown(e, visualRowIdx, 0)
                          }
                          className="h-7 w-full bg-transparent px-2 font-mono text-xs text-ink-primary outline-none focus:bg-surface-raised focus:ring-1 focus:ring-blue-500/60"
                        />
                      </td>
                      <td className="sticky left-[120px] z-10 border-r border-b border-border-subtle bg-surface-chrome p-0">
                        <input
                          data-verify-cell={`${visualRowIdx}-1`}
                          value={row.operator}
                          onChange={(e) =>
                            handleCellChange(
                              rowIdx,
                              "__operator",
                              e.target.value,
                            )
                          }
                          onPaste={(e) => handleTrialGridPaste(e, rowIdx, 1)}
                          onKeyDown={(e) =>
                            handleCellKeyDown(e, visualRowIdx, 1)
                          }
                          className="h-7 w-full bg-transparent px-2 font-mono text-xs text-ink-primary outline-none focus:bg-surface-raised focus:ring-1 focus:ring-blue-500/60"
                        />
                      </td>
                      <td className="sticky left-[216px] z-10 border-r border-b border-border-subtle bg-surface-chrome p-0">
                        <input
                          data-verify-cell={`${visualRowIdx}-2`}
                          value={row.trial}
                          onChange={(e) =>
                            handleCellChange(rowIdx, "__trial", e.target.value)
                          }
                          onPaste={(e) => handleTrialGridPaste(e, rowIdx, 2)}
                          onKeyDown={(e) =>
                            handleCellKeyDown(e, visualRowIdx, 2)
                          }
                          className="h-7 w-full bg-transparent px-2 text-center font-mono text-xs text-ink-primary outline-none focus:bg-surface-raised focus:ring-1 focus:ring-blue-500/60"
                        />
                      </td>
                      {columns.map((col, cIdx) => {
                        const fieldIdx = cIdx + 3;
                        const rawVal = row.values[col.key];
                        if (verifyKind === "arr") {
                          return (
                            <td
                              key={col.key}
                              className="border-r border-b border-border-subtle p-0"
                            >
                              {renderBooleanCell({
                                visualRowIdx,
                                fieldIdx,
                                kind: "trial",
                                rowIndex: rowIdx,
                                colKey: col.key,
                                rawVal,
                              })}
                            </td>
                          );
                        }
                        const strVal =
                          typeof rawVal === "string"
                            ? rawVal
                            : typeof rawVal === "boolean"
                              ? String(rawVal)
                              : "";
                        return (
                          <td
                            key={col.key}
                            className="border-r border-b border-border-subtle p-0"
                          >
                            <input
                              data-verify-cell={`${visualRowIdx}-${fieldIdx}`}
                              value={strVal}
                              onChange={(e) =>
                                handleCellChange(
                                  rowIdx,
                                  col.key,
                                  e.target.value,
                                )
                              }
                              onPaste={(e) =>
                                handleTrialGridPaste(e, rowIdx, fieldIdx)
                              }
                              onKeyDown={(e) =>
                                handleCellKeyDown(e, visualRowIdx, fieldIdx)
                              }
                              className="h-7 w-full bg-transparent px-2 text-right font-mono text-xs text-ink-primary tabular-nums outline-none focus:bg-surface-raised focus:ring-1 focus:ring-blue-500/60"
                            />
                          </td>
                        );
                      })}
                      <td className="border-b border-border-subtle px-1 text-center">
                        <IconButton
                          variant="danger"
                          size="xs"
                          aria-label={t("common.delete")}
                          onClick={() =>
                            commitRows(rows.filter((_, idx) => idx !== rowIdx))
                          }
                          className="opacity-0 group-hover:opacity-100"
                        >
                          <Trash2 className="h-3 w-3" />
                        </IconButton>
                      </td>
                    </tr>
                  );
                })}
              </tbody>

              {/* Measurement-style Bottom Add-Row Footer */}
              <tfoot>
                <tr className="group/addrow bg-surface-canvas">
                  <td
                    style={{ left: 0 }}
                    className="sticky z-10 h-7 border-r border-b border-border-subtle bg-surface-chrome p-0 text-center transition-colors group-hover/addrow:bg-surface-raised"
                  >
                    <button
                      type="button"
                      onClick={handleAppendRow}
                      title={t("metrology.addVerifyRow")}
                      aria-label={t("metrology.addVerifyRow")}
                      className="inline-flex h-5 w-5 items-center justify-center rounded border border-border-control bg-surface-canvas text-ink-muted transition-colors hover:bg-surface-hover hover:text-ink-primary group-hover/addrow:text-ink-primary"
                    >
                      <Plus className="h-3 w-3" />
                    </button>
                  </td>
                  <td
                    colSpan={3}
                    style={{ left: 40 }}
                    className="sticky z-10 h-7 border-r border-b border-border-subtle bg-surface-chrome p-0 transition-colors group-hover/addrow:bg-surface-raised"
                  >
                    <button
                      type="button"
                      onClick={handleAppendRow}
                      className="flex h-full w-full items-center px-2 text-left text-[11px] text-ink-subtle transition-colors group-hover/addrow:text-ink-secondary"
                    >
                      <span className="truncate">
                        {t("metrology.addVerifyRow")}
                      </span>
                    </button>
                  </td>
                  <td
                    colSpan={columns.length + 1}
                    onClick={handleAppendRow}
                    className="h-7 cursor-pointer border-b border-border-subtle bg-surface-canvas p-0 transition-colors group-hover/addrow:bg-surface-raised/30"
                  />
                </tr>
              </tfoot>
            </table>
          </div>
        </div>
      )}

      {/* ARR OK / NG Dropdown Portal */}
      {arrMenu && (
        <FloatingMenu
          x={arrMenu.x}
          y={arrMenu.y}
          onPointerDown={(e) => e.stopPropagation()}
          className="w-28 rounded-md border border-border-control bg-surface-chrome py-1 shadow-2xl"
        >
          <button
            type="button"
            onClick={() => {
              if (arrMenu.kind === "standard" && arrMenu.part) {
                handleStandardChange(arrMenu.part, arrMenu.colKey, true);
              } else if (
                arrMenu.kind === "trial" &&
                arrMenu.rowIndex !== undefined
              ) {
                handleCellChange(arrMenu.rowIndex, arrMenu.colKey, true);
              }
              setArrMenu(null);
            }}
            className="flex w-full items-center justify-between px-2.5 py-1 text-left font-mono text-xs text-emerald-300 hover:bg-surface-raised"
          >
            <span>OK</span>
            <Check className="h-3 w-3" />
          </button>
          <button
            type="button"
            onClick={() => {
              if (arrMenu.kind === "standard" && arrMenu.part) {
                handleStandardChange(arrMenu.part, arrMenu.colKey, false);
              } else if (
                arrMenu.kind === "trial" &&
                arrMenu.rowIndex !== undefined
              ) {
                handleCellChange(arrMenu.rowIndex, arrMenu.colKey, false);
              }
              setArrMenu(null);
            }}
            className="flex w-full items-center justify-between px-2.5 py-1 text-left font-mono text-xs text-rose-300 hover:bg-surface-raised"
          >
            <span>NG</span>
            <X className="h-3 w-3" />
          </button>
          <div className="my-1 border-t border-border-subtle" />
          <button
            type="button"
            onClick={() => {
              if (arrMenu.kind === "standard" && arrMenu.part) {
                handleStandardChange(arrMenu.part, arrMenu.colKey, null);
              } else if (
                arrMenu.kind === "trial" &&
                arrMenu.rowIndex !== undefined
              ) {
                handleCellChange(arrMenu.rowIndex, arrMenu.colKey, null);
              }
              setArrMenu(null);
            }}
            className="flex w-full items-center px-2.5 py-1 text-left text-xs text-ink-muted hover:bg-surface-raised hover:text-ink-primary"
          >
            {t("metrology.clearValue")}
          </button>
        </FloatingMenu>
      )}

      {/* Study Settings Modal (Distinct for GRR vs ARR) */}
      <Modal
        open={settingsOpen}
        onClose={() => setSettingsOpen(false)}
        title={
          verifyKind === "grr"
            ? t("metrology.studySettingsGrrTitle")
            : t("metrology.studySettingsArrTitle")
        }
        icon={<Settings2 className="h-4 w-4 text-ink-muted" />}
        size="sm"
      >
        <div className="flex flex-col gap-3 p-4">
          <div className="grid grid-cols-3 gap-2.5">
            <label className="flex flex-col gap-1">
              <span className="text-[11px] text-ink-muted">
                {t("metrology.settingParts")}
              </span>
              <Input
                type="number"
                min={2}
                max={200}
                surface="on-chrome"
                value={draftParts}
                onChange={(e) => setDraftParts(Number(e.target.value) || 2)}
                className="font-mono"
              />
            </label>
            <label className="flex flex-col gap-1">
              <span className="text-[11px] text-ink-muted">
                {verifyKind === "grr"
                  ? t("metrology.settingOperators")
                  : t("metrology.settingAppraisers")}
              </span>
              <Input
                type="number"
                min={2}
                max={20}
                surface="on-chrome"
                value={draftOperators}
                onChange={(e) => setDraftOperators(Number(e.target.value) || 2)}
                className="font-mono"
              />
            </label>
            <label className="flex flex-col gap-1">
              <span className="text-[11px] text-ink-muted">
                {t("metrology.settingTrials")}
              </span>
              <Input
                type="number"
                min={2}
                max={20}
                surface="on-chrome"
                value={draftTrials}
                onChange={(e) => setDraftTrials(Number(e.target.value) || 2)}
                className="font-mono"
              />
            </label>
          </div>

          {verifyKind === "grr" ? (
            <div className="grid grid-cols-2 gap-2.5">
              <label className="flex flex-col gap-1">
                <span className="text-[11px] text-ink-muted">
                  {t("metrology.settingPassPct")}
                </span>
                <Input
                  type="number"
                  step="1"
                  surface="on-chrome"
                  value={draftPassPct}
                  onChange={(e) => setDraftPassPct(Number(e.target.value) || 10)}
                  className="font-mono"
                />
              </label>
              <label className="flex flex-col gap-1">
                <span className="text-[11px] text-ink-muted">
                  {t("metrology.settingMarginalPct")}
                </span>
                <Input
                  type="number"
                  step="1"
                  surface="on-chrome"
                  value={draftMarginalPct}
                  onChange={(e) =>
                    setDraftMarginalPct(Number(e.target.value) || 30)
                  }
                  className="font-mono"
                />
              </label>
            </div>
          ) : (
            <div className="grid grid-cols-2 gap-2.5">
              <label className="flex flex-col gap-1">
                <span className="text-[11px] text-ink-muted">
                  {t("metrology.settingArrPassPct")}
                </span>
                <Input
                  type="number"
                  step="1"
                  surface="on-chrome"
                  value={draftPassPct}
                  onChange={(e) => setDraftPassPct(Number(e.target.value) || 90)}
                  className="font-mono"
                />
              </label>
              <label className="flex flex-col gap-1">
                <span className="text-[11px] text-ink-muted">
                  {t("metrology.settingKappaThreshold")}
                </span>
                <Input
                  type="number"
                  step="0.05"
                  surface="on-chrome"
                  value={draftKappa}
                  onChange={(e) => setDraftKappa(Number(e.target.value) || 0.75)}
                  className="font-mono"
                />
              </label>
              <label className="flex flex-col gap-1">
                <span className="text-[11px] text-ink-muted">
                  {t("metrology.settingMaxMissRatePct")}
                </span>
                <Input
                  type="number"
                  step="0.5"
                  min={0}
                  max={100}
                  surface="on-chrome"
                  value={draftMaxMissPct}
                  onChange={(e) =>
                    setDraftMaxMissPct(Math.max(0, Number(e.target.value) || 0))
                  }
                  className="font-mono"
                />
              </label>
              <label className="flex flex-col gap-1">
                <span className="text-[11px] text-ink-muted">
                  {t("metrology.settingMaxFalseAlarmRatePct")}
                </span>
                <Input
                  type="number"
                  step="0.5"
                  min={0}
                  max={100}
                  surface="on-chrome"
                  value={draftMaxFalseAlarmPct}
                  onChange={(e) =>
                    setDraftMaxFalseAlarmPct(
                      Math.max(0, Number(e.target.value) || 0),
                    )
                  }
                  className="font-mono"
                />
              </label>
            </div>
          )}

          <div className="mt-2 flex justify-end gap-2">
            <Button
              variant="secondary"
              size="sm"
              onClick={() => setSettingsOpen(false)}
            >
              {t("common.cancel")}
            </Button>
            <Button
              variant="primary"
              size="sm"
              onClick={() => {
                if (verifyKind === "grr") {
                  const nextSettings = {
                    ...DEFAULT_GRR_SETTINGS,
                    ...grrStudy.settings,
                    parts: draftParts,
                    operators: draftOperators,
                    trials: draftTrials,
                    passThresholdPct: draftPassPct,
                    marginalThresholdPct: draftMarginalPct,
                  };
                  const nextRows = generateVerifyStudyRows(
                    nextSettings,
                    grrStudy.rows,
                  );
                  onUpdateDesign(
                    updateDesignGrrStudy(design, channel, {
                      settings: nextSettings,
                      rows: nextRows,
                    }),
                  );
                } else {
                  const nextSettings = {
                    ...DEFAULT_ARR_SETTINGS,
                    ...arrStudy.settings,
                    parts: draftParts,
                    operators: draftOperators,
                    trials: draftTrials,
                    passThresholdPct: draftPassPct,
                    kappaThreshold: draftKappa,
                    maxMissRatePct: draftMaxMissPct,
                    maxFalseAlarmRatePct: draftMaxFalseAlarmPct,
                  };
                  const nextRows = generateVerifyStudyRows(
                    nextSettings,
                    arrStudy.rows,
                  );
                  onUpdateDesign(
                    updateDesignArrStudy(design, channel, {
                      ...arrStudy,
                      settings: nextSettings,
                      rows: nextRows,
                    }),
                  );
                }
                setSettingsOpen(false);
              }}
            >
              {t("metrology.applyAndGenerateRows")}
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}

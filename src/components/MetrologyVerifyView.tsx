import React, {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  Check,
  ChevronDown,
  ClipboardCopy,
  ClipboardPaste,
  Eraser,
  FlaskConical,
  Pin,
  Plus,
  Scissors,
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
import {
  normalizeGridRange,
  parseClipboardTsv,
  type GridPosition,
  type NormalizedGridRange,
} from "../lib/annotationTable";
import {
  clampSelection,
  createCellSelection,
  extendSelectionByArrow,
  getContiguousSelectionRange,
  getSelectionIndices,
  isAllGridSelected,
  isColHeaderSelected,
  isRowSelected,
  startColHeaderDrag,
  startRowHeaderDrag,
  updateHeaderDrag,
  type HeaderDragSession,
  type MeasurementGridSelection,
} from "../lib/measurementGridSelection";
import {
  applyVerifyBatchEdits,
  buildVerifySelectionTsv,
  computeVerifyFillEdits,
  getVerifyGridCellDisplayValue,
  isVerifyCellEditable,
  type VerifyGridCellEdit,
} from "../lib/metrologyVerifyGrid";
import {
  DEFAULT_ARR_SETTINGS,
  DEFAULT_GRR_SETTINGS,
  buildMetrologyVerifyColumns,
  computeAnovaGrr,
  computeAttributeArr,
  extractToleranceWidth,
  generateVerifyStudyRows,
  getOrCreateArrStudy,
  getOrCreateGrrStudy,
  normalizeAttributeValue,
  resolveArrPartStandard,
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
  | "falseAlarmRatePct"
  | "grayZonePctTol"
  | "boundaryGapPctTol"
  | "analyticGrrPctTol";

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
  "grayZonePctTol",
  "boundaryGapPctTol",
  "analyticGrrPctTol",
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
  onNotify,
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

  const commitRows = useCallback(
    (nextRows: MetrologyVerifyRow[]) => {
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
    },
    [arrStudy, channel, design, grrStudy, onUpdateDesign, verifyKind],
  );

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
        computeAttributeArr(
          rows,
          arrStudy.standards,
          col.key,
          arrStudy.settings,
          col,
        ),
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
    val: MetrologyVerifyCellValue | null,
  ) => {
    const prevPart = arrStudy.standards[part] ?? {};
    const nextPart = { ...prevPart };
    if (val === null || val === "") {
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

  // Note: in ARR mode, visual rowIdx 0..arrParts.length-1 are Reference Standard rows,
  // and trial rows start at visualRowOffset = arrParts.length.
  const visualRefCount = verifyKind === "arr" ? arrParts.length : 0;
  const totalVisualRows = visualRefCount + rows.length;
  const totalCols = 3 + columns.length;

  const gridContainerRef = useRef<HTMLDivElement | null>(null);
  const editInputRef = useRef<HTMLInputElement | null>(null);
  const skipNextBlurCommitRef = useRef(false);

  const [activeCell, setActiveCell] = useState<GridPosition | null>(null);
  const [selection, setSelection] = useState<MeasurementGridSelection | null>(
    null,
  );
  const [editCell, setEditCell] = useState<GridPosition | null>(null);
  const [editValue, setEditValue] = useState("");
  const [fillPreviewRange, setFillPreviewRange] =
    useState<NormalizedGridRange | null>(null);
  const [contextMenu, setContextMenu] = useState<{
    x: number;
    y: number;
    visualRow: number;
    col: number;
  } | null>(null);

  useEffect(() => {
    if (totalVisualRows === 0 || totalCols === 0) {
      setActiveCell(null);
      setSelection(null);
      setEditCell(null);
      return;
    }
    setActiveCell((prev) => {
      if (!prev) return null;
      const nr = Math.min(prev.row, totalVisualRows - 1);
      const nc = Math.min(prev.col, totalCols - 1);
      return nr === prev.row && nc === prev.col ? prev : { row: nr, col: nc };
    });
    setSelection((prev) => clampSelection(prev, totalVisualRows, totalCols));
  }, [totalVisualRows, totalCols]);

  useEffect(() => {
    if (!editCell) return;
    const input = editInputRef.current;
    if (input) {
      input.focus();
      input.setSelectionRange(input.value.length, input.value.length);
    }
  }, [editCell]);

  useEffect(() => {
    if (!contextMenu) return;
    const onPointerDown = () => setContextMenu(null);
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setContextMenu(null);
    };
    window.addEventListener("pointerdown", onPointerDown);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("pointerdown", onPointerDown);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [contextMenu]);

  const selectedIndices = useMemo(
    () =>
      getSelectionIndices(selection, activeCell, totalVisualRows, totalCols),
    [selection, activeCell, totalVisualRows, totalCols],
  );

  const contiguousRange = useMemo<NormalizedGridRange | null>(
    () =>
      getContiguousSelectionRange(
        selection,
        activeCell,
        totalVisualRows,
        totalCols,
      ),
    [selection, activeCell, totalVisualRows, totalCols],
  );

  const selectedRowSet = useMemo<ReadonlySet<number> | null>(() => {
    if (selection?.kind !== "rows") return null;
    return new Set(selection.rows);
  }, [selection]);

  const selectedColSet = useMemo<ReadonlySet<number> | null>(() => {
    if (selection?.kind !== "cols") return null;
    return new Set(selection.cols);
  }, [selection]);

  const allGridSelected = useMemo(
    () => isAllGridSelected(selection, totalVisualRows, totalCols),
    [selection, totalVisualRows, totalCols],
  );

  const readVisualCell = useCallback(
    (visualRow: number, col: number) =>
      getVerifyGridCellDisplayValue({
        verifyKind,
        visualRow,
        col,
        rows,
        standards: arrStudy.standards,
        arrParts,
        columns,
      }),
    [verifyKind, rows, arrStudy.standards, arrParts, columns],
  );

  const applyBatchEdits = useCallback(
    (edits: readonly VerifyGridCellEdit[]) => {
      if (edits.length === 0) return;
      const res = applyVerifyBatchEdits({
        verifyKind,
        rows,
        standards: arrStudy.standards,
        arrParts,
        columns,
        edits,
      });
      if (verifyKind === "grr") {
        if (res.rowsChanged) {
          onUpdateDesign(
            updateDesignGrrStudy(design, channel, {
              ...grrStudy,
              rows: res.nextRows,
            }),
          );
        }
      } else if (res.rowsChanged || res.standardsChanged) {
        onUpdateDesign(
          updateDesignArrStudy(design, channel, {
            ...arrStudy,
            standards: res.nextStandards,
            rows: res.nextRows,
          }),
        );
      }
    },
    [
      verifyKind,
      rows,
      arrStudy,
      arrParts,
      columns,
      onUpdateDesign,
      design,
      channel,
      grrStudy,
    ],
  );

  const isCellBooleanArr = useCallback(
    (visualRow: number, col: number): boolean => {
      if (verifyKind !== "arr" || col < 3) return false;
      const spec = columns[col - 3];
      if (!spec) return false;
      if (visualRow < visualRefCount) {
        return !spec.isNumeric;
      }
      return true;
    },
    [verifyKind, columns, visualRefCount],
  );

  const scrollVisualCellIntoView = useCallback(
    (visualRow: number, col: number) => {
      const el = document.querySelector<HTMLElement>(
        `[data-verify-cell="${visualRow}-${col}"]`,
      );
      el?.scrollIntoView({ block: "nearest", inline: "nearest" });
    },
    [],
  );

  const startEditingCell = useCallback(
    (visualRow: number, col: number, initialValue?: string) => {
      if (
        visualRow < 0 ||
        visualRow >= totalVisualRows ||
        col < 0 ||
        col >= totalCols
      ) {
        return;
      }
      if (!isVerifyCellEditable(visualRow, col, visualRefCount)) return;
      if (isCellBooleanArr(visualRow, col)) return;
      scrollVisualCellIntoView(visualRow, col);
      setEditCell({ row: visualRow, col });
      setEditValue(
        initialValue !== undefined
          ? initialValue
          : readVisualCell(visualRow, col),
      );
    },
    [
      totalVisualRows,
      totalCols,
      visualRefCount,
      isCellBooleanArr,
      scrollVisualCellIntoView,
      readVisualCell,
    ],
  );

  const commitEdit = useCallback(
    (moveDir?: "down" | "up" | "right" | "left") => {
      if (!editCell) return;
      const { row, col } = editCell;
      const prev = readVisualCell(row, col);
      setEditCell(null);
      if (editValue !== prev) {
        applyBatchEdits([{ visualRow: row, col, value: editValue }]);
      }
      if (moveDir) {
        const nextRow =
          moveDir === "down"
            ? Math.min(totalVisualRows - 1, row + 1)
            : moveDir === "up"
              ? Math.max(0, row - 1)
              : row;
        const nextCol =
          moveDir === "right"
            ? Math.min(totalCols - 1, col + 1)
            : moveDir === "left"
              ? Math.max(0, col - 1)
              : col;
        setActiveCell({ row: nextRow, col: nextCol });
        setSelection(createCellSelection(nextRow, nextCol, nextRow, nextCol));
        scrollVisualCellIntoView(nextRow, nextCol);
      }
      requestAnimationFrame(() =>
        gridContainerRef.current?.focus({ preventScroll: true }),
      );
    },
    [
      editCell,
      editValue,
      readVisualCell,
      applyBatchEdits,
      totalVisualRows,
      totalCols,
      scrollVisualCellIntoView,
    ],
  );

  const cancelEdit = useCallback(() => {
    skipNextBlurCommitRef.current = true;
    setEditCell(null);
    requestAnimationFrame(() =>
      gridContainerRef.current?.focus({ preventScroll: true }),
    );
  }, []);

  const copySelectionToClipboard = useCallback(
    async (headerMode: "none" | "headers" = "none") => {
      if (!selectedIndices) return;
      const tsv = buildVerifySelectionTsv({
        verifyKind,
        rows,
        standards: arrStudy.standards,
        arrParts,
        columns,
        rowIndices: selectedIndices.rowIndices,
        colIndices: selectedIndices.colIndices,
        headerMode,
        metaHeaders: [
          t("metrology.colPart"),
          t("metrology.colOperator"),
          t("metrology.colTrial"),
        ],
      });
      if (!tsv) return;
      try {
        await navigator.clipboard.writeText(tsv);
        onNotify?.("info", t("common.copied"));
      } catch {
        onNotify?.("error", t("grid.clipboardWriteFailed"));
      }
    },
    [
      selectedIndices,
      verifyKind,
      rows,
      arrStudy.standards,
      arrParts,
      columns,
      t,
      onNotify,
    ],
  );

  const clearSelection = useCallback(() => {
    if (!selectedIndices) return;
    const edits: VerifyGridCellEdit[] = [];
    for (const r of selectedIndices.rowIndices) {
      for (const c of selectedIndices.colIndices) {
        if (isVerifyCellEditable(r, c, visualRefCount)) {
          edits.push({ visualRow: r, col: c, value: null });
        }
      }
    }
    if (edits.length > 0) {
      applyBatchEdits(edits);
    }
  }, [selectedIndices, visualRefCount, applyBatchEdits]);

  const cutSelection = useCallback(async () => {
    await copySelectionToClipboard("none");
    clearSelection();
  }, [copySelectionToClipboard, clearSelection]);

  const pasteFromText = useCallback(
    (rawText: string) => {
      if (!selectedIndices || totalCols === 0) return;
      const parsed = parseClipboardTsv(rawText);
      if (parsed.length === 0) return;
      const edits: VerifyGridCellEdit[] = [];
      if (parsed.length === 1 && parsed[0].length === 1) {
        const val = parsed[0][0];
        for (const r of selectedIndices.rowIndices) {
          for (const c of selectedIndices.colIndices) {
            if (isVerifyCellEditable(r, c, visualRefCount)) {
              edits.push({ visualRow: r, col: c, value: val });
            }
          }
        }
      } else {
        const startRow = selectedIndices.rowIndices[0];
        const startCol = selectedIndices.colIndices[0];
        for (let dr = 0; dr < parsed.length; dr += 1) {
          const targetRow = startRow + dr;
          const srcRow = parsed[dr];
          for (let dc = 0; dc < srcRow.length; dc += 1) {
            const targetCol = startCol + dc;
            if (targetCol >= totalCols) break;
            if (isVerifyCellEditable(targetRow, targetCol, visualRefCount)) {
              edits.push({
                visualRow: targetRow,
                col: targetCol,
                value: srcRow[dc],
              });
            }
          }
        }
      }
      if (edits.length > 0) {
        applyBatchEdits(edits);
      }
    },
    [selectedIndices, totalCols, visualRefCount, applyBatchEdits],
  );

  const pasteFromClipboard = useCallback(async () => {
    try {
      const text = await navigator.clipboard.readText();
      if (text) pasteFromText(text);
    } catch {
      onNotify?.("error", t("grid.clipboardReadFailed"));
    }
  }, [pasteFromText, onNotify, t]);

  const fillDownSelection = useCallback(() => {
    if (!selectedIndices || selectedIndices.rowIndices.length <= 1) return;
    const [firstRow, ...restRows] = selectedIndices.rowIndices;
    const edits: VerifyGridCellEdit[] = [];
    for (const c of selectedIndices.colIndices) {
      const sourceVal = readVisualCell(firstRow, c);
      for (const r of restRows) {
        if (isVerifyCellEditable(r, c, visualRefCount)) {
          edits.push({ visualRow: r, col: c, value: sourceVal });
        }
      }
    }
    if (edits.length > 0) applyBatchEdits(edits);
  }, [selectedIndices, readVisualCell, visualRefCount, applyBatchEdits]);

  const setBatchBooleanSelection = useCallback(
    (val: boolean | null) => {
      if (!selectedIndices) return;
      const edits: VerifyGridCellEdit[] = [];
      for (const r of selectedIndices.rowIndices) {
        for (const c of selectedIndices.colIndices) {
          if (isCellBooleanArr(r, c)) {
            edits.push({ visualRow: r, col: c, value: val });
          }
        }
      }
      if (edits.length > 0) {
        applyBatchEdits(edits);
      }
    },
    [selectedIndices, isCellBooleanArr, applyBatchEdits],
  );

  const selectedTrialRowIndices = useMemo(() => {
    if (!selectedIndices) return [];
    return selectedIndices.rowIndices
      .filter((r) => r >= visualRefCount)
      .map((r) => r - visualRefCount);
  }, [selectedIndices, visualRefCount]);

  const deleteSelectedTrialRows = useCallback(() => {
    if (selectedTrialRowIndices.length === 0) return;
    const delSet = new Set(selectedTrialRowIndices);
    commitRows(rows.filter((_, idx) => !delSet.has(idx)));
  }, [selectedTrialRowIndices, commitRows, rows]);

  const dragAnchorRef = useRef<GridPosition | null>(null);
  const headerDragCleanupRef = useRef<(() => void) | null>(null);
  useEffect(() => {
    return () => {
      headerDragCleanupRef.current?.();
      headerDragCleanupRef.current = null;
    };
  }, []);

  const beginHeaderDrag = useCallback(
    (session: HeaderDragSession) => {
      headerDragCleanupRef.current?.();
      const onPointerMove = (e: PointerEvent) => {
        const el = document.elementFromPoint(e.clientX, e.clientY);
        if (session.axis === "row") {
          const rowAttr = el
            ?.closest("[data-verify-row-header]")
            ?.getAttribute("data-verify-row-header");
          if (rowAttr !== null && rowAttr !== undefined) {
            const idx = Number(rowAttr);
            if (Number.isInteger(idx)) {
              setSelection(updateHeaderDrag(session, idx));
            }
          }
        } else {
          const colAttr = el
            ?.closest("[data-verify-col-header]")
            ?.getAttribute("data-verify-col-header");
          if (colAttr !== null && colAttr !== undefined) {
            const idx = Number(colAttr);
            if (Number.isInteger(idx)) {
              setSelection(updateHeaderDrag(session, idx));
            }
          }
        }
      };
      const cleanup = () => {
        window.removeEventListener("pointermove", onPointerMove);
        window.removeEventListener("pointerup", cleanup);
        window.removeEventListener("pointercancel", cleanup);
        headerDragCleanupRef.current = null;
      };
      headerDragCleanupRef.current = cleanup;
      window.addEventListener("pointermove", onPointerMove);
      window.addEventListener("pointerup", cleanup);
      window.addEventListener("pointercancel", cleanup);
    },
    [],
  );

  const beginCellDrag = useCallback((anchor: GridPosition) => {
    dragAnchorRef.current = anchor;
    const onPointerMove = (e: PointerEvent) => {
      const el = document.elementFromPoint(e.clientX, e.clientY);
      const cellEl = el?.closest<HTMLElement>("[data-verify-cell]");
      if (!cellEl) return;
      const r = Number(cellEl.dataset.verifyRow);
      const c = Number(cellEl.dataset.verifyCol);
      if (Number.isInteger(r) && Number.isInteger(c) && dragAnchorRef.current) {
        setSelection(
          createCellSelection(
            dragAnchorRef.current.row,
            dragAnchorRef.current.col,
            r,
            c,
          ),
        );
      }
    };
    const cleanup = () => {
      dragAnchorRef.current = null;
      window.removeEventListener("pointermove", onPointerMove);
      window.removeEventListener("pointerup", cleanup);
      window.removeEventListener("pointercancel", cleanup);
    };
    window.addEventListener("pointermove", onPointerMove);
    window.addEventListener("pointerup", cleanup);
    window.addEventListener("pointercancel", cleanup);
  }, []);

  const beginFillHandleDrag = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      e.stopPropagation();
      e.preventDefault();
      if (!contiguousRange) return;
      const base = contiguousRange;
      let latestTarget: NormalizedGridRange = base;
      setFillPreviewRange(base);

      const onPointerMove = (ev: PointerEvent) => {
        const el = document.elementFromPoint(ev.clientX, ev.clientY);
        const cellEl = el?.closest<HTMLElement>("[data-verify-cell]");
        if (!cellEl) return;
        const r = Number(cellEl.dataset.verifyRow);
        const c = Number(cellEl.dataset.verifyCol);
        if (!Number.isInteger(r) || !Number.isInteger(c)) return;

        const dRow = r > base.r2 ? r - base.r2 : r < base.r1 ? base.r1 - r : 0;
        const dCol = c > base.c2 ? c - base.c2 : c < base.c1 ? base.c1 - c : 0;
        const next: NormalizedGridRange =
          dRow >= dCol
            ? {
                r1: Math.min(base.r1, r),
                r2: Math.max(base.r2, r),
                c1: base.c1,
                c2: base.c2,
              }
            : {
                r1: base.r1,
                r2: base.r2,
                c1: Math.min(base.c1, c),
                c2: Math.max(base.c2, c),
              };
        latestTarget = next;
        setFillPreviewRange(next);
      };

      const cleanup = () => {
        window.removeEventListener("pointermove", onPointerMove);
        window.removeEventListener("pointerup", cleanup);
        window.removeEventListener("pointercancel", cleanup);
        setFillPreviewRange(null);
        const edits = computeVerifyFillEdits({
          sourceRange: base,
          targetRange: latestTarget,
          visualRefCount,
          readCell: readVisualCell,
        });
        if (edits.length > 0) {
          applyBatchEdits(edits);
          setSelection(
            createCellSelection(
              latestTarget.r1,
              latestTarget.c1,
              latestTarget.r2,
              latestTarget.c2,
            ),
          );
        }
      };

      window.addEventListener("pointermove", onPointerMove);
      window.addEventListener("pointerup", cleanup);
      window.addEventListener("pointercancel", cleanup);
    },
    [contiguousRange, visualRefCount, readVisualCell, applyBatchEdits],
  );

  const handleGridKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.nativeEvent.isComposing) return;
    if (editCell) return;
    if (totalVisualRows === 0 || totalCols === 0) return;

    const modKey = e.metaKey || e.ctrlKey;
    const k = e.key.toLowerCase();

    if (modKey && k === "a") {
      e.preventDefault();
      setActiveCell({ row: 0, col: 0 });
      setSelection(
        createCellSelection(0, 0, totalVisualRows - 1, totalCols - 1),
      );
      return;
    }
    if (modKey && k === "c") {
      e.preventDefault();
      void copySelectionToClipboard(e.shiftKey ? "headers" : "none");
      return;
    }
    if (modKey && k === "x") {
      e.preventDefault();
      void cutSelection();
      return;
    }
    if (modKey && k === "v") {
      e.preventDefault();
      void pasteFromClipboard();
      return;
    }
    if (modKey && k === "d") {
      e.preventDefault();
      fillDownSelection();
      return;
    }

    if (e.key === "Delete" || e.key === "Backspace") {
      e.preventDefault();
      clearSelection();
      return;
    }

    const cur = activeCell ?? { row: 0, col: 0 };
    if (
      e.key === "ArrowDown" ||
      e.key === "ArrowUp" ||
      e.key === "ArrowLeft" ||
      e.key === "ArrowRight"
    ) {
      e.preventDefault();
      const dir =
        e.key === "ArrowDown"
          ? "down"
          : e.key === "ArrowUp"
            ? "up"
            : e.key === "ArrowRight"
              ? "right"
              : "left";
      if (e.shiftKey) {
        const res = extendSelectionByArrow(
          selection,
          cur,
          dir,
          totalVisualRows,
          totalCols,
        );
        setSelection(res.selection);
        setActiveCell(res.focus);
        scrollVisualCellIntoView(res.focus.row, res.focus.col);
      } else {
        const nr =
          dir === "down"
            ? Math.min(totalVisualRows - 1, cur.row + 1)
            : dir === "up"
              ? Math.max(0, cur.row - 1)
              : cur.row;
        const nc =
          dir === "right"
            ? Math.min(totalCols - 1, cur.col + 1)
            : dir === "left"
              ? Math.max(0, cur.col - 1)
              : cur.col;
        setActiveCell({ row: nr, col: nc });
        setSelection(createCellSelection(nr, nc, nr, nc));
        scrollVisualCellIntoView(nr, nc);
      }
      return;
    }

    if (e.key === "Tab") {
      e.preventDefault();
      const nc = e.shiftKey
        ? Math.max(0, cur.col - 1)
        : Math.min(totalCols - 1, cur.col + 1);
      setActiveCell({ row: cur.row, col: nc });
      setSelection(createCellSelection(cur.row, nc, cur.row, nc));
      scrollVisualCellIntoView(cur.row, nc);
      return;
    }

    if (modKey || e.altKey) return;

    // ARR boolean shortcut keys apply across selection (or single cell + step down)
    const hasBoolSelection =
      selectedIndices !== null &&
      selectedIndices.rowIndices.some((r) =>
        selectedIndices.colIndices.some((c) => isCellBooleanArr(r, c)),
      );
    if (hasBoolSelection && (k === "1" || k === "o" || k === "y")) {
      e.preventDefault();
      setBatchBooleanSelection(true);
      if (
        selectedIndices &&
        selectedIndices.rowIndices.length === 1 &&
        selectedIndices.colIndices.length === 1
      ) {
        const nr = Math.min(totalVisualRows - 1, cur.row + 1);
        setActiveCell({ row: nr, col: cur.col });
        setSelection(createCellSelection(nr, cur.col, nr, cur.col));
        scrollVisualCellIntoView(nr, cur.col);
      }
      return;
    }
    if (hasBoolSelection && (k === "0" || k === "n")) {
      e.preventDefault();
      setBatchBooleanSelection(false);
      if (
        selectedIndices &&
        selectedIndices.rowIndices.length === 1 &&
        selectedIndices.colIndices.length === 1
      ) {
        const nr = Math.min(totalVisualRows - 1, cur.row + 1);
        setActiveCell({ row: nr, col: cur.col });
        setSelection(createCellSelection(nr, cur.col, nr, cur.col));
        scrollVisualCellIntoView(nr, cur.col);
      }
      return;
    }

    if (e.key === "Enter" || e.key === "F2") {
      e.preventDefault();
      if (isCellBooleanArr(cur.row, cur.col)) {
        const cellEl = document.querySelector<HTMLElement>(
          `[data-verify-cell="${cur.row}-${cur.col}"]`,
        );
        const rect = cellEl?.getBoundingClientRect();
        if (rect && cur.col >= 3) {
          const spec = columns[cur.col - 3];
          if (spec) {
            setArrMenu({
              x: rect.left,
              y: rect.bottom + 2,
              kind: cur.row < visualRefCount ? "standard" : "trial",
              part: cur.row < visualRefCount ? arrParts[cur.row] : undefined,
              rowIndex:
                cur.row >= visualRefCount ? cur.row - visualRefCount : undefined,
              colKey: spec.key,
            });
          }
        }
      } else {
        startEditingCell(cur.row, cur.col);
      }
      return;
    }

    if (e.key === " ") {
      if (isCellBooleanArr(cur.row, cur.col)) {
        e.preventDefault();
        const cellEl = document.querySelector<HTMLElement>(
          `[data-verify-cell="${cur.row}-${cur.col}"]`,
        );
        const rect = cellEl?.getBoundingClientRect();
        const spec = cur.col >= 3 ? columns[cur.col - 3] : undefined;
        if (rect && spec) {
          setArrMenu({
            x: rect.left,
            y: rect.bottom + 2,
            kind: cur.row < visualRefCount ? "standard" : "trial",
            part: cur.row < visualRefCount ? arrParts[cur.row] : undefined,
            rowIndex:
              cur.row >= visualRefCount ? cur.row - visualRefCount : undefined,
            colKey: spec.key,
          });
        }
      }
      return;
    }

    if (
      e.key.length === 1 &&
      !isCellBooleanArr(cur.row, cur.col) &&
      isVerifyCellEditable(cur.row, cur.col, visualRefCount)
    ) {
      e.preventDefault();
      startEditingCell(cur.row, cur.col, e.key);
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
      case "grayZonePctTol": {
        const v = res.numericAnalysis?.grayZonePctTol ?? null;
        if (v === null) {
          return { text: "—", toneClass: "text-ink-disabled" };
        }
        return {
          text: `${v.toFixed(1)}%`,
          toneClass:
            v <= 10
              ? "text-emerald-400"
              : v <= 30
                ? "text-amber-400"
                : "text-rose-400",
        };
      }
      case "boundaryGapPctTol": {
        const v = res.numericAnalysis?.boundaryGapPctTol ?? null;
        if (v === null) {
          return { text: "—", toneClass: "text-ink-disabled" };
        }
        return {
          text: `${v.toFixed(1)}%`,
          toneClass:
            v <= 15
              ? "text-emerald-400"
              : v <= 30
                ? "text-amber-400"
                : "text-rose-400",
        };
      }
      case "analyticGrrPctTol": {
        const v = res.numericAnalysis?.analyticGrrPctTol ?? null;
        if (v === null) {
          return { text: "—", toneClass: "text-ink-disabled" };
        }
        return {
          text: `${v.toFixed(1)}%`,
          toneClass:
            v <= 10
              ? "text-emerald-400"
              : v <= 30
                ? "text-amber-400"
                : "text-rose-400",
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
      case "grayZonePctTol":
        return t("metrology.statArrGrayZone");
      case "boundaryGapPctTol":
        return t("metrology.statArrBoundaryGap");
      case "analyticGrrPctTol":
        return t("metrology.statArrAnalyticGrr");
      default:
        return key;
    }
  };

  const isCellSelected = (visualRowIdx: number, colIdx: number): boolean => {
    if (selectedRowSet && selectedRowSet.has(visualRowIdx)) return true;
    if (selectedColSet && selectedColSet.has(colIdx)) return true;
    if (selection?.kind === "cells") {
      const norm = normalizeGridRange(selection.range);
      return (
        visualRowIdx >= norm.r1 &&
        visualRowIdx <= norm.r2 &&
        colIdx >= norm.c1 &&
        colIdx <= norm.c2
      );
    }
    return activeCell?.row === visualRowIdx && activeCell?.col === colIdx;
  };

  const isCellInFillPreview = (visualRowIdx: number, colIdx: number): boolean => {
    if (!fillPreviewRange) return false;
    return (
      visualRowIdx >= fillPreviewRange.r1 &&
      visualRowIdx <= fillPreviewRange.r2 &&
      colIdx >= fillPreviewRange.c1 &&
      colIdx <= fillPreviewRange.c2
    );
  };

  const renderVerifyCell = (opts: {
    visualRowIdx: number;
    colIdx: number;
    kind: "standard" | "trial";
    part?: string;
    rowIndex?: number;
    colSpec?: (typeof columns)[number];
    rawVal?: MetrologyVerifyCellValue;
    align?: "left" | "center" | "right";
    stickyLeftClass?: string;
    baseBgClass?: string;
    borderBottomClass?: string;
    borderRightClass?: string;
  }) => {
    const { visualRowIdx, colIdx } = opts;
    const isActive =
      activeCell?.row === visualRowIdx && activeCell?.col === colIdx;
    const isSelected = isCellSelected(visualRowIdx, colIdx);
    const inFill = isCellInFillPreview(visualRowIdx, colIdx);
    const isEditing =
      editCell?.row === visualRowIdx && editCell?.col === colIdx;
    const showFillHandle =
      !editCell &&
      contiguousRange !== null &&
      contiguousRange.r2 === visualRowIdx &&
      contiguousRange.c2 === colIdx;

    const isBoolArr = isCellBooleanArr(visualRowIdx, colIdx);
    const isNumericArrRef =
      opts.kind === "standard" && Boolean(opts.colSpec?.isNumeric);
    const editable = isVerifyCellEditable(visualRowIdx, colIdx, visualRefCount);

    const displayText = readVisualCell(visualRowIdx, colIdx);
    const resolvedNumericRef =
      isNumericArrRef && opts.colSpec
        ? resolveArrPartStandard(opts.rawVal, opts.colSpec)
        : null;
    const boolNorm = isBoolArr ? normalizeAttributeValue(opts.rawVal) : null;

    const handleCellPointerDown = (e: React.PointerEvent<HTMLTableCellElement>) => {
      if (e.button !== 0) return;
      if (isEditing) return;
      setContextMenu(null);
      setArrMenu(null);
      gridContainerRef.current?.focus({ preventScroll: true });

      if (e.shiftKey && activeCell) {
        setSelection(
          createCellSelection(
            activeCell.row,
            activeCell.col,
            visualRowIdx,
            colIdx,
          ),
        );
        return;
      }
      setActiveCell({ row: visualRowIdx, col: colIdx });
      setSelection(
        createCellSelection(visualRowIdx, colIdx, visualRowIdx, colIdx),
      );
      beginCellDrag({ row: visualRowIdx, col: colIdx });
    };

    const handleCellContextMenu = (
      e: React.MouseEvent<HTMLTableCellElement>,
    ) => {
      e.preventDefault();
      e.stopPropagation();
      setArrMenu(null);
      if (!isSelected) {
        setActiveCell({ row: visualRowIdx, col: colIdx });
        setSelection(
          createCellSelection(visualRowIdx, colIdx, visualRowIdx, colIdx),
        );
      }
      setContextMenu({
        x: e.clientX,
        y: e.clientY,
        visualRow: visualRowIdx,
        col: colIdx,
      });
    };

    const tdClasses = [
      opts.stickyLeftClass ?? "",
      opts.borderRightClass ?? "border-r",
      opts.borderBottomClass ?? "border-b",
      "border-border-subtle p-0 relative select-none",
      opts.baseBgClass ?? "",
      isSelected ? "bg-blue-500/15" : "",
      inFill ? "ring-1 ring-inset ring-dashed ring-blue-400/80" : "",
      isActive ? "ring-1 ring-inset ring-blue-500 z-[15]" : "",
    ]
      .filter(Boolean)
      .join(" ");

    return (
      <td
        key={opts.colSpec ? opts.colSpec.key : `meta-${colIdx}`}
        data-verify-cell={`${visualRowIdx}-${colIdx}`}
        data-verify-row={visualRowIdx}
        data-verify-col={colIdx}
        onPointerDown={handleCellPointerDown}
        onContextMenu={handleCellContextMenu}
        onDoubleClick={() => {
          if (!editable) return;
          if (isBoolArr && opts.colSpec) {
            const el = document.querySelector<HTMLElement>(
              `[data-verify-cell="${visualRowIdx}-${colIdx}"]`,
            );
            const rect = el?.getBoundingClientRect();
            if (rect) {
              setArrMenu({
                x: rect.left,
                y: rect.bottom + 2,
                kind: opts.kind,
                part: opts.part,
                rowIndex: opts.rowIndex,
                colKey: opts.colSpec.key,
              });
            }
          } else {
            startEditingCell(visualRowIdx, colIdx);
          }
        }}
        className={tdClasses}
      >
        {isEditing ? (
          <input
            ref={editInputRef}
            value={editValue}
            onChange={(e) => setEditValue(e.target.value)}
            onBlur={() => {
              if (skipNextBlurCommitRef.current) {
                skipNextBlurCommitRef.current = false;
                return;
              }
              commitEdit();
            }}
            onKeyDown={(e) => {
              if (e.nativeEvent.isComposing) return;
              if (e.key === "Enter") {
                e.preventDefault();
                commitEdit(e.shiftKey ? "up" : "down");
              } else if (e.key === "Tab") {
                e.preventDefault();
                commitEdit(e.shiftKey ? "left" : "right");
              } else if (e.key === "Escape") {
                e.preventDefault();
                cancelEdit();
              }
            }}
            className={`h-7 w-full bg-surface-raised px-2 font-mono text-xs text-ink-primary tabular-nums outline-none ${
              opts.align === "right" || isNumericArrRef
                ? "text-right"
                : opts.align === "center"
                  ? "text-center"
                  : "text-left"
            }`}
          />
        ) : isBoolArr && opts.colSpec ? (
          <div className="group/bool flex h-7 w-full items-center justify-between gap-1 px-2 font-mono text-xs">
            <span
              className={
                boolNorm === "OK"
                  ? "font-semibold text-emerald-300"
                  : boolNorm === "NG"
                    ? "font-semibold text-rose-300"
                    : "text-ink-disabled"
              }
            >
              {boolNorm ?? "—"}
            </span>
            <button
              type="button"
              tabIndex={-1}
              aria-label="OK / NG"
              onPointerDown={(e) => e.stopPropagation()}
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
                  colKey: opts.colSpec!.key,
                });
              }}
              className="flex h-4 w-4 shrink-0 items-center justify-center rounded text-ink-subtle opacity-0 transition-opacity group-hover/bool:opacity-100 hover:bg-surface-canvas hover:text-ink-primary"
            >
              <ChevronDown className="h-3 w-3" />
            </button>
          </div>
        ) : isNumericArrRef ? (
          <div className="flex h-7 w-full items-center justify-between gap-1.5 px-2 font-mono text-xs tabular-nums">
            {resolvedNumericRef?.standard ? (
              <span
                className={`shrink-0 rounded px-1 py-0.2 text-[9px] font-semibold ${
                  resolvedNumericRef.standard === "OK"
                    ? "bg-emerald-950/70 text-emerald-300"
                    : "bg-rose-950/70 text-rose-300"
                }`}
              >
                {resolvedNumericRef.standard}
              </span>
            ) : (
              <span />
            )}
            <span
              className={
                displayText ? "text-ink-primary" : "text-ink-disabled"
              }
            >
              {displayText || "—"}
            </span>
          </div>
        ) : (
          <div
            className={`flex h-7 w-full items-center px-2 font-mono text-xs tabular-nums ${
              opts.align === "right"
                ? "justify-end"
                : opts.align === "center"
                  ? "justify-center"
                  : "justify-start"
            } ${displayText ? "text-ink-primary" : "text-ink-disabled"}`}
          >
            <span className="truncate">{displayText || "—"}</span>
          </div>
        )}

        {showFillHandle && (
          <div
            onPointerDown={beginFillHandleDrag}
            title={t("metrology.fillDown")}
            className="absolute -right-[3px] -bottom-[3px] z-20 h-2 w-2 cursor-crosshair border border-surface-canvas bg-blue-500"
          />
        )}
      </td>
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
          <div
            ref={gridContainerRef}
            tabIndex={0}
            onKeyDown={handleGridKeyDown}
            onPaste={(e) => {
              if (editCell) return;
              const text = e.clipboardData?.getData("text/plain") ?? "";
              if (!text) return;
              e.preventDefault();
              pasteFromText(text);
            }}
            className="h-full w-full overflow-auto outline-none"
          >
            <table className="w-max min-w-full border-separate border-spacing-0 text-xs">
              <thead ref={theadRef}>
                <tr>
                  <th
                    onClick={() => {
                      if (totalVisualRows > 0 && totalCols > 0) {
                        setActiveCell({ row: 0, col: 0 });
                        setSelection(
                          createCellSelection(
                            0,
                            0,
                            totalVisualRows - 1,
                            totalCols - 1,
                          ),
                        );
                        gridContainerRef.current?.focus({ preventScroll: true });
                      }
                    }}
                    title={t("grid.selectAll")}
                    className={`sticky top-0 left-0 z-30 w-10 min-w-10 cursor-pointer border-r border-b border-border-subtle px-2 py-2 text-center font-mono text-[10px] select-none ${
                      allGridSelected
                        ? "bg-blue-950/60 text-blue-300"
                        : "bg-surface-chrome text-ink-subtle hover:text-ink-primary"
                    }`}
                  >
                    #
                  </th>
                  {[
                    {
                      idx: 0,
                      label: t("metrology.colPart"),
                      cls: "sticky top-0 left-10 z-30 w-20 min-w-20 text-left",
                    },
                    {
                      idx: 1,
                      label: t("metrology.colOperator"),
                      cls: "sticky top-0 left-[120px] z-30 w-24 min-w-24 text-left",
                    },
                    {
                      idx: 2,
                      label: t("metrology.colTrial"),
                      cls: "sticky top-0 left-[216px] z-30 w-16 min-w-16 text-center",
                    },
                  ].map((meta) => {
                    const colSel = isColHeaderSelected(
                      selection,
                      activeCell,
                      meta.idx,
                      totalVisualRows,
                      totalCols,
                    );
                    return (
                      <th
                        key={meta.idx}
                        data-verify-col-header={meta.idx}
                        onPointerDown={(e) => {
                          if (e.button !== 0) return;
                          gridContainerRef.current?.focus({
                            preventScroll: true,
                          });
                          const res = startColHeaderDrag(selection, meta.idx, {
                            shiftKey: e.shiftKey,
                            modKey: e.metaKey || e.ctrlKey,
                            fallbackAnchorCol: activeCell?.col,
                          });
                          setSelection(res.selection);
                          beginHeaderDrag(res.drag);
                        }}
                        className={`${meta.cls} cursor-pointer border-r border-b border-border-subtle px-2 py-2 font-mono text-[10px] font-semibold select-none ${
                          colSel
                            ? "bg-blue-950/60 text-blue-200"
                            : "bg-surface-chrome text-ink-secondary"
                        }`}
                      >
                        {meta.label}
                      </th>
                    );
                  })}
                  {columns.map((col, cIdx) => {
                    const colIdx = cIdx + 3;
                    const stat = colStats.get(col.key);
                    const colSel = isColHeaderSelected(
                      selection,
                      activeCell,
                      colIdx,
                      totalVisualRows,
                      totalCols,
                    );
                    return (
                      <th
                        key={col.key}
                        data-verify-col-header={colIdx}
                        onPointerDown={(e) => {
                          if (e.button !== 0) return;
                          gridContainerRef.current?.focus({
                            preventScroll: true,
                          });
                          const res = startColHeaderDrag(selection, colIdx, {
                            shiftKey: e.shiftKey,
                            modKey: e.metaKey || e.ctrlKey,
                            fallbackAnchorCol: activeCell?.col,
                          });
                          setSelection(res.selection);
                          beginHeaderDrag(res.drag);
                        }}
                        className={`sticky top-0 z-20 min-w-[132px] cursor-pointer border-r border-b border-border-subtle px-2.5 py-2 text-left align-top select-none ${
                          colSel ? "bg-blue-950/60" : "bg-surface-chrome"
                        }`}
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
                    const rowSel = isRowSelected(
                      selection,
                      activeCell,
                      pIdx,
                      totalVisualRows,
                    );
                    return (
                      <tr
                        key={`ref-${part}`}
                        className="group bg-surface-chrome/40 hover:bg-surface-raised/30"
                      >
                        <td
                          data-verify-row-header={pIdx}
                          onPointerDown={(e) => {
                            if (e.button !== 0) return;
                            gridContainerRef.current?.focus({
                              preventScroll: true,
                            });
                            const res = startRowHeaderDrag(selection, pIdx, {
                              shiftKey: e.shiftKey,
                              modKey: e.metaKey || e.ctrlKey,
                              fallbackAnchorRow: activeCell?.row,
                            });
                            setSelection(res.selection);
                            beginHeaderDrag(res.drag);
                          }}
                          className={`sticky left-0 z-10 cursor-pointer border-r ${borderBottom} border-border-subtle px-2 py-1 text-center font-mono text-[10px] select-none ${
                            rowSel
                              ? "bg-blue-950/60 text-blue-300"
                              : "bg-surface-chrome text-amber-400/90"
                          }`}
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
                        {columns.map((col, cIdx) =>
                          renderVerifyCell({
                            visualRowIdx: pIdx,
                            colIdx: cIdx + 3,
                            kind: "standard",
                            part,
                            colSpec: col,
                            rawVal: arrStudy.standards[part]?.[col.key],
                            borderBottomClass: borderBottom,
                          }),
                        )}
                        <td className={`${borderBottom} border-border-subtle`} />
                      </tr>
                    );
                  })}

                {rows.map((row, rowIdx) => {
                  const visualRowIdx = visualRefCount + rowIdx;
                  const rowSel = isRowSelected(
                    selection,
                    activeCell,
                    visualRowIdx,
                    totalVisualRows,
                  );
                  return (
                    <tr
                      key={row.id}
                      className="group hover:bg-surface-raised/30"
                    >
                      <td
                        data-verify-row-header={visualRowIdx}
                        onPointerDown={(e) => {
                          if (e.button !== 0) return;
                          gridContainerRef.current?.focus({
                            preventScroll: true,
                          });
                          const res = startRowHeaderDrag(
                            selection,
                            visualRowIdx,
                            {
                              shiftKey: e.shiftKey,
                              modKey: e.metaKey || e.ctrlKey,
                              fallbackAnchorRow: activeCell?.row,
                            },
                          );
                          setSelection(res.selection);
                          beginHeaderDrag(res.drag);
                        }}
                        className={`sticky left-0 z-10 cursor-pointer border-r border-b border-border-subtle px-2 py-1 text-center font-mono text-[10px] select-none ${
                          rowSel
                            ? "bg-blue-950/60 text-blue-300"
                            : "bg-surface-chrome text-ink-subtle"
                        }`}
                      >
                        {rowIdx + 1}
                      </td>
                      {renderVerifyCell({
                        visualRowIdx,
                        colIdx: 0,
                        kind: "trial",
                        rowIndex: rowIdx,
                        align: "left",
                        stickyLeftClass: "sticky left-10 z-10",
                        baseBgClass: "bg-surface-chrome",
                      })}
                      {renderVerifyCell({
                        visualRowIdx,
                        colIdx: 1,
                        kind: "trial",
                        rowIndex: rowIdx,
                        align: "left",
                        stickyLeftClass: "sticky left-[120px] z-10",
                        baseBgClass: "bg-surface-chrome",
                      })}
                      {renderVerifyCell({
                        visualRowIdx,
                        colIdx: 2,
                        kind: "trial",
                        rowIndex: rowIdx,
                        align: "center",
                        stickyLeftClass: "sticky left-[216px] z-10",
                        baseBgClass: "bg-surface-chrome",
                      })}
                      {columns.map((col, cIdx) =>
                        renderVerifyCell({
                          visualRowIdx,
                          colIdx: cIdx + 3,
                          kind: "trial",
                          rowIndex: rowIdx,
                          colSpec: col,
                          rawVal: row.values[col.key],
                          align: verifyKind === "grr" ? "right" : "left",
                        }),
                      )}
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

      {/* Grid Batch Context Menu */}
      {contextMenu && (
        <FloatingMenu
          x={contextMenu.x}
          y={contextMenu.y}
          onPointerDown={(e) => e.stopPropagation()}
          className="w-48 rounded-md border border-border-control bg-surface-chrome py-1 text-xs shadow-2xl"
        >
          <button
            type="button"
            onClick={() => {
              setContextMenu(null);
              void copySelectionToClipboard("none");
            }}
            className="flex w-full items-center justify-between px-3 py-1.5 text-left text-ink-secondary hover:bg-surface-raised hover:text-ink-primary"
          >
            <span className="flex items-center gap-2">
              <ClipboardCopy className="h-3.5 w-3.5 text-ink-muted" />
              {t("grid.copy")}
            </span>
            <span className="font-mono text-[10px] text-ink-subtle">⌘C</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setContextMenu(null);
              void copySelectionToClipboard("headers");
            }}
            className="flex w-full items-center justify-between px-3 py-1.5 text-left text-ink-secondary hover:bg-surface-raised hover:text-ink-primary"
          >
            <span className="flex items-center gap-2">
              <ClipboardCopy className="h-3.5 w-3.5 text-ink-muted" />
              {t("grid.copyWithHeaders")}
            </span>
            <span className="font-mono text-[10px] text-ink-subtle">⇧⌘C</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setContextMenu(null);
              void cutSelection();
            }}
            className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-ink-secondary hover:bg-surface-raised hover:text-ink-primary"
          >
            <Scissors className="h-3.5 w-3.5 text-ink-muted" />
            {t("grid.cut")}
          </button>
          <button
            type="button"
            onClick={() => {
              setContextMenu(null);
              void pasteFromClipboard();
            }}
            className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-ink-secondary hover:bg-surface-raised hover:text-ink-primary"
          >
            <ClipboardPaste className="h-3.5 w-3.5 text-ink-muted" />
            {t("grid.paste")}
          </button>
          {selectedIndices && selectedIndices.rowIndices.length > 1 && (
            <button
              type="button"
              onClick={() => {
                setContextMenu(null);
                fillDownSelection();
              }}
              className="flex w-full items-center justify-between px-3 py-1.5 text-left text-ink-secondary hover:bg-surface-raised hover:text-ink-primary"
            >
              <span>{t("metrology.fillDown")}</span>
              <span className="font-mono text-[10px] text-ink-subtle">⌘D</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              setContextMenu(null);
              clearSelection();
            }}
            className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-ink-secondary hover:bg-surface-raised hover:text-ink-primary"
          >
            <Eraser className="h-3.5 w-3.5 text-ink-muted" />
            {t("grid.clearCells")}
          </button>

          {selectedIndices &&
            selectedIndices.rowIndices.some((r) =>
              selectedIndices.colIndices.some((c) => isCellBooleanArr(r, c)),
            ) && (
              <>
                <div className="my-1 border-t border-border-subtle" />
                <button
                  type="button"
                  onClick={() => {
                    setContextMenu(null);
                    setBatchBooleanSelection(true);
                  }}
                  className="flex w-full items-center justify-between px-3 py-1.5 text-left font-mono text-emerald-300 hover:bg-surface-raised"
                >
                  <span>{t("metrology.batchSetOk")}</span>
                  <Check className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setContextMenu(null);
                    setBatchBooleanSelection(false);
                  }}
                  className="flex w-full items-center justify-between px-3 py-1.5 text-left font-mono text-rose-300 hover:bg-surface-raised"
                >
                  <span>{t("metrology.batchSetNg")}</span>
                  <X className="h-3.5 w-3.5" />
                </button>
              </>
            )}

          {selectedTrialRowIndices.length > 0 && (
            <>
              <div className="my-1 border-t border-border-subtle" />
              <button
                type="button"
                onClick={() => {
                  setContextMenu(null);
                  deleteSelectedTrialRows();
                }}
                className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-rose-400 hover:bg-surface-raised hover:text-rose-300"
              >
                <Trash2 className="h-3.5 w-3.5" />
                {t("metrology.deleteSelectedRows", {
                  count: selectedTrialRowIndices.length,
                })}
              </button>
            </>
          )}
        </FloatingMenu>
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
              if (
                selectedIndices &&
                selectedIndices.rowIndices.length *
                  selectedIndices.colIndices.length >
                  1
              ) {
                setBatchBooleanSelection(true);
              } else if (arrMenu.kind === "standard" && arrMenu.part) {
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
              if (
                selectedIndices &&
                selectedIndices.rowIndices.length *
                  selectedIndices.colIndices.length >
                  1
              ) {
                setBatchBooleanSelection(false);
              } else if (arrMenu.kind === "standard" && arrMenu.part) {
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
              if (
                selectedIndices &&
                selectedIndices.rowIndices.length *
                  selectedIndices.colIndices.length >
                  1
              ) {
                setBatchBooleanSelection(null);
              } else if (arrMenu.kind === "standard" && arrMenu.part) {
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

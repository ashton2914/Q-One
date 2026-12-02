import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  ArrowDownToLine,
  ArrowUpToLine,
  ClipboardCopy,
  ClipboardPaste,
  Copy,
  Eraser,
  Pencil,
  Plus,
  Scissors,
  Trash2,
} from "lucide-react";
import {
  buildGridTsv,
  normalizeGridRange,
  parseClipboardTsv,
  type CellEdit,
  type GridPosition,
  type GridRange,
  type NormalizedGridRange,
} from "../lib/annotationTable";
import type { MeasurementColumnSpec } from "../lib/measurements";
import type {
  MeasurementAttributeColumn,
  MeasurementSampleRow,
} from "../types/project";
import { useI18n } from "../contexts/I18nContext";
import { FloatingMenu } from "./ui";

export interface MeasurementGridProps {
  isActive?: boolean;
  attributeColumns: readonly MeasurementAttributeColumn[];
  measurementColumns: readonly MeasurementColumnSpec[];
  rows: readonly MeasurementSampleRow[];
  onApplyEdits: (edits: CellEdit[]) => void;
  onUndo?: () => void;
  onRedo?: () => void;
  onAddAttributeColumn: () => void;
  onRenameAttributeColumn: (columnId: string, name: string) => void;
  onDeleteAttributeColumn: (columnId: string) => void;
  onInsertRows: (
    anchorRowId: string | null,
    position: "above" | "below",
    count: number,
  ) => void;
  onDuplicateRows: (rowIds: string[]) => void;
  onDeleteRows: (rowIds: string[]) => void;
  onNotify?: (kind: "info" | "error", text: string) => void;
}

const ROW_HDR_WIDTH = 44;
const DEFAULT_ATTR_WIDTH = 128;
const DEFAULT_MEAS_WIDTH = 124;

type MenuState =
  | { kind: "cell"; x: number; y: number; row: number; col: number }
  | { kind: "attrHeader"; x: number; y: number; columnId: string };

function makeRange(
  startRow: number,
  startCol: number,
  endRow: number,
  endCol: number,
): GridRange {
  return { startRow, startCol, endRow, endCol };
}

export function MeasurementGrid({
  isActive = true,
  attributeColumns,
  measurementColumns,
  rows,
  onApplyEdits,
  onUndo,
  onRedo,
  onAddAttributeColumn,
  onRenameAttributeColumn,
  onDeleteAttributeColumn,
  onInsertRows,
  onDuplicateRows,
  onDeleteRows,
  onNotify,
}: MeasurementGridProps) {
  const { t } = useI18n();
  const containerRef = useRef<HTMLDivElement>(null);
  const editInputRef = useRef<HTMLInputElement>(null);
  const attrInputRef = useRef<HTMLInputElement>(null);
  const skipNextBlurCommitRef = useRef(false);

  const attrCount = attributeColumns.length;
  const totalCols = attrCount + measurementColumns.length;
  const rowCount = rows.length;

  const [colWidths, setColWidths] = useState<Record<string, number>>({});
  const [activeCell, setActiveCell] = useState<GridPosition | null>(
    rowCount > 0 && totalCols > 0 ? { row: 0, col: 0 } : null,
  );
  const [selection, setSelection] = useState<GridRange | null>(null);
  const [editCell, setEditCell] = useState<GridPosition | null>(null);
  const [editValue, setEditValue] = useState<string>("");
  const [fillPreview, setFillPreview] = useState<GridRange | null>(null);
  const [menu, setMenu] = useState<MenuState | null>(null);
  const [editingAttrId, setEditingAttrId] = useState<string | null>(null);
  const [draftAttrName, setDraftAttrName] = useState<string>("");

  // Close floating menu on outside pointerdown or Escape
  useEffect(() => {
    if (!menu) return;
    const onPointerDown = () => setMenu(null);
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.isComposing) return;
      if (e.key === "Escape") setMenu(null);
    };
    window.addEventListener("pointerdown", onPointerDown);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("pointerdown", onPointerDown);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [menu]);

  // Flatten matrix for fast cell reads and TSV export
  const matrix = useMemo<string[][]>(() => {
    return rows.map((row) => {
      const cells: string[] = [];
      for (const attr of attributeColumns) {
        cells.push(row.attributes[attr.id] ?? "");
      }
      for (const spec of measurementColumns) {
        cells.push(row.values[spec.key] ?? "");
      }
      return cells;
    });
  }, [rows, attributeColumns, measurementColumns]);

  const getAttrWidth = useCallback(
    (colId: string) => colWidths[`attr:${colId}`] ?? DEFAULT_ATTR_WIDTH,
    [colWidths],
  );

  const getMeasWidth = useCallback(
    (key: string) => colWidths[`meas:${key}`] ?? DEFAULT_MEAS_WIDTH,
    [colWidths],
  );

  const attrLeftOffsets = useMemo(() => {
    const offsets: number[] = [];
    let left = ROW_HDR_WIDTH;
    for (const col of attributeColumns) {
      offsets.push(left);
      left += getAttrWidth(col.id);
    }
    return offsets;
  }, [attributeColumns, getAttrWidth]);

  // Clamp selection when grid dimensions shrink
  useEffect(() => {
    setEditCell(null);
    setMenu(null);
    if (rowCount === 0 || totalCols === 0) {
      setActiveCell(null);
      setSelection(null);
      return;
    }
    setActiveCell((prev) => {
      if (!prev) return { row: 0, col: 0 };
      return {
        row: Math.min(prev.row, rowCount - 1),
        col: Math.min(prev.col, totalCols - 1),
      };
    });
    setSelection((prev) => {
      if (!prev) return null;
      return makeRange(
        Math.min(prev.startRow, rowCount - 1),
        Math.min(prev.startCol, totalCols - 1),
        Math.min(prev.endRow, rowCount - 1),
        Math.min(prev.endCol, totalCols - 1),
      );
    });
  }, [rowCount, totalCols]);

  // Focus inline cell editor
  useEffect(() => {
    if (!editCell) return;
    const input = editInputRef.current;
    if (input) {
      input.focus();
      input.setSelectionRange(input.value.length, input.value.length);
    }
  }, [editCell]);

  useEffect(() => {
    if (!editingAttrId) return;
    const input = attrInputRef.current;
    if (input) {
      input.focus();
      input.select();
    }
  }, [editingAttrId]);

  const effectiveRange = useMemo<GridRange | null>(() => {
    if (selection) return selection;
    if (activeCell) {
      return makeRange(
        activeCell.row,
        activeCell.col,
        activeCell.row,
        activeCell.col,
      );
    }
    return null;
  }, [selection, activeCell]);

  const normalizedRange = useMemo<NormalizedGridRange | null>(
    () => (effectiveRange ? normalizeGridRange(effectiveRange) : null),
    [effectiveRange],
  );

  const startEditingCell = useCallback(
    (row: number, col: number, initialValue?: string) => {
      if (row < 0 || row >= rowCount || col < 0 || col >= totalCols) return;
      setEditCell({ row, col });
      setEditValue(
        initialValue !== undefined ? initialValue : (matrix[row]?.[col] ?? ""),
      );
    },
    [rowCount, totalCols, matrix],
  );

  const commitEdit = useCallback(
    (moveDir?: "down" | "up" | "right" | "left") => {
      if (!editCell) return;
      const { row, col } = editCell;
      const prev = matrix[row]?.[col] ?? "";
      setEditCell(null);
      if (editValue !== prev) {
        onApplyEdits([{ row, col, value: editValue }]);
      }
      if (moveDir) {
        const nextRow =
          moveDir === "down"
            ? Math.min(rowCount - 1, row + 1)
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
        setSelection(makeRange(nextRow, nextCol, nextRow, nextCol));
      }
      requestAnimationFrame(() => containerRef.current?.focus());
    },
    [editCell, editValue, matrix, onApplyEdits, rowCount, totalCols],
  );

  const cancelEdit = useCallback(() => {
    skipNextBlurCommitRef.current = true;
    setEditCell(null);
    requestAnimationFrame(() => containerRef.current?.focus());
  }, []);

  const copySelectionToClipboard = useCallback(async () => {
    if (!normalizedRange) return;
    const rowIndices: number[] = [];
    for (let r = normalizedRange.r1; r <= normalizedRange.r2; r += 1) {
      rowIndices.push(r);
    }
    const colIndices: number[] = [];
    for (let c = normalizedRange.c1; c <= normalizedRange.c2; c += 1) {
      colIndices.push(c);
    }
    const tsv = buildGridTsv(matrix, rowIndices, colIndices);
    try {
      await navigator.clipboard.writeText(tsv);
      onNotify?.("info", t("common.copied"));
    } catch {
      onNotify?.("error", t("grid.clipboardWriteFailed"));
    }
  }, [normalizedRange, matrix, onNotify, t]);

  const clearSelection = useCallback(() => {
    if (!normalizedRange) return;
    const edits: CellEdit[] = [];
    for (let r = normalizedRange.r1; r <= normalizedRange.r2; r += 1) {
      for (let c = normalizedRange.c1; c <= normalizedRange.c2; c += 1) {
        edits.push({ row: r, col: c, value: "" });
      }
    }
    if (edits.length > 0) {
      onApplyEdits(edits);
    }
  }, [normalizedRange, onApplyEdits]);

  const cutSelection = useCallback(async () => {
    await copySelectionToClipboard();
    clearSelection();
  }, [copySelectionToClipboard, clearSelection]);

  const pasteFromText = useCallback(
    (rawText: string) => {
      if (!effectiveRange || totalCols === 0) return;
      const parsed = parseClipboardTsv(rawText);
      if (parsed.length === 0) return;
      const norm = normalizeGridRange(effectiveRange);
      const edits: CellEdit[] = [];

      // 1x1 broadcast across selected range
      if (parsed.length === 1 && parsed[0].length === 1) {
        const val = parsed[0][0];
        for (let r = norm.r1; r <= norm.r2; r += 1) {
          for (let c = norm.c1; c <= norm.c2; c += 1) {
            edits.push({ row: r, col: c, value: val });
          }
        }
      } else {
        // Multi-cell paste starting at top-left (auto-expands rows beyond rowCount)
        for (let dr = 0; dr < parsed.length; dr += 1) {
          const targetRow = norm.r1 + dr;
          const srcRow = parsed[dr];
          for (let dc = 0; dc < srcRow.length; dc += 1) {
            const targetCol = norm.c1 + dc;
            if (targetCol >= totalCols) break;
            edits.push({ row: targetRow, col: targetCol, value: srcRow[dc] });
          }
        }
      }
      if (edits.length > 0) {
        onApplyEdits(edits);
      }
    },
    [effectiveRange, totalCols, onApplyEdits],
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
    if (!normalizedRange || normalizedRange.r2 <= normalizedRange.r1) {
      return;
    }
    const edits: CellEdit[] = [];
    for (let c = normalizedRange.c1; c <= normalizedRange.c2; c += 1) {
      const sourceVal = matrix[normalizedRange.r1]?.[c] ?? "";
      for (let r = normalizedRange.r1 + 1; r <= normalizedRange.r2; r += 1) {
        edits.push({ row: r, col: c, value: sourceVal });
      }
    }
    if (edits.length > 0) onApplyEdits(edits);
  }, [normalizedRange, matrix, onApplyEdits]);

  // Pointer drag selection
  const dragAnchorRef = useRef<GridPosition | null>(null);
  const handleCellPointerDown = (
    e: React.PointerEvent,
    row: number,
    col: number,
  ) => {
    if (e.button !== 0) return;
    if (editCell && editCell.row === row && editCell.col === col) return;
    if (editCell) commitEdit();
    setMenu(null);

    if (e.shiftKey && activeCell) {
      setSelection(makeRange(activeCell.row, activeCell.col, row, col));
    } else {
      setActiveCell({ row, col });
      setSelection(makeRange(row, col, row, col));
      dragAnchorRef.current = { row, col };
    }
    containerRef.current?.focus();
  };

  const handleCellPointerEnter = (row: number, col: number) => {
    if (!dragAnchorRef.current) return;
    setSelection(
      makeRange(dragAnchorRef.current.row, dragAnchorRef.current.col, row, col),
    );
  };

  useEffect(() => {
    const onPointerUp = () => {
      dragAnchorRef.current = null;
    };
    window.addEventListener("pointerup", onPointerUp);
    window.addEventListener("pointercancel", onPointerUp);
    return () => {
      window.removeEventListener("pointerup", onPointerUp);
      window.removeEventListener("pointercancel", onPointerUp);
    };
  }, []);

  // Fill handle drag
  const fillSourceRef = useRef<NormalizedGridRange | null>(null);
  const fillPreviewRef = useRef<GridRange | null>(null);
  fillPreviewRef.current = fillPreview;

  const handleFillHandlePointerDown = (e: React.PointerEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (!normalizedRange) return;
    fillSourceRef.current = normalizedRange;
    setFillPreview(
      makeRange(
        normalizedRange.r1,
        normalizedRange.c1,
        normalizedRange.r2,
        normalizedRange.c2,
      ),
    );

    const onMove = (ev: PointerEvent) => {
      const target = document.elementFromPoint(ev.clientX, ev.clientY);
      const cellEl = target?.closest<HTMLElement>(
        "[data-mgrid-row][data-mgrid-col]",
      );
      if (!cellEl || !fillSourceRef.current) return;
      const r = Number(cellEl.dataset.mgridRow);
      const c = Number(cellEl.dataset.mgridCol);
      if (!Number.isFinite(r) || !Number.isFinite(c)) return;
      const src = fillSourceRef.current;
      setFillPreview(
        makeRange(Math.min(src.r1, r), src.c1, Math.max(src.r2, r), src.c2),
      );
    };

    const onUp = () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onUp);
      const src = fillSourceRef.current;
      const preview = fillPreviewRef.current;
      fillSourceRef.current = null;
      setFillPreview(null);
      if (!src || !preview) return;
      const pNorm = normalizeGridRange(preview);
      const srcHeight = src.r2 - src.r1 + 1;
      const edits: CellEdit[] = [];
      for (let r = pNorm.r1; r <= pNorm.r2; r += 1) {
        if (r >= src.r1 && r <= src.r2) continue;
        const srcRowOffset =
          (((r - src.r1) % srcHeight) + srcHeight) % srcHeight;
        const srcRow = src.r1 + srcRowOffset;
        for (let c = src.c1; c <= src.c2; c += 1) {
          edits.push({ row: r, col: c, value: matrix[srcRow]?.[c] ?? "" });
        }
      }
      if (edits.length > 0) {
        onApplyEdits(edits);
        setSelection(preview);
      }
    };

    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onUp);
  };

  // Pointer column resize
  const handleResizePointerDown = (
    e: React.PointerEvent,
    widthKey: string,
    currentWidth: number,
  ) => {
    e.preventDefault();
    e.stopPropagation();
    const startX = e.clientX;
    const onMove = (ev: PointerEvent) => {
      const next = Math.max(
        76,
        Math.min(360, currentWidth + (ev.clientX - startX)),
      );
      setColWidths((prev) => ({ ...prev, [widthKey]: next }));
    };
    const onUp = () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onUp);
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onUp);
  };

  // Keyboard navigation & shortcuts on container
  const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (!isActive || editCell || editingAttrId) return;
    if (e.nativeEvent.isComposing) return;
    const target = e.target as HTMLElement | null;
    if (
      target &&
      (target.tagName === "INPUT" ||
        target.tagName === "TEXTAREA" ||
        target.tagName === "SELECT" ||
        target.isContentEditable)
    ) {
      return;
    }

    const mod = e.metaKey || e.ctrlKey;
    if (mod && e.key.toLowerCase() === "z") {
      e.preventDefault();
      if (e.shiftKey) onRedo?.();
      else onUndo?.();
      return;
    }
    if (mod && e.key.toLowerCase() === "y") {
      e.preventDefault();
      onRedo?.();
      return;
    }
    if (mod && e.key.toLowerCase() === "c") {
      e.preventDefault();
      void copySelectionToClipboard();
      return;
    }
    if (mod && e.key.toLowerCase() === "x") {
      e.preventDefault();
      void cutSelection();
      return;
    }
    if (mod && e.key.toLowerCase() === "d") {
      e.preventDefault();
      fillDownSelection();
      return;
    }

    if (!activeCell) return;

    const moveTo = (nextRow: number, nextCol: number, extend: boolean) => {
      const r = Math.max(0, Math.min(rowCount - 1, nextRow));
      const c = Math.max(0, Math.min(totalCols - 1, nextCol));
      if (extend) {
        setSelection((prev) =>
          makeRange(
            prev?.startRow ?? activeCell.row,
            prev?.startCol ?? activeCell.col,
            r,
            c,
          ),
        );
      } else {
        setActiveCell({ row: r, col: c });
        setSelection(makeRange(r, c, r, c));
      }
    };

    const curEndRow = e.shiftKey
      ? (selection?.endRow ?? activeCell.row)
      : activeCell.row;
    const curEndCol = e.shiftKey
      ? (selection?.endCol ?? activeCell.col)
      : activeCell.col;

    if (e.key === "ArrowDown") {
      e.preventDefault();
      moveTo(curEndRow + 1, curEndCol, e.shiftKey);
      return;
    }
    if (e.key === "ArrowUp") {
      e.preventDefault();
      moveTo(curEndRow - 1, curEndCol, e.shiftKey);
      return;
    }
    if (e.key === "ArrowRight") {
      e.preventDefault();
      moveTo(curEndRow, curEndCol + 1, e.shiftKey);
      return;
    }
    if (e.key === "ArrowLeft") {
      e.preventDefault();
      moveTo(curEndRow, curEndCol - 1, e.shiftKey);
      return;
    }
    if (e.key === "Tab") {
      e.preventDefault();
      moveTo(activeCell.row, activeCell.col + (e.shiftKey ? -1 : 1), false);
      return;
    }
    if (e.key === "Enter" || e.key === "F2") {
      e.preventDefault();
      startEditingCell(activeCell.row, activeCell.col);
      return;
    }
    if (e.key === "Backspace" || e.key === "Delete") {
      e.preventDefault();
      clearSelection();
      return;
    }
    if (e.key === "Escape") {
      setMenu(null);
      return;
    }
    if (!mod && !e.altKey && e.key.length === 1) {
      e.preventDefault();
      startEditingCell(activeCell.row, activeCell.col, e.key);
    }
  };

  const handlePaste = (e: React.ClipboardEvent<HTMLDivElement>) => {
    if (editCell || editingAttrId) return;
    const text = e.clipboardData?.getData("text/plain");
    if (!text) return;
    e.preventDefault();
    pasteFromText(text);
  };

  const selectedRowIds = useMemo(() => {
    if (!normalizedRange) return [];
    const ids: string[] = [];
    for (let r = normalizedRange.r1; r <= normalizedRange.r2; r += 1) {
      const row = rows[r];
      if (row) ids.push(row.id);
    }
    return ids;
  }, [normalizedRange, rows]);

  const fillNorm = fillPreview ? normalizeGridRange(fillPreview) : null;

  const commitAttrRename = () => {
    if (!editingAttrId) return;
    const id = editingAttrId;
    const name = draftAttrName.trim();
    setEditingAttrId(null);
    if (name) {
      onRenameAttributeColumn(id, name);
    }
  };

  return (
    <div
      ref={containerRef}
      tabIndex={0}
      onKeyDown={handleKeyDown}
      onPaste={handlePaste}
      className="relative isolate flex min-h-0 min-w-0 flex-1 flex-col overflow-auto bg-surface-canvas outline-none select-none"
    >
      <table className="w-max min-w-full border-separate border-spacing-0 text-xs">
        <thead className="sticky top-0 z-30 bg-surface-chrome">
          {/* Header Row 1: Column Identifiers */}
          <tr className="bg-surface-chrome text-[11px] font-medium text-ink-primary">
            <th
              rowSpan={2}
              style={{
                width: ROW_HDR_WIDTH,
                minWidth: ROW_HDR_WIDTH,
                maxWidth: ROW_HDR_WIDTH,
                left: 0,
              }}
              className="sticky z-40 border-b-2 border-b-border-subtle border-r border-r-border-subtle bg-surface-chrome px-1.5 py-1.5 text-center font-mono text-[10px] text-ink-subtle"
            >
              #
            </th>

            {attributeColumns.map((col, idx) => {
              const width = getAttrWidth(col.id);
              const isLastAttr = idx === attributeColumns.length - 1;
              const isEditingThis = editingAttrId === col.id;
              return (
                <th
                  key={col.id}
                  rowSpan={2}
                  style={{
                    width,
                    minWidth: width,
                    maxWidth: width,
                    left: attrLeftOffsets[idx],
                  }}
                  onDoubleClick={() => {
                    setEditingAttrId(col.id);
                    setDraftAttrName(col.name);
                  }}
                  onContextMenu={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    setMenu({
                      kind: "attrHeader",
                      x: e.clientX,
                      y: e.clientY,
                      columnId: col.id,
                    });
                  }}
                  className={`group/attr sticky z-40 border-b-2 border-b-border-subtle bg-surface-chrome px-2 py-1.5 text-left align-middle ${
                    isLastAttr
                      ? "border-r-2 border-r-border-control"
                      : "border-r border-r-border-subtle"
                  }`}
                >
                  <div className="flex items-center justify-between gap-1">
                    {isEditingThis ? (
                      <input
                        ref={attrInputRef}
                        type="text"
                        value={draftAttrName}
                        onChange={(e) => setDraftAttrName(e.target.value)}
                        onBlur={commitAttrRename}
                        onKeyDown={(e) => {
                          if (e.nativeEvent.isComposing) return;
                          if (e.key === "Enter") {
                            e.preventDefault();
                            commitAttrRename();
                          } else if (e.key === "Escape") {
                            e.preventDefault();
                            setEditingAttrId(null);
                          }
                        }}
                        className="min-w-0 flex-1 rounded border border-blue-500/80 bg-surface-canvas px-1 py-0.5 text-[11px] font-medium text-ink-primary focus:outline-none"
                      />
                    ) : (
                      <span
                        title={t("measurement.renameAttrColTooltip")}
                        className="truncate text-[11px] font-semibold text-ink-secondary"
                      >
                        {col.name}
                      </span>
                    )}
                    {isLastAttr && !isEditingThis && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onAddAttributeColumn();
                        }}
                        title={t("measurement.addAttributeColumn")}
                        aria-label={t("measurement.addAttributeColumn")}
                        className="inline-flex h-4 w-4 shrink-0 items-center justify-center rounded border border-border-control bg-surface-canvas text-ink-muted transition-colors hover:bg-surface-hover hover:text-ink-primary"
                      >
                        <Plus className="h-3 w-3" />
                      </button>
                    )}
                  </div>
                  <div
                    onPointerDown={(e) =>
                      handleResizePointerDown(e, `attr:${col.id}`, width)
                    }
                    className="absolute right-0 top-0 bottom-0 w-1.5 cursor-col-resize hover:bg-blue-500/60"
                  />
                </th>
              );
            })}

            {attributeColumns.length === 0 && (
              <th
                rowSpan={2}
                style={{
                  width: 32,
                  minWidth: 32,
                  maxWidth: 32,
                  left: ROW_HDR_WIDTH,
                }}
                className="sticky z-40 border-b-2 border-b-border-subtle border-r-2 border-r-border-control bg-surface-chrome px-1 text-center"
              >
                <button
                  type="button"
                  onClick={onAddAttributeColumn}
                  title={t("measurement.addAttributeColumn")}
                  aria-label={t("measurement.addAttributeColumn")}
                  className="inline-flex h-5 w-5 items-center justify-center rounded border border-border-control bg-surface-canvas text-ink-muted hover:bg-surface-hover hover:text-ink-primary"
                >
                  <Plus className="h-3 w-3" />
                </button>
              </th>
            )}

            {measurementColumns.map((spec) => {
              const width = getMeasWidth(spec.key);
              return (
                <th
                  key={spec.key}
                  style={{ width, minWidth: width }}
                  className="relative border-b border-b-border-subtle border-r border-r-border-subtle bg-surface-chrome px-2 py-1.5 text-left align-top"
                >
                  <div className="flex items-center justify-between gap-1">
                    <span className="truncate font-mono text-[11px] font-semibold text-ink-primary">
                      {spec.headerId}
                    </span>
                    <div className="flex shrink-0 items-center gap-1">
                      {spec.instanceLabel && (
                        <span className="rounded bg-surface-raised px-1 py-[1px] font-mono text-[9px] text-ink-muted">
                          {spec.instanceLabel}
                        </span>
                      )}
                      {spec.dimensionType && (
                        <span className="rounded border border-border-control bg-surface-canvas px-1 py-[1px] font-mono text-[9px] text-ink-subtle">
                          {spec.dimensionType}
                        </span>
                      )}
                    </div>
                  </div>
                  <div
                    onPointerDown={(e) =>
                      handleResizePointerDown(e, `meas:${spec.key}`, width)
                    }
                    className="absolute right-0 top-0 bottom-0 w-1.5 cursor-col-resize hover:bg-blue-500/60"
                  />
                </th>
              );
            })}
          </tr>

          {/* Header Row 2: Dimension Specification Summary */}
          <tr className="bg-surface-canvas text-[10px] text-ink-muted">
            {measurementColumns.map((spec) => {
              const width = getMeasWidth(spec.key);
              return (
                <th
                  key={`${spec.key}-spec`}
                  style={{ width, minWidth: width }}
                  title={[spec.specPrimary, spec.specSecondary, spec.unit]
                    .filter(Boolean)
                    .join(" ")}
                  className="border-b-2 border-b-border-subtle border-r border-r-border-subtle bg-surface-canvas px-2 py-1 text-left font-normal"
                >
                  <div className="flex items-baseline justify-between gap-1">
                    <span className="truncate font-mono text-[11px] font-medium text-ink-secondary">
                      {spec.specPrimary}
                    </span>
                    {spec.unit && (
                      <span className="shrink-0 font-mono text-[9px] text-ink-subtle">
                        {spec.unit}
                      </span>
                    )}
                  </div>
                  <div className="mt-0.5 min-h-[13px] truncate font-mono text-[10px] text-ink-subtle">
                    {spec.specSecondary || "\u00A0"}
                  </div>
                </th>
              );
            })}
          </tr>
        </thead>

        <tbody>
          {rows.map((row, rowIdx) => {
            const isRowSelected =
              normalizedRange !== null &&
              rowIdx >= normalizedRange.r1 &&
              rowIdx <= normalizedRange.r2;
            return (
              <tr
                key={row.id}
                className="bg-surface-canvas hover:bg-surface-raised/25"
              >
                <td
                  style={{
                    width: ROW_HDR_WIDTH,
                    minWidth: ROW_HDR_WIDTH,
                    maxWidth: ROW_HDR_WIDTH,
                    left: 0,
                  }}
                  onClick={() => {
                    if (totalCols === 0) return;
                    setActiveCell({ row: rowIdx, col: 0 });
                    setSelection(makeRange(rowIdx, 0, rowIdx, totalCols - 1));
                    containerRef.current?.focus();
                  }}
                  onContextMenu={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    if (!isRowSelected && totalCols > 0) {
                      setActiveCell({ row: rowIdx, col: 0 });
                      setSelection(makeRange(rowIdx, 0, rowIdx, totalCols - 1));
                    }
                    setMenu({
                      kind: "cell",
                      x: e.clientX,
                      y: e.clientY,
                      row: rowIdx,
                      col: 0,
                    });
                  }}
                  className={`sticky z-20 cursor-pointer border-b border-b-border-subtle border-r border-r-border-subtle px-1.5 py-1 text-center font-mono text-[10px] ${
                    isRowSelected
                      ? "bg-[color-mix(in_srgb,var(--color-surface-chrome)_80%,var(--color-accent-selection))] text-blue-300"
                      : "bg-surface-chrome text-ink-subtle"
                  }`}
                >
                  {rowIdx + 1}
                </td>

                {/* Sticky Attribute Cells */}
                {attributeColumns.map((attrCol, colIdx) => {
                  const width = getAttrWidth(attrCol.id);
                  const isLastAttr = colIdx === attributeColumns.length - 1;
                  const val = matrix[rowIdx]?.[colIdx] ?? "";
                  const isActiveCell =
                    activeCell?.row === rowIdx && activeCell?.col === colIdx;
                  const isSelected =
                    normalizedRange !== null &&
                    rowIdx >= normalizedRange.r1 &&
                    rowIdx <= normalizedRange.r2 &&
                    colIdx >= normalizedRange.c1 &&
                    colIdx <= normalizedRange.c2;
                  const isFillTarget =
                    fillNorm !== null &&
                    rowIdx >= fillNorm.r1 &&
                    rowIdx <= fillNorm.r2 &&
                    colIdx >= fillNorm.c1 &&
                    colIdx <= fillNorm.c2;
                  const isEditing =
                    editCell?.row === rowIdx && editCell?.col === colIdx;
                  const showFillHandle =
                    !editCell &&
                    normalizedRange !== null &&
                    rowIdx === normalizedRange.r2 &&
                    colIdx === normalizedRange.c2;

                  return (
                    <td
                      key={attrCol.id}
                      data-mgrid-row={rowIdx}
                      data-mgrid-col={colIdx}
                      style={{
                        width,
                        minWidth: width,
                        maxWidth: width,
                        left: attrLeftOffsets[colIdx],
                      }}
                      onPointerDown={(e) =>
                        handleCellPointerDown(e, rowIdx, colIdx)
                      }
                      onPointerEnter={() =>
                        handleCellPointerEnter(rowIdx, colIdx)
                      }
                      onDoubleClick={() => startEditingCell(rowIdx, colIdx)}
                      onContextMenu={(e) => {
                        e.preventDefault();
                        e.stopPropagation();
                        if (!isSelected) {
                          setActiveCell({ row: rowIdx, col: colIdx });
                          setSelection(
                            makeRange(rowIdx, colIdx, rowIdx, colIdx),
                          );
                        }
                        setMenu({
                          kind: "cell",
                          x: e.clientX,
                          y: e.clientY,
                          row: rowIdx,
                          col: colIdx,
                        });
                      }}
                      className={`sticky ${
                        showFillHandle || isEditing ? "z-[25]" : "z-20"
                      } h-7 border-b border-b-border-subtle px-2 py-0.5 text-left font-mono text-xs ${
                        isLastAttr
                          ? "border-r-2 border-r-border-control"
                          : "border-r border-r-border-subtle"
                      } ${
                        isSelected
                          ? "bg-[color-mix(in_srgb,var(--color-surface-chrome)_85%,var(--color-accent-selection))] text-ink-primary"
                          : "bg-surface-chrome text-ink-secondary"
                      } ${isActiveCell ? "ring-1 ring-inset ring-blue-500" : ""} ${
                        isFillTarget
                          ? "outline-1 -outline-offset-1 outline-dashed outline-blue-400"
                          : ""
                      }`}
                    >
                      {isEditing ? (
                        <input
                          ref={editInputRef}
                          type="text"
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
                          className="h-full w-full bg-surface-canvas px-0.5 font-mono text-xs text-ink-primary focus:outline-none"
                        />
                      ) : (
                        <span className="block truncate">
                          {val || <span className="text-ink-disabled">—</span>}
                        </span>
                      )}
                      {showFillHandle && (
                        <span
                          onPointerDown={handleFillHandlePointerDown}
                          className="absolute -right-[3px] -bottom-[3px] z-30 h-2 w-2 cursor-crosshair border border-surface-chrome bg-blue-500"
                        />
                      )}
                    </td>
                  );
                })}

                {attributeColumns.length === 0 && (
                  <td
                    style={{
                      width: 32,
                      minWidth: 32,
                      maxWidth: 32,
                      left: ROW_HDR_WIDTH,
                    }}
                    className="sticky z-20 border-b border-b-border-subtle border-r-2 border-r-border-control bg-surface-chrome"
                  />
                )}

                {/* Horizontally Scrollable Measurement Cells */}
                {measurementColumns.map((spec, measIdx) => {
                  const colIdx = attrCount + measIdx;
                  const width = getMeasWidth(spec.key);
                  const val = matrix[rowIdx]?.[colIdx] ?? "";
                  const isActiveCell =
                    activeCell?.row === rowIdx && activeCell?.col === colIdx;
                  const isSelected =
                    normalizedRange !== null &&
                    rowIdx >= normalizedRange.r1 &&
                    rowIdx <= normalizedRange.r2 &&
                    colIdx >= normalizedRange.c1 &&
                    colIdx <= normalizedRange.c2;
                  const isFillTarget =
                    fillNorm !== null &&
                    rowIdx >= fillNorm.r1 &&
                    rowIdx <= fillNorm.r2 &&
                    colIdx >= fillNorm.c1 &&
                    colIdx <= fillNorm.c2;
                  const isEditing =
                    editCell?.row === rowIdx && editCell?.col === colIdx;
                  const showFillHandle =
                    !editCell &&
                    normalizedRange !== null &&
                    rowIdx === normalizedRange.r2 &&
                    colIdx === normalizedRange.c2;

                  return (
                    <td
                      key={spec.key}
                      data-mgrid-row={rowIdx}
                      data-mgrid-col={colIdx}
                      style={{ width, minWidth: width }}
                      onPointerDown={(e) =>
                        handleCellPointerDown(e, rowIdx, colIdx)
                      }
                      onPointerEnter={() =>
                        handleCellPointerEnter(rowIdx, colIdx)
                      }
                      onDoubleClick={() => startEditingCell(rowIdx, colIdx)}
                      onContextMenu={(e) => {
                        e.preventDefault();
                        e.stopPropagation();
                        if (!isSelected) {
                          setActiveCell({ row: rowIdx, col: colIdx });
                          setSelection(
                            makeRange(rowIdx, colIdx, rowIdx, colIdx),
                          );
                        }
                        setMenu({
                          kind: "cell",
                          x: e.clientX,
                          y: e.clientY,
                          row: rowIdx,
                          col: colIdx,
                        });
                      }}
                      className={`relative h-7 border-b border-b-border-subtle border-r border-r-border-subtle px-2 py-0.5 font-mono text-xs ${
                        spec.isNumeric ? "text-right" : "text-left"
                      } ${
                        isSelected
                          ? "bg-blue-500/15 text-ink-primary"
                          : "text-ink-primary"
                      } ${isActiveCell ? "ring-1 ring-inset ring-blue-500" : ""} ${
                        isFillTarget
                          ? "outline-1 -outline-offset-1 outline-dashed outline-blue-400"
                          : ""
                      }`}
                    >
                      {isEditing ? (
                        <input
                          ref={editInputRef}
                          type="text"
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
                          className={`h-full w-full bg-surface-chrome px-1 font-mono text-xs text-ink-primary focus:outline-none ${
                            spec.isNumeric ? "text-right" : "text-left"
                          }`}
                        />
                      ) : (
                        <span className="block truncate">
                          {val || <span className="text-ink-disabled">—</span>}
                        </span>
                      )}
                      {showFillHandle && (
                        <span
                          onPointerDown={handleFillHandlePointerDown}
                          className="absolute -right-[3px] -bottom-[3px] z-10 h-2 w-2 cursor-crosshair border border-surface-chrome bg-blue-500"
                        />
                      )}
                    </td>
                  );
                })}
              </tr>
            );
          })}
        </tbody>
      </table>

      {/* Context Menu */}
      {menu?.kind === "cell" && (
        <FloatingMenu
          x={menu.x}
          y={menu.y}
          role="menu"
          onPointerDown={(e) => e.stopPropagation()}
          className="w-48 rounded-md border border-border-control bg-surface-chrome py-1 text-xs shadow-2xl"
        >
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              setMenu(null);
              void copySelectionToClipboard();
            }}
            className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-ink-secondary hover:bg-surface-raised hover:text-ink-primary"
          >
            <ClipboardCopy className="h-3.5 w-3.5 text-ink-muted" />
            {t("grid.copy")}
          </button>
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              setMenu(null);
              void cutSelection();
            }}
            className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-ink-secondary hover:bg-surface-raised hover:text-ink-primary"
          >
            <Scissors className="h-3.5 w-3.5 text-ink-muted" />
            {t("grid.cut")}
          </button>
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              setMenu(null);
              void pasteFromClipboard();
            }}
            className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-ink-secondary hover:bg-surface-raised hover:text-ink-primary"
          >
            <ClipboardPaste className="h-3.5 w-3.5 text-ink-muted" />
            {t("grid.paste")}
          </button>
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              setMenu(null);
              clearSelection();
            }}
            className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-ink-secondary hover:bg-surface-raised hover:text-ink-primary"
          >
            <Eraser className="h-3.5 w-3.5 text-ink-muted" />
            {t("grid.clearCells")}
          </button>
          <div className="my-1 border-t border-border-subtle" />
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              const anchorId = rows[menu.row]?.id ?? null;
              setMenu(null);
              onInsertRows(anchorId, "above", 1);
            }}
            className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-ink-secondary hover:bg-surface-raised hover:text-ink-primary"
          >
            <ArrowUpToLine className="h-3.5 w-3.5 text-ink-muted" />
            {t("grid.insertRowAbove")}
          </button>
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              const anchorId = rows[menu.row]?.id ?? null;
              setMenu(null);
              onInsertRows(anchorId, "below", 1);
            }}
            className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-ink-secondary hover:bg-surface-raised hover:text-ink-primary"
          >
            <ArrowDownToLine className="h-3.5 w-3.5 text-ink-muted" />
            {t("grid.insertRowBelow")}
          </button>
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              const ids =
                selectedRowIds.length > 0
                  ? selectedRowIds
                  : rows[menu.row]
                    ? [rows[menu.row].id]
                    : [];
              setMenu(null);
              if (ids.length > 0) onDuplicateRows(ids);
            }}
            className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-ink-secondary hover:bg-surface-raised hover:text-ink-primary"
          >
            <Copy className="h-3.5 w-3.5 text-ink-muted" />
            {t("measurement.duplicateRow")}
          </button>
          {rows.length > 1 && (
            <>
              <div className="my-1 border-t border-border-subtle" />
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  const ids =
                    selectedRowIds.length > 0
                      ? selectedRowIds
                      : rows[menu.row]
                        ? [rows[menu.row].id]
                        : [];
                  setMenu(null);
                  if (ids.length > 0) onDeleteRows(ids);
                }}
                className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-rose-400 hover:bg-rose-950/60 hover:text-rose-300"
              >
                <Trash2 className="h-3.5 w-3.5" />
                {t("measurement.deleteRow")}
              </button>
            </>
          )}
        </FloatingMenu>
      )}

      {menu?.kind === "attrHeader" &&
        (() => {
          const col = attributeColumns.find((c) => c.id === menu.columnId);
          if (!col) return null;
          return (
            <FloatingMenu
              x={menu.x}
              y={menu.y}
              role="menu"
              onPointerDown={(e) => e.stopPropagation()}
              className="w-44 rounded-md border border-border-control bg-surface-chrome py-1 text-xs shadow-2xl"
            >
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setMenu(null);
                  setEditingAttrId(col.id);
                  setDraftAttrName(col.name);
                }}
                className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-ink-secondary hover:bg-surface-raised hover:text-ink-primary"
              >
                <Pencil className="h-3.5 w-3.5 text-ink-muted" />
                {t("drawings.rename")}
              </button>
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setMenu(null);
                  onDeleteAttributeColumn(col.id);
                }}
                className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-rose-400 hover:bg-rose-950/60 hover:text-rose-300"
              >
                <Trash2 className="h-3.5 w-3.5" />
                {t("measurement.deleteAttrCol")}
              </button>
            </FloatingMenu>
          );
        })()}
    </div>
  );
}

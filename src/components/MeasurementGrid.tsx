import React, {
  memo,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  ArrowDownToLine,
  ArrowUpToLine,
  Check,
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
  normalizeGridRange,
  parseClipboardTsv,
  type CellEdit,
  type GridPosition,
  type GridRange,
  type NormalizedGridRange,
} from "../lib/annotationTable";
import {
  buildMeasurementSelectionTsv,
  getMeasurementGridCellValue,
  normalizeBooleanMeasurementValue,
  type MeasurementColumnSpec,
  type MeasurementCopyHeaderMode,
} from "../lib/measurements";
import {
  areGridWindowsEqual,
  buildMeasurementColOffsets,
  computeCellScrollPosition,
  computeMeasurementGridWindow,
  type MeasurementGridWindow,
} from "../lib/measurementGridWindow";
import type {
  MeasurementAttributeColumn,
  MeasurementNonDimInputMode,
  MeasurementSampleRow,
} from "../types/project";
import { useI18n } from "../contexts/I18nContext";
import { FloatingMenu } from "./ui";

export interface MeasurementGridProps {
  datasetId?: string;
  isActive?: boolean;
  attributeColumns: readonly MeasurementAttributeColumn[];
  measurementColumns: readonly MeasurementColumnSpec[];
  rows: readonly MeasurementSampleRow[];
  onApplyEdits: (edits: CellEdit[]) => void;
  onUndo?: () => void;
  onRedo?: () => void;
  onAddAttributeColumn: () => void;
  onRenameAttributeColumn: (columnId: string, name: string) => void;
  onReorderAttributeColumns: (fromIndex: number, toIndex: number) => void;
  onDeleteAttributeColumn: (columnId: string) => void;
  onInsertRows: (
    anchorRowId: string | null,
    position: "above" | "below",
    count: number,
  ) => void;
  onDuplicateRows: (rowIds: string[]) => void;
  onDeleteRows: (rowIds: string[]) => void;
  onSetNonDimColumnMode?: (
    dimensionId: string,
    mode: MeasurementNonDimInputMode,
  ) => void;
  onNotify?: (kind: "info" | "error", text: string) => void;
}

const ROW_HDR_WIDTH = 44;
const EMPTY_ATTR_WIDTH = 32;
const DEFAULT_ATTR_WIDTH = 128;
const DEFAULT_MEAS_WIDTH = 124;
const ROW_HEIGHT = 28;
const DEFAULT_HEADER_HEIGHT = 66;
const OVERSCAN_ROWS = 6;
const OVERSCAN_COLS = 4;

type MenuState =
  | { kind: "cell"; x: number; y: number; row: number; col: number }
  | { kind: "attrHeader"; x: number; y: number; columnId: string }
  | {
      kind: "nonDimMode";
      x: number;
      y: number;
      dimensionId: string;
      currentMode: MeasurementNonDimInputMode;
    };

type AttrDragState = {
  columnId: string;
  fromIndex: number;
  pointerId: number;
  startX: number;
  startY: number;
  active: boolean;
  targetSlot: number;
};

function makeRange(
  startRow: number,
  startCol: number,
  endRow: number,
  endCol: number,
): GridRange {
  return { startRow, startCol, endRow, endCol };
}

interface MeasurementGridRowProps {
  row: MeasurementSampleRow;
  rowIdx: number;
  attributeColumns: readonly MeasurementAttributeColumn[];
  attrWidths: readonly number[];
  attrLeftOffsets: readonly number[];
  visibleMeasurementColumns: readonly MeasurementColumnSpec[];
  visibleMeasWidths: readonly number[];
  startMeasCol: number;
  leftSpacerWidth: number;
  rightSpacerWidth: number;
  isRowSelected: boolean;
  selColStart: number;
  selColEnd: number;
  activeCol: number;
  editCol: number;
  editValue: string;
  fillColStart: number;
  fillColEnd: number;
  fillHandleCol: number;
  editInputRef: React.RefObject<HTMLInputElement | null>;
  editSelectRef: React.RefObject<HTMLSelectElement | null>;
  onEditValueChange: (
    e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>,
  ) => void;
  onEditBlur: () => void;
  onEditKeyDown: (
    e: React.KeyboardEvent<HTMLInputElement | HTMLSelectElement>,
  ) => void;
  onFillHandlePointerDown: (e: React.PointerEvent) => void;
}

const MeasurementGridRow = memo(function MeasurementGridRow({
  row,
  rowIdx,
  attributeColumns,
  attrWidths,
  attrLeftOffsets,
  visibleMeasurementColumns,
  visibleMeasWidths,
  startMeasCol,
  leftSpacerWidth,
  rightSpacerWidth,
  isRowSelected,
  selColStart,
  selColEnd,
  activeCol,
  editCol,
  editValue,
  fillColStart,
  fillColEnd,
  fillHandleCol,
  editInputRef,
  editSelectRef,
  onEditValueChange,
  onEditBlur,
  onEditKeyDown,
  onFillHandlePointerDown,
}: MeasurementGridRowProps) {
  const attrCount = attributeColumns.length;

  return (
    <tr className="group/row bg-surface-canvas">
      <td
        data-mgrid-rowhdr={rowIdx}
        style={{
          width: ROW_HDR_WIDTH,
          minWidth: ROW_HDR_WIDTH,
          maxWidth: ROW_HDR_WIDTH,
          height: ROW_HEIGHT,
          left: 0,
        }}
        className={`sticky z-20 box-border cursor-pointer border-b border-r border-border-subtle px-1.5 py-0.5 text-center font-mono text-[10px] ${
          isRowSelected
            ? "bg-[color-mix(in_srgb,var(--color-surface-chrome)_80%,var(--color-accent-selection)_20%)] text-blue-300"
            : "bg-surface-chrome text-ink-subtle"
        }`}
      >
        {rowIdx + 1}
      </td>

      {attributeColumns.map((attrCol, colIdx) => {
        const width = attrWidths[colIdx] ?? DEFAULT_ATTR_WIDTH;
        const isLastAttr = colIdx === attrCount - 1;
        const val = row.attributes[attrCol.id] ?? "";
        const isActiveCell = activeCol === colIdx;
        const isSelected =
          selColStart !== -1 && colIdx >= selColStart && colIdx <= selColEnd;
        const isFillTarget =
          fillColStart !== -1 && colIdx >= fillColStart && colIdx <= fillColEnd;
        const isEditing = editCol === colIdx;
        const showFillHandle = fillHandleCol === colIdx;

        return (
          <td
            key={attrCol.id}
            data-mgrid-row={rowIdx}
            data-mgrid-col={colIdx}
            style={{
              width,
              minWidth: width,
              maxWidth: width,
              height: ROW_HEIGHT,
              left: attrLeftOffsets[colIdx],
            }}
            className={`sticky ${
              showFillHandle || isEditing ? "z-[25]" : "z-20"
            } box-border h-7 border-b border-b-border-subtle px-2 py-0.5 text-left font-mono text-xs ${
              isLastAttr
                ? "border-r-2 border-r-border-control"
                : "border-r border-border-subtle"
            } ${
              isSelected
                ? "bg-[color-mix(in_srgb,var(--color-surface-chrome)_85%,var(--color-accent-selection)_15%)] text-ink-primary"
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
                onChange={onEditValueChange}
                onBlur={onEditBlur}
                onKeyDown={onEditKeyDown}
                className="h-full w-full bg-surface-canvas px-0.5 font-mono text-xs text-ink-primary focus:outline-none"
              />
            ) : (
              <span className="block truncate">
                {val || <span className="text-ink-disabled">—</span>}
              </span>
            )}
            {showFillHandle && (
              <span
                data-mgrid-fill-handle="true"
                onPointerDown={onFillHandlePointerDown}
                className="absolute -right-[3px] -bottom-[3px] z-30 h-2 w-2 cursor-crosshair border border-surface-chrome bg-blue-500"
              />
            )}
          </td>
        );
      })}

      {attrCount === 0 && (
        <td
          style={{
            width: EMPTY_ATTR_WIDTH,
            minWidth: EMPTY_ATTR_WIDTH,
            maxWidth: EMPTY_ATTR_WIDTH,
            height: ROW_HEIGHT,
            left: ROW_HDR_WIDTH,
          }}
          className="sticky z-20 box-border h-7 border-b border-r-2 border-b-border-subtle border-r-border-control bg-surface-chrome"
        />
      )}

      {leftSpacerWidth > 0 && (
        <td
          aria-hidden="true"
          style={{
            width: leftSpacerWidth,
            minWidth: leftSpacerWidth,
            height: ROW_HEIGHT,
          }}
          className="box-border h-7 border-b border-border-subtle bg-surface-canvas p-0"
        />
      )}

      {visibleMeasurementColumns.map((spec, idx) => {
        const colIdx = attrCount + startMeasCol + idx;
        const width = visibleMeasWidths[idx] ?? DEFAULT_MEAS_WIDTH;
        const val = row.values[spec.key] ?? "";
        const isActiveCell = activeCol === colIdx;
        const isSelected =
          selColStart !== -1 && colIdx >= selColStart && colIdx <= selColEnd;
        const isFillTarget =
          fillColStart !== -1 && colIdx >= fillColStart && colIdx <= fillColEnd;
        const isEditing = editCol === colIdx;
        const showFillHandle = fillHandleCol === colIdx;
        const isBooleanMode = spec.inputMode === "boolean";

        return (
          <td
            key={spec.key}
            data-mgrid-row={rowIdx}
            data-mgrid-col={colIdx}
            style={{ width, minWidth: width, height: ROW_HEIGHT }}
            className={`relative box-border h-7 border-b border-r border-border-subtle px-2 py-0.5 font-mono text-xs ${
              isBooleanMode
                ? "text-center"
                : spec.isNumeric
                  ? "text-right"
                  : "text-left"
            } ${
              isSelected
                ? "bg-surface-canvas text-ink-primary shadow-[inset_0_0_0_9999px_rgba(59,130,246,0.15)]"
                : "bg-surface-canvas text-ink-primary group-hover/row:bg-surface-raised/25"
            } ${isActiveCell ? "ring-1 ring-inset ring-blue-500" : ""} ${
              isFillTarget
                ? "outline-1 -outline-offset-1 outline-dashed outline-blue-400"
                : ""
            }`}
          >
            {isEditing ? (
              isBooleanMode ? (
                <select
                  ref={editSelectRef}
                  value={editValue}
                  onChange={onEditValueChange}
                  onBlur={onEditBlur}
                  onKeyDown={onEditKeyDown}
                  className="h-full w-full rounded border border-blue-500/70 bg-surface-chrome px-1 font-mono text-xs text-ink-primary focus:outline-none"
                >
                  <option value="">—</option>
                  <option value="PASS">PASS</option>
                  <option value="FAIL">FAIL</option>
                </select>
              ) : (
                <input
                  ref={editInputRef}
                  type="text"
                  value={editValue}
                  onChange={onEditValueChange}
                  onBlur={onEditBlur}
                  onKeyDown={onEditKeyDown}
                  className={`h-full w-full bg-surface-chrome px-1 font-mono text-xs text-ink-primary focus:outline-none ${
                    spec.isNumeric ? "text-right" : "text-left"
                  }`}
                />
              )
            ) : isBooleanMode ? (
              val === "PASS" ? (
                <span className="inline-flex items-center rounded border border-emerald-500/40 bg-emerald-500/15 px-1.5 py-[1px] font-mono text-[10px] font-medium text-emerald-300">
                  PASS
                </span>
              ) : val === "FAIL" ? (
                <span className="inline-flex items-center rounded border border-rose-500/40 bg-rose-500/15 px-1.5 py-[1px] font-mono text-[10px] font-medium text-rose-300">
                  FAIL
                </span>
              ) : (
                <span className="block truncate text-ink-muted">
                  {val || <span className="text-ink-disabled">—</span>}
                </span>
              )
            ) : (
              <span className="block truncate">
                {val || <span className="text-ink-disabled">—</span>}
              </span>
            )}
            {showFillHandle && (
              <span
                data-mgrid-fill-handle="true"
                onPointerDown={onFillHandlePointerDown}
                className="absolute -right-[3px] -bottom-[3px] z-10 h-2 w-2 cursor-crosshair border border-surface-chrome bg-blue-500"
              />
            )}
          </td>
        );
      })}

      {rightSpacerWidth > 0 && (
        <td
          aria-hidden="true"
          style={{
            width: rightSpacerWidth,
            minWidth: rightSpacerWidth,
            height: ROW_HEIGHT,
          }}
          className="box-border h-7 border-b border-border-subtle bg-surface-canvas p-0"
        />
      )}
    </tr>
  );
});

export const MeasurementGrid = memo(function MeasurementGrid({
  datasetId,
  isActive = true,
  attributeColumns,
  measurementColumns,
  rows,
  onApplyEdits,
  onUndo,
  onRedo,
  onAddAttributeColumn,
  onRenameAttributeColumn,
  onReorderAttributeColumns,
  onDeleteAttributeColumn,
  onInsertRows,
  onDuplicateRows,
  onDeleteRows,
  onSetNonDimColumnMode,
  onNotify,
}: MeasurementGridProps) {
  const { t } = useI18n();
  const containerRef = useRef<HTMLDivElement>(null);
  const theadRef = useRef<HTMLTableSectionElement>(null);
  const editInputRef = useRef<HTMLInputElement>(null);
  const editSelectRef = useRef<HTMLSelectElement>(null);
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
  const [attrDrag, setAttrDrag] = useState<AttrDragState | null>(null);
  const attrDragRef = useRef<AttrDragState | null>(null);
  attrDragRef.current = attrDrag;
  const attrHeaderElsRef = useRef<Map<string, HTMLTableCellElement>>(new Map());
  const suppressAttrClickRef = useRef(false);
  const suppressClickRafRef = useRef<number | null>(null);
  const attrColumnsRef = useRef(attributeColumns);
  attrColumnsRef.current = attributeColumns;
  const onReorderAttributeColumnsRef = useRef(onReorderAttributeColumns);
  onReorderAttributeColumnsRef.current = onReorderAttributeColumns;

  const [viewportSize, setViewportSize] = useState<{
    width: number;
    height: number;
  }>({ width: 0, height: 0 });
  const [headerHeight, setHeaderHeight] = useState<number>(
    DEFAULT_HEADER_HEIGHT,
  );
  const [scrollAnchor, setScrollAnchor] = useState<{
    scrollTop: number;
    scrollLeft: number;
  }>({ scrollTop: 0, scrollLeft: 0 });

  // Reset scroll and selection cleanly when switching datasets
  const prevDatasetIdRef = useRef<string | undefined>(datasetId);
  useLayoutEffect(() => {
    if (prevDatasetIdRef.current === datasetId) return;
    prevDatasetIdRef.current = datasetId;
    setEditCell(null);
    setMenu(null);
    setFillPreview(null);
    setEditingAttrId(null);
    setAttrDrag(null);
    setActiveCell(rowCount > 0 && totalCols > 0 ? { row: 0, col: 0 } : null);
    setSelection(null);
    if (containerRef.current) {
      containerRef.current.scrollTop = 0;
      containerRef.current.scrollLeft = 0;
    }
    setScrollAnchor({ scrollTop: 0, scrollLeft: 0 });
  }, [datasetId, rowCount, totalCols]);

  // Measure viewport size and header height without layout thrash
  useLayoutEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const measure = () => {
      const nextW = container.clientWidth;
      const nextH = container.clientHeight;
      setViewportSize((prev) =>
        prev.width === nextW && prev.height === nextH
          ? prev
          : { width: nextW, height: nextH },
      );
      const theadH = theadRef.current?.offsetHeight;
      if (theadH && theadH > 0) {
        setHeaderHeight((prev) => (prev === theadH ? prev : theadH));
      }
    };

    measure();
    if (typeof ResizeObserver !== "undefined") {
      const observer = new ResizeObserver(measure);
      observer.observe(container);
      return () => observer.disconnect();
    }
    window.addEventListener("resize", measure);
    return () => window.removeEventListener("resize", measure);
  }, []);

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

  const attrWidths = useMemo(
    () =>
      attributeColumns.map(
        (col) => colWidths[`attr:${col.id}`] ?? DEFAULT_ATTR_WIDTH,
      ),
    [attributeColumns, colWidths],
  );

  const measWidths = useMemo(
    () =>
      measurementColumns.map(
        (spec) => colWidths[`meas:${spec.key}`] ?? DEFAULT_MEAS_WIDTH,
      ),
    [measurementColumns, colWidths],
  );

  const { attrLeftOffsets, stickyLeftWidth } = useMemo(() => {
    const offsets: number[] = [];
    let left = ROW_HDR_WIDTH;
    for (let i = 0; i < attributeColumns.length; i += 1) {
      offsets.push(left);
      left += attrWidths[i] ?? DEFAULT_ATTR_WIDTH;
    }
    const totalLeft =
      attributeColumns.length > 0 ? left : ROW_HDR_WIDTH + EMPTY_ATTR_WIDTH;
    return { attrLeftOffsets: offsets, stickyLeftWidth: totalLeft };
  }, [attributeColumns, attrWidths]);

  const measColOffsets = useMemo(
    () => buildMeasurementColOffsets(measWidths),
    [measWidths],
  );

  const gridWindow = useMemo<MeasurementGridWindow>(
    () =>
      computeMeasurementGridWindow({
        rowCount,
        rowHeight: ROW_HEIGHT,
        headerHeight,
        scrollTop: scrollAnchor.scrollTop,
        viewportHeight: viewportSize.height,
        overscanRows: OVERSCAN_ROWS,
        colOffsets: measColOffsets,
        stickyLeftWidth,
        scrollLeft: scrollAnchor.scrollLeft,
        viewportWidth: viewportSize.width,
        overscanCols: OVERSCAN_COLS,
      }),
    [
      rowCount,
      headerHeight,
      scrollAnchor.scrollTop,
      scrollAnchor.scrollLeft,
      viewportSize.height,
      viewportSize.width,
      measColOffsets,
      stickyLeftWidth,
    ],
  );

  const lastWindowRef = useRef<MeasurementGridWindow>(gridWindow);
  lastWindowRef.current = gridWindow;

  const windowParamsRef = useRef({
    rowCount,
    headerHeight,
    viewportSize,
    measColOffsets,
    stickyLeftWidth,
  });
  windowParamsRef.current = {
    rowCount,
    headerHeight,
    viewportSize,
    measColOffsets,
    stickyLeftWidth,
  };

  const scrollRafRef = useRef<number | null>(null);
  useEffect(() => {
    return () => {
      if (scrollRafRef.current !== null) {
        cancelAnimationFrame(scrollRafRef.current);
      }
    };
  }, []);

  const syncScrollWindow = useCallback(() => {
    const container = containerRef.current;
    if (!container) return;
    const p = windowParamsRef.current;
    const nextScrollTop = container.scrollTop;
    const nextScrollLeft = container.scrollLeft;
    const nextWin = computeMeasurementGridWindow({
      rowCount: p.rowCount,
      rowHeight: ROW_HEIGHT,
      headerHeight: p.headerHeight,
      scrollTop: nextScrollTop,
      viewportHeight: p.viewportSize.height,
      overscanRows: OVERSCAN_ROWS,
      colOffsets: p.measColOffsets,
      stickyLeftWidth: p.stickyLeftWidth,
      scrollLeft: nextScrollLeft,
      viewportWidth: p.viewportSize.width,
      overscanCols: OVERSCAN_COLS,
    });
    if (!areGridWindowsEqual(lastWindowRef.current, nextWin)) {
      setScrollAnchor({
        scrollTop: nextScrollTop,
        scrollLeft: nextScrollLeft,
      });
    }
  }, []);

  const handleContainerScroll = useCallback(() => {
    if (scrollRafRef.current !== null) return;
    scrollRafRef.current = requestAnimationFrame(() => {
      scrollRafRef.current = null;
      syncScrollWindow();
    });
  }, [syncScrollWindow]);

  const scrollCellIntoView = useCallback(
    (row: number, col: number) => {
      const container = containerRef.current;
      if (!container) return;
      const p = windowParamsRef.current;
      const { nextScrollTop, nextScrollLeft } = computeCellScrollPosition({
        row,
        col,
        attrCount,
        rowHeight: ROW_HEIGHT,
        headerHeight: p.headerHeight,
        colOffsets: p.measColOffsets,
        stickyLeftWidth: p.stickyLeftWidth,
        scrollTop: container.scrollTop,
        viewportHeight: container.clientHeight || p.viewportSize.height,
        scrollLeft: container.scrollLeft,
        viewportWidth: container.clientWidth || p.viewportSize.width,
      });
      if (nextScrollTop !== container.scrollTop) {
        container.scrollTop = nextScrollTop;
      }
      if (nextScrollLeft !== container.scrollLeft) {
        container.scrollLeft = nextScrollLeft;
      }
      syncScrollWindow();
    },
    [attrCount, syncScrollWindow],
  );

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
      const nextRow = Math.min(prev.row, rowCount - 1);
      const nextCol = Math.min(prev.col, totalCols - 1);
      if (nextRow === prev.row && nextCol === prev.col) return prev;
      return { row: nextRow, col: nextCol };
    });
    setSelection((prev) => {
      if (!prev) return null;
      const sr = Math.min(prev.startRow, rowCount - 1);
      const sc = Math.min(prev.startCol, totalCols - 1);
      const er = Math.min(prev.endRow, rowCount - 1);
      const ec = Math.min(prev.endCol, totalCols - 1);
      if (
        sr === prev.startRow &&
        sc === prev.startCol &&
        er === prev.endRow &&
        ec === prev.endCol
      ) {
        return prev;
      }
      return makeRange(sr, sc, er, ec);
    });
  }, [rowCount, totalCols]);

  // Focus inline cell editor
  useEffect(() => {
    if (!editCell) return;
    const select = editSelectRef.current;
    if (select) {
      select.focus();
      return;
    }
    const input = editInputRef.current;
    if (input) {
      input.focus();
      input.setSelectionRange(input.value.length, input.value.length);
    }
  }, [editCell]);

  // Commit active edit if user scrolls the edited cell completely out of the virtual window
  useEffect(() => {
    if (!editCell) return;
    const rowInWindow =
      editCell.row >= gridWindow.startRow && editCell.row < gridWindow.endRow;
    const colInWindow =
      editCell.col < attrCount ||
      (editCell.col - attrCount >= gridWindow.startCol &&
        editCell.col - attrCount < gridWindow.endCol);
    if (!rowInWindow || !colInWindow) {
      commitEditRef.current();
    }
  }, [editCell, gridWindow, attrCount]);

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

  const readCell = useCallback(
    (row: number, col: number) =>
      getMeasurementGridCellValue(
        rows[row],
        col,
        attributeColumns,
        measurementColumns,
      ),
    [rows, attributeColumns, measurementColumns],
  );

  const startEditingCell = useCallback(
    (row: number, col: number, initialValue?: string) => {
      if (row < 0 || row >= rowCount || col < 0 || col >= totalCols) return;
      scrollCellIntoView(row, col);
      setEditCell({ row, col });
      const measSpec =
        col >= attrCount ? measurementColumns[col - attrCount] : undefined;
      if (measSpec?.inputMode === "boolean") {
        const raw = initialValue !== undefined ? initialValue : readCell(row, col);
        setEditValue(normalizeBooleanMeasurementValue(raw) ?? "");
      } else {
        setEditValue(initialValue !== undefined ? initialValue : readCell(row, col));
      }
    },
    [
      rowCount,
      totalCols,
      scrollCellIntoView,
      readCell,
      attrCount,
      measurementColumns,
    ],
  );

  const commitEdit = useCallback(
    (moveDir?: "down" | "up" | "right" | "left") => {
      if (!editCell) return;
      const { row, col } = editCell;
      const prev = readCell(row, col);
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
        scrollCellIntoView(nextRow, nextCol);
      }
      requestAnimationFrame(() =>
        containerRef.current?.focus({ preventScroll: true }),
      );
    },
    [
      editCell,
      editValue,
      readCell,
      onApplyEdits,
      rowCount,
      totalCols,
      scrollCellIntoView,
    ],
  );

  const cancelEdit = useCallback(() => {
    skipNextBlurCommitRef.current = true;
    setEditCell(null);
    requestAnimationFrame(() =>
      containerRef.current?.focus({ preventScroll: true }),
    );
  }, []);

  // Stable edit input handlers for memoized rows
  const commitEditRef = useRef(commitEdit);
  commitEditRef.current = commitEdit;
  const cancelEditRef = useRef(cancelEdit);
  cancelEditRef.current = cancelEdit;

  const handleEditValueChange = useCallback(
    (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => {
      setEditValue(e.target.value);
    },
    [],
  );

  const handleEditBlur = useCallback(() => {
    if (skipNextBlurCommitRef.current) {
      skipNextBlurCommitRef.current = false;
      return;
    }
    commitEditRef.current();
  }, []);

  const handleEditKeyDown = useCallback(
    (e: React.KeyboardEvent<HTMLInputElement | HTMLSelectElement>) => {
      if (e.nativeEvent.isComposing) return;
      if (e.key === "Enter") {
        e.preventDefault();
        commitEditRef.current(e.shiftKey ? "up" : "down");
      } else if (e.key === "Tab") {
        e.preventDefault();
        commitEditRef.current(e.shiftKey ? "left" : "right");
      } else if (e.key === "Escape") {
        e.preventDefault();
        cancelEditRef.current();
      }
    },
    [],
  );

  const copySelectionToClipboard = useCallback(
    async (headerMode: MeasurementCopyHeaderMode = "none") => {
      if (!normalizedRange) return;
      const rowIndices: number[] = [];
      for (let r = normalizedRange.r1; r <= normalizedRange.r2; r += 1) {
        if (rows[r]) rowIndices.push(r);
      }
      const colIndices: number[] = [];
      for (let c = normalizedRange.c1; c <= normalizedRange.c2; c += 1) {
        colIndices.push(c);
      }
      const tsv = buildMeasurementSelectionTsv({
        rows,
        attributeColumns,
        measurementColumns,
        rowIndices,
        colIndices,
        headerMode,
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
      normalizedRange,
      rows,
      attributeColumns,
      measurementColumns,
      onNotify,
      t,
    ],
  );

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
      const sourceVal = readCell(normalizedRange.r1, c);
      for (let r = normalizedRange.r1 + 1; r <= normalizedRange.r2; r += 1) {
        edits.push({ row: r, col: c, value: sourceVal });
      }
    }
    if (edits.length > 0) onApplyEdits(edits);
  }, [normalizedRange, readCell, onApplyEdits]);

  // Delegated pointer drag selection on <tbody>
  const dragAnchorRef = useRef<GridPosition | null>(null);
  const lastDragCellRef = useRef<GridPosition | null>(null);

  const interactionStateRef = useRef({
    totalCols,
    editCell,
    activeCell,
    normalizedRange,
    readCell,
    onApplyEdits,
  });
  interactionStateRef.current = {
    totalCols,
    editCell,
    activeCell,
    normalizedRange,
    readCell,
    onApplyEdits,
  };

  const handleTbodyPointerDown = useCallback(
    (e: React.PointerEvent<HTMLTableSectionElement>) => {
      if (e.button !== 0) return;
      const target = e.target as HTMLElement | null;
      if (!target) return;
      if (target.closest("[data-mgrid-fill-handle]")) return;

      const rowHdr = target.closest<HTMLElement>("[data-mgrid-rowhdr]");
      if (rowHdr) {
        const rowIdx = Number(rowHdr.dataset.mgridRowhdr);
        if (!Number.isFinite(rowIdx)) return;
        const { totalCols: cols, editCell: curEdit } =
          interactionStateRef.current;
        if (curEdit) commitEditRef.current();
        setMenu(null);
        if (cols > 0) {
          setActiveCell({ row: rowIdx, col: 0 });
          setSelection(makeRange(rowIdx, 0, rowIdx, cols - 1));
        }
        containerRef.current?.focus({ preventScroll: true });
        return;
      }

      const cellEl = target.closest<HTMLElement>(
        "[data-mgrid-row][data-mgrid-col]",
      );
      if (!cellEl) return;
      const row = Number(cellEl.dataset.mgridRow);
      const col = Number(cellEl.dataset.mgridCol);
      if (!Number.isFinite(row) || !Number.isFinite(col)) return;

      const { editCell: curEdit, activeCell: curActive } =
        interactionStateRef.current;
      if (curEdit && curEdit.row === row && curEdit.col === col) return;
      if (curEdit) commitEditRef.current();
      setMenu(null);

      if (e.shiftKey && curActive) {
        setSelection(makeRange(curActive.row, curActive.col, row, col));
      } else {
        setActiveCell({ row, col });
        setSelection(makeRange(row, col, row, col));
        dragAnchorRef.current = { row, col };
        lastDragCellRef.current = { row, col };
      }
      containerRef.current?.focus({ preventScroll: true });
    },
    [],
  );

  const handleTbodyPointerOver = useCallback(
    (e: React.PointerEvent<HTMLTableSectionElement>) => {
      const anchor = dragAnchorRef.current;
      if (!anchor) return;
      const target = e.target as HTMLElement | null;
      const cellEl = target?.closest<HTMLElement>(
        "[data-mgrid-row][data-mgrid-col]",
      );
      if (!cellEl) return;
      const row = Number(cellEl.dataset.mgridRow);
      const col = Number(cellEl.dataset.mgridCol);
      if (!Number.isFinite(row) || !Number.isFinite(col)) return;
      if (
        lastDragCellRef.current?.row === row &&
        lastDragCellRef.current?.col === col
      ) {
        return;
      }
      lastDragCellRef.current = { row, col };
      setSelection(makeRange(anchor.row, anchor.col, row, col));
    },
    [],
  );

  const startEditingCellRef = useRef(startEditingCell);
  startEditingCellRef.current = startEditingCell;

  const handleTbodyDoubleClick = useCallback(
    (e: React.MouseEvent<HTMLTableSectionElement>) => {
      const target = e.target as HTMLElement | null;
      const cellEl = target?.closest<HTMLElement>(
        "[data-mgrid-row][data-mgrid-col]",
      );
      if (!cellEl) return;
      const row = Number(cellEl.dataset.mgridRow);
      const col = Number(cellEl.dataset.mgridCol);
      if (!Number.isFinite(row) || !Number.isFinite(col)) return;
      startEditingCellRef.current(row, col);
    },
    [],
  );

  const handleTbodyContextMenu = useCallback(
    (e: React.MouseEvent<HTMLTableSectionElement>) => {
      const target = e.target as HTMLElement | null;
      if (!target) return;

      const rowHdr = target.closest<HTMLElement>("[data-mgrid-rowhdr]");
      if (rowHdr) {
        e.preventDefault();
        e.stopPropagation();
        const rowIdx = Number(rowHdr.dataset.mgridRowhdr);
        if (!Number.isFinite(rowIdx)) return;
        const { normalizedRange: norm, totalCols: cols } =
          interactionStateRef.current;
        const isRowSel =
          norm !== null && rowIdx >= norm.r1 && rowIdx <= norm.r2;
        if (!isRowSel && cols > 0) {
          setActiveCell({ row: rowIdx, col: 0 });
          setSelection(makeRange(rowIdx, 0, rowIdx, cols - 1));
        }
        setMenu({
          kind: "cell",
          x: e.clientX,
          y: e.clientY,
          row: rowIdx,
          col: 0,
        });
        return;
      }

      const cellEl = target.closest<HTMLElement>(
        "[data-mgrid-row][data-mgrid-col]",
      );
      if (!cellEl) return;
      e.preventDefault();
      e.stopPropagation();
      const row = Number(cellEl.dataset.mgridRow);
      const col = Number(cellEl.dataset.mgridCol);
      if (!Number.isFinite(row) || !Number.isFinite(col)) return;
      const { normalizedRange: norm } = interactionStateRef.current;
      const isSelected =
        norm !== null &&
        row >= norm.r1 &&
        row <= norm.r2 &&
        col >= norm.c1 &&
        col <= norm.c2;
      if (!isSelected) {
        setActiveCell({ row, col });
        setSelection(makeRange(row, col, row, col));
      }
      setMenu({
        kind: "cell",
        x: e.clientX,
        y: e.clientY,
        row,
        col,
      });
    },
    [],
  );

  useEffect(() => {
    const onPointerUp = () => {
      dragAnchorRef.current = null;
      lastDragCellRef.current = null;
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

  const handleFillHandlePointerDown = useCallback((e: React.PointerEvent) => {
    e.preventDefault();
    e.stopPropagation();
    const norm = interactionStateRef.current.normalizedRange;
    if (!norm) return;
    fillSourceRef.current = norm;
    let lastFillTarget: GridPosition | null = null;
    setFillPreview(makeRange(norm.r1, norm.c1, norm.r2, norm.c2));

    const onMove = (ev: PointerEvent) => {
      const target = document.elementFromPoint(ev.clientX, ev.clientY);
      const cellEl = target?.closest<HTMLElement>(
        "[data-mgrid-row][data-mgrid-col]",
      );
      if (!cellEl || !fillSourceRef.current) return;
      const r = Number(cellEl.dataset.mgridRow);
      const c = Number(cellEl.dataset.mgridCol);
      if (!Number.isFinite(r) || !Number.isFinite(c)) return;
      if (lastFillTarget?.row === r && lastFillTarget?.col === c) return;
      lastFillTarget = { row: r, col: c };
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
      const { readCell: read, onApplyEdits: apply } =
        interactionStateRef.current;
      const edits: CellEdit[] = [];
      for (let r = pNorm.r1; r <= pNorm.r2; r += 1) {
        if (r >= src.r1 && r <= src.r2) continue;
        const srcRowOffset =
          (((r - src.r1) % srcHeight) + srcHeight) % srcHeight;
        const srcRow = src.r1 + srcRowOffset;
        for (let c = src.c1; c <= src.c2; c += 1) {
          edits.push({ row: r, col: c, value: read(srcRow, c) });
        }
      }
      if (edits.length > 0) {
        apply(edits);
        setSelection(preview);
      }
    };

    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onUp);
  }, []);

  // Pointer column resize (rAF-throttled)
  const handleResizePointerDown = useCallback(
    (e: React.PointerEvent, widthKey: string, currentWidth: number) => {
      e.preventDefault();
      e.stopPropagation();
      const startX = e.clientX;
      let pendingWidth: number | null = null;
      let rafId: number | null = null;

      const flushWidth = () => {
        rafId = null;
        if (pendingWidth === null) return;
        const w = pendingWidth;
        setColWidths((prev) =>
          prev[widthKey] === w ? prev : { ...prev, [widthKey]: w },
        );
      };

      const onMove = (ev: PointerEvent) => {
        pendingWidth = Math.max(
          76,
          Math.min(360, currentWidth + (ev.clientX - startX)),
        );
        if (rafId === null) {
          rafId = requestAnimationFrame(flushWidth);
        }
      };
      const onUp = () => {
        window.removeEventListener("pointermove", onMove);
        window.removeEventListener("pointerup", onUp);
        window.removeEventListener("pointercancel", onUp);
        if (rafId !== null) {
          cancelAnimationFrame(rafId);
          flushWidth();
        }
      };
      window.addEventListener("pointermove", onMove);
      window.addEventListener("pointerup", onUp);
      window.addEventListener("pointercancel", onUp);
    },
    [],
  );

  // Pointer drag-to-reorder for attribute column headers (5px threshold, Tauri-safe)
  const editingAttrIdRef = useRef(editingAttrId);
  editingAttrIdRef.current = editingAttrId;

  useEffect(() => {
    return () => {
      if (suppressClickRafRef.current !== null) {
        cancelAnimationFrame(suppressClickRafRef.current);
      }
    };
  }, []);

  const handleAttrHeaderPointerDown = useCallback(
    (
      e: React.PointerEvent<HTMLTableCellElement>,
      columnId: string,
      fromIndex: number,
    ) => {
      if (e.button !== 0) return;
      if (editingAttrIdRef.current !== null) return;
      if (attrColumnsRef.current.length <= 1) return;
      const target = e.target as HTMLElement | null;
      if (target?.closest("input, button, [data-mgrid-resize-handle]")) return;
      setAttrDrag({
        columnId,
        fromIndex,
        pointerId: e.pointerId,
        startX: e.clientX,
        startY: e.clientY,
        active: false,
        targetSlot: fromIndex,
      });
    },
    [],
  );

  const attrDragPointerId = attrDrag?.pointerId ?? null;
  useEffect(() => {
    if (attrDragPointerId === null) return;

    const computeTargetSlot = (clientX: number): number => {
      const cols = attrColumnsRef.current;
      let slot = cols.length;
      for (let i = 0; i < cols.length; i += 1) {
        const el = attrHeaderElsRef.current.get(cols[i].id);
        if (!el) continue;
        const rect = el.getBoundingClientRect();
        if (clientX < rect.left + rect.width / 2) {
          slot = i;
          break;
        }
      }
      return slot;
    };

    const scheduleClearSuppressClick = () => {
      if (suppressClickRafRef.current !== null) {
        cancelAnimationFrame(suppressClickRafRef.current);
      }
      suppressClickRafRef.current = requestAnimationFrame(() => {
        suppressClickRafRef.current = null;
        suppressAttrClickRef.current = false;
      });
    };

    const handlePointerMove = (e: PointerEvent) => {
      const cur = attrDragRef.current;
      if (!cur || e.pointerId !== cur.pointerId) return;
      if (!cur.active) {
        if (Math.hypot(e.clientX - cur.startX, e.clientY - cur.startY) < 5) {
          return;
        }
        suppressAttrClickRef.current = true;
        setMenu(null);
        if (interactionStateRef.current.editCell) {
          commitEditRef.current();
        }
      }
      const nextSlot = computeTargetSlot(e.clientX);
      setAttrDrag((prev) => {
        if (!prev || (prev.active && prev.targetSlot === nextSlot)) {
          return prev;
        }
        return {
          ...prev,
          active: true,
          targetSlot: nextSlot,
        };
      });
    };

    const finishDrag = (commit: boolean, pointerId?: number) => {
      const cur = attrDragRef.current;
      if (!cur) return;
      if (pointerId !== undefined && pointerId !== cur.pointerId) return;
      setAttrDrag(null);
      if (cur.active) {
        if (commit) {
          const toIndex =
            cur.targetSlot > cur.fromIndex
              ? cur.targetSlot - 1
              : cur.targetSlot;
          if (toIndex !== cur.fromIndex) {
            const minIdx = Math.min(cur.fromIndex, toIndex);
            const maxIdx = Math.max(cur.fromIndex, toIndex);
            const remapCol = (col: number): number => {
              if (col === cur.fromIndex) return toIndex;
              if (
                cur.fromIndex < toIndex &&
                col > cur.fromIndex &&
                col <= toIndex
              ) {
                return col - 1;
              }
              if (
                cur.fromIndex > toIndex &&
                col >= toIndex &&
                col < cur.fromIndex
              ) {
                return col + 1;
              }
              return col;
            };
            setActiveCell((prev) =>
              prev ? { row: prev.row, col: remapCol(prev.col) } : null,
            );
            setSelection((prev) => {
              if (!prev) return null;
              const c1 = Math.min(prev.startCol, prev.endCol);
              const c2 = Math.max(prev.startCol, prev.endCol);
              if (c1 === c2) {
                const mapped = remapCol(c1);
                return makeRange(prev.startRow, mapped, prev.endRow, mapped);
              }
              if (c2 < minIdx || c1 > maxIdx) {
                return prev;
              }
              const active = interactionStateRef.current.activeCell;
              if (active) {
                const mapped = remapCol(active.col);
                return makeRange(active.row, mapped, active.row, mapped);
              }
              return null;
            });
            onReorderAttributeColumnsRef.current(cur.fromIndex, toIndex);
          }
        }
        scheduleClearSuppressClick();
      }
    };

    const handlePointerUp = (e: PointerEvent) => finishDrag(true, e.pointerId);
    const handlePointerCancel = (e: PointerEvent) =>
      finishDrag(false, e.pointerId);
    const handleKeyDownCancel = (e: KeyboardEvent) => {
      if (e.isComposing) return;
      if (e.key === "Escape") {
        finishDrag(false);
      }
    };

    window.addEventListener("pointermove", handlePointerMove);
    window.addEventListener("pointerup", handlePointerUp);
    window.addEventListener("pointercancel", handlePointerCancel);
    window.addEventListener("keydown", handleKeyDownCancel);
    return () => {
      window.removeEventListener("pointermove", handlePointerMove);
      window.removeEventListener("pointerup", handlePointerUp);
      window.removeEventListener("pointercancel", handlePointerCancel);
      window.removeEventListener("keydown", handleKeyDownCancel);
    };
  }, [attrDragPointerId]);

  const handleSelectAllCells = useCallback(() => {
    if (interactionStateRef.current.editCell) {
      commitEditRef.current();
    }
    setMenu(null);
    if (rowCount > 0 && totalCols > 0) {
      setActiveCell({ row: 0, col: 0 });
      setSelection(makeRange(0, 0, rowCount - 1, totalCols - 1));
    }
    containerRef.current?.focus({ preventScroll: true });
  }, [rowCount, totalCols]);

  const selectFullColumn = useCallback(
    (colIdx: number, shiftKey: boolean) => {
      if (interactionStateRef.current.editCell) {
        commitEditRef.current();
      }
      setMenu(null);
      if (rowCount === 0 || totalCols === 0) return;
      const curActive = interactionStateRef.current.activeCell;
      if (shiftKey && curActive) {
        const c1 = Math.min(curActive.col, colIdx);
        const c2 = Math.max(curActive.col, colIdx);
        setSelection(makeRange(0, c1, rowCount - 1, c2));
      } else {
        setActiveCell({ row: 0, col: colIdx });
        setSelection(makeRange(0, colIdx, rowCount - 1, colIdx));
      }
      containerRef.current?.focus({ preventScroll: true });
    },
    [rowCount, totalCols],
  );

  const handleColHeaderPointerDown = useCallback(
    (e: React.PointerEvent, colIdx: number) => {
      if (e.button !== 0) return;
      const target = e.target as HTMLElement | null;
      if (target?.closest("input, button, [data-mgrid-resize-handle]")) return;
      selectFullColumn(colIdx, e.shiftKey);
    },
    [selectFullColumn],
  );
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
    const keyLower = e.key.toLowerCase();
    if (mod && keyLower === "z") {
      e.preventDefault();
      if (e.shiftKey) onRedo?.();
      else onUndo?.();
      return;
    }
    if (mod && keyLower === "y") {
      e.preventDefault();
      onRedo?.();
      return;
    }
    if (mod && !e.shiftKey && keyLower === "a") {
      e.preventDefault();
      handleSelectAllCells();
      return;
    }
    if (mod && keyLower === "c") {
      e.preventDefault();
      void copySelectionToClipboard(e.shiftKey ? "headers" : "none");
      return;
    }
    if (mod && !e.shiftKey && keyLower === "x") {
      e.preventDefault();
      void cutSelection();
      return;
    }
    if (mod && !e.shiftKey && keyLower === "d") {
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
      scrollCellIntoView(r, c);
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
    const activeSpec =
      activeCell.col >= attrCount
        ? measurementColumns[activeCell.col - attrCount]
        : undefined;
    if (activeSpec?.inputMode === "boolean" && !mod && !e.altKey) {
      if (e.key === " ") {
        e.preventDefault();
        startEditingCell(activeCell.row, activeCell.col);
        return;
      }
      const lowerKey = e.key.toLowerCase();
      const quickBool =
        lowerKey === "p" || e.key === "1"
          ? "PASS"
          : lowerKey === "f" || e.key === "0"
            ? "FAIL"
            : null;
      if (quickBool) {
        e.preventDefault();
        const norm = normalizedRange;
        if (norm) {
          const allBool = Array.from(
            { length: norm.c2 - norm.c1 + 1 },
            (_, idx) => norm.c1 + idx,
          ).every(
            (c) =>
              c >= attrCount &&
              measurementColumns[c - attrCount]?.inputMode === "boolean",
          );
          if (allBool) {
            const edits: CellEdit[] = [];
            for (let r = norm.r1; r <= norm.r2; r += 1) {
              for (let c = norm.c1; c <= norm.c2; c += 1) {
                edits.push({ row: r, col: c, value: quickBool });
              }
            }
            if (edits.length > 0) onApplyEdits(edits);
            return;
          }
        }
        onApplyEdits([
          { row: activeCell.row, col: activeCell.col, value: quickBool },
        ]);
        return;
      }
      if (e.key.length === 1) {
        return;
      }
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

  const fillNorm = useMemo(
    () => (fillPreview ? normalizeGridRange(fillPreview) : null),
    [fillPreview],
  );

  const visibleMeasurementColumns = useMemo(
    () => measurementColumns.slice(gridWindow.startCol, gridWindow.endCol),
    [measurementColumns, gridWindow.startCol, gridWindow.endCol],
  );

  const visibleMeasWidths = useMemo(
    () => measWidths.slice(gridWindow.startCol, gridWindow.endCol),
    [measWidths, gridWindow.startCol, gridWindow.endCol],
  );

  const visibleRows = useMemo(
    () => rows.slice(gridWindow.startRow, gridWindow.endRow),
    [rows, gridWindow.startRow, gridWindow.endRow],
  );

  const totalTableWidth = stickyLeftWidth + gridWindow.totalMeasWidth;

  useLayoutEffect(() => {
    syncScrollWindow();
  }, [
    rowCount,
    totalTableWidth,
    headerHeight,
    viewportSize.width,
    viewportSize.height,
    syncScrollWindow,
  ]);
  const renderedColCount =
    1 +
    (attrCount > 0 ? attrCount : 1) +
    (gridWindow.leftSpacerWidth > 0 ? 1 : 0) +
    visibleMeasurementColumns.length +
    (gridWindow.rightSpacerWidth > 0 ? 1 : 0);

  const commitAttrRename = () => {
    if (!editingAttrId) return;
    const id = editingAttrId;
    const name = draftAttrName.trim();
    setEditingAttrId(null);
    if (name) {
      onRenameAttributeColumn(id, name);
    }
  };

  const activeAttrDragTargetIndex =
    attrDrag?.active === true
      ? attrDrag.targetSlot > attrDrag.fromIndex
        ? attrDrag.targetSlot - 1
        : attrDrag.targetSlot
      : -1;
  const showAttrDropIndicator =
    attrDrag?.active === true &&
    activeAttrDragTargetIndex !== attrDrag.fromIndex;

  const isAllSelected =
    rowCount > 0 &&
    totalCols > 0 &&
    normalizedRange !== null &&
    normalizedRange.r1 === 0 &&
    normalizedRange.r2 === rowCount - 1 &&
    normalizedRange.c1 === 0 &&
    normalizedRange.c2 === totalCols - 1;

  const isColFullySelected = (colIdx: number) =>
    rowCount > 0 &&
    normalizedRange !== null &&
    normalizedRange.r1 === 0 &&
    normalizedRange.r2 === rowCount - 1 &&
    colIdx >= normalizedRange.c1 &&
    colIdx <= normalizedRange.c2;

  const handleMeasHeaderContextMenu = (
    e: React.MouseEvent,
    colIdx: number,
  ) => {
    if (rowCount === 0) return;
    e.preventDefault();
    e.stopPropagation();
    const isAlreadyInCol =
      normalizedRange !== null &&
      normalizedRange.r1 === 0 &&
      normalizedRange.r2 === rowCount - 1 &&
      colIdx >= normalizedRange.c1 &&
      colIdx <= normalizedRange.c2;
    if (!isAlreadyInCol) {
      setActiveCell({ row: 0, col: colIdx });
      setSelection(makeRange(0, colIdx, rowCount - 1, colIdx));
    }
    setMenu({
      kind: "cell",
      x: e.clientX,
      y: e.clientY,
      row: 0,
      col: colIdx,
    });
  };

  return (
    <div
      ref={containerRef}
      tabIndex={0}
      onScroll={handleContainerScroll}
      onKeyDown={handleKeyDown}
      onPaste={handlePaste}
      className="relative isolate flex min-h-0 min-w-0 flex-1 flex-col overflow-auto bg-surface-canvas outline-none select-none"
    >
      <table
        style={{ tableLayout: "fixed", width: totalTableWidth }}
        className="border-separate border-spacing-0 text-xs"
      >
        <thead ref={theadRef} className="sticky top-0 z-30">
          {/* Header Row 1: Column Identifiers */}
          <tr className="bg-surface-chrome text-[11px] font-medium text-ink-primary">
            <th
              rowSpan={2}
              onPointerDown={(e) => {
                if (e.button !== 0) return;
                handleSelectAllCells();
              }}
              title={t("grid.selectAll")}
              style={{
                width: ROW_HDR_WIDTH,
                minWidth: ROW_HDR_WIDTH,
                maxWidth: ROW_HDR_WIDTH,
                left: 0,
              }}
              className={`sticky z-40 cursor-pointer border-b-2 border-r border-border-subtle px-1.5 py-1.5 text-center font-mono text-[10px] transition-colors ${
                isAllSelected
                  ? "bg-[color-mix(in_srgb,var(--color-surface-chrome)_82%,var(--color-accent-selection)_18%)] text-blue-300"
                  : "bg-surface-chrome text-ink-subtle hover:bg-surface-raised"
              }`}
            >
              #
            </th>

            {attributeColumns.map((col, idx) => {
              const width = attrWidths[idx] ?? DEFAULT_ATTR_WIDTH;
              const isLastAttr = idx === attributeColumns.length - 1;
              const isEditingThis = editingAttrId === col.id;
              const isBeingDragged =
                attrDrag?.active === true && attrDrag.columnId === col.id;
              const showDropLeft =
                showAttrDropIndicator && attrDrag?.targetSlot === idx;
              const showDropRight =
                showAttrDropIndicator &&
                isLastAttr &&
                attrDrag?.targetSlot === attributeColumns.length;
              const isColSel = isColFullySelected(idx);
              return (
                <th
                  key={col.id}
                  ref={(el) => {
                    if (el) attrHeaderElsRef.current.set(col.id, el);
                    else attrHeaderElsRef.current.delete(col.id);
                  }}
                  rowSpan={2}
                  style={{
                    width,
                    minWidth: width,
                    maxWidth: width,
                    left: attrLeftOffsets[idx],
                  }}
                  onPointerDown={(e) =>
                    handleAttrHeaderPointerDown(e, col.id, idx)
                  }
                  onClick={(e) => {
                    if (suppressAttrClickRef.current) {
                      e.preventDefault();
                      e.stopPropagation();
                      return;
                    }
                    if (isEditingThis) return;
                    const target = e.target as HTMLElement | null;
                    if (target?.closest("input, button, [data-mgrid-resize-handle]")) {
                      return;
                    }
                    selectFullColumn(idx, e.shiftKey);
                  }}
                  onDoubleClick={(e) => {
                    if (suppressAttrClickRef.current) {
                      e.preventDefault();
                      return;
                    }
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
                  className={`group/attr sticky z-40 border-b-2 border-b-border-subtle px-2 py-1.5 text-left align-middle transition-colors ${
                    isColSel
                      ? "bg-[color-mix(in_srgb,var(--color-surface-chrome)_82%,var(--color-accent-selection)_18%)]"
                      : "bg-surface-chrome hover:bg-surface-raised"
                  } ${
                    attributeColumns.length > 1 && !isEditingThis
                      ? attrDrag?.active
                        ? "cursor-grabbing"
                        : "cursor-grab"
                      : "cursor-pointer"
                  } ${
                    isLastAttr
                      ? "border-r-2 border-r-border-control"
                      : "border-r border-border-subtle"
                  }`}
                >
                  {showDropLeft && (
                    <div
                      aria-hidden="true"
                      className="pointer-events-none absolute top-0 bottom-0 left-0 z-50 w-0.5 bg-blue-500"
                    />
                  )}
                  {showDropRight && (
                    <div
                      aria-hidden="true"
                      className="pointer-events-none absolute top-0 right-0 bottom-0 z-50 w-0.5 bg-blue-500"
                    />
                  )}
                  <div
                    className={`flex items-center justify-between gap-1 ${
                      isBeingDragged ? "opacity-50" : ""
                    }`}
                  >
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
                    data-mgrid-resize-handle="true"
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
                  width: EMPTY_ATTR_WIDTH,
                  minWidth: EMPTY_ATTR_WIDTH,
                  maxWidth: EMPTY_ATTR_WIDTH,
                  left: ROW_HDR_WIDTH,
                }}
                className="sticky z-40 border-b-2 border-r-2 border-b-border-subtle border-r-border-control bg-surface-chrome px-1 text-center"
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

            {gridWindow.leftSpacerWidth > 0 && (
              <th
                rowSpan={2}
                aria-hidden="true"
                style={{
                  width: gridWindow.leftSpacerWidth,
                  minWidth: gridWindow.leftSpacerWidth,
                }}
                className="border-b-2 border-border-subtle bg-surface-chrome p-0"
              />
            )}

            {visibleMeasurementColumns.map((spec, idx) => {
              const width = visibleMeasWidths[idx] ?? DEFAULT_MEAS_WIDTH;
              const colIdx = attrCount + gridWindow.startCol + idx;
              const isColSel = isColFullySelected(colIdx);
              return (
                <th
                  key={spec.key}
                  style={{ width, minWidth: width }}
                  onPointerDown={(e) => handleColHeaderPointerDown(e, colIdx)}
                  onContextMenu={(e) => handleMeasHeaderContextMenu(e, colIdx)}
                  className={`relative cursor-pointer border-b border-r border-border-subtle px-2 py-1.5 text-left align-top transition-colors ${
                    isColSel
                      ? "bg-[color-mix(in_srgb,var(--color-surface-chrome)_82%,var(--color-accent-selection)_18%)]"
                      : "bg-surface-chrome hover:bg-surface-raised"
                  }`}
                >
                  <div className="flex items-center justify-between gap-1">
                    <span className="truncate font-mono text-[11px] font-semibold text-ink-primary">
                      {spec.headerId}
                    </span>
                    <div className="flex shrink-0 items-center gap-1">
                      {spec.kind === "non_dimensional" &&
                        onSetNonDimColumnMode &&
                        (() => {
                          const mode = spec.inputMode ?? "text";
                          const shortLabel =
                            mode === "boolean"
                              ? t("measurement.nonDimModeShortBoolean")
                              : mode === "numeric"
                                ? t("measurement.nonDimModeShortNumeric")
                                : t("measurement.nonDimModeShortText");
                          const toneClass =
                            mode === "boolean"
                              ? "border-emerald-500/40 bg-emerald-500/15 text-emerald-300 hover:bg-emerald-500/25"
                              : mode === "numeric"
                                ? "border-blue-500/40 bg-blue-500/15 text-blue-300 hover:bg-blue-500/25"
                                : "border-border-control bg-surface-canvas text-ink-muted hover:bg-surface-hover hover:text-ink-primary";
                          return (
                            <button
                              type="button"
                              aria-haspopup="menu"
                              title={t("measurement.nonDimModeTooltip")}
                              aria-label={t("measurement.nonDimModeTooltip")}
                              onPointerDown={(e) => e.stopPropagation()}
                              onClick={(e) => {
                                e.stopPropagation();
                                const rect =
                                  e.currentTarget.getBoundingClientRect();
                                setMenu({
                                  kind: "nonDimMode",
                                  x: rect.left,
                                  y: rect.bottom + 4,
                                  dimensionId: spec.dimensionId,
                                  currentMode: mode,
                                });
                              }}
                              className={`inline-flex shrink-0 items-center rounded border px-1 py-[1px] font-mono text-[9px] font-medium transition-colors ${toneClass}`}
                            >
                              {shortLabel}
                            </button>
                          );
                        })()}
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
                    data-mgrid-resize-handle="true"
                    onPointerDown={(e) =>
                      handleResizePointerDown(e, `meas:${spec.key}`, width)
                    }
                    className="absolute right-0 top-0 bottom-0 w-1.5 cursor-col-resize hover:bg-blue-500/60"
                  />
                </th>
              );
            })}

            {gridWindow.rightSpacerWidth > 0 && (
              <th
                rowSpan={2}
                aria-hidden="true"
                style={{
                  width: gridWindow.rightSpacerWidth,
                  minWidth: gridWindow.rightSpacerWidth,
                }}
                className="border-b-2 border-border-subtle bg-surface-chrome p-0"
              />
            )}
          </tr>

          {/* Header Row 2: Dimension Specification Summary */}
          <tr className="bg-surface-canvas text-[10px] text-ink-muted">
            {visibleMeasurementColumns.map((spec, idx) => {
              const width = visibleMeasWidths[idx] ?? DEFAULT_MEAS_WIDTH;
              const colIdx = attrCount + gridWindow.startCol + idx;
              const isColSel = isColFullySelected(colIdx);
              return (
                <th
                  key={`${spec.key}-spec`}
                  style={{ width, minWidth: width }}
                  onPointerDown={(e) => handleColHeaderPointerDown(e, colIdx)}
                  onContextMenu={(e) => handleMeasHeaderContextMenu(e, colIdx)}
                  title={[spec.specPrimary, spec.specSecondary, spec.unit]
                    .filter(Boolean)
                    .join(" ")}
                  className={`cursor-pointer border-b-2 border-r border-border-subtle px-2 py-1 text-left font-normal transition-colors ${
                    isColSel
                      ? "bg-[color-mix(in_srgb,var(--color-surface-canvas)_85%,var(--color-accent-selection)_15%)]"
                      : "bg-surface-canvas hover:bg-[color-mix(in_srgb,var(--color-surface-canvas)_40%,var(--color-surface-raised)_60%)]"
                  }`}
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

        <tbody
          onPointerDown={handleTbodyPointerDown}
          onPointerOver={handleTbodyPointerOver}
          onDoubleClick={handleTbodyDoubleClick}
          onContextMenu={handleTbodyContextMenu}
        >
          {gridWindow.topSpacerHeight > 0 && (
            <tr
              aria-hidden="true"
              style={{ height: gridWindow.topSpacerHeight }}
            >
              <td colSpan={renderedColCount} className="border-0 p-0" />
            </tr>
          )}

          {visibleRows.map((row, offset) => {
            const rowIdx = gridWindow.startRow + offset;
            const inSelRow =
              normalizedRange !== null &&
              rowIdx >= normalizedRange.r1 &&
              rowIdx <= normalizedRange.r2;
            const inFillRow =
              fillNorm !== null &&
              rowIdx >= fillNorm.r1 &&
              rowIdx <= fillNorm.r2;
            const isEditRow = editCell?.row === rowIdx;

            return (
              <MeasurementGridRow
                key={row.id}
                row={row}
                rowIdx={rowIdx}
                attributeColumns={attributeColumns}
                attrWidths={attrWidths}
                attrLeftOffsets={attrLeftOffsets}
                visibleMeasurementColumns={visibleMeasurementColumns}
                visibleMeasWidths={visibleMeasWidths}
                startMeasCol={gridWindow.startCol}
                leftSpacerWidth={gridWindow.leftSpacerWidth}
                rightSpacerWidth={gridWindow.rightSpacerWidth}
                isRowSelected={inSelRow}
                selColStart={inSelRow ? normalizedRange.c1 : -1}
                selColEnd={inSelRow ? normalizedRange.c2 : -1}
                activeCol={activeCell?.row === rowIdx ? activeCell.col : -1}
                editCol={isEditRow ? editCell.col : -1}
                editValue={isEditRow ? editValue : ""}
                fillColStart={inFillRow ? fillNorm.c1 : -1}
                fillColEnd={inFillRow ? fillNorm.c2 : -1}
                fillHandleCol={
                  !editCell &&
                  normalizedRange !== null &&
                  rowIdx === normalizedRange.r2
                    ? normalizedRange.c2
                    : -1
                }
                editInputRef={editInputRef}
                editSelectRef={editSelectRef}
                onEditValueChange={handleEditValueChange}
                onEditBlur={handleEditBlur}
                onEditKeyDown={handleEditKeyDown}
                onFillHandlePointerDown={handleFillHandlePointerDown}
              />
            );
          })}

          {gridWindow.bottomSpacerHeight > 0 && (
            <tr
              aria-hidden="true"
              style={{ height: gridWindow.bottomSpacerHeight }}
            >
              <td colSpan={renderedColCount} className="border-0 p-0" />
            </tr>
          )}
        </tbody>
      </table>

      {/* Context Menu */}
      {menu?.kind === "cell" &&
        (() => {
          const getTargetRowIds = (): string[] => {
            if (normalizedRange) {
              const ids: string[] = [];
              for (let r = normalizedRange.r1; r <= normalizedRange.r2; r += 1) {
                const row = rows[r];
                if (row) ids.push(row.id);
              }
              if (ids.length > 0) return ids;
            }
            return rows[menu.row] ? [rows[menu.row].id] : [];
          };
          return (
            <FloatingMenu
              x={menu.x}
              y={menu.y}
              role="menu"
              onPointerDown={(e) => e.stopPropagation()}
              className="min-w-[220px] rounded-md border border-border-control bg-surface-chrome py-1 text-xs shadow-2xl"
            >
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setMenu(null);
                  void copySelectionToClipboard("none");
                }}
                className="flex w-full items-center justify-between gap-4 px-3 py-1.5 text-left text-ink-secondary hover:bg-surface-raised hover:text-ink-primary"
              >
                <span className="flex items-center gap-2">
                  <ClipboardCopy className="h-3.5 w-3.5 text-ink-muted" />
                  {t("grid.copy")}
                </span>
                <span className="font-mono text-[10px] text-ink-subtle">
                  ⌘C
                </span>
              </button>
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setMenu(null);
                  void copySelectionToClipboard("headers");
                }}
                className="flex w-full items-center justify-between gap-4 px-3 py-1.5 text-left text-ink-secondary hover:bg-surface-raised hover:text-ink-primary"
              >
                <span className="flex items-center gap-2">
                  <ClipboardCopy className="h-3.5 w-3.5 text-ink-muted" />
                  {t("grid.copyWithHeaders")}
                </span>
                <span className="font-mono text-[10px] text-ink-subtle">
                  ⇧⌘C
                </span>
              </button>
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setMenu(null);
                  void copySelectionToClipboard("headers_and_specs");
                }}
                className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-ink-secondary hover:bg-surface-raised hover:text-ink-primary"
              >
                <ClipboardCopy className="h-3.5 w-3.5 text-ink-muted" />
                {t("grid.copyWithSpecs")}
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
                  const ids = getTargetRowIds();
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
                      const ids = getTargetRowIds();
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
          );
        })()}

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

      {menu?.kind === "nonDimMode" && onSetNonDimColumnMode && (
        <FloatingMenu
          x={menu.x}
          y={menu.y}
          role="menu"
          onPointerDown={(e) => e.stopPropagation()}
          className="w-40 rounded-md border border-border-control bg-surface-chrome py-1 text-xs shadow-2xl"
        >
          {(
            [
              { mode: "text", label: t("measurement.nonDimModeText") },
              { mode: "numeric", label: t("measurement.nonDimModeNumeric") },
              { mode: "boolean", label: t("measurement.nonDimModeBoolean") },
            ] as const
          ).map(({ mode, label }) => {
            const active = menu.currentMode === mode;
            return (
              <button
                key={mode}
                type="button"
                role="menuitemradio"
                aria-checked={active}
                onClick={() => {
                  const dimId = menu.dimensionId;
                  setMenu(null);
                  onSetNonDimColumnMode(dimId, mode);
                }}
                className={`flex w-full items-center justify-between gap-2 px-3 py-1.5 text-left transition-colors ${
                  active
                    ? "bg-surface-raised text-ink-primary"
                    : "text-ink-secondary hover:bg-surface-raised hover:text-ink-primary"
                }`}
              >
                <span>{label}</span>
                {active && <Check className="h-3.5 w-3.5 text-blue-400" />}
              </button>
            );
          })}
        </FloatingMenu>
      )}
    </div>
  );
});

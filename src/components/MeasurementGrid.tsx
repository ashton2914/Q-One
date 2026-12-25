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
  ClipboardCopy,
  ClipboardPaste,
  Copy,
  Crosshair,
  Eraser,
  GripVertical,
  MapPin,
  MoreHorizontal,
  Pencil,
  Pin,
  Plus,
  Scissors,
  Table2,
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
import {
  clampSelection,
  createCellSelection,
  extendSelectionByArrow,
  getContiguousSelectionRange,
  getSelectionIndices,
  isAllGridSelected,
  isColHeaderSelected,
  isRowSelected as isGridRowSelected,
  remapSelectionAfterAttrReorder,
  resolveColIndexFromPointerX,
  resolveRowIndexFromPointerY,
  startColHeaderDrag,
  startRowHeaderDrag,
  updateHeaderDrag,
  type HeaderDragSession,
  type MeasurementGridSelection,
} from "../lib/measurementGridSelection";
import {
  getGdtRules,
  getGdtSymbolGlyph,
  getMaterialConditionGlyph,
} from "../lib/annotations";
import {
  CPK_STAT_ROW_KEYS,
  FAI_STAT_ROW_KEYS,
  GENERAL_STAT_ROW_KEYS,
  computeColumnCpkStats,
  formatCpkStatValue,
  type SummaryStatRowKey,
} from "../lib/cpkStats";
import type {
  GdtSpec,
  MeasurementAttributeColumn,
  MeasurementSampleRow,
  MeasurementType,
} from "../types/project";
import { useI18n } from "../contexts/I18nContext";
import { FloatingMenu } from "./ui";

export interface MeasurementGridProps {
  datasetId?: string;
  datasetType?: MeasurementType;
  tabKey?: string;
  isActive?: boolean;
  readOnly?: boolean;
  restoreScrollState?: {
    key: number;
    scrollLeft?: number;
    scrollTop?: number;
  } | null;
  onScrollStateChange?: (scrollLeft: number, scrollTop: number) => void;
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
  onInsertRows?: (
    anchorRowId: string | null,
    position: "above" | "below",
    count: number,
  ) => void;
  onDuplicateRows?: (rowIds: string[]) => void;
  onDeleteRows?: (rowIds: string[]) => void;
  onViewInDrawing?: (dimensionId: string) => void;
  onViewInAnnotations?: (dimensionId: string) => void;
  onViewSupplementalPoints?: (dimensionId: string) => void;
  getSupplementalCount?: (dimensionId: string) => number;
  focusColumnKeysRequest?: { keys: string[]; key: number } | null;
  onSelectedColumnChange?: (column: MeasurementColumnSpec | null) => void;
  onSelectedColumnsChange?: (columns: MeasurementColumnSpec[]) => void;
  onSelectionChange?: (summary: {
    selectedRowIds: string[];
    rowCount: number;
    colCount: number;
  }) => void;
  onNotify?: (kind: "info" | "error", text: string) => void;
}

const ROW_HDR_WIDTH = 44;
const EMPTY_ATTR_WIDTH = 32;
const DEFAULT_ATTR_WIDTH = 128;
const DEFAULT_MEAS_WIDTH = 124;
const ROW_HEIGHT = 28;
const DEFAULT_SPEC_ROW_HEIGHT = 48;
const MIN_SPEC_ROW_HEIGHT = 36;
const MAX_SPEC_ROW_HEIGHT = 200;
const DEFAULT_HEADER_HEIGHT = 66;
const OVERSCAN_ROWS = 6;
const OVERSCAN_COLS = 4;

const PINNED_STAT_STORAGE_PREFIX = "qone.measurement.pinnedStatRows.";

function loadPinnedStatRows(
  datasetType: MeasurementType | undefined,
): SummaryStatRowKey[] {
  if (!datasetType) return [];
  try {
    const raw = window.localStorage.getItem(
      `${PINNED_STAT_STORAGE_PREFIX}${datasetType}`,
    );
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((item): item is SummaryStatRowKey => typeof item === "string");
  } catch {
    return [];
  }
}

function savePinnedStatRows(
  datasetType: MeasurementType | undefined,
  keys: readonly SummaryStatRowKey[],
): void {
  if (!datasetType) return;
  try {
    const storageKey = `${PINNED_STAT_STORAGE_PREFIX}${datasetType}`;
    if (keys.length === 0) {
      window.localStorage.removeItem(storageKey);
    } else {
      window.localStorage.setItem(storageKey, JSON.stringify(keys));
    }
  } catch {
    // Ignore storage quota / privacy mode failures
  }
}

type MenuState =
  | { kind: "cell"; x: number; y: number; row: number; col: number }
  | { kind: "attrHeader"; x: number; y: number; columnId: string }
  | {
      kind: "specPreview";
      x: number;
      y: number;
      headerId: string;
      dimensionType: string;
      instanceLabel: string;
      specPrimary: string;
      specSecondary: string;
      gdt?: GdtSpec | null;
    }
  | {
      kind: "measColActions";
      x: number;
      y: number;
      dimensionId: string;
      headerId: string;
      supplementalCount: number;
    };

function MeasurementGdtFrame({
  gdt,
  compact = true,
}: {
  gdt: GdtSpec;
  compact?: boolean;
}) {
  const rules = getGdtRules(gdt.symbol);
  const glyph = getGdtSymbolGlyph(gdt.symbol);
  const tolText = gdt.tolerance.trim() || "—";
  const mcGlyph = rules.allowMaterialCondition
    ? getMaterialConditionGlyph(gdt.materialCondition)
    : "";
  const activeDatums = rules.allowDatums
    ? gdt.datums.filter((d) => d.datum.trim().length > 0)
    : [];
  const padClass = compact ? "px-1 py-0.5" : "px-1.5 py-0.5";

  return (
    <div
      className={`inline-flex max-w-full items-stretch overflow-hidden rounded border border-border-control bg-surface-chrome font-mono leading-tight text-ink-primary ${
        compact ? "text-[10px]" : "text-[11px]"
      }`}
    >
      <span
        className={`flex shrink-0 items-center justify-center leading-none text-cyan-300 ${padClass} ${
          compact ? "text-xs" : "text-sm"
        }`}
      >
        {glyph}
      </span>
      <span
        className={`flex shrink-0 items-center gap-0.5 border-l border-border-control ${padClass}`}
      >
        {rules.allowDiameterZone && gdt.diameterZone && (
          <span className="text-ink-secondary">⌀</span>
        )}
        <span>{tolText}</span>
        {mcGlyph && <span className="text-amber-300">{mcGlyph}</span>}
      </span>
      {activeDatums.map((d, idx) => {
        const dMc = rules.allowDatumMaterialCondition
          ? getMaterialConditionGlyph(d.materialCondition)
          : "";
        return (
          <span
            key={idx}
            className={`flex shrink-0 items-center gap-0.5 border-l border-border-control text-amber-200 ${padClass}`}
          >
            <span>{d.datum.trim()}</span>
            {dMc && <span className="text-amber-300">{dMc}</span>}
          </span>
        );
      })}
    </div>
  );
}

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
  selectedColSet: ReadonlySet<number> | null;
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
  selectedColSet,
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
          selectedColSet !== null
            ? selectedColSet.has(colIdx)
            : selColStart !== -1 && colIdx >= selColStart && colIdx <= selColEnd;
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
          selectedColSet !== null
            ? selectedColSet.has(colIdx)
            : selColStart !== -1 && colIdx >= selColStart && colIdx <= selColEnd;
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
  datasetType,
  tabKey,
  isActive = true,
  readOnly = false,
  restoreScrollState,
  onScrollStateChange,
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
  onViewInDrawing,
  onViewInAnnotations,
  onViewSupplementalPoints,
  getSupplementalCount,
  focusColumnKeysRequest,
  onSelectedColumnChange,
  onSelectedColumnsChange,
  onSelectionChange,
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
  const [selection, setSelection] = useState<MeasurementGridSelection | null>(
    null,
  );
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
  const [specRowHeight, setSpecRowHeight] = useState<number>(
    DEFAULT_SPEC_ROW_HEIGHT,
  );
  const specRowHeightRef = useRef<number>(specRowHeight);
  specRowHeightRef.current = specRowHeight;
  const specClickStartRef = useRef<{ x: number; y: number } | null>(null);
  const [headerHeight, setHeaderHeight] = useState<number>(
    DEFAULT_HEADER_HEIGHT,
  );
  const [scrollAnchor, setScrollAnchor] = useState<{
    scrollTop: number;
    scrollLeft: number;
  }>({ scrollTop: 0, scrollLeft: 0 });

  const scrollScopeKey = `${datasetId ?? ""}::${tabKey ?? ""}`;
  const scrollScopeKeyRef = useRef<string>(scrollScopeKey);
  scrollScopeKeyRef.current = scrollScopeKey;
  const isActiveRef = useRef<boolean>(isActive);
  isActiveRef.current = isActive;
  const onScrollStateChangeRef = useRef(onScrollStateChange);
  onScrollStateChangeRef.current = onScrollStateChange;
  const savedScrollByScopeRef = useRef<
    Map<string, { scrollTop: number; scrollLeft: number }>
  >(new Map());
  const lastRestoreScrollKeyRef = useRef<number | null>(null);

  // Restore scroll and reset transient state when switching datasets or tabs
  const prevDatasetIdRef = useRef<string | undefined>(datasetId);
  const prevScopeKeyRef = useRef<string>(scrollScopeKey);
  useLayoutEffect(() => {
    if (prevScopeKeyRef.current === scrollScopeKey) return;
    const datasetChanged = prevDatasetIdRef.current !== datasetId;
    prevDatasetIdRef.current = datasetId;
    prevScopeKeyRef.current = scrollScopeKey;

    setEditCell(null);
    setMenu(null);
    setFillPreview(null);
    setEditingAttrId(null);
    setAttrDrag(null);
    if (datasetChanged) {
      setActiveCell(rowCount > 0 && totalCols > 0 ? { row: 0, col: 0 } : null);
      setSelection(null);
    }

    const saved = savedScrollByScopeRef.current.get(scrollScopeKey) ?? {
      scrollTop: 0,
      scrollLeft: 0,
    };
    if (containerRef.current) {
      containerRef.current.scrollTop = saved.scrollTop;
      containerRef.current.scrollLeft = saved.scrollLeft;
    }
    setScrollAnchor(saved);
    onScrollStateChangeRef.current?.(saved.scrollLeft, saved.scrollTop);
  }, [datasetId, scrollScopeKey, rowCount, totalCols]);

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

  // Re-measure thead height whenever user resizes the spec row height
  useLayoutEffect(() => {
    const theadH = theadRef.current?.offsetHeight;
    if (theadH && theadH > 0) {
      setHeaderHeight((prev) => (prev === theadH ? prev : theadH));
    }
  }, [specRowHeight]);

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

  const summaryRowKeys: readonly SummaryStatRowKey[] | null =
    tabKey === "supplemental"
      ? null
      : datasetType === "cpk"
        ? CPK_STAT_ROW_KEYS
        : datasetType === "fai"
          ? FAI_STAT_ROW_KEYS
          : datasetType === "general"
            ? GENERAL_STAT_ROW_KEYS
            : null;

  const [pinnedStatKeys, setPinnedStatKeys] = useState<SummaryStatRowKey[]>(
    () => loadPinnedStatRows(datasetType),
  );

  useEffect(() => {
    setPinnedStatKeys(loadPinnedStatRows(datasetType));
  }, [datasetType]);

  const togglePinStatRow = useCallback(
    (statKey: SummaryStatRowKey) => {
      setPinnedStatKeys((prev) => {
        const exists = prev.includes(statKey);
        const next = exists
          ? prev.filter((k) => k !== statKey)
          : [...prev, statKey];
        savePinnedStatRows(datasetType, next);
        return next;
      });
    },
    [datasetType],
  );

  const pinnedStatTopOffsetMap = useMemo(() => {
    const map = new Map<SummaryStatRowKey, number>();
    if (!summaryRowKeys || pinnedStatKeys.length === 0) return map;
    const pinnedSet = new Set(pinnedStatKeys);
    let pinnedIdx = 0;
    for (const key of summaryRowKeys) {
      if (pinnedSet.has(key)) {
        map.set(key, headerHeight + pinnedIdx * ROW_HEIGHT);
        pinnedIdx += 1;
      }
    }
    return map;
  }, [summaryRowKeys, pinnedStatKeys, headerHeight]);

  const summaryHeight = summaryRowKeys ? summaryRowKeys.length * ROW_HEIGHT : 0;
  const pinnedSummaryHeight = pinnedStatTopOffsetMap.size * ROW_HEIGHT;

  const gridWindow = useMemo<MeasurementGridWindow>(
    () =>
      computeMeasurementGridWindow({
        rowCount,
        rowHeight: ROW_HEIGHT,
        headerHeight,
        summaryHeight,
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
      summaryHeight,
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
    summaryHeight,
    pinnedSummaryHeight,
    viewportSize,
    measColOffsets,
    stickyLeftWidth,
  });
  windowParamsRef.current = {
    rowCount,
    headerHeight,
    summaryHeight,
    pinnedSummaryHeight,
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
    if (
      isActiveRef.current &&
      container.clientWidth > 0 &&
      container.clientHeight > 0
    ) {
      savedScrollByScopeRef.current.set(scrollScopeKeyRef.current, {
        scrollTop: nextScrollTop,
        scrollLeft: nextScrollLeft,
      });
      onScrollStateChangeRef.current?.(nextScrollLeft, nextScrollTop);
    }
    const nextWin = computeMeasurementGridWindow({
      rowCount: p.rowCount,
      rowHeight: ROW_HEIGHT,
      headerHeight: p.headerHeight,
      summaryHeight: p.summaryHeight,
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

  // Restore saved scroll position when returning to Measurement from another module
  useLayoutEffect(() => {
    if (!isActive) return;
    const saved = savedScrollByScopeRef.current.get(scrollScopeKey);
    if (!saved) return;
    const apply = () => {
      const container = containerRef.current;
      if (!container) return;
      if (container.scrollTop !== saved.scrollTop) {
        container.scrollTop = saved.scrollTop;
      }
      if (container.scrollLeft !== saved.scrollLeft) {
        container.scrollLeft = saved.scrollLeft;
      }
      syncScrollWindow();
    };
    apply();
    const raf = requestAnimationFrame(apply);
    return () => cancelAnimationFrame(raf);
  }, [isActive, scrollScopeKey, syncScrollWindow]);

  // Restore scroll position from persisted .qone workspaceState
  useLayoutEffect(() => {
    if (!restoreScrollState) return;
    if (lastRestoreScrollKeyRef.current === restoreScrollState.key) return;
    lastRestoreScrollKeyRef.current = restoreScrollState.key;
    const nextPos = {
      scrollTop: Math.max(0, restoreScrollState.scrollTop ?? 0),
      scrollLeft: Math.max(0, restoreScrollState.scrollLeft ?? 0),
    };
    savedScrollByScopeRef.current.set(scrollScopeKey, nextPos);
    if (isActive && containerRef.current) {
      containerRef.current.scrollTop = nextPos.scrollTop;
      containerRef.current.scrollLeft = nextPos.scrollLeft;
      syncScrollWindow();
    }
  }, [restoreScrollState, isActive, scrollScopeKey, syncScrollWindow]);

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
        summaryHeight: p.summaryHeight,
        pinnedSummaryHeight: p.pinnedSummaryHeight,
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

  // Focus & select requested measurement columns (e.g. after jumping to Supplemental)
  const lastFocusColReqKeyRef = useRef<number | null>(null);
  useEffect(() => {
    if (!focusColumnKeysRequest) return;
    if (lastFocusColReqKeyRef.current === focusColumnKeysRequest.key) return;
    if (focusColumnKeysRequest.keys.length === 0 || rowCount === 0) return;

    const targetKeySet = new Set(focusColumnKeysRequest.keys);
    const colIndices: number[] = [];
    measurementColumns.forEach((spec, idx) => {
      if (targetKeySet.has(spec.key)) {
        colIndices.push(attrCount + idx);
      }
    });
    if (colIndices.length === 0) return;

    lastFocusColReqKeyRef.current = focusColumnKeysRequest.key;
    const firstCol = colIndices[0];
    setActiveCell({ row: 0, col: firstCol });
    setSelection({
      kind: "cols",
      cols: colIndices,
      anchorCol: firstCol,
      focusCol: colIndices[colIndices.length - 1],
    });
    requestAnimationFrame(() => {
      scrollCellIntoView(0, firstCol);
      containerRef.current?.focus({ preventScroll: true });
    });
  }, [focusColumnKeysRequest, measurementColumns, attrCount, rowCount, scrollCellIntoView]);

  const lastSelectedMeasKeyRef = useRef<string | null>(null);
  useEffect(() => {
    if (!onSelectedColumnChange && !onSelectedColumnsChange) return;
    if (measurementColumns.length === 0) {
      lastSelectedMeasKeyRef.current = null;
      onSelectedColumnChange?.(null);
      onSelectedColumnsChange?.([]);
      return;
    }

    if (onSelectedColumnsChange && selection) {
      let colIndices: number[] = [];
      if (selection.kind === "cols") {
        colIndices = [...selection.cols];
      } else if (selection.kind === "cells") {
        const minC = Math.min(selection.range.startCol, selection.range.endCol);
        const maxC = Math.max(selection.range.startCol, selection.range.endCol);
        for (let c = minC; c <= maxC; c += 1) {
          colIndices.push(c);
        }
      }
      const multiMeasCols = colIndices
        .filter((c) => c >= attrCount)
        .map((c) => measurementColumns[c - attrCount])
        .filter((c): c is MeasurementColumnSpec => Boolean(c));
      if (multiMeasCols.length > 1) {
        lastSelectedMeasKeyRef.current = multiMeasCols[0].key;
        onSelectedColumnChange?.(multiMeasCols[0]);
        onSelectedColumnsChange(multiMeasCols);
        return;
      }
    }

    const activeMeasCol =
      activeCell && activeCell.col >= attrCount
        ? measurementColumns[activeCell.col - attrCount] ?? null
        : null;
    if (activeMeasCol) {
      lastSelectedMeasKeyRef.current = activeMeasCol.key;
      onSelectedColumnChange?.(activeMeasCol);
      onSelectedColumnsChange?.([activeMeasCol]);
      return;
    }
    const retained = lastSelectedMeasKeyRef.current
      ? measurementColumns.find((c) => c.key === lastSelectedMeasKeyRef.current) ?? null
      : null;
    const nextCol = retained ?? measurementColumns[0] ?? null;
    lastSelectedMeasKeyRef.current = nextCol?.key ?? null;
    onSelectedColumnChange?.(nextCol);
    onSelectedColumnsChange?.(nextCol ? [nextCol] : []);
  }, [
    activeCell,
    attrCount,
    measurementColumns,
    onSelectedColumnChange,
    onSelectedColumnsChange,
    selection,
  ]);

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
    setSelection((prev) => clampSelection(prev, rowCount, totalCols));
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

  const selectedIndices = useMemo(
    () => getSelectionIndices(selection, activeCell, rowCount, totalCols),
    [selection, activeCell, rowCount, totalCols],
  );

  useEffect(() => {
    if (!onSelectionChange) return;
    if (!selectedIndices) {
      onSelectionChange({ selectedRowIds: [], rowCount: 0, colCount: 0 });
      return;
    }
    const ids: string[] = [];
    for (const r of selectedIndices.rowIndices) {
      const row = rows[r];
      if (row) ids.push(row.id);
    }
    onSelectionChange({
      selectedRowIds: ids,
      rowCount: selectedIndices.rowIndices.length,
      colCount: selectedIndices.colIndices.length,
    });
  }, [selectedIndices, rows, onSelectionChange]);

  const contiguousRange = useMemo<NormalizedGridRange | null>(
    () => getContiguousSelectionRange(selection, activeCell, rowCount, totalCols),
    [selection, activeCell, rowCount, totalCols],
  );

  const selectedRowSet = useMemo<ReadonlySet<number> | null>(() => {
    if (selection?.kind !== "rows") return null;
    return new Set(selection.rows);
  }, [selection]);

  const selectedColSet = useMemo<ReadonlySet<number> | null>(() => {
    if (selection?.kind !== "cols") return null;
    return new Set(selection.cols);
  }, [selection]);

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
      if (readOnly) return;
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
      readOnly,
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
        setSelection(createCellSelection(nextRow, nextCol, nextRow, nextCol));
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
      if (!selectedIndices) return;
      const tsv = buildMeasurementSelectionTsv({
        rows,
        attributeColumns,
        measurementColumns,
        rowIndices: selectedIndices.rowIndices,
        colIndices: selectedIndices.colIndices,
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
      selectedIndices,
      rows,
      attributeColumns,
      measurementColumns,
      onNotify,
      t,
    ],
  );

  const clearSelection = useCallback(() => {
    if (!selectedIndices) return;
    const edits: CellEdit[] = [];
    for (const r of selectedIndices.rowIndices) {
      for (const c of selectedIndices.colIndices) {
        edits.push({ row: r, col: c, value: "" });
      }
    }
    if (edits.length > 0) {
      onApplyEdits(edits);
    }
  }, [selectedIndices, onApplyEdits]);

  const cutSelection = useCallback(async () => {
    await copySelectionToClipboard();
    clearSelection();
  }, [copySelectionToClipboard, clearSelection]);

  const pasteFromText = useCallback(
    (rawText: string) => {
      if (!selectedIndices || totalCols === 0) return;
      const parsed = parseClipboardTsv(rawText);
      if (parsed.length === 0) return;
      const edits: CellEdit[] = [];

      // 1x1 broadcast across selected range (including non-contiguous rows/cols)
      if (parsed.length === 1 && parsed[0].length === 1) {
        const val = parsed[0][0];
        for (const r of selectedIndices.rowIndices) {
          for (const c of selectedIndices.colIndices) {
            edits.push({ row: r, col: c, value: val });
          }
        }
      } else {
        // Multi-cell paste starting at top-left (auto-expands rows beyond rowCount)
        const startRow = selectedIndices.rowIndices[0];
        const startCol = selectedIndices.colIndices[0];
        for (let dr = 0; dr < parsed.length; dr += 1) {
          const targetRow = startRow + dr;
          const srcRow = parsed[dr];
          for (let dc = 0; dc < srcRow.length; dc += 1) {
            const targetCol = startCol + dc;
            if (targetCol >= totalCols) break;
            edits.push({ row: targetRow, col: targetCol, value: srcRow[dc] });
          }
        }
      }
      if (edits.length > 0) {
        onApplyEdits(edits);
      }
    },
    [selectedIndices, totalCols, onApplyEdits],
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
    if (!selectedIndices || selectedIndices.rowIndices.length <= 1) {
      return;
    }
    const [firstRow, ...restRows] = selectedIndices.rowIndices;
    const edits: CellEdit[] = [];
    for (const c of selectedIndices.colIndices) {
      const sourceVal = readCell(firstRow, c);
      for (const r of restRows) {
        edits.push({ row: r, col: c, value: sourceVal });
      }
    }
    if (edits.length > 0) onApplyEdits(edits);
  }, [selectedIndices, readCell, onApplyEdits]);

  // Delegated pointer drag selection on <tbody>
  const dragAnchorRef = useRef<GridPosition | null>(null);
  const lastDragCellRef = useRef<GridPosition | null>(null);
  const headerDragCleanupRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    return () => {
      headerDragCleanupRef.current?.();
      headerDragCleanupRef.current = null;
    };
  }, []);

  const interactionStateRef = useRef({
    totalCols,
    rowCount,
    editCell,
    activeCell,
    selection,
    selectedIndices,
    contiguousRange,
    attrWidths,
    readCell,
    onApplyEdits,
  });
  interactionStateRef.current = {
    totalCols,
    rowCount,
    editCell,
    activeCell,
    selection,
    selectedIndices,
    contiguousRange,
    attrWidths,
    readCell,
    onApplyEdits,
  };

  const beginHeaderDragSession = useCallback(
    (session: HeaderDragSession, initialClientX: number, initialClientY: number) => {
      headerDragCleanupRef.current?.();
      let lastX = initialClientX;
      let lastY = initialClientY;
      let rafId: number | null = null;
      const EDGE_ZONE = 28;
      const MAX_STEP = 14;

      const updateFromPointer = (clientX: number, clientY: number) => {
        const container = containerRef.current;
        if (!container) return;
        const rect = container.getBoundingClientRect();
        const p = windowParamsRef.current;
        const s = interactionStateRef.current;
        if (session.axis === "row") {
          const targetRow = resolveRowIndexFromPointerY(
            clientY,
            rect.top,
            p.headerHeight,
            container.scrollTop,
            ROW_HEIGHT,
            s.rowCount,
            p.summaryHeight,
          );
          setSelection(updateHeaderDrag(session, targetRow));
        } else {
          const targetCol = resolveColIndexFromPointerX(
            clientX,
            rect.left,
            ROW_HDR_WIDTH,
            s.attrWidths,
            p.stickyLeftWidth,
            container.scrollLeft,
            p.measColOffsets,
            s.totalCols,
          );
          setSelection(updateHeaderDrag(session, targetCol));
        }
      };

      const stepAutoScroll = () => {
        rafId = null;
        const container = containerRef.current;
        if (!container) return;
        const rect = container.getBoundingClientRect();
        const p = windowParamsRef.current;
        let scrolled = false;

        if (session.axis === "row") {
          const topEdge = rect.top + p.headerHeight + p.pinnedSummaryHeight;
          const bottomEdge = rect.bottom;
          let delta = 0;
          if (lastY < topEdge + EDGE_ZONE) {
            const ratio = Math.min(1, (topEdge + EDGE_ZONE - lastY) / EDGE_ZONE);
            delta = -Math.ceil(ratio * MAX_STEP);
          } else if (lastY > bottomEdge - EDGE_ZONE) {
            const ratio = Math.min(1, (lastY - (bottomEdge - EDGE_ZONE)) / EDGE_ZONE);
            delta = Math.ceil(ratio * MAX_STEP);
          }
          if (delta !== 0) {
            const prev = container.scrollTop;
            container.scrollTop += delta;
            if (container.scrollTop !== prev) scrolled = true;
          }
        } else {
          const leftEdge = rect.left + p.stickyLeftWidth;
          const rightEdge = rect.right;
          let delta = 0;
          if (lastX < leftEdge + EDGE_ZONE) {
            const ratio = Math.min(1, (leftEdge + EDGE_ZONE - lastX) / EDGE_ZONE);
            delta = -Math.ceil(ratio * MAX_STEP);
          } else if (lastX > rightEdge - EDGE_ZONE) {
            const ratio = Math.min(1, (lastX - (rightEdge - EDGE_ZONE)) / EDGE_ZONE);
            delta = Math.ceil(ratio * MAX_STEP);
          }
          if (delta !== 0) {
            const prev = container.scrollLeft;
            container.scrollLeft += delta;
            if (container.scrollLeft !== prev) scrolled = true;
          }
        }

        if (scrolled) {
          syncScrollWindow();
          updateFromPointer(lastX, lastY);
        }
        rafId = requestAnimationFrame(stepAutoScroll);
      };

      const onMove = (ev: PointerEvent) => {
        lastX = ev.clientX;
        lastY = ev.clientY;
        updateFromPointer(lastX, lastY);
        if (rafId === null) {
          rafId = requestAnimationFrame(stepAutoScroll);
        }
      };

      const cleanup = () => {
        window.removeEventListener("pointermove", onMove);
        window.removeEventListener("pointerup", onUp);
        window.removeEventListener("pointercancel", onUp);
        if (rafId !== null) {
          cancelAnimationFrame(rafId);
          rafId = null;
        }
        if (headerDragCleanupRef.current === cleanup) {
          headerDragCleanupRef.current = null;
        }
      };

      const onUp = () => cleanup();

      headerDragCleanupRef.current = cleanup;
      window.addEventListener("pointermove", onMove);
      window.addEventListener("pointerup", onUp);
      window.addEventListener("pointercancel", onUp);
    },
    [syncScrollWindow],
  );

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
        const {
          totalCols: cols,
          editCell: curEdit,
          selection: curSel,
          activeCell: curActive,
        } = interactionStateRef.current;
        if (curEdit) commitEditRef.current();
        setMenu(null);
        if (cols > 0) {
          const modKey = e.metaKey || e.ctrlKey;
          const { selection: nextSel, drag } = startRowHeaderDrag(
            curSel,
            rowIdx,
            {
              shiftKey: e.shiftKey,
              modKey,
              fallbackAnchorRow: curActive?.row,
            },
          );
          setActiveCell({ row: rowIdx, col: 0 });
          setSelection(nextSel);
          beginHeaderDragSession(drag, e.clientX, e.clientY);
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
        setSelection(
          createCellSelection(curActive.row, curActive.col, row, col),
        );
      } else {
        setActiveCell({ row, col });
        setSelection(createCellSelection(row, col, row, col));
        dragAnchorRef.current = { row, col };
        lastDragCellRef.current = { row, col };
      }
      containerRef.current?.focus({ preventScroll: true });
    },
    [beginHeaderDragSession],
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
      setSelection(createCellSelection(anchor.row, anchor.col, row, col));
    },
    [],
  );

  const startEditingCellRef = useRef(startEditingCell);
  startEditingCellRef.current = startEditingCell;

  const handleTbodyDoubleClick = useCallback(
    (e: React.MouseEvent<HTMLTableSectionElement>) => {
      if (readOnly) return;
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
    [readOnly],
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
        const {
          selection: curSel,
          activeCell: curActive,
          rowCount: rowsLen,
          totalCols: cols,
        } = interactionStateRef.current;
        const isRowSel = isGridRowSelected(curSel, curActive, rowIdx, rowsLen);
        if (!isRowSel && cols > 0) {
          setActiveCell({ row: rowIdx, col: 0 });
          setSelection({
            kind: "rows",
            rows: [rowIdx],
            anchorRow: rowIdx,
            focusRow: rowIdx,
          });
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
      const { selectedIndices: curIndices } = interactionStateRef.current;
      const isSelected =
        curIndices !== null &&
        curIndices.rowIndices.includes(row) &&
        curIndices.colIndices.includes(col);
      if (!isSelected) {
        setActiveCell({ row, col });
        setSelection(createCellSelection(row, col, row, col));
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
    const norm = interactionStateRef.current.contiguousRange;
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
        setSelection(
          createCellSelection(
            preview.startRow,
            preview.startCol,
            preview.endRow,
            preview.endCol,
          ),
        );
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

  // Pointer spec-row vertical resize (rAF-throttled)
  const handleSpecRowResizePointerDown = useCallback((e: React.PointerEvent) => {
    if (e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    const startY = e.clientY;
    const startHeight = specRowHeightRef.current;
    let pendingHeight: number | null = null;
    let rafId: number | null = null;

    const flushHeight = () => {
      rafId = null;
      if (pendingHeight === null) return;
      const h = pendingHeight;
      setSpecRowHeight((prev) => (prev === h ? prev : h));
    };

    const onMove = (ev: PointerEvent) => {
      pendingHeight = Math.max(
        MIN_SPEC_ROW_HEIGHT,
        Math.min(MAX_SPEC_ROW_HEIGHT, startHeight + (ev.clientY - startY)),
      );
      if (rafId === null) {
        rafId = requestAnimationFrame(flushHeight);
      }
    };
    const onUp = () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onUp);
      if (rafId !== null) {
        cancelAnimationFrame(rafId);
        flushHeight();
      }
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onUp);
  }, []);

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
      e: React.PointerEvent<HTMLElement>,
      columnId: string,
      fromIndex: number,
    ) => {
      if (e.button !== 0) return;
      if (editingAttrIdRef.current !== null) return;
      if (attrColumnsRef.current.length <= 1) return;
      e.stopPropagation();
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
            const remapped = remapSelectionAfterAttrReorder(
              interactionStateRef.current.selection,
              interactionStateRef.current.activeCell,
              cur.fromIndex,
              toIndex,
            );
            setActiveCell(remapped.activeCell);
            setSelection(remapped.selection);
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
      setSelection(createCellSelection(0, 0, rowCount - 1, totalCols - 1));
    }
    containerRef.current?.focus({ preventScroll: true });
  }, [rowCount, totalCols]);

  const handleColHeaderPointerDown = useCallback(
    (e: React.PointerEvent, colIdx: number) => {
      if (e.button !== 0) return;
      const target = e.target as HTMLElement | null;
      if (
        target?.closest(
          "input, button, [data-mgrid-resize-handle], [data-mgrid-spec-resize-handle], [data-mgrid-attr-drag-handle]",
        )
      ) {
        return;
      }
      if (interactionStateRef.current.editCell) {
        commitEditRef.current();
      }
      setMenu(null);
      if (rowCount === 0 || totalCols === 0) return;
      const { selection: curSel, activeCell: curActive } =
        interactionStateRef.current;
      const modKey = e.metaKey || e.ctrlKey;
      const { selection: nextSel, drag } = startColHeaderDrag(curSel, colIdx, {
        shiftKey: e.shiftKey,
        modKey,
        fallbackAnchorCol: curActive?.col,
      });
      setActiveCell({ row: 0, col: colIdx });
      setSelection(nextSel);
      beginHeaderDragSession(drag, e.clientX, e.clientY);
      containerRef.current?.focus({ preventScroll: true });
    },
    [rowCount, totalCols, beginHeaderDragSession],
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

    const moveTo = (nextRow: number, nextCol: number) => {
      const r = Math.max(0, Math.min(rowCount - 1, nextRow));
      const c = Math.max(0, Math.min(totalCols - 1, nextCol));
      setActiveCell({ row: r, col: c });
      setSelection(createCellSelection(r, c, r, c));
      scrollCellIntoView(r, c);
    };

    const arrowDir =
      e.key === "ArrowDown"
        ? "down"
        : e.key === "ArrowUp"
          ? "up"
          : e.key === "ArrowRight"
            ? "right"
            : e.key === "ArrowLeft"
              ? "left"
              : null;

    if (arrowDir) {
      e.preventDefault();
      if (e.shiftKey) {
        const { selection: nextSel, focus } = extendSelectionByArrow(
          selection,
          activeCell,
          arrowDir,
          rowCount,
          totalCols,
        );
        setSelection(nextSel);
        scrollCellIntoView(focus.row, focus.col);
      } else {
        const dr = arrowDir === "down" ? 1 : arrowDir === "up" ? -1 : 0;
        const dc = arrowDir === "right" ? 1 : arrowDir === "left" ? -1 : 0;
        moveTo(activeCell.row + dr, activeCell.col + dc);
      }
      return;
    }
    if (e.key === "Tab") {
      e.preventDefault();
      moveTo(activeCell.row, activeCell.col + (e.shiftKey ? -1 : 1));
      return;
    }
    if (e.key === "Enter" || e.key === "F2") {
      e.preventDefault();
      startEditingCell(activeCell.row, activeCell.col);
      return;
    }
    if (e.key === "Backspace" || e.key === "Delete") {
      e.preventDefault();
      if (!readOnly) clearSelection();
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
        if (readOnly) return;
        if (selectedIndices) {
          const allBool = selectedIndices.colIndices.every(
            (c) =>
              c >= attrCount &&
              measurementColumns[c - attrCount]?.inputMode === "boolean",
          );
          if (allBool) {
            const edits: CellEdit[] = [];
            for (const r of selectedIndices.rowIndices) {
              for (const c of selectedIndices.colIndices) {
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
      if (!readOnly) {
        startEditingCell(activeCell.row, activeCell.col, e.key);
      }
    }
  };

  const handlePaste = (e: React.ClipboardEvent<HTMLDivElement>) => {
    if (readOnly || editCell || editingAttrId) return;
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

  const visibleSummaryStats = useMemo(() => {
    if (!summaryRowKeys) return null;
    return visibleMeasurementColumns.map((spec) =>
      computeColumnCpkStats(spec, rows),
    );
  }, [summaryRowKeys, visibleMeasurementColumns, rows]);

  const getSummaryStatLabel = (key: SummaryStatRowKey): string => {
    switch (key) {
      case "max":
        return t("measurement.statMax");
      case "min":
        return t("measurement.statMin");
      case "mean":
        return t("measurement.statMean");
      case "stdDev":
        return t("measurement.statStdDev");
      case "cp":
        return t("measurement.statCp");
      case "cpkU":
        return t("measurement.statCpkU");
      case "cpkL":
        return t("measurement.statCpkL");
      case "cpk":
        return t("measurement.statCpk");
      case "actualYield":
        return t("measurement.statActualYield");
      case "estYield":
        return t("measurement.statEstYield");
      case "maxTolPct":
        return t("measurement.statMaxTolPct");
      case "minTolPct":
        return t("measurement.statMinTolPct");
      case "faiJudgment":
        return t("measurement.statFaiJudgment");
    }
  };

  const getSummaryStatToneClass = (
    key: SummaryStatRowKey,
    val: number | null,
  ): string => {
    if (val === null || !Number.isFinite(val)) return "text-ink-disabled";
    if (key === "cp" || key === "cpkU" || key === "cpkL" || key === "cpk") {
      if (val >= 1.33) return "text-emerald-400";
      if (val >= 1.0) return "text-amber-400";
      return "text-rose-400";
    }
    if (key === "actualYield" || key === "estYield") {
      if (val >= 0.99995) return "text-emerald-400";
      if (val >= 0.95) return "text-amber-400";
      return "text-rose-400";
    }
    if (key === "maxTolPct" || key === "minTolPct") {
      const absVal = Math.abs(val);
      if (absVal > 1 + 1e-12) return "text-rose-400";
      if (absVal > 0.65 + 1e-12) return "text-amber-400";
      return "text-emerald-400";
    }
    return "text-ink-primary";
  };

  const totalTableWidth = stickyLeftWidth + gridWindow.totalMeasWidth;

  useLayoutEffect(() => {
    syncScrollWindow();
  }, [
    rowCount,
    totalTableWidth,
    headerHeight,
    summaryHeight,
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
  const addRowTrailingColSpan =
    renderedColCount - 1 - Math.max(1, attrCount);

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

  const isAllSelected = isAllGridSelected(selection, rowCount, totalCols);

  const isColFullySelected = (colIdx: number) =>
    isColHeaderSelected(selection, activeCell, colIdx, rowCount, totalCols);

  const handleMeasHeaderContextMenu = (
    e: React.MouseEvent,
    colIdx: number,
  ) => {
    if (rowCount === 0) return;
    e.preventDefault();
    e.stopPropagation();
    const isAlreadyInCol = isColFullySelected(colIdx);
    if (!isAlreadyInCol) {
      setActiveCell({ row: 0, col: colIdx });
      setSelection({
        kind: "cols",
        cols: [colIdx],
        anchorCol: colIdx,
        focusCol: colIdx,
      });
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
    <div className="relative flex min-h-0 min-w-0 flex-1 flex-col">
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -top-px right-0 left-0 z-40 h-[3px] border-t border-border-subtle bg-surface-chrome"
      />
      <div
        ref={containerRef}
        data-measurement-grid="true"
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
                const target = e.target as HTMLElement | null;
                if (target?.closest("[data-mgrid-spec-resize-handle]")) return;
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
              <div
                data-mgrid-spec-resize-handle="true"
                onPointerDown={handleSpecRowResizePointerDown}
                className="absolute right-0 bottom-0 left-0 h-1.5 cursor-row-resize hover:bg-blue-500/60"
              />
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
                  onPointerDown={(e) => handleColHeaderPointerDown(e, idx)}
                  onDoubleClick={(e) => {
                    if (readOnly) return;
                    if (suppressAttrClickRef.current) {
                      e.preventDefault();
                      return;
                    }
                    const target = e.target as HTMLElement | null;
                    if (
                      target?.closest(
                        "input, button, [data-mgrid-resize-handle], [data-mgrid-attr-drag-handle]",
                      )
                    ) {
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
                  className={`group/attr sticky z-40 cursor-pointer border-b-2 border-b-border-subtle px-2 py-1.5 text-left align-middle transition-colors ${
                    isColSel
                      ? "bg-[color-mix(in_srgb,var(--color-surface-chrome)_82%,var(--color-accent-selection)_18%)]"
                      : "bg-surface-chrome hover:bg-surface-raised"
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
                      <div className="flex min-w-0 flex-1 items-center gap-1">
                        {attributeColumns.length > 1 && (
                          <span
                            data-mgrid-attr-drag-handle="true"
                            onPointerDown={(e) =>
                              handleAttrHeaderPointerDown(e, col.id, idx)
                            }
                            title={t("drawings.dragToReorderTooltip")}
                            className={`inline-flex shrink-0 items-center text-ink-subtle transition-colors hover:text-ink-primary ${
                              attrDrag?.active
                                ? "cursor-grabbing"
                                : "cursor-grab"
                            }`}
                          >
                            <GripVertical className="h-3 w-3" />
                          </span>
                        )}
                        <span
                          title={t("measurement.renameAttrColTooltip")}
                          className="truncate text-[11px] font-semibold text-ink-secondary"
                        >
                          {col.name}
                        </span>
                      </div>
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
                    <div className="flex min-w-0 items-center gap-1.5">
                      {spec.dimensionType && (
                        <span className="shrink-0 rounded border border-border-control bg-surface-canvas px-1 py-[1px] font-mono text-[9px] font-semibold text-white">
                          {spec.dimensionType}
                        </span>
                      )}
                      <span
                        title={spec.headerId}
                        className="truncate font-mono text-[11px] font-semibold text-ink-primary"
                      >
                        {spec.headerId}
                      </span>
                    </div>
                    <div className="flex shrink-0 items-center gap-1">
                      {spec.kind === "requirement" &&
                        (spec.inputMode === "boolean" ||
                          spec.inputMode === "text") && (
                          <span
                            className={`inline-flex shrink-0 items-center rounded border px-1 py-[1px] font-mono text-[9px] font-medium ${
                              spec.inputMode === "boolean"
                                ? "border-emerald-500/40 bg-emerald-500/15 text-emerald-300"
                                : "border-border-control bg-surface-canvas text-ink-muted"
                            }`}
                          >
                            {spec.inputMode === "boolean"
                              ? t("measurement.requirementModeShortBoolean")
                              : t("measurement.requirementModeShortText")}
                          </span>
                        )}
                      {spec.instanceLabel && (
                        <span
                          title={spec.instanceLabel}
                          className="max-w-[72px] truncate rounded bg-surface-raised px-1 py-[1px] font-mono text-[9px] text-ink-muted"
                        >
                          {spec.instanceLabel}
                        </span>
                      )}
                      <button
                        type="button"
                        aria-haspopup="menu"
                        aria-label={t("measurement.columnActionsTooltip")}
                        title={t("measurement.columnActionsTooltip")}
                        onPointerDown={(e) => e.stopPropagation()}
                        onClick={(e) => {
                          e.stopPropagation();
                          const rect = e.currentTarget.getBoundingClientRect();
                          setMenu({
                            kind: "measColActions",
                            x: rect.left,
                            y: rect.bottom + 4,
                            dimensionId: spec.dimensionId,
                            headerId: spec.headerId,
                            supplementalCount:
                              getSupplementalCount?.(spec.dimensionId) ?? 0,
                          });
                        }}
                        className="inline-flex h-4 w-4 shrink-0 items-center justify-center rounded text-ink-subtle transition-colors hover:bg-surface-hover hover:text-ink-primary"
                      >
                        <MoreHorizontal className="h-3 w-3" />
                      </button>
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
              const isRequirement = spec.kind === "requirement";
              const gdtSpec =
                (spec.kind === "gdt" || spec.dimension.kind === "gdt") &&
                spec.dimension.gdt
                  ? spec.dimension.gdt
                  : null;
              const pointCoordLines =
                spec.kind === "point" &&
                !spec.instanceLabel &&
                spec.dimension.point
                  ? ([
                      spec.dimension.point.x?.trim()
                        ? { axis: "X", value: spec.dimension.point.x.trim() }
                        : null,
                      spec.dimension.point.y?.trim()
                        ? { axis: "Y", value: spec.dimension.point.y.trim() }
                        : null,
                      spec.dimension.point.z?.trim()
                        ? { axis: "Z", value: spec.dimension.point.z.trim() }
                        : null,
                    ].filter(Boolean) as Array<{ axis: string; value: string }>)
                  : null;
              const specMaxHeight = Math.max(20, specRowHeight - 8);
              return (
                <th
                  key={`${spec.key}-spec`}
                  style={{ width, minWidth: width, height: specRowHeight }}
                  onPointerDown={(e) => {
                    if (e.button === 0) {
                      specClickStartRef.current = { x: e.clientX, y: e.clientY };
                    } else {
                      specClickStartRef.current = null;
                    }
                    handleColHeaderPointerDown(e, colIdx);
                  }}
                  onClick={(e) => {
                    const start = specClickStartRef.current;
                    specClickStartRef.current = null;
                    if (e.shiftKey || e.metaKey || e.ctrlKey) return;
                    const target = e.target as HTMLElement | null;
                    if (target?.closest("[data-mgrid-spec-resize-handle]")) return;
                    if (
                      start &&
                      Math.hypot(e.clientX - start.x, e.clientY - start.y) >= 5
                    ) {
                      return;
                    }
                    const contentEl = e.currentTarget.querySelector<HTMLElement>(
                      "[data-mgrid-spec-content]",
                    );
                    const isOverflowing = contentEl
                      ? contentEl.scrollHeight > contentEl.clientHeight + 1 ||
                        contentEl.scrollWidth > contentEl.clientWidth + 1
                      : false;
                    const hasRequirementText =
                      isRequirement &&
                      spec.specPrimary.trim().length > 0 &&
                      spec.specPrimary.trim() !== "—";
                    if (!hasRequirementText && !isOverflowing) return;
                    const rect = e.currentTarget.getBoundingClientRect();
                    setMenu({
                      kind: "specPreview",
                      x: rect.left,
                      y: rect.bottom + 4,
                      headerId: spec.headerId,
                      dimensionType: spec.dimensionType,
                      instanceLabel: spec.instanceLabel,
                      specPrimary: spec.specPrimary,
                      specSecondary: spec.specSecondary,
                      gdt: gdtSpec,
                    });
                  }}
                  onContextMenu={(e) => handleMeasHeaderContextMenu(e, colIdx)}
                  title={[spec.specPrimary, spec.specSecondary]
                    .filter(Boolean)
                    .join(" ")}
                  className={`relative cursor-pointer border-b-2 border-r border-border-subtle px-2 py-1 text-left align-top font-normal transition-colors ${
                    isColSel
                      ? "bg-[color-mix(in_srgb,var(--color-surface-canvas)_85%,var(--color-accent-selection)_15%)]"
                      : "bg-surface-canvas hover:bg-[color-mix(in_srgb,var(--color-surface-canvas)_40%,var(--color-surface-raised)_60%)]"
                  }`}
                >
                  <div
                    data-mgrid-spec-content="true"
                    style={{ maxHeight: specMaxHeight }}
                    className="overflow-hidden"
                  >
                    {isRequirement ? (
                      <div className="whitespace-pre-wrap break-words font-mono text-[11px] leading-[1.35] font-medium text-ink-secondary">
                        {spec.specPrimary}
                      </div>
                    ) : gdtSpec ? (
                      <div className="py-0.5">
                        <MeasurementGdtFrame gdt={gdtSpec} />
                      </div>
                    ) : pointCoordLines !== null ? (
                      <div className="space-y-0.5 font-mono text-[10px] leading-[1.25] font-medium text-ink-secondary">
                        {pointCoordLines.length > 0 ? (
                          pointCoordLines.map((pt) => (
                            <div key={pt.axis} className="truncate">
                              <span className="text-ink-subtle">
                                {pt.axis}:{" "}
                              </span>
                              <span>{pt.value}</span>
                            </div>
                          ))
                        ) : (
                          <div className="text-ink-disabled">—</div>
                        )}
                      </div>
                    ) : (
                      <>
                        <div className="flex items-baseline justify-between gap-1">
                          <span className="truncate font-mono text-[11px] font-medium text-ink-secondary">
                            {spec.specPrimary}
                          </span>
                        </div>
                        <div className="mt-0.5 min-h-[13px] truncate font-mono text-[10px] text-ink-subtle">
                          {spec.specSecondary || "\u00A0"}
                        </div>
                      </>
                    )}
                  </div>
                  <div
                    data-mgrid-spec-resize-handle="true"
                    onPointerDown={handleSpecRowResizePointerDown}
                    className="absolute right-0 bottom-0 left-0 h-1.5 cursor-row-resize hover:bg-blue-500/60"
                  />
                </th>
              );
            })}
          </tr>
        </thead>

        {summaryRowKeys && visibleSummaryStats && (
          <tbody>
            {summaryRowKeys.map((statKey, statIdx) => {
              const pinnedTop = pinnedStatTopOffsetMap.get(statKey);
              const isPinned = pinnedTop !== undefined;
              const isLastSummary = statIdx === summaryRowKeys.length - 1;
              const isGroupDivider =
                !isLastSummary &&
                (statKey === "stdDev" || statKey === "cpk");
              const isHighlightRow =
                statKey === "cpk" ||
                statKey === "actualYield" ||
                statKey === "estYield" ||
                statKey === "faiJudgment";
              const rowBgClass = isPinned
                ? "bg-[color-mix(in_srgb,var(--color-surface-chrome)_78%,var(--color-accent-selection)_22%)]"
                : "bg-[color-mix(in_srgb,var(--color-surface-chrome)_62%,var(--color-surface-raised)_38%)] group-hover/stat:bg-[color-mix(in_srgb,var(--color-surface-chrome)_45%,var(--color-surface-raised)_55%)]";
              const bottomBorderClass = isLastSummary
                ? "border-b-2 border-b-border-control"
                : isGroupDivider
                  ? "border-b border-b-border-control/70"
                  : "border-b border-b-border-subtle/70";
              const attrSpanWidth = stickyLeftWidth - ROW_HDR_WIDTH;
              const summarySectionTag =
                datasetType === "cpk"
                  ? "CPK"
                  : datasetType === "fai"
                    ? "FAI"
                    : "STATS";
              return (
                <tr key={statKey} className="group/stat">
                  <td
                    style={{
                      width: ROW_HDR_WIDTH,
                      minWidth: ROW_HDR_WIDTH,
                      maxWidth: ROW_HDR_WIDTH,
                      height: ROW_HEIGHT,
                      left: 0,
                      ...(isPinned ? { top: pinnedTop } : {}),
                    }}
                    className={`sticky ${
                      isPinned ? "z-[29]" : "z-20"
                    } box-border ${bottomBorderClass} border-r border-r-border-subtle ${rowBgClass} px-1.5 py-0.5 text-center font-mono text-[10px] text-ink-subtle/70`}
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
                    colSpan={Math.max(1, attrCount)}
                    style={{
                      width: attrSpanWidth,
                      minWidth: attrSpanWidth,
                      maxWidth: attrSpanWidth,
                      height: ROW_HEIGHT,
                      left: ROW_HDR_WIDTH,
                      ...(isPinned ? { top: pinnedTop } : {}),
                    }}
                    className={`sticky ${
                      isPinned ? "z-[29]" : "z-20"
                    } box-border ${bottomBorderClass} border-r-2 border-r-border-control ${rowBgClass} px-2.5 py-1 text-[11px] font-medium ${
                      isHighlightRow ? "text-ink-primary" : "text-ink-secondary"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      {statIdx === 0 ? (
                        <span className="shrink-0 font-mono text-[9px] font-semibold uppercase tracking-wider text-ink-subtle/75">
                          {summarySectionTag}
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
                          onClick={(e) => {
                            e.stopPropagation();
                            togglePinStatRow(statKey);
                          }}
                          className={`inline-flex h-4 w-4 shrink-0 items-center justify-center rounded transition-all ${
                            isPinned
                              ? "text-blue-400 opacity-100 hover:bg-surface-raised"
                              : "text-ink-subtle opacity-0 group-hover/stat:opacity-75 hover:bg-surface-raised hover:text-ink-primary hover:!opacity-100"
                          }`}
                        >
                          <Pin className="h-3 w-3" />
                        </button>
                        <span className="truncate">
                          {getSummaryStatLabel(statKey)}
                        </span>
                      </div>
                    </div>
                  </td>

                  {gridWindow.leftSpacerWidth > 0 && (
                    <td
                      aria-hidden="true"
                      style={{
                        width: gridWindow.leftSpacerWidth,
                        minWidth: gridWindow.leftSpacerWidth,
                        height: ROW_HEIGHT,
                        ...(isPinned ? { top: pinnedTop } : {}),
                      }}
                      className={`${
                        isPinned ? "sticky z-[27]" : ""
                      } box-border ${bottomBorderClass} ${rowBgClass} p-0`}
                    />
                  )}

                  {visibleMeasurementColumns.map((spec, idx) => {
                    const width = visibleMeasWidths[idx] ?? DEFAULT_MEAS_WIDTH;
                    const stats = visibleSummaryStats[idx];
                    if (statKey === "faiJudgment") {
                      const judgment = stats?.faiJudgment ?? null;
                      return (
                        <td
                          key={`${spec.key}-${statKey}`}
                          style={{
                            width,
                            minWidth: width,
                            height: ROW_HEIGHT,
                            ...(isPinned ? { top: pinnedTop } : {}),
                          }}
                          className={`${
                            isPinned ? "sticky z-[27]" : ""
                          } box-border ${bottomBorderClass} border-r border-border-subtle ${rowBgClass} px-2 py-0.5 text-right font-mono text-[11px] tabular-nums`}
                        >
                          {judgment === "PASS" ? (
                            <span className="inline-flex items-center rounded border border-emerald-500/40 bg-emerald-500/15 px-1.5 py-[1px] font-mono text-[10px] font-semibold text-emerald-300">
                              PASS
                            </span>
                          ) : judgment === "ALERT" ? (
                            <span className="inline-flex items-center rounded border border-amber-500/40 bg-amber-500/15 px-1.5 py-[1px] font-mono text-[10px] font-semibold text-amber-300">
                              ALERT
                            </span>
                          ) : judgment === "REJECT" ? (
                            <span className="inline-flex items-center rounded border border-rose-500/40 bg-rose-500/15 px-1.5 py-[1px] font-mono text-[10px] font-semibold text-rose-300">
                              REJECT
                            </span>
                          ) : (
                            <span className="text-ink-disabled">—</span>
                          )}
                        </td>
                      );
                    }
                    const formatted = stats
                      ? formatCpkStatValue(statKey, stats)
                      : "—";
                    const toneClass = stats
                      ? getSummaryStatToneClass(statKey, stats[statKey])
                      : "text-ink-disabled";
                    return (
                      <td
                        key={`${spec.key}-${statKey}`}
                        style={{
                          width,
                          minWidth: width,
                          height: ROW_HEIGHT,
                          ...(isPinned ? { top: pinnedTop } : {}),
                        }}
                        className={`${
                          isPinned ? "sticky z-[27]" : ""
                        } box-border ${bottomBorderClass} border-r border-border-subtle ${rowBgClass} px-2 py-1 text-right font-mono text-[11px] tabular-nums ${
                          isHighlightRow ? "font-semibold" : ""
                        } ${toneClass}`}
                      >
                        {formatted}
                      </td>
                    );
                  })}

                  {gridWindow.rightSpacerWidth > 0 && (
                    <td
                      aria-hidden="true"
                      style={{
                        width: gridWindow.rightSpacerWidth,
                        minWidth: gridWindow.rightSpacerWidth,
                        height: ROW_HEIGHT,
                        ...(isPinned ? { top: pinnedTop } : {}),
                      }}
                      className={`${
                        isPinned ? "sticky z-[27]" : ""
                      } box-border ${bottomBorderClass} ${rowBgClass} p-0`}
                    />
                  )}
                </tr>
              );
            })}
          </tbody>
        )}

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
              selection?.kind === "rows"
                ? (selectedRowSet?.has(rowIdx) ?? false)
                : selection?.kind === "cols"
                  ? (selectedColSet?.size ?? 0) > 0
                  : contiguousRange !== null &&
                    rowIdx >= contiguousRange.r1 &&
                    rowIdx <= contiguousRange.r2;
            const selColStart =
              selection?.kind === "rows"
                ? inSelRow
                  ? 0
                  : -1
                : selection?.kind === "cols"
                  ? -1
                  : inSelRow && contiguousRange
                    ? contiguousRange.c1
                    : -1;
            const selColEnd =
              selection?.kind === "rows"
                ? inSelRow
                  ? totalCols - 1
                  : -1
                : selection?.kind === "cols"
                  ? -1
                  : inSelRow && contiguousRange
                    ? contiguousRange.c2
                    : -1;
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
                selColStart={selColStart}
                selColEnd={selColEnd}
                selectedColSet={selectedColSet}
                activeCol={activeCell?.row === rowIdx ? activeCell.col : -1}
                editCol={isEditRow ? editCell.col : -1}
                editValue={isEditRow ? editValue : ""}
                fillColStart={inFillRow ? fillNorm.c1 : -1}
                fillColEnd={inFillRow ? fillNorm.c2 : -1}
                fillHandleCol={
                  !editCell &&
                  contiguousRange !== null &&
                  rowIdx === contiguousRange.r2
                    ? contiguousRange.c2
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

        {onInsertRows && (
          <tfoot>
            <tr className="group/addrow bg-surface-canvas">
              <td
                style={{
                  width: ROW_HDR_WIDTH,
                  minWidth: ROW_HDR_WIDTH,
                  maxWidth: ROW_HDR_WIDTH,
                  height: ROW_HEIGHT,
                  left: 0,
                }}
                className="sticky z-20 box-border border-b border-r border-border-subtle bg-surface-chrome p-0 text-center transition-colors group-hover/addrow:bg-surface-raised"
              >
                <button
                  type="button"
                  onClick={() => onInsertRows(null, "below", 1)}
                  title={t("measurement.addSampleRow")}
                  aria-label={t("measurement.addSampleRow")}
                  className="inline-flex h-5 w-5 items-center justify-center rounded border border-border-control bg-surface-canvas text-ink-muted transition-colors hover:bg-surface-hover hover:text-ink-primary group-hover/addrow:text-ink-primary"
                >
                  <Plus className="h-3 w-3" />
                </button>
              </td>
              <td
                colSpan={Math.max(1, attrCount)}
                style={{
                  width: stickyLeftWidth - ROW_HDR_WIDTH,
                  minWidth: stickyLeftWidth - ROW_HDR_WIDTH,
                  maxWidth: stickyLeftWidth - ROW_HDR_WIDTH,
                  height: ROW_HEIGHT,
                  left: ROW_HDR_WIDTH,
                }}
                onClick={
                  attrCount === 0
                    ? () => onInsertRows(null, "below", 1)
                    : undefined
                }
                className={`sticky z-20 box-border border-b border-b-border-subtle border-r-2 border-r-border-control bg-surface-chrome p-0 transition-colors group-hover/addrow:bg-surface-raised ${
                  attrCount === 0 ? "cursor-pointer" : ""
                }`}
              >
                {attrCount > 0 && (
                  <button
                    type="button"
                    onClick={() => onInsertRows(null, "below", 1)}
                    className="flex h-full w-full items-center px-2 text-left text-[11px] text-ink-subtle transition-colors group-hover/addrow:text-ink-secondary"
                  >
                    <span className="truncate">{t("measurement.addSampleRow")}</span>
                  </button>
                )}
              </td>
              {addRowTrailingColSpan > 0 && (
                <td
                  colSpan={addRowTrailingColSpan}
                  style={{ height: ROW_HEIGHT }}
                  onClick={() => onInsertRows(null, "below", 1)}
                  className="box-border cursor-pointer border-b border-border-subtle bg-surface-canvas p-0 transition-colors group-hover/addrow:bg-surface-raised/30"
                />
              )}
            </tr>
          </tfoot>
        )}
      </table>

      {/* Context Menu */}
      {menu?.kind === "cell" &&
        (() => {
          const getTargetRowIds = (): string[] => {
            if (selectedIndices) {
              const ids: string[] = [];
              for (const r of selectedIndices.rowIndices) {
                const row = rows[r];
                if (row) ids.push(row.id);
              }
              if (ids.length > 0) return ids;
            }
            return rows[menu.row] ? [rows[menu.row].id] : [];
          };
          const contextRowIds = getTargetRowIds();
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
              {(onInsertRows || onDuplicateRows) && contextRowIds.length > 0 && (
                <div className="my-1 border-t border-border-subtle" />
              )}
              {onInsertRows && contextRowIds.length > 0 && (
                <>
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      const anchorId = contextRowIds[0];
                      const count = contextRowIds.length;
                      setMenu(null);
                      if (anchorId) onInsertRows(anchorId, "above", count);
                    }}
                    className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-ink-secondary hover:bg-surface-raised hover:text-ink-primary"
                  >
                    <ArrowUpToLine className="h-3.5 w-3.5 text-ink-muted" />
                    {contextRowIds.length > 1
                      ? t("grid.insertRowsAbove", { count: contextRowIds.length })
                      : t("grid.insertRowAbove")}
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      const anchorId = contextRowIds[contextRowIds.length - 1];
                      const count = contextRowIds.length;
                      setMenu(null);
                      if (anchorId) onInsertRows(anchorId, "below", count);
                    }}
                    className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-ink-secondary hover:bg-surface-raised hover:text-ink-primary"
                  >
                    <ArrowDownToLine className="h-3.5 w-3.5 text-ink-muted" />
                    {contextRowIds.length > 1
                      ? t("grid.insertRowsBelow", { count: contextRowIds.length })
                      : t("grid.insertRowBelow")}
                  </button>
                </>
              )}
              {onDuplicateRows && contextRowIds.length > 0 && (
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setMenu(null);
                    onDuplicateRows(contextRowIds);
                  }}
                  className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-ink-secondary hover:bg-surface-raised hover:text-ink-primary"
                >
                  <Copy className="h-3.5 w-3.5 text-ink-muted" />
                  {contextRowIds.length > 1
                    ? t("grid.duplicateRows", { count: contextRowIds.length })
                    : t("grid.duplicateRow")}
                </button>
              )}
              {onDeleteRows && contextRowIds.length > 0 && rows.length > 1 && (
                <>
                  <div className="my-1 border-t border-border-subtle" />
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setMenu(null);
                      onDeleteRows(contextRowIds);
                    }}
                    className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-accent-danger hover:bg-rose-950/60"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    {contextRowIds.length > 1
                      ? t("grid.deleteRows", { count: contextRowIds.length })
                      : t("grid.deleteRow")}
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

      {menu?.kind === "specPreview" && (
        <FloatingMenu
          x={menu.x}
          y={menu.y}
          role="dialog"
          onPointerDown={(e) => e.stopPropagation()}
          className="w-[340px] max-w-[90vw] rounded-md border border-border-control bg-surface-chrome p-2.5 text-xs shadow-2xl"
        >
          <div className="mb-1.5 flex items-center justify-between gap-2 border-b border-border-subtle pb-1.5">
            <div className="flex min-w-0 items-center gap-1.5">
              {menu.dimensionType && (
                <span className="shrink-0 rounded border border-border-control bg-surface-canvas px-1 py-[1px] font-mono text-[9px] font-semibold text-white">
                  {menu.dimensionType}
                </span>
              )}
              <span className="truncate font-mono text-[11px] font-semibold text-ink-primary">
                {menu.headerId}
              </span>
              {menu.instanceLabel && (
                <span className="shrink-0 rounded bg-surface-raised px-1 py-[1px] font-mono text-[9px] text-ink-muted">
                  {menu.instanceLabel}
                </span>
              )}
            </div>
            <span className="shrink-0 font-mono text-[10px] text-ink-subtle">
              Esc
            </span>
          </div>
          <div className="max-h-[260px] overflow-auto whitespace-pre-wrap break-words font-mono text-xs leading-relaxed text-ink-primary select-text">
            {menu.gdt ? (
              <MeasurementGdtFrame gdt={menu.gdt} compact={false} />
            ) : (
              menu.specPrimary
            )}
          </div>
          {!menu.gdt && menu.specSecondary && (
            <div className="mt-1.5 font-mono text-[11px] text-ink-muted select-text">
              {menu.specSecondary}
            </div>
          )}
        </FloatingMenu>
      )}

      {menu?.kind === "measColActions" && (
        <FloatingMenu
          x={menu.x}
          y={menu.y}
          role="menu"
          onPointerDown={(e) => e.stopPropagation()}
          className="min-w-[210px] rounded-md border border-border-control bg-surface-chrome py-1 text-xs shadow-2xl"
        >
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              const dimId = menu.dimensionId;
              setMenu(null);
              onViewInDrawing?.(dimId);
            }}
            className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-ink-secondary hover:bg-surface-raised hover:text-ink-primary"
          >
            <MapPin className="h-3.5 w-3.5 text-ink-muted" />
            {t("measurement.viewInDrawing")}
          </button>
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              const dimId = menu.dimensionId;
              setMenu(null);
              onViewInAnnotations?.(dimId);
            }}
            className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-ink-secondary hover:bg-surface-raised hover:text-ink-primary"
          >
            <Table2 className="h-3.5 w-3.5 text-ink-muted" />
            {t("measurement.viewInAnnotations")}
          </button>
          <button
            type="button"
            role="menuitem"
            disabled={menu.supplementalCount === 0}
            onClick={() => {
              const dimId = menu.dimensionId;
              setMenu(null);
              onViewSupplementalPoints?.(dimId);
            }}
            className={`flex w-full items-center justify-between gap-2 px-3 py-1.5 text-left transition-colors ${
              menu.supplementalCount === 0
                ? "cursor-not-allowed text-ink-disabled"
                : "text-ink-secondary hover:bg-surface-raised hover:text-ink-primary"
            }`}
          >
            <span className="flex items-center gap-2">
              <Crosshair className="h-3.5 w-3.5 text-ink-muted" />
              {t("measurement.viewSupplementalPoints")}
            </span>
            {menu.supplementalCount > 0 && (
              <span className="rounded bg-surface-raised px-1.5 py-0.5 font-mono text-[10px] text-ink-muted">
                {menu.supplementalCount}
              </span>
            )}
          </button>
        </FloatingMenu>
      )}
      </div>
    </div>
  );
});

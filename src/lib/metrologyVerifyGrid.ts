import type {
  MetrologyVerifyCellValue,
  MetrologyVerifyRow,
} from "../types/project";
import type { NormalizedGridRange } from "./annotationTable";
import type { MeasurementColumnSpec } from "./measurements";
import {
  attributeValueToBoolean,
  normalizeAttributeValue,
} from "./metrologyMsa";

export interface VerifyGridCellEdit {
  visualRow: number;
  col: number;
  value: string | boolean | null;
}

export function isVerifyCellEditable(
  visualRow: number,
  col: number,
  visualRefCount: number,
): boolean {
  if (visualRow < 0 || col < 0) return false;
  if (visualRow < visualRefCount && col < 3) return false;
  return true;
}

export function getVerifyGridCellDisplayValue(params: {
  verifyKind: "grr" | "arr";
  visualRow: number;
  col: number;
  rows: readonly MetrologyVerifyRow[];
  standards: Readonly<
    Record<string, Readonly<Record<string, MetrologyVerifyCellValue>>>
  >;
  arrParts: readonly string[];
  columns: readonly MeasurementColumnSpec[];
}): string {
  const { verifyKind, visualRow, col, rows, standards, arrParts, columns } =
    params;
  const visualRefCount = verifyKind === "arr" ? arrParts.length : 0;

  if (visualRow < visualRefCount) {
    const part = arrParts[visualRow];
    if (!part) return "";
    if (col === 0) return part;
    if (col === 1) return "Ref";
    if (col === 2) return "";
    const spec = columns[col - 3];
    if (!spec) return "";
    const raw = standards[part]?.[spec.key];
    if (raw === undefined) return "";
    if (spec.isNumeric) {
      if (typeof raw === "string") return raw;
      if (typeof raw === "boolean") return raw ? "OK" : "NG";
      return "";
    }
    return normalizeAttributeValue(raw) ?? "";
  }

  const rowIdx = visualRow - visualRefCount;
  const row = rows[rowIdx];
  if (!row) return "";
  if (col === 0) return row.part;
  if (col === 1) return row.operator;
  if (col === 2) return row.trial;

  const spec = columns[col - 3];
  if (!spec) return "";
  const raw = row.values[spec.key];
  if (raw === undefined) return "";
  if (verifyKind === "arr") {
    return normalizeAttributeValue(raw) ?? "";
  }
  if (typeof raw === "string") return raw;
  if (typeof raw === "boolean") return String(raw);
  return "";
}

function escapeTsvCell(val: string): string {
  if (/[\t\r\n"]/.test(val)) {
    return `"${val.replace(/"/g, '""')}"`;
  }
  return val;
}

export function buildVerifySelectionTsv(params: {
  verifyKind: "grr" | "arr";
  rows: readonly MetrologyVerifyRow[];
  standards: Readonly<
    Record<string, Readonly<Record<string, MetrologyVerifyCellValue>>>
  >;
  arrParts: readonly string[];
  columns: readonly MeasurementColumnSpec[];
  rowIndices: readonly number[];
  colIndices: readonly number[];
  headerMode?: "none" | "headers";
  metaHeaders?: readonly [string, string, string];
}): string {
  const {
    rowIndices,
    colIndices,
    headerMode = "none",
    metaHeaders = ["Part", "Operator", "Trial"],
  } = params;
  if (rowIndices.length === 0 || colIndices.length === 0) return "";

  const lines: string[] = [];
  if (headerMode === "headers") {
    const hdrCells = colIndices.map((c) => {
      if (c < 3) return escapeTsvCell(metaHeaders[c] ?? "");
      const spec = params.columns[c - 3];
      return escapeTsvCell(spec ? spec.headerId : "");
    });
    lines.push(hdrCells.join("\t"));
  }

  for (const r of rowIndices) {
    const cells = colIndices.map((c) =>
      escapeTsvCell(
        getVerifyGridCellDisplayValue({
          verifyKind: params.verifyKind,
          visualRow: r,
          col: c,
          rows: params.rows,
          standards: params.standards,
          arrParts: params.arrParts,
          columns: params.columns,
        }),
      ),
    );
    lines.push(cells.join("\t"));
  }

  return lines.join("\n");
}

function makeExpandedRowId(index: number): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return `vrow-${crypto.randomUUID().slice(0, 8)}`;
  }
  return `vrow-${Date.now().toString(36)}-${index}`;
}

export function applyVerifyBatchEdits(params: {
  verifyKind: "grr" | "arr";
  rows: readonly MetrologyVerifyRow[];
  standards: Readonly<
    Record<string, Readonly<Record<string, MetrologyVerifyCellValue>>>
  >;
  arrParts: readonly string[];
  columns: readonly MeasurementColumnSpec[];
  edits: readonly VerifyGridCellEdit[];
}): {
  nextRows: MetrologyVerifyRow[];
  nextStandards: Record<string, Record<string, MetrologyVerifyCellValue>>;
  rowsChanged: boolean;
  standardsChanged: boolean;
} {
  const { verifyKind, rows, standards, arrParts, columns, edits } = params;
  const visualRefCount = verifyKind === "arr" ? arrParts.length : 0;

  let nextRows: MetrologyVerifyRow[] | null = null;
  let nextStandards: Record<
    string,
    Record<string, MetrologyVerifyCellValue>
  > | null = null;
  let rowsChanged = false;
  let standardsChanged = false;

  const ensureRows = () => {
    if (!nextRows) {
      nextRows = rows.map((r) => ({ ...r, values: { ...r.values } }));
    }
    return nextRows;
  };

  const ensureStandards = () => {
    if (!nextStandards) {
      nextStandards = {};
      for (const [k, v] of Object.entries(standards)) {
        nextStandards[k] = { ...v };
      }
    }
    return nextStandards;
  };

  for (const edit of edits) {
    if (!isVerifyCellEditable(edit.visualRow, edit.col, visualRefCount)) {
      continue;
    }

    if (edit.visualRow < visualRefCount) {
      const part = arrParts[edit.visualRow];
      const spec = columns[edit.col - 3];
      if (!part || !spec) continue;
      const stdMap = ensureStandards();
      const partMap = { ...(stdMap[part] ?? {}) };
      const raw = edit.value;

      if (spec.isNumeric) {
        if (raw === null || (typeof raw === "string" && raw.trim() === "")) {
          if (spec.key in partMap) {
            delete partMap[spec.key];
            standardsChanged = true;
          }
        } else if (typeof raw === "boolean") {
          const nextVal = raw;
          if (partMap[spec.key] !== nextVal) {
            partMap[spec.key] = nextVal;
            standardsChanged = true;
          }
        } else {
          const nextVal = String(raw).trim();
          if (partMap[spec.key] !== nextVal) {
            partMap[spec.key] = nextVal;
            standardsChanged = true;
          }
        }
      } else {
        if (raw === null || (typeof raw === "string" && raw.trim() === "")) {
          if (spec.key in partMap) {
            delete partMap[spec.key];
            standardsChanged = true;
          }
        } else {
          const boolVal = attributeValueToBoolean(raw);
          if (boolVal === null) {
            if (spec.key in partMap) {
              delete partMap[spec.key];
              standardsChanged = true;
            }
          } else if (partMap[spec.key] !== boolVal) {
            partMap[spec.key] = boolVal;
            standardsChanged = true;
          }
        }
      }

      if (Object.keys(partMap).length === 0) {
        delete stdMap[part];
      } else {
        stdMap[part] = partMap;
      }
      continue;
    }

    const rowIdx = edit.visualRow - visualRefCount;
    const targetRows = ensureRows();
    while (targetRows.length <= rowIdx) {
      const nextIdx = targetRows.length;
      targetRows.push({
        id: makeExpandedRowId(nextIdx),
        part: `P${nextIdx + 1}`,
        operator: "Op1",
        trial: "1",
        values: {},
      });
      rowsChanged = true;
    }

    const targetRow = targetRows[rowIdx];
    const raw = edit.value;
    if (edit.col === 0) {
      const str = String(raw ?? "");
      if (targetRow.part !== str) {
        targetRow.part = str;
        rowsChanged = true;
      }
      continue;
    }
    if (edit.col === 1) {
      const str = String(raw ?? "");
      if (targetRow.operator !== str) {
        targetRow.operator = str;
        rowsChanged = true;
      }
      continue;
    }
    if (edit.col === 2) {
      const str = String(raw ?? "");
      if (targetRow.trial !== str) {
        targetRow.trial = str;
        rowsChanged = true;
      }
      continue;
    }

    const spec = columns[edit.col - 3];
    if (!spec) continue;
    if (verifyKind === "arr") {
      if (raw === null || (typeof raw === "string" && raw.trim() === "")) {
        if (spec.key in targetRow.values) {
          delete targetRow.values[spec.key];
          rowsChanged = true;
        }
      } else {
        const boolVal = attributeValueToBoolean(raw);
        if (boolVal === null) {
          if (spec.key in targetRow.values) {
            delete targetRow.values[spec.key];
            rowsChanged = true;
          }
        } else if (targetRow.values[spec.key] !== boolVal) {
          targetRow.values[spec.key] = boolVal;
          rowsChanged = true;
        }
      }
    } else {
      const str = raw === null ? "" : String(raw);
      if (str === "") {
        if (spec.key in targetRow.values) {
          delete targetRow.values[spec.key];
          rowsChanged = true;
        }
      } else if (targetRow.values[spec.key] !== str) {
        targetRow.values[spec.key] = str;
        rowsChanged = true;
      }
    }
  }

  return {
    nextRows: nextRows ?? [...rows],
    nextStandards: nextStandards ?? { ...standards },
    rowsChanged,
    standardsChanged,
  };
}

export function computeVerifyFillEdits(params: {
  sourceRange: NormalizedGridRange;
  targetRange: NormalizedGridRange;
  visualRefCount: number;
  readCell: (visualRow: number, col: number) => string;
}): VerifyGridCellEdit[] {
  const { sourceRange, targetRange, visualRefCount, readCell } = params;
  const srcHeight = sourceRange.r2 - sourceRange.r1 + 1;
  const srcWidth = sourceRange.c2 - sourceRange.c1 + 1;
  if (srcHeight <= 0 || srcWidth <= 0) return [];

  const edits: VerifyGridCellEdit[] = [];
  for (let r = targetRange.r1; r <= targetRange.r2; r += 1) {
    for (let c = targetRange.c1; c <= targetRange.c2; c += 1) {
      if (
        r >= sourceRange.r1 &&
        r <= sourceRange.r2 &&
        c >= sourceRange.c1 &&
        c <= sourceRange.c2
      ) {
        continue;
      }
      if (!isVerifyCellEditable(r, c, visualRefCount)) continue;
      const srcRowOffset =
        (((r - sourceRange.r1) % srcHeight) + srcHeight) % srcHeight;
      const srcColOffset =
        (((c - sourceRange.c1) % srcWidth) + srcWidth) % srcWidth;
      const val = readCell(
        sourceRange.r1 + srcRowOffset,
        sourceRange.c1 + srcColOffset,
      );
      edits.push({ visualRow: r, col: c, value: val });
    }
  }
  return edits;
}

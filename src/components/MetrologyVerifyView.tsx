import React, { useEffect, useMemo, useState } from "react";
import {
  ChevronDown,
  ChevronRight,
  Download,
  FlaskConical,
  Plus,
  Settings2,
  Trash2,
  Wrench,
} from "lucide-react";
import type {
  Dimension,
  MetrologyArrStudy,
  MetrologyChannel,
  MetrologyDesign,
  MetrologyGrrStudy,
  MetrologyVerifyRow,
  PointGroup,
} from "../types/project";
import { parseClipboardTsv } from "../lib/annotationTable";
import {
  DEFAULT_ARR_SETTINGS,
  DEFAULT_GRR_SETTINGS,
  applyVerifyImport,
  buildMetrologyVerifyColumns,
  computeAnovaGrr,
  computeAttributeArr,
  extractToleranceWidth,
  generateVerifyStudyRows,
  getOrCreateArrStudy,
  getOrCreateGrrStudy,
  hasAnyVerifyData,
  normalizeAttributeValue,
  previewVerifyImport,
  updateDesignArrStudy,
  updateDesignGrrStudy,
  type MsaVerdict,
} from "../lib/metrologyMsa";
import { useI18n } from "../contexts/I18nContext";
import { Badge, Button, EmptyState, IconButton, Input, Modal } from "./ui";

export interface MetrologyVerifyViewProps {
  design: MetrologyDesign;
  allDesigns: readonly MetrologyDesign[];
  allScopedDimensions: readonly Dimension[];
  allDimensions: readonly Dimension[];
  pointGroups: readonly PointGroup[];
  verifyKind: "grr" | "arr";
  channel: MetrologyChannel;
  onChangeChannel: (channel: MetrologyChannel) => void;
  onUpdateDesign: (next: MetrologyDesign) => void;
  onNotify?: (kind: "info" | "error", text: string) => void;
}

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
  allDesigns,
  allScopedDimensions,
  allDimensions,
  pointGroups,
  verifyKind,
  channel,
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

  // Live per-column KPI results
  const colStats = useMemo(() => {
    const map = new Map<
      string,
      { verdict: MsaVerdict; label: string }
    >();
    if (verifyKind === "grr") {
      for (const col of columns) {
        const tol = extractToleranceWidth(col);
        const res = computeAnovaGrr(rows, col.key, tol, grrStudy.settings);
        const primary = res.pctGrrTol ?? res.pctGrrTv;
        map.set(col.key, {
          verdict: res.verdict,
          label:
            res.verdict === "insufficient"
              ? "—"
              : `${primary.toFixed(1)}%`,
        });
      }
    } else {
      for (const col of columns) {
        const res = computeAttributeArr(
          rows,
          arrStudy.standards,
          col.key,
          arrStudy.settings,
        );
        map.set(col.key, {
          verdict: res.verdict,
          label:
            res.verdict === "insufficient"
              ? "—"
              : `${(res.allVsStandardPct || res.betweenOperatorsPct).toFixed(0)}%`,
        });
      }
    }
    return map;
  }, [arrStudy.settings, arrStudy.standards, columns, grrStudy.settings, rows, verifyKind]);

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

  // Distinct parts for ARR Reference Standards band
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

  const [standardsOpen, setStandardsOpen] = useState(true);

  // Study Settings Modal
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [draftParts, setDraftParts] = useState(10);
  const [draftOperators, setDraftOperators] = useState(3);
  const [draftTrials, setDraftTrials] = useState(3);
  const [draftPassPct, setDraftPassPct] = useState(10);
  const [draftMarginalPct, setDraftMarginalPct] = useState(30);
  const [draftKappa, setDraftKappa] = useState(0.75);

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
    }
    setSettingsOpen(true);
  };

  // Import from Design Modal
  const [importOpen, setImportOpen] = useState(false);
  const [importSourceId, setImportSourceId] = useState("");
  const importCandidates = useMemo(
    () =>
      allDesigns.filter(
        (d) => d.id !== design.id && hasAnyVerifyData(d),
      ),
    [allDesigns, design.id],
  );
  const importSourceDesign = useMemo(
    () => importCandidates.find((d) => d.id === importSourceId) ?? null,
    [importCandidates, importSourceId],
  );
  const importPreview = useMemo(() => {
    if (!importSourceDesign) return null;
    return previewVerifyImport({
      source: importSourceDesign,
      target: design,
      allScopedDimensions,
      pointGroups,
    });
  }, [allScopedDimensions, design, importSourceDesign, pointGroups]);

  const handleCellChange = (rowIndex: number, fieldKey: string, val: string) => {
    const nextRows = rows.map((r, idx) => {
      if (idx !== rowIndex) return r;
      if (fieldKey === "__part") return { ...r, part: val };
      if (fieldKey === "__operator") return { ...r, operator: val };
      if (fieldKey === "__trial") return { ...r, trial: val };
      return { ...r, values: { ...r.values, [fieldKey]: val } };
    });
    commitRows(nextRows);
  };

  const handleStandardChange = (part: string, colKey: string, raw: string) => {
    const norm = normalizeAttributeValue(raw);
    const val = norm ?? raw.trim().toUpperCase();
    const nextStandards = {
      ...arrStudy.standards,
      [part]: {
        ...(arrStudy.standards[part] ?? {}),
        [colKey]: val,
      },
    };
    onUpdateDesign(
      updateDesignArrStudy(design, channel, {
        ...arrStudy,
        standards: nextStandards,
      }),
    );
  };

  // Multi-cell Excel TSV paste handler starting at (startRow, startColIdx)
  const orderedFieldKeys = useMemo(
    () => ["__part", "__operator", "__trial", ...columns.map((c) => c.key)],
    [columns],
  );

  const handleGridPaste = (
    e: React.ClipboardEvent<HTMLInputElement>,
    startRowIdx: number,
    startFieldIdx: number,
  ) => {
    const text = e.clipboardData?.getData("text/plain") ?? "";
    if (!text.includes("\t") && !text.includes("\n")) return;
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
        else targetRow.values[fieldKey] = val;
      }
    }
    commitRows(nextRows);
  };

  const handleCellKeyDown = (
    e: React.KeyboardEvent<HTMLInputElement>,
    rowIdx: number,
    colIdx: number,
  ) => {
    if (e.nativeEvent.isComposing) return;
    let nextR = rowIdx;
    let nextC = colIdx;
    if (e.key === "ArrowDown" || e.key === "Enter") {
      e.preventDefault();
      nextR = Math.min(rows.length - 1, rowIdx + 1);
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      nextR = Math.max(0, rowIdx - 1);
    } else if (e.key === "ArrowRight" && e.currentTarget.selectionStart === e.currentTarget.value.length) {
      nextC = Math.min(orderedFieldKeys.length - 1, colIdx + 1);
    } else if (e.key === "ArrowLeft" && e.currentTarget.selectionStart === 0) {
      nextC = Math.max(0, colIdx - 1);
    } else {
      return;
    }
    const targetEl = document.querySelector<HTMLInputElement>(
      `[data-verify-cell="${nextR}-${nextC}"]`,
    );
    targetEl?.focus();
    targetEl?.select();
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
          <Button
            variant="secondary"
            size="xs"
            disabled={importCandidates.length === 0}
            onClick={() => {
              setImportSourceId(importCandidates[0]?.id ?? "");
              setImportOpen(true);
            }}
          >
            <Download className="h-3.5 w-3.5" />
            {t("metrology.importVerifyData")}
          </Button>
          {columns.length > 0 && (
            <Button
              variant="secondary"
              size="xs"
              onClick={() =>
                commitRows([
                  ...rows,
                  {
                    id: `vrow-${Date.now().toString(36)}`,
                    part: `P${rows.length + 1}`,
                    operator: "Op1",
                    trial: "1",
                    values: {},
                  },
                ])
              }
            >
              <Plus className="h-3.5 w-3.5" />
              {t("metrology.addVerifyRow")}
            </Button>
          )}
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
        <div className="flex min-h-0 flex-1 flex-col">
          {/* ARR Reference Standards Band */}
          {verifyKind === "arr" && arrParts.length > 0 && (
            <div className="shrink-0 border-b border-border-subtle bg-surface-chrome/40">
              <button
                type="button"
                onClick={() => setStandardsOpen((p) => !p)}
                className="flex w-full items-center gap-1.5 px-3 py-1.5 text-left text-[11px] font-semibold tracking-wider text-ink-secondary uppercase hover:bg-surface-raised/40"
              >
                {standardsOpen ? (
                  <ChevronDown className="h-3.5 w-3.5" />
                ) : (
                  <ChevronRight className="h-3.5 w-3.5" />
                )}
                <span>{t("metrology.referenceStandardsTitle")}</span>
                <span className="font-mono text-[10px] text-ink-subtle">
                  ({arrParts.length})
                </span>
              </button>
              {standardsOpen && (
                <div className="max-h-36 overflow-auto border-t border-border-subtle px-3 py-2">
                  <div className="flex flex-wrap gap-1.5">
                    {arrParts.map((part) => (
                      <div
                        key={part}
                        className="flex items-center gap-1.5 rounded border border-border-subtle bg-surface-chrome px-2 py-1"
                      >
                        <span className="font-mono text-[10px] font-semibold text-ink-secondary">
                          {part}
                        </span>
                        {columns.map((col) => {
                          const rawVal = arrStudy.standards[part]?.[col.key] ?? "";
                          const norm = normalizeAttributeValue(rawVal);
                          return (
                            <button
                              key={col.key}
                              type="button"
                              title={`${col.headerId} (${part})`}
                              onClick={() => {
                                const next =
                                  norm === "OK" ? "NG" : norm === "NG" ? "" : "OK";
                                handleStandardChange(part, col.key, next);
                              }}
                              className={`rounded border px-1.5 py-0.5 font-mono text-[10px] transition-colors ${
                                norm === "OK"
                                  ? "border-emerald-500/40 bg-emerald-950/60 text-emerald-300"
                                  : norm === "NG"
                                    ? "border-rose-500/40 bg-rose-950/60 text-rose-300"
                                    : "border-border-control bg-surface-canvas text-ink-subtle hover:text-ink-primary"
                              }`}
                            >
                              {col.headerId}: {norm ?? "—"}
                            </button>
                          );
                        })}
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Sticky Spreadsheet Grid (AGENTS.md #14 contract) */}
          <div className="relative min-h-0 flex-1">
            <div className="pointer-events-none absolute -top-px right-0 left-0 z-20 h-[3px] bg-surface-chrome" />
            <div className="h-full w-full overflow-auto">
              <table className="w-max min-w-full border-separate border-spacing-0 text-xs">
                <thead>
                  <tr>
                    <th className="sticky top-0 left-0 z-30 w-10 border-r border-b border-border-subtle bg-surface-chrome px-2 py-2 text-center font-mono text-[10px] text-ink-subtle">
                      #
                    </th>
                    <th className="sticky top-0 left-10 z-30 w-20 border-r border-b border-border-subtle bg-surface-chrome px-2 py-2 text-left font-mono text-[10px] font-semibold text-ink-secondary">
                      {t("metrology.colPart")}
                    </th>
                    <th className="sticky top-0 left-[120px] z-30 w-24 border-r border-b border-border-subtle bg-surface-chrome px-2 py-2 text-left font-mono text-[10px] font-semibold text-ink-secondary">
                      {t("metrology.colOperator")}
                    </th>
                    <th className="sticky top-0 left-[216px] z-30 w-16 border-r border-b border-border-subtle bg-surface-chrome px-2 py-2 text-center font-mono text-[10px] font-semibold text-ink-secondary">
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
                <tbody>
                  {rows.map((row, rowIdx) => (
                    <tr
                      key={row.id}
                      className="group hover:bg-surface-raised/30"
                    >
                      <td className="sticky left-0 z-10 border-r border-b border-border-subtle bg-surface-chrome px-2 py-1 text-center font-mono text-[10px] text-ink-subtle">
                        {rowIdx + 1}
                      </td>
                      <td className="sticky left-10 z-10 border-r border-b border-border-subtle bg-surface-chrome p-0">
                        <input
                          data-verify-cell={`${rowIdx}-0`}
                          value={row.part}
                          onChange={(e) =>
                            handleCellChange(rowIdx, "__part", e.target.value)
                          }
                          onPaste={(e) => handleGridPaste(e, rowIdx, 0)}
                          onKeyDown={(e) => handleCellKeyDown(e, rowIdx, 0)}
                          className="h-7 w-full bg-transparent px-2 font-mono text-xs text-ink-primary outline-none focus:bg-surface-raised focus:ring-1 focus:ring-blue-500/60"
                        />
                      </td>
                      <td className="sticky left-[120px] z-10 border-r border-b border-border-subtle bg-surface-chrome p-0">
                        <input
                          data-verify-cell={`${rowIdx}-1`}
                          value={row.operator}
                          onChange={(e) =>
                            handleCellChange(
                              rowIdx,
                              "__operator",
                              e.target.value,
                            )
                          }
                          onPaste={(e) => handleGridPaste(e, rowIdx, 1)}
                          onKeyDown={(e) => handleCellKeyDown(e, rowIdx, 1)}
                          className="h-7 w-full bg-transparent px-2 font-mono text-xs text-ink-primary outline-none focus:bg-surface-raised focus:ring-1 focus:ring-blue-500/60"
                        />
                      </td>
                      <td className="sticky left-[216px] z-10 border-r border-b border-border-subtle bg-surface-chrome p-0">
                        <input
                          data-verify-cell={`${rowIdx}-2`}
                          value={row.trial}
                          onChange={(e) =>
                            handleCellChange(rowIdx, "__trial", e.target.value)
                          }
                          onPaste={(e) => handleGridPaste(e, rowIdx, 2)}
                          onKeyDown={(e) => handleCellKeyDown(e, rowIdx, 2)}
                          className="h-7 w-full bg-transparent px-2 text-center font-mono text-xs text-ink-primary outline-none focus:bg-surface-raised focus:ring-1 focus:ring-blue-500/60"
                        />
                      </td>
                      {columns.map((col, cIdx) => {
                        const fieldIdx = cIdx + 3;
                        const val = row.values[col.key] ?? "";
                        const normAttr =
                          verifyKind === "arr"
                            ? normalizeAttributeValue(val)
                            : null;
                        return (
                          <td
                            key={col.key}
                            className="border-r border-b border-border-subtle p-0"
                          >
                            <input
                              data-verify-cell={`${rowIdx}-${fieldIdx}`}
                              value={val}
                              placeholder={verifyKind === "arr" ? "OK/NG" : ""}
                              onChange={(e) =>
                                handleCellChange(rowIdx, col.key, e.target.value)
                              }
                              onPaste={(e) =>
                                handleGridPaste(e, rowIdx, fieldIdx)
                              }
                              onKeyDown={(e) =>
                                handleCellKeyDown(e, rowIdx, fieldIdx)
                              }
                              className={`h-7 w-full bg-transparent px-2 font-mono text-xs outline-none focus:bg-surface-raised focus:ring-1 focus:ring-blue-500/60 ${
                                verifyKind === "arr" && normAttr === "OK"
                                  ? "text-emerald-300"
                                  : verifyKind === "arr" && normAttr === "NG"
                                    ? "text-rose-300"
                                    : "text-ink-primary"
                              }`}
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
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* Study Settings Modal */}
      <Modal
        open={settingsOpen}
        onClose={() => setSettingsOpen(false)}
        title={t("metrology.studySettingsTitle")}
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
                {t("metrology.settingOperators")}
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

      {/* Import Verify Data Modal */}
      <Modal
        open={importOpen}
        onClose={() => setImportOpen(false)}
        title={t("metrology.importVerifyTitle")}
        icon={<Download className="h-4 w-4 text-ink-muted" />}
        size="md"
      >
        <div className="flex flex-col gap-3 p-4">
          <label className="flex flex-col gap-1">
            <span className="text-[11px] text-ink-muted">
              {t("metrology.importSourceDesign")}
            </span>
            <select
              value={importSourceId}
              onChange={(e) => setImportSourceId(e.target.value)}
              className="h-8 rounded border border-border-control bg-surface-canvas px-2 text-xs text-ink-primary outline-none focus:border-border-focus"
            >
              {importCandidates.map((cand) => (
                <option key={cand.id} value={cand.id}>
                  {cand.name}
                </option>
              ))}
            </select>
          </label>

          {importPreview && (
            <div className="rounded-lg border border-border-subtle bg-surface-canvas/60 p-3 font-mono text-xs text-ink-secondary">
              {t("metrology.importMatchedColumns", {
                count: importPreview.totalMatchedKeys,
              })}
            </div>
          )}

          <div className="mt-2 flex justify-end gap-2">
            <Button
              variant="secondary"
              size="sm"
              onClick={() => setImportOpen(false)}
            >
              {t("common.cancel")}
            </Button>
            <Button
              variant="primary"
              size="sm"
              disabled={
                !importSourceDesign ||
                !importPreview ||
                importPreview.totalMatchedKeys === 0
              }
              onClick={() => {
                if (!importSourceDesign) return;
                const next = applyVerifyImport({
                  source: importSourceDesign,
                  target: design,
                  allScopedDimensions,
                  pointGroups,
                });
                onUpdateDesign(next);
                setImportOpen(false);
                onNotify?.(
                  "info",
                  t("metrology.importVerifySuccess", {
                    name: importSourceDesign.name,
                  }),
                );
              }}
            >
              {t("metrology.importConfirm")}
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}

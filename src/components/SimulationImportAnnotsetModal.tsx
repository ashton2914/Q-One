import { useEffect, useMemo, useState } from "react";
import { Box, Check, ChevronDown, ChevronRight, FileText, Lock, Search } from "lucide-react";
import type { Dimension, DrawingEntry, Part } from "../types/project";
import {
  collectImportableAnnotsetDimensions,
  type ImportableAnnotsetDimension,
} from "../lib/toleranceAnalysis";
import { formatTolerance } from "../lib/dimensions";
import { useI18n } from "../contexts/I18nContext";
import { Badge, Button, Input, Modal } from "./ui";

export interface SimulationImportAnnotsetModalProps {
  open: boolean;
  onClose: () => void;
  activePartId: string;
  parts: readonly Part[];
  drawings: readonly DrawingEntry[];
  dimensions: readonly Dimension[];
  onImport: (items: ImportableAnnotsetDimension[]) => void;
  selectionMode?: "multiple" | "single";
  title?: string;
}

interface AnnotsetNode {
  key: string;
  annotsetId: string;
  annotsetName: string;
  isSelectedAnnotset: boolean;
  items: ImportableAnnotsetDimension[];
}

interface DrawingNode {
  key: string;
  drawingId: string;
  drawingLabel: string;
  isLatestDrawing: boolean;
  annotsets: AnnotsetNode[];
  totalDims: number;
}

interface PartNode {
  partId: string;
  partName: string;
  depth: number;
  drawings: DrawingNode[];
  totalDims: number;
}

function makeItemKey(item: ImportableAnnotsetDimension): string {
  return `${item.drawingId}::${item.annotsetId}::${item.dimension.id}`;
}

export function SimulationImportAnnotsetModal({
  open,
  onClose,
  activePartId,
  parts,
  drawings,
  dimensions,
  onImport,
  selectionMode = "multiple",
  title,
}: SimulationImportAnnotsetModalProps) {
  const { t } = useI18n();
  const [expandedParts, setExpandedParts] = useState<Set<string>>(new Set());
  const [expandedDrawings, setExpandedDrawings] = useState<Set<string>>(new Set());
  const [activeAnnotsetKey, setActiveAnnotsetKey] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());

  const allItems = useMemo(() => {
    if (!open) return [];
    return collectImportableAnnotsetDimensions(
      parts,
      drawings,
      dimensions,
      activePartId,
      { lockedOnly: true },
    );
  }, [open, parts, drawings, dimensions, activePartId]);

  const tree = useMemo<PartNode[]>(() => {
    const partMap = new Map<string, PartNode>();
    for (const item of allItems) {
      let pNode = partMap.get(item.partId);
      if (!pNode) {
        pNode = {
          partId: item.partId,
          partName: item.partName,
          depth: item.partDepth,
          drawings: [],
          totalDims: 0,
        };
        partMap.set(item.partId, pNode);
      }
      pNode.totalDims += 1;

      const dKey = `${item.partId}::${item.drawingId}`;
      let dNode = pNode.drawings.find((d) => d.key === dKey);
      if (!dNode) {
        dNode = {
          key: dKey,
          drawingId: item.drawingId,
          drawingLabel: item.drawingLabel,
          isLatestDrawing: item.isLatestDrawing,
          annotsets: [],
          totalDims: 0,
        };
        pNode.drawings.push(dNode);
      }
      dNode.totalDims += 1;

      const aKey = `${item.partId}::${item.drawingId}::${item.annotsetId}`;
      let aNode = dNode.annotsets.find((a) => a.key === aKey);
      if (!aNode) {
        aNode = {
          key: aKey,
          annotsetId: item.annotsetId,
          annotsetName: item.annotsetName,
          isSelectedAnnotset: item.isSelectedAnnotset,
          items: [],
        };
        dNode.annotsets.push(aNode);
      }
      aNode.items.push(item);
    }
    return Array.from(partMap.values());
  }, [allItems]);

  // Auto-expand first part (preferring latest drawing & selected locked annotset) on open
  useEffect(() => {
    if (!open) return;
    setQuery("");
    setSelectedIds(new Set());
    const firstPart = tree[0];
    if (!firstPart) {
      setExpandedParts(new Set());
      setExpandedDrawings(new Set());
      setActiveAnnotsetKey(null);
      return;
    }
    const preferredDrawing =
      firstPart.drawings.find((d) => d.isLatestDrawing) ?? firstPart.drawings[0];
    const preferredAnnotset =
      preferredDrawing?.annotsets.find((a) => a.isSelectedAnnotset) ??
      preferredDrawing?.annotsets[0];
    setExpandedParts(new Set([firstPart.partId]));
    setExpandedDrawings(preferredDrawing ? new Set([preferredDrawing.key]) : new Set());
    setActiveAnnotsetKey(preferredAnnotset?.key ?? null);
  }, [open, tree]);

  const activeContext = useMemo(() => {
    if (!activeAnnotsetKey) return null;
    for (const p of tree) {
      for (const d of p.drawings) {
        for (const a of d.annotsets) {
          if (a.key === activeAnnotsetKey) {
            return { part: p, drawing: d, annotset: a };
          }
        }
      }
    }
    return null;
  }, [tree, activeAnnotsetKey]);

  const selectedCountByKey = useMemo(() => {
    const counts = {
      part: new Map<string, number>(),
      drawing: new Map<string, number>(),
      annotset: new Map<string, number>(),
    };
    for (const item of allItems) {
      if (!selectedIds.has(makeItemKey(item))) continue;
      const dKey = `${item.partId}::${item.drawingId}`;
      const aKey = `${item.partId}::${item.drawingId}::${item.annotsetId}`;
      counts.part.set(item.partId, (counts.part.get(item.partId) ?? 0) + 1);
      counts.drawing.set(dKey, (counts.drawing.get(dKey) ?? 0) + 1);
      counts.annotset.set(aKey, (counts.annotset.get(aKey) ?? 0) + 1);
    }
    return counts;
  }, [allItems, selectedIds]);

  const filteredItems = useMemo(() => {
    const list = activeContext?.annotset.items ?? [];
    const q = query.trim().toLowerCase();
    if (!q) return list;
    return list.filter(
      (item) =>
        item.dimensionLabel.toLowerCase().includes(q) ||
        item.dimensionDescription.toLowerCase().includes(q) ||
        (item.dimension.nominal ?? "").toLowerCase().includes(q),
    );
  }, [activeContext, query]);

  const togglePart = (partId: string) => {
    setExpandedParts((prev) => {
      const next = new Set(prev);
      if (next.has(partId)) next.delete(partId);
      else next.add(partId);
      return next;
    });
  };

  const toggleDrawing = (drawingKey: string) => {
    setExpandedDrawings((prev) => {
      const next = new Set(prev);
      if (next.has(drawingKey)) next.delete(drawingKey);
      else next.add(drawingKey);
      return next;
    });
  };

  const toggleItem = (key: string) => {
    setSelectedIds((prev) => {
      if (selectionMode === "single") {
        return new Set([key]);
      }
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const handleToggleAllFiltered = () => {
    const keys = filteredItems.map(makeItemKey);
    const allSelected = keys.length > 0 && keys.every((k) => selectedIds.has(k));
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (allSelected) {
        for (const k of keys) next.delete(k);
      } else {
        for (const k of keys) next.add(k);
      }
      return next;
    });
  };

  const handleConfirm = () => {
    const chosen = allItems.filter((item) => selectedIds.has(makeItemKey(item)));
    if (chosen.length === 0) return;
    onImport(chosen);
    setSelectedIds(new Set());
    setQuery("");
    onClose();
  };

  const handleClose = () => {
    setSelectedIds(new Set());
    setQuery("");
    onClose();
  };

  return (
    <Modal
      open={open}
      onClose={handleClose}
      title={title ?? t("simulation.importModalTitle")}
      icon={<FileText className="h-4 w-4 text-ink-muted" />}
      size="lg"
      className="h-[520px] w-[760px]"
    >
      <div className="flex min-h-0 flex-1 flex-col">
        <div className="flex min-h-0 flex-1 overflow-hidden">
          {/* Left 3-Level Hierarchical Tree: Part -> Drawing Version -> Locked Annotset */}
          <aside className="w-64 shrink-0 overflow-y-auto border-r border-border-subtle bg-surface-chrome p-2">
            {tree.length === 0 ? (
              <div className="px-2 py-6 text-center text-xs text-ink-subtle">
                {t("simulation.noLockedAnnotsets")}
              </div>
            ) : (
              <div className="space-y-0.5">
                {tree.map((pNode) => {
                  const pOpen = expandedParts.has(pNode.partId);
                  const pSel = selectedCountByKey.part.get(pNode.partId) ?? 0;
                  return (
                    <div key={pNode.partId}>
                      <button
                        type="button"
                        onClick={() => togglePart(pNode.partId)}
                        className="flex w-full items-center gap-1.5 rounded px-2 py-1.5 text-left text-xs font-semibold text-ink-primary transition-colors hover:bg-surface-canvas"
                      >
                        {pOpen ? (
                          <ChevronDown className="h-3 w-3 shrink-0 text-ink-muted" />
                        ) : (
                          <ChevronRight className="h-3 w-3 shrink-0 text-ink-muted" />
                        )}
                        <Box className="h-3.5 w-3.5 shrink-0 text-ink-muted" />
                        <span className="min-w-0 flex-1 truncate">{pNode.partName}</span>
                        {pSel > 0 && (
                          <span className="rounded bg-blue-500/20 px-1 font-mono text-[9px] font-normal text-blue-300">
                            {pSel}
                          </span>
                        )}
                        <span className="shrink-0 font-mono text-[10px] font-normal text-ink-subtle">
                          {pNode.totalDims}
                        </span>
                      </button>

                      {pOpen && (
                        <div className="ml-3.5 mt-0.5 space-y-0.5 border-l border-border-subtle/80 pl-2">
                          {pNode.drawings.map((dNode) => {
                            const dOpen = expandedDrawings.has(dNode.key);
                            const dSel = selectedCountByKey.drawing.get(dNode.key) ?? 0;
                            return (
                              <div key={dNode.key}>
                                <button
                                  type="button"
                                  onClick={() => toggleDrawing(dNode.key)}
                                  className="flex w-full items-center gap-1.5 rounded px-2 py-1 text-left text-[11px] font-normal text-ink-secondary transition-colors hover:bg-surface-canvas"
                                >
                                  {dOpen ? (
                                    <ChevronDown className="h-3 w-3 shrink-0 text-ink-subtle" />
                                  ) : (
                                    <ChevronRight className="h-3 w-3 shrink-0 text-ink-subtle" />
                                  )}
                                  <FileText className="h-3 w-3 shrink-0 text-ink-subtle" />
                                  <span className="min-w-0 flex-1 truncate font-mono">
                                    {dNode.drawingLabel}
                                  </span>
                                  {dNode.isLatestDrawing && (
                                    <Badge tone="warning">Latest</Badge>
                                  )}
                                  {dSel > 0 && (
                                    <span className="rounded bg-blue-500/20 px-1 font-mono text-[9px] text-blue-300">
                                      {dSel}
                                    </span>
                                  )}
                                </button>

                                {dOpen && (
                                  <div className="ml-3 mt-0.5 space-y-0.5 border-l border-border-subtle/60 pl-2">
                                    {dNode.annotsets.map((aNode) => {
                                      const active = activeAnnotsetKey === aNode.key;
                                      const aSel = selectedCountByKey.annotset.get(aNode.key) ?? 0;
                                      return (
                                        <button
                                          key={aNode.key}
                                          type="button"
                                          onClick={() => setActiveAnnotsetKey(aNode.key)}
                                          className={`flex w-full items-center gap-1.5 rounded px-2 py-1.5 text-left text-[11px] transition-colors ${
                                            active
                                              ? "bg-surface-raised text-ink-primary"
                                              : "text-ink-muted hover:bg-surface-canvas hover:text-ink-secondary"
                                          }`}
                                        >
                                          <Lock className="h-3 w-3 shrink-0 text-amber-400" />
                                          <span className="min-w-0 flex-1 truncate">
                                            {aNode.annotsetName}
                                          </span>
                                          {aNode.isSelectedAnnotset && (
                                            <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-emerald-400" />
                                          )}
                                          {aSel > 0 && (
                                            <span className="rounded bg-blue-500/20 px-1 font-mono text-[9px] text-blue-300">
                                              {aSel}
                                            </span>
                                          )}
                                          <span className="shrink-0 font-mono text-[10px] text-ink-subtle">
                                            {aNode.items.length}
                                          </span>
                                        </button>
                                      );
                                    })}
                                  </div>
                                )}
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </aside>

          {/* Right Pane: Breadcrumb + Search + Dimensions of selected locked annotset */}
          <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
            <div className="flex flex-col gap-2 border-b border-border-subtle px-4 py-2.5">
              {activeContext && (
                <div className="flex items-center gap-1.5 truncate text-[11px] text-ink-muted">
                  <span className="font-medium text-ink-secondary">
                    {activeContext.part.partName}
                  </span>
                  <span>/</span>
                  <span className="font-mono">{activeContext.drawing.drawingLabel}</span>
                  <span>/</span>
                  <Lock className="h-3 w-3 shrink-0 text-amber-400" />
                  <span className="truncate font-medium text-ink-primary">
                    {activeContext.annotset.annotsetName}
                  </span>
                  {activeContext.annotset.isSelectedAnnotset && (
                    <Badge tone="active">{t("simulation.selectedBadge")}</Badge>
                  )}
                </div>
              )}
              <div className="flex items-center gap-2">
                <div className="relative flex-1">
                  <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-ink-subtle" />
                  <Input
                    surface="on-chrome"
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    placeholder={t("simulation.importSearchPlaceholder")}
                    className="w-full pl-8 text-xs"
                  />
                </div>
                {selectionMode !== "single" && (
                  <Button
                    variant="secondary"
                    size="xs"
                    onClick={handleToggleAllFiltered}
                    disabled={filteredItems.length === 0}
                  >
                    {filteredItems.length > 0 &&
                    filteredItems.every((i) => selectedIds.has(makeItemKey(i)))
                      ? t("simulation.clearSelection")
                      : t("simulation.selectAll")}
                  </Button>
                )}
              </div>
            </div>

            <div className="min-h-0 flex-1 overflow-y-auto px-4 py-3">
              {!activeContext ? (
                <div className="flex h-full items-center justify-center text-xs text-ink-subtle">
                  {tree.length === 0
                    ? t("simulation.noLockedAnnotsets")
                    : t("simulation.selectLockedAnnotsetHint")}
                </div>
              ) : filteredItems.length === 0 ? (
                <div className="flex h-full items-center justify-center text-xs text-ink-subtle">
                  {t("simulation.noImportableDimensions")}
                </div>
              ) : (
                <div className="space-y-1">
                  {filteredItems.map((item) => {
                    const key = makeItemKey(item);
                    const checked = selectedIds.has(key);
                    return (
                      <button
                        key={key}
                        type="button"
                        onClick={() => toggleItem(key)}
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
                          <div className="truncate font-mono text-xs font-medium text-ink-primary">
                            {item.dimensionLabel}
                          </div>
                          {item.dimensionDescription && (
                            <div className="mt-0.5 truncate text-[11px] text-ink-subtle">
                              {item.dimensionDescription}
                            </div>
                          )}
                        </div>
                        <div className="shrink-0 text-right font-mono text-[11px] text-ink-secondary">
                          <div>{item.dimension.nominal || "0"}</div>
                          <div className="text-[10px] text-ink-subtle">
                            {formatTolerance(
                              item.dimension.upperTol,
                              item.dimension.lowerTol,
                            )}
                          </div>
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        </div>

        <div className="flex shrink-0 items-center justify-between border-t border-border-subtle bg-surface-chrome/60 px-5 py-3">
          <span className="font-mono text-[11px] text-ink-subtle">
            {t("simulation.selectedCount", { count: selectedIds.size })}
          </span>
          <div className="flex items-center gap-2">
            <Button variant="secondary" size="sm" onClick={handleClose}>
              {t("common.cancel")}
            </Button>
            <Button
              variant="primary"
              size="sm"
              onClick={handleConfirm}
              disabled={selectedIds.size === 0}
            >
              {selectionMode === "single"
                ? t("common.apply")
                : t("simulation.importConfirm", { count: selectedIds.size })}
            </Button>
          </div>
        </div>
      </div>
    </Modal>
  );
}

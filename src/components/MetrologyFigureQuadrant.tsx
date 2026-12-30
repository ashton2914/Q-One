import { useEffect, useMemo, useRef, useState } from "react";
import {
  ClipboardCopy,
  ClipboardPaste,
  Copy,
  Download,
  FileText,
  ImagePlus,
  ImageUp,
  Lock,
  Plus,
  Upload,
  X,
} from "lucide-react";
import type {
  Dimension,
  MetrologyAuxLine,
  MetrologyCircle,
  MetrologyEllipse,
  MetrologyFigure,
  MetrologyPlane,
  MetrologyPoint,
} from "../types/project";
import {
  canRemoveMetrologyFigure,
  createImageMetrologyFigure,
  createPdfMetrologyFigure,
  detectFigurePasteConflicts,
  ensureDefaultLabDrawingFigures,
  isMetrologyFigureTitleTaken,
  nextMetrologyFigureTitle,
  prepareFigureForPaste,
  reorderMetrologyFigures,
  replaceMetrologyFigureImage,
  type MetrologyFigurePasteConflict,
} from "../lib/metrology";
import {
  getCopiedMetrologyFigure,
  setCopiedMetrologyFigure,
  subscribeMetrologyFigureClipboard,
  type CopiedMetrologyFigureEntry,
} from "../lib/metrologyFigureClipboard";
import {
  copyBlobToClipboard,
  renderMetrologyFigureToPngBlob,
  savePngBlobToDisk,
} from "../lib/metrologyFigureExport";
import { confirmAction } from "../lib/confirm";
import { readImageFileFromClipboard } from "../lib/clipboardImage";
import type { MetrologyClickedFigureElement } from "../lib/metrologyMentions";
import { useI18n } from "../contexts/I18nContext";
import { MetrologyFigureCanvas } from "./MetrologyFigureCanvas";
import { Button, EmptyState, FloatingMenu, IconButton, Modal } from "./ui";

export interface MetrologyFigureHighlightRequest {
  figureId: string;
  elementKind?: "point" | "line" | "circle" | "ellipse" | "plane";
  elementId?: string;
  drawingPointIds?: readonly string[];
  key: number;
}

export interface MetrologyFigureQuadrantProps {
  mode: "lab" | "gage";
  readOnly?: boolean;
  figures: MetrologyFigure[];
  allEntryFigures?: readonly MetrologyFigure[];
  dimension: Dimension | null;
  boundDrawingId: string;
  linkedPoints?: readonly Dimension[];
  linkedNotes?: readonly Dimension[];
  allDrawingPoints?: readonly Dimension[];
  allDimensionPoints: readonly MetrologyPoint[];
  allDimensionLines: readonly MetrologyAuxLine[];
  allDimensionCircles: readonly MetrologyCircle[];
  allDimensionEllipses: readonly MetrologyEllipse[];
  allDimensionPlanes: readonly MetrologyPlane[];
  highlightRequest?: MetrologyFigureHighlightRequest | null;
  onChangeFigures: (next: MetrologyFigure[]) => void;
  onImportImageFile: (file: File) => Promise<string | null>;
  onNotify?: (kind: "info" | "error", text: string) => void;
  pickPointActive?: boolean;
  onPickPoint?: (clicked: MetrologyClickedFigureElement) => void;
}

export function MetrologyFigureQuadrant({
  mode,
  readOnly = false,
  figures,
  allEntryFigures,
  dimension,
  boundDrawingId,
  linkedPoints = [],
  linkedNotes = [],
  allDrawingPoints = [],
  allDimensionPoints,
  allDimensionLines,
  allDimensionCircles,
  allDimensionEllipses,
  allDimensionPlanes,
  highlightRequest,
  onChangeFigures,
  onImportImageFile,
  onNotify,
  pickPointActive = false,
  onPickPoint,
}: MetrologyFigureQuadrantProps) {
  const { t } = useI18n();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const replaceFileInputRef = useRef<HTMLInputElement>(null);
  const replaceTargetFigureIdRef = useRef<string | null>(null);
  const effectiveFigures = useMemo(
    () =>
      mode === "lab"
        ? ensureDefaultLabDrawingFigures({
            figures,
            dimension,
            boundDrawingId,
            titlePrefix: t("metrology.drawingTabPrefix"),
          })
        : figures,
    [boundDrawingId, dimension, figures, mode, t],
  );
  const [activeFigureId, setActiveFigureId] = useState<string | null>(
    effectiveFigures[0]?.id ?? null,
  );
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameValue, setRenameValue] = useState("");
  const [draggingFigureId, setDraggingFigureId] = useState<string | null>(null);
  const [imageMenu, setImageMenu] = useState<{
    x: number;
    y: number;
    mode: "add" | "replace";
    targetFigureId?: string;
  } | null>(null);
  const [figureContextMenu, setFigureContextMenu] = useState<{
    x: number;
    y: number;
    figure: MetrologyFigure | null;
  } | null>(null);
  const [copiedFigureEntry, setCopiedFigureEntry] =
    useState<CopiedMetrologyFigureEntry | null>(() =>
      getCopiedMetrologyFigure(),
    );
  const [pendingPasteConflicts, setPendingPasteConflicts] = useState<{
    copied: CopiedMetrologyFigureEntry;
    conflicts: MetrologyFigurePasteConflict[];
  } | null>(null);
  const dragOriginRef = useRef<{
    figureId: string;
    startX: number;
    startY: number;
    active: boolean;
  } | null>(null);
  const suppressClickRef = useRef(false);
  const effectiveFiguresRef = useRef(effectiveFigures);
  effectiveFiguresRef.current = effectiveFigures;
  const onChangeFiguresRef = useRef(onChangeFigures);
  onChangeFiguresRef.current = onChangeFigures;
  const lastHighlightKeyRef = useRef<number | null>(null);
  const firstEffectiveFigureId = effectiveFigures[0]?.id ?? null;

  useEffect(() => {
    if (!imageMenu) return;
    const handlePointerDown = (e: PointerEvent) => {
      const target = e.target as HTMLElement | null;
      if (target?.closest("[data-floating-menu='true']")) return;
      if (target?.closest("[data-image-menu-trigger='true']")) return;
      setImageMenu(null);
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.isComposing) return;
      if (e.key === "Escape") {
        setImageMenu(null);
      }
    };
    const handleWindowClose = () => setImageMenu(null);
    window.addEventListener("pointerdown", handlePointerDown);
    window.addEventListener("keydown", handleKeyDown);
    window.addEventListener("blur", handleWindowClose);
    window.addEventListener("resize", handleWindowClose);
    return () => {
      window.removeEventListener("pointerdown", handlePointerDown);
      window.removeEventListener("keydown", handleKeyDown);
      window.removeEventListener("blur", handleWindowClose);
      window.removeEventListener("resize", handleWindowClose);
    };
  }, [imageMenu]);

  useEffect(() => {
    return subscribeMetrologyFigureClipboard(() => {
      setCopiedFigureEntry(getCopiedMetrologyFigure());
    });
  }, []);

  useEffect(() => {
    if (!figureContextMenu) return;
    const handlePointerDown = (e: PointerEvent) => {
      const target = e.target as HTMLElement | null;
      if (target?.closest("[data-floating-menu='true']")) return;
      setFigureContextMenu(null);
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.isComposing) return;
      if (e.key === "Escape") {
        setFigureContextMenu(null);
      }
    };
    const handleWindowClose = () => setFigureContextMenu(null);
    window.addEventListener("pointerdown", handlePointerDown);
    window.addEventListener("keydown", handleKeyDown);
    window.addEventListener("blur", handleWindowClose);
    window.addEventListener("resize", handleWindowClose);
    return () => {
      window.removeEventListener("pointerdown", handlePointerDown);
      window.removeEventListener("keydown", handleKeyDown);
      window.removeEventListener("blur", handleWindowClose);
      window.removeEventListener("resize", handleWindowClose);
    };
  }, [figureContextMenu]);

  useEffect(() => {
    const handlePointerMove = (e: PointerEvent) => {
      const origin = dragOriginRef.current;
      if (!origin) return;
      if (!origin.active) {
        const dx = e.clientX - origin.startX;
        const dy = e.clientY - origin.startY;
        if (Math.hypot(dx, dy) < 5) return;
        origin.active = true;
        suppressClickRef.current = true;
        setDraggingFigureId(origin.figureId);
      }
      const hovered = document
        .elementFromPoint(e.clientX, e.clientY)
        ?.closest<HTMLElement>(
          `[data-metrology-figure-id][data-metrology-figure-mode="${mode}"]`,
        );
      const targetId = hovered?.dataset.metrologyFigureId;
      if (targetId && targetId !== origin.figureId) {
        onChangeFiguresRef.current(
          reorderMetrologyFigures(
            effectiveFiguresRef.current,
            origin.figureId,
            targetId,
          ),
        );
      }
    };
    const handlePointerUp = () => {
      if (!dragOriginRef.current) return;
      const wasActive = dragOriginRef.current.active;
      dragOriginRef.current = null;
      setDraggingFigureId(null);
      if (wasActive) {
        window.setTimeout(() => {
          suppressClickRef.current = false;
        }, 0);
      } else {
        suppressClickRef.current = false;
      }
    };
    window.addEventListener("pointermove", handlePointerMove);
    window.addEventListener("pointerup", handlePointerUp);
    window.addEventListener("pointercancel", handlePointerUp);
    return () => {
      window.removeEventListener("pointermove", handlePointerMove);
      window.removeEventListener("pointerup", handlePointerUp);
      window.removeEventListener("pointercancel", handlePointerUp);
    };
  }, [mode]);

  useEffect(() => {
    setRenamingId(null);
    setRenameValue("");
    lastHighlightKeyRef.current = null;
    setActiveFigureId(firstEffectiveFigureId);
    // Reset only when switching dimensions; keep user's active tab on figure edits
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dimension?.id]);

  useEffect(() => {
    if (effectiveFigures.length === 0) {
      setActiveFigureId(null);
      return;
    }
    if (
      !activeFigureId ||
      !effectiveFigures.some((f) => f.id === activeFigureId)
    ) {
      setActiveFigureId(effectiveFigures[0].id);
    }
  }, [activeFigureId, effectiveFigures]);

  useEffect(() => {
    if (!highlightRequest) return;
    if (lastHighlightKeyRef.current === highlightRequest.key) return;
    if (effectiveFigures.some((f) => f.id === highlightRequest.figureId)) {
      lastHighlightKeyRef.current = highlightRequest.key;
      setActiveFigureId(highlightRequest.figureId);
    }
  }, [effectiveFigures, highlightRequest]);

  const activeFigure =
    effectiveFigures.find((f) => f.id === activeFigureId) ??
    effectiveFigures[0] ??
    null;

  const namingPool = useMemo(
    () =>
      allEntryFigures && allEntryFigures.length > 0
        ? allEntryFigures
        : effectiveFigures,
    [allEntryFigures, effectiveFigures],
  );

  const pointFigureTitleById = useMemo(() => {
    const map = new Map<string, string>();
    for (const fig of namingPool) {
      for (const pt of fig.points) {
        map.set(pt.id, fig.title);
      }
    }
    return map;
  }, [namingPool]);

  const handleAddLinkedDrawing = () => {
    const drawingId = dimension?.drawingId ?? boundDrawingId;
    const page = dimension?.marker?.page ?? dimension?.page ?? 1;
    const nextFig = createPdfMetrologyFigure({
      drawingId,
      page,
      title: nextMetrologyFigureTitle(namingPool),
    });
    onChangeFigures([...effectiveFigures, nextFig]);
    setActiveFigureId(nextFig.id);
  };

  const handleImportImage = async (file: File) => {
    const assetId = await onImportImageFile(file);
    if (!assetId) return;
    const nextFig = createImageMetrologyFigure({
      assetId,
      title: nextMetrologyFigureTitle(namingPool),
    });
    onChangeFigures([...effectiveFigures, nextFig]);
    setActiveFigureId(nextFig.id);
  };

  const handleReplaceImage = async (figureId: string, file: File) => {
    const assetId = await onImportImageFile(file);
    if (!assetId) return;
    onChangeFigures(
      replaceMetrologyFigureImage(effectiveFigures, figureId, assetId),
    );
  };

  const handleRemoveFigure = async (fig: MetrologyFigure) => {
    if (!canRemoveMetrologyFigure(mode, effectiveFigures, fig.id)) return;
    const ok = await confirmAction(
      t("metrology.confirmDeleteFigure", { title: fig.title }),
      { title: t("metrology.deleteFigureTitle"), kind: "warning" },
    );
    if (!ok) return;
    onChangeFigures(effectiveFigures.filter((f) => f.id !== fig.id));
  };

  const handleCommitRename = () => {
    if (!renamingId) return;
    const trimmed = renameValue.trim();
    if (trimmed) {
      if (isMetrologyFigureTitleTaken(trimmed, namingPool, renamingId)) {
        onNotify?.(
          "error",
          t("metrology.duplicateFigureTitle", { title: trimmed }),
        );
        setRenamingId(null);
        return;
      }
      onChangeFigures(
        effectiveFigures.map((f) =>
          f.id === renamingId ? { ...f, title: trimmed } : f,
        ),
      );
    }
    setRenamingId(null);
  };

  const openAddImageMenu = (e: React.MouseEvent<HTMLButtonElement>) => {
    e.stopPropagation();
    if (readOnly) return;
    if (imageMenu?.mode === "add") {
      setImageMenu(null);
      return;
    }
    const rect = e.currentTarget.getBoundingClientRect();
    setImageMenu({ x: rect.left, y: rect.bottom + 4, mode: "add" });
  };

  const openReplaceImageMenu = (
    e: React.MouseEvent<HTMLButtonElement>,
    targetFigureId: string,
  ) => {
    e.stopPropagation();
    if (readOnly) return;
    if (imageMenu?.mode === "replace" && imageMenu.targetFigureId === targetFigureId) {
      setImageMenu(null);
      return;
    }
    const rect = e.currentTarget.getBoundingClientRect();
    setImageMenu({
      x: rect.left,
      y: rect.bottom + 4,
      mode: "replace",
      targetFigureId,
    });
  };

  const handlePasteFromClipboard = async () => {
    const activeMenu = imageMenu;
    setImageMenu(null);
    if (readOnly) return;
    const result = await readImageFileFromClipboard();
    if (result.ok) {
      if (activeMenu?.mode === "replace" && activeMenu.targetFigureId) {
        await handleReplaceImage(activeMenu.targetFigureId, result.file);
      } else {
        await handleImportImage(result.file);
      }
      return;
    }
    if (result.reason === "empty") {
      onNotify?.("info", t("metrology.clipboardNoImage"));
    } else {
      onNotify?.("error", t("metrology.clipboardImageReadFailed"));
    }
  };

  const handlePaste = (e: React.ClipboardEvent<HTMLElement>) => {
    if (readOnly) return;
    const items = e.clipboardData?.items;
    if (!items) return;
    for (let i = 0; i < items.length; i += 1) {
      const item = items[i];
      if (item.type.startsWith("image/")) {
        const file = item.getAsFile();
        if (file) {
          e.preventDefault();
          void handleImportImage(file);
          return;
        }
      }
    }
  };

  const handleCopyFigure = (fig: MetrologyFigure, includeAnnotations: boolean) => {
    setFigureContextMenu(null);
    setCopiedMetrologyFigure({
      figure: fig,
      includeAnnotations,
      sourceMode: mode,
    });
    onNotify?.(
      "info",
      includeAnnotations
        ? t("metrology.figureCopiedWithAnnotations", { title: fig.title })
        : t("metrology.figureCopiedImageOnly", { title: fig.title }),
    );
  };

  const commitPasteFigure = (
    copied: CopiedMetrologyFigureEntry,
    conflictStrategy: "auto-rename" | "preserve",
  ) => {
    const result = prepareFigureForPaste({
      copiedFigure: copied.figure,
      includeAnnotations: copied.includeAnnotations,
      targetPlanFigures: effectiveFigures,
      conflictStrategy,
    });
    onChangeFigures([...effectiveFigures, result.figure]);
    setActiveFigureId(result.figure.id);
    if (result.renamed.length > 0) {
      const summary = result.renamed
        .map((r) => `${r.from} → ${r.to}`)
        .join(", ");
      onNotify?.(
        "info",
        t("metrology.figurePastedAutoRenamed", {
          title: result.figure.title,
          renamed: summary,
        }),
      );
    } else {
      onNotify?.(
        "info",
        t("metrology.figurePasted", { title: result.figure.title }),
      );
    }
  };

  const handlePasteCopiedFigure = () => {
    setFigureContextMenu(null);
    if (readOnly || !copiedFigureEntry) return;
    if (copiedFigureEntry.includeAnnotations) {
      const conflicts = detectFigurePasteConflicts(
        copiedFigureEntry.figure,
        effectiveFigures,
      );
      if (conflicts.length > 0) {
        setPendingPasteConflicts({
          copied: copiedFigureEntry,
          conflicts,
        });
        return;
      }
    }
    commitPasteFigure(copiedFigureEntry, "preserve");
  };

  const handleCopyFigureImageToClipboard = async (fig: MetrologyFigure) => {
    setFigureContextMenu(null);
    try {
      const blob = await renderMetrologyFigureToPngBlob(fig);
      await copyBlobToClipboard(blob);
      onNotify?.(
        "info",
        t("metrology.figureImageCopied", { title: fig.title }),
      );
    } catch (err) {
      onNotify?.(
        "error",
        err instanceof Error
          ? err.message
          : t("metrology.figureExportFailed"),
      );
    }
  };

  const handleExportFigureImage = async (fig: MetrologyFigure) => {
    setFigureContextMenu(null);
    try {
      const blob = await renderMetrologyFigureToPngBlob(fig);
      const saved = await savePngBlobToDisk(
        blob,
        fig.title || "figure",
        t("metrology.exportFigureImageTitle"),
      );
      if (saved) {
        onNotify?.(
          "info",
          t("metrology.figureImageExported", { title: fig.title }),
        );
      }
    } catch (err) {
      onNotify?.(
        "error",
        err instanceof Error
          ? err.message
          : t("metrology.figureExportFailed"),
      );
    }
  };

  return (
    <section
      onPaste={handlePaste}
      className="flex min-h-0 min-w-0 flex-col bg-surface-chrome"
    >
      <input
        ref={fileInputRef}
        type="file"
        accept="image/png,image/jpeg,image/webp,image/gif"
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = "";
          if (file) {
            void handleImportImage(file);
          }
        }}
      />
      <input
        ref={replaceFileInputRef}
        type="file"
        accept="image/png,image/jpeg,image/webp,image/gif"
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = "";
          const targetId = replaceTargetFigureIdRef.current;
          replaceTargetFigureIdRef.current = null;
          if (file && targetId) {
            void handleReplaceImage(targetId, file);
          }
        }}
      />

      {/* Quadrant Header + Figure Tabs */}
      <div
        onContextMenu={(e) => {
          const target = e.target as HTMLElement | null;
          if (target?.closest("[data-metrology-figure-id]")) return;
          if (readOnly || !copiedFigureEntry) return;
          e.preventDefault();
          setFigureContextMenu({
            x: e.clientX,
            y: e.clientY,
            figure: null,
          });
        }}
        className="flex h-9 shrink-0 items-center justify-between gap-2 border-b border-border-subtle px-2.5"
      >
        <div className="flex min-w-0 flex-1 items-center gap-1 overflow-x-auto">
          <span className="mr-1 shrink-0 text-[11px] font-semibold tracking-wider text-ink-secondary uppercase">
            {mode === "lab"
              ? t("metrology.labFiguresTitle")
              : t("metrology.gageFiguresTitle")}
          </span>
          {effectiveFigures.map((fig) => {
            const isSel = activeFigure?.id === fig.id;
            const isEditing = renamingId === fig.id;
            const canReorder =
              !readOnly && !renamingId && effectiveFigures.length > 1;
            const isDragging = draggingFigureId === fig.id;
            const canRemove =
              !readOnly &&
              canRemoveMetrologyFigure(mode, effectiveFigures, fig.id);
            return (
              <div
                key={fig.id}
                data-metrology-figure-id={fig.id}
                data-metrology-figure-mode={mode}
                onContextMenu={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  setActiveFigureId(fig.id);
                  setFigureContextMenu({
                    x: e.clientX,
                    y: e.clientY,
                    figure: fig,
                  });
                }}
                onPointerDown={(e) => {
                  if (!canReorder || e.button !== 0) return;
                  const target = e.target as HTMLElement | null;
                  if (target?.closest("input, [data-figure-remove='true']")) {
                    return;
                  }
                  dragOriginRef.current = {
                    figureId: fig.id,
                    startX: e.clientX,
                    startY: e.clientY,
                    active: false,
                  };
                }}
                className={`group flex shrink-0 items-center gap-1 rounded border px-1.5 py-0.5 text-[11px] transition-colors ${
                  isDragging
                    ? "cursor-grabbing border-blue-500/70 bg-surface-raised opacity-60 ring-1 ring-blue-500/70"
                    : canReorder
                      ? isSel
                        ? "cursor-grab border-border-focus bg-surface-raised text-ink-primary"
                        : "cursor-grab border-border-subtle bg-surface-canvas text-ink-muted hover:text-ink-secondary"
                      : isSel
                        ? "border-border-focus bg-surface-raised text-ink-primary"
                        : "border-border-subtle bg-surface-canvas text-ink-muted hover:text-ink-secondary"
                }`}
              >
                {fig.locked && (
                  <Lock className="h-2.5 w-2.5 shrink-0 text-emerald-400" />
                )}
                {(fig.needsReview || !fig.locked) && (
                  <span
                    title={
                      fig.needsReview
                        ? t("metrology.rebindNeedsReview")
                        : t("metrology.unlockedFigure")
                    }
                    className="h-1.5 w-1.5 shrink-0 rounded-full bg-amber-400"
                  />
                )}
                {isEditing ? (
                  <input
                    autoFocus
                    value={renameValue}
                    onChange={(e) => setRenameValue(e.target.value)}
                    onBlur={handleCommitRename}
                    onKeyDown={(e) => {
                      if (e.nativeEvent.isComposing) return;
                      if (e.key === "Enter") handleCommitRename();
                      if (e.key === "Escape") setRenamingId(null);
                    }}
                    className="w-20 bg-transparent text-[11px] text-ink-primary outline-none"
                  />
                ) : (
                  <button
                    type="button"
                    onMouseDown={(e) => {
                      if (pickPointActive && e.button === 0) {
                        e.preventDefault();
                      }
                    }}
                    onClick={() => {
                      if (suppressClickRef.current) return;
                      setActiveFigureId(fig.id);
                    }}
                    onDoubleClick={() => {
                      if (readOnly) return;
                      setRenamingId(fig.id);
                      setRenameValue(fig.title);
                    }}
                    className="max-w-28 truncate text-left"
                  >
                    {fig.title}
                  </button>
                )}
                {canRemove && (
                  <IconButton
                    variant="ghost"
                    size="xs"
                    data-figure-remove="true"
                    aria-label={t("metrology.deleteFigureTitle")}
                    onClick={() => void handleRemoveFigure(fig)}
                    className="h-3.5 w-3.5 opacity-0 group-hover:opacity-100"
                  >
                    <X className="h-2.5 w-2.5" />
                  </IconButton>
                )}
              </div>
            );
          })}
        </div>

        {/* Add / Replace Figure Actions */}
        {!readOnly && (
          <div className="flex shrink-0 items-center gap-1">
            {activeFigure?.sourceKind === "image" && (
              <Button
                variant="secondary"
                size="xs"
                disabled={activeFigure.locked}
                data-image-menu-trigger="true"
                aria-haspopup="menu"
                aria-expanded={imageMenu?.mode === "replace"}
                onClick={(e) => openReplaceImageMenu(e, activeFigure.id)}
                title={t("metrology.replaceImage")}
                aria-label={t("metrology.replaceImage")}
              >
                <ImageUp className="h-3 w-3" />
                <span>{t("metrology.replaceImage")}</span>
              </Button>
            )}
            <Button
              variant="ghost"
              size="xs"
              onClick={handleAddLinkedDrawing}
              title={t("metrology.addLinkedDrawing")}
            >
              <FileText className="h-3 w-3" />
              <Plus className="h-2.5 w-2.5" />
            </Button>
            <Button
              variant="ghost"
              size="xs"
              data-image-menu-trigger="true"
              aria-haspopup="menu"
              aria-expanded={imageMenu?.mode === "add"}
              onClick={openAddImageMenu}
              title={t("metrology.addImage")}
            >
              <ImagePlus className="h-3 w-3" />
              <Plus className="h-2.5 w-2.5" />
            </Button>
          </div>
        )}
      </div>

      {/* Canvas or Empty State */}
      <div className="relative min-h-0 flex-1">
        {activeFigure ? (
          <MetrologyFigureCanvas
            figure={readOnly ? { ...activeFigure, locked: true } : activeFigure}
            readOnly={readOnly}
            dimension={dimension}
            linkedPoints={linkedPoints}
            linkedNotes={linkedNotes}
            allDrawingPoints={allDrawingPoints}
            allDimensionPoints={allDimensionPoints}
            allDimensionLines={allDimensionLines}
            allDimensionCircles={allDimensionCircles}
            allDimensionEllipses={allDimensionEllipses}
            allDimensionPlanes={allDimensionPlanes}
            pointFigureTitleById={pointFigureTitleById}
            highlightRequest={highlightRequest}
            onChangeFigure={(nextFig) => {
              if (readOnly) return;
              onChangeFigures(
                effectiveFigures.map((f) => (f.id === nextFig.id ? nextFig : f)),
              );
            }}
            onPasteImageFile={(file) => {
              if (readOnly) return;
              void handleImportImage(file);
            }}
            onNotify={onNotify}
            pickPointActive={pickPointActive}
            onPickPoint={onPickPoint}
          />
        ) : (
          <div
            onContextMenu={(e) => {
              if (readOnly || !copiedFigureEntry) return;
              e.preventDefault();
              setFigureContextMenu({
                x: e.clientX,
                y: e.clientY,
                figure: null,
              });
            }}
            className="flex h-full items-center justify-center p-4"
          >
            <EmptyState
              size="sm"
              icon={
                mode === "lab" ? (
                  <FileText className="h-5 w-5" />
                ) : (
                  <ImagePlus className="h-5 w-5" />
                )
              }
              title={
                mode === "lab"
                  ? t("metrology.emptyLabFiguresTitle")
                  : t("metrology.emptyGageFiguresTitle")
              }
              description={t("metrology.emptyFiguresHint")}
              actions={
                <div className="flex flex-wrap items-center justify-center gap-2">
                  {mode === "lab" ? (
                    <>
                      <Button
                        variant="primary"
                        size="xs"
                        onClick={handleAddLinkedDrawing}
                      >
                        <FileText className="h-3.5 w-3.5" />
                        {t("metrology.addLinkedDrawing")}
                      </Button>
                      <Button
                        variant="secondary"
                        size="xs"
                        data-image-menu-trigger="true"
                        aria-haspopup="menu"
                        aria-expanded={imageMenu?.mode === "add"}
                        onClick={openAddImageMenu}
                      >
                        <ImagePlus className="h-3.5 w-3.5" />
                        {t("metrology.addImage")}
                      </Button>
                    </>
                  ) : (
                    <>
                      <Button
                        variant="primary"
                        size="xs"
                        data-image-menu-trigger="true"
                        aria-haspopup="menu"
                        aria-expanded={imageMenu?.mode === "add"}
                        onClick={openAddImageMenu}
                      >
                        <ImagePlus className="h-3.5 w-3.5" />
                        {t("metrology.addImage")}
                      </Button>
                      <Button
                        variant="secondary"
                        size="xs"
                        onClick={handleAddLinkedDrawing}
                      >
                        <FileText className="h-3.5 w-3.5" />
                        {t("metrology.addLinkedDrawing")}
                      </Button>
                    </>
                  )}
                </div>
              }
            />
          </div>
        )}
      </div>
      {imageMenu && !readOnly && (
        <FloatingMenu
          x={imageMenu.x}
          y={imageMenu.y}
          role="menu"
          onPointerDown={(e) => e.stopPropagation()}
          className="w-48 rounded-md border border-border-control bg-surface-chrome py-1 shadow-2xl"
        >
          <button
            type="button"
            role="menuitem"
            onClick={() => void handlePasteFromClipboard()}
            className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-xs text-ink-primary hover:bg-surface-hover"
          >
            <ClipboardPaste className="h-3.5 w-3.5 shrink-0 text-ink-muted" />
            <span>{t("metrology.pasteImageFromClipboard")}</span>
          </button>
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              const targetMode = imageMenu.mode;
              const targetId = imageMenu.targetFigureId;
              setImageMenu(null);
              if (targetMode === "replace" && targetId) {
                replaceTargetFigureIdRef.current = targetId;
                replaceFileInputRef.current?.click();
              } else {
                fileInputRef.current?.click();
              }
            }}
            className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-xs text-ink-primary hover:bg-surface-hover"
          >
            <Upload className="h-3.5 w-3.5 shrink-0 text-ink-muted" />
            <span>{t("metrology.uploadImageFile")}</span>
          </button>
        </FloatingMenu>
      )}

      {figureContextMenu && (
        <FloatingMenu
          x={figureContextMenu.x}
          y={figureContextMenu.y}
          role="menu"
          onPointerDown={(e) => e.stopPropagation()}
          className="w-56 rounded-md border border-border-control bg-surface-chrome py-1 shadow-2xl"
        >
          {figureContextMenu.figure && (
            <>
              <button
                type="button"
                role="menuitem"
                onClick={() =>
                  handleCopyFigure(figureContextMenu.figure!, true)
                }
                className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-xs text-ink-primary hover:bg-surface-hover"
              >
                <Copy className="h-3.5 w-3.5 shrink-0 text-ink-muted" />
                <span>{t("metrology.copyFigureWithAnnotations")}</span>
              </button>
              <button
                type="button"
                role="menuitem"
                onClick={() =>
                  handleCopyFigure(figureContextMenu.figure!, false)
                }
                className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-xs text-ink-primary hover:bg-surface-hover"
              >
                <ClipboardCopy className="h-3.5 w-3.5 shrink-0 text-ink-muted" />
                <span>{t("metrology.copyFigureImageOnly")}</span>
              </button>
            </>
          )}
          {!readOnly && copiedFigureEntry && (
            <button
              type="button"
              role="menuitem"
              onClick={handlePasteCopiedFigure}
              className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-xs text-ink-primary hover:bg-surface-hover"
            >
              <ClipboardPaste className="h-3.5 w-3.5 shrink-0 text-ink-muted" />
              <span className="truncate">
                {t("metrology.pasteFigure", {
                  title: copiedFigureEntry.figure.title,
                })}
              </span>
            </button>
          )}
          {figureContextMenu.figure && (
            <>
              <div className="my-1 border-t border-border-subtle" />
              <button
                type="button"
                role="menuitem"
                onClick={() =>
                  void handleCopyFigureImageToClipboard(
                    figureContextMenu.figure!,
                  )
                }
                className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-xs text-ink-primary hover:bg-surface-hover"
              >
                <ClipboardCopy className="h-3.5 w-3.5 shrink-0 text-ink-muted" />
                <span>{t("metrology.copyFigureImageToClipboard")}</span>
              </button>
              <button
                type="button"
                role="menuitem"
                onClick={() =>
                  void handleExportFigureImage(figureContextMenu.figure!)
                }
                className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-xs text-ink-primary hover:bg-surface-hover"
              >
                <Download className="h-3.5 w-3.5 shrink-0 text-ink-muted" />
                <span>{t("metrology.exportFigureImage")}</span>
              </button>
            </>
          )}
        </FloatingMenu>
      )}

      {pendingPasteConflicts && (
        <Modal
          open
          onClose={() => setPendingPasteConflicts(null)}
          title={t("metrology.pasteConflictTitle")}
          size="sm"
        >
          <div className="space-y-3 px-5 py-4 text-xs text-ink-secondary">
            <p>{t("metrology.pasteConflictDescription")}</p>
            <div className="flex flex-wrap gap-1.5 rounded border border-border-subtle bg-surface-canvas p-2">
              {pendingPasteConflicts.conflicts.map((c, idx) => (
                <span
                  key={`${c.kind}:${c.name}:${idx}`}
                  className="rounded border border-amber-500/40 bg-amber-500/10 px-1.5 py-0.5 font-mono text-[11px] text-amber-300"
                >
                  {c.name}
                </span>
              ))}
            </div>
            <div className="flex items-center justify-end gap-2 pt-1">
              <Button
                variant="secondary"
                size="sm"
                onClick={() => setPendingPasteConflicts(null)}
              >
                {t("metrology.pasteConflictCancel")}
              </Button>
              <Button
                variant="primary"
                size="sm"
                onClick={() => {
                  const pending = pendingPasteConflicts;
                  setPendingPasteConflicts(null);
                  commitPasteFigure(pending.copied, "auto-rename");
                }}
              >
                {t("metrology.pasteConflictAutoRename")}
              </Button>
            </div>
          </div>
        </Modal>
      )}
    </section>
  );
}

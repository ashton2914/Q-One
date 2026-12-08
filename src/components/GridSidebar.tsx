import { useEffect, useState } from "react";
import {
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  ChevronLeft,
  ClipboardPaste,
  Copy,
  Grid3X3,
  Lock,
  Trash2,
  X,
} from "lucide-react";
import type {
  Dimension,
  DrawingAnnotsetMode,
  PageGridConfig,
} from "../types/project";
import { getAnnotationPage } from "../lib/dimensions";
import {
  getEffectiveColLabels,
  getEffectiveRowLabels,
} from "../lib/drawingGrid";
import { useI18n } from "../contexts/I18nContext";
import { AnnotsetModeMenu } from "./AnnotsetModeMenu";
import { EmptyState } from "./ui/EmptyState";
import { FloatingMenu } from "./ui/FloatingMenu";

interface InlineLabelChipProps {
  value: string;
  readOnly: boolean;
  ariaLabel: string;
  onCommit: (nextValue: string) => void;
}

function InlineLabelChip({
  value,
  readOnly,
  ariaLabel,
  onCommit,
}: InlineLabelChipProps) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(value);

  if (readOnly) {
    return (
      <span className="inline-flex min-w-[24px] items-center justify-center rounded bg-surface-chrome px-1.5 py-0.5 font-mono text-[10px] font-medium text-ink-secondary ring-1 ring-border-subtle">
        {value}
      </span>
    );
  }

  if (editing) {
    return (
      <input
        type="text"
        value={draft}
        aria-label={ariaLabel}
        autoFocus
        onFocus={(e) => e.currentTarget.select()}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={() => {
          setEditing(false);
          if (draft.trim() !== value) {
            onCommit(draft);
          }
        }}
        onKeyDown={(e) => {
          if (e.nativeEvent.isComposing) return;
          if (e.key === "Enter") {
            e.preventDefault();
            setEditing(false);
            if (draft.trim() !== value) {
              onCommit(draft);
            }
          } else if (e.key === "Escape") {
            e.preventDefault();
            setDraft(value);
            setEditing(false);
          }
        }}
        className="w-11 rounded border border-blue-500 bg-surface-chrome px-1 py-0.5 text-center font-mono text-[10px] font-medium text-ink-primary focus:outline-none"
      />
    );
  }

  return (
    <button
      type="button"
      aria-label={ariaLabel}
      onClick={() => {
        setDraft(value);
        setEditing(true);
      }}
      className="inline-flex min-w-[24px] items-center justify-center rounded bg-surface-chrome px-1.5 py-0.5 font-mono text-[10px] font-medium text-amber-200 ring-1 ring-border-subtle transition-colors hover:border-blue-500 hover:bg-surface-raised hover:text-white hover:ring-blue-500/60"
    >
      {value}
    </button>
  );
}

export interface GridSidebarProps {
  readOnly?: boolean;
  pageCount: number;
  currentPage: number;
  pageGrids: PageGridConfig[];
  dimensions: Dimension[];
  activeDrawingFilename?: string;
  openDiscussionCount?: number;
  onSelectMode: (mode: DrawingAnnotsetMode) => void;
  onJumpToPage: (page: number) => void;
  copiedGridSummary: string | null;
  onCopyPageGrid: (page: number) => void;
  onPastePageGrid: (targetPage: number) => void;
  onClearPageGrid: (page: number) => void;
  onRemoveGridLine: (page: number, axis: "x" | "y", index: number) => void;
  onTogglePageDirection: (page: number, axis: "row" | "col") => void;
  onRenameGridLabel: (
    page: number,
    axis: "row" | "col",
    index: number,
    nextLabel: string,
  ) => void;
  onBackToDrawings?: () => void;
}

export function GridSidebar({
  readOnly = false,
  pageCount,
  currentPage,
  pageGrids,
  dimensions,
  activeDrawingFilename,
  openDiscussionCount,
  onSelectMode,
  onJumpToPage,
  copiedGridSummary,
  onCopyPageGrid,
  onPastePageGrid,
  onClearPageGrid,
  onRemoveGridLine,
  onTogglePageDirection,
  onRenameGridLabel,
  onBackToDrawings,
}: GridSidebarProps) {
  const { t } = useI18n();
  const [contextMenu, setContextMenu] = useState<{
    page: number;
    x: number;
    y: number;
  } | null>(null);

  useEffect(() => {
    if (!contextMenu) return;
    const close = () => setContextMenu(null);
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.isComposing) return;
      if (e.key === "Escape") close();
    };
    window.addEventListener("pointerdown", close);
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("blur", close);
    return () => {
      window.removeEventListener("pointerdown", close);
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("blur", close);
    };
  }, [contextMenu]);

  const gridByPage = new Map<number, PageGridConfig>();
  for (const g of pageGrids) {
    gridByPage.set(g.page, g);
  }

  const dimCountByPage = new Map<number, number>();
  for (const d of dimensions) {
    const p = getAnnotationPage(d);
    if (p) {
      dimCountByPage.set(p, (dimCountByPage.get(p) ?? 0) + 1);
    }
  }

  const pages = Array.from({ length: Math.max(0, pageCount) }, (_, i) => i + 1);

  return (
    <div className="flex min-h-0 flex-1 flex-col bg-surface-chrome">
      {onBackToDrawings && (
        <div className="flex items-center justify-between gap-2 border-b border-border-subtle bg-surface-canvas/70 px-2.5 py-1.5">
          <button
            type="button"
            onClick={onBackToDrawings}
            className="inline-flex shrink-0 items-center gap-1 rounded px-1.5 py-0.5 text-[11px] font-medium text-ink-secondary hover:bg-surface-raised hover:text-ink-primary"
          >
            <ChevronLeft className="h-3.5 w-3.5" />
            {t("dimensions.backToDrawings")}
          </button>
          {activeDrawingFilename && (
            <span
              title={activeDrawingFilename}
              className="truncate font-mono text-[10px] text-ink-muted"
            >
              {activeDrawingFilename}
            </span>
          )}
        </div>
      )}

      <div className="flex items-center justify-between border-b border-border-subtle px-3 py-2.5">
        <div className="flex items-center gap-2">
          <AnnotsetModeMenu
            activeMode="grid"
            onSelectMode={onSelectMode}
            pageCount={pageCount}
            griddedPageCount={pageGrids.length}
            annotationCount={dimensions.length}
            openDiscussionCount={openDiscussionCount}
          />
          <span className="rounded-full bg-surface-raised px-2 py-0.5 font-mono text-[11px] text-ink-muted">
            {pageGrids.length}/{pageCount}
          </span>
        </div>
      </div>

      {readOnly && (
        <div className="flex items-center gap-2 border-b border-amber-500/30 bg-amber-500/10 px-3 py-2 text-[11px] text-amber-200">
          <Lock className="h-3.5 w-3.5 shrink-0 text-amber-400" />
          <span>{t("gridMode.lockedNotice")}</span>
        </div>
      )}

      <div className="min-h-0 flex-1 overflow-y-auto p-2.5">
        {pages.length === 0 ? (
          <EmptyState
            size="sm"
            icon={<Grid3X3 className="h-4 w-4" />}
            title={t("pagesMode.noPages")}
          />
        ) : (
          <div className="flex flex-col gap-2">
            {pages.map((page) => {
              const grid = gridByPage.get(page) ?? null;
              const isCurrent = page === currentPage;
              const rows = grid ? grid.yLines.length + 1 : 0;
              const cols = grid ? grid.xLines.length + 1 : 0;
              const dimCount = dimCountByPage.get(page) ?? 0;
              const rowLabels = grid ? getEffectiveRowLabels(grid) : [];
              const colLabels = grid ? getEffectiveColLabels(grid) : [];
              const rangeLabel =
                grid && rowLabels.length > 0 && colLabels.length > 0
                  ? `${rowLabels[0]}${colLabels[0]}–${rowLabels[rowLabels.length - 1]}${colLabels[colLabels.length - 1]}`
                  : null;

              return (
                <div
                  key={page}
                  onClick={() => onJumpToPage(page)}
                  onContextMenu={(e) => {
                    if (readOnly && !grid) return;
                    e.preventDefault();
                    e.stopPropagation();
                    setContextMenu({ page, x: e.clientX, y: e.clientY });
                  }}
                  role="button"
                  tabIndex={0}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault();
                      onJumpToPage(page);
                    }
                  }}
                  className={`rounded-lg border p-2.5 transition-colors ${
                    isCurrent
                      ? "border-blue-500/80 bg-blue-500/10"
                      : "border-border-subtle bg-surface-canvas/50 hover:border-border-control hover:bg-surface-canvas"
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span
                        className={`font-mono text-xs font-semibold ${
                          isCurrent ? "text-blue-300" : "text-ink-primary"
                        }`}
                      >
                        P{page}
                      </span>
                      {grid ? (
                        <span className="rounded bg-amber-500/15 px-1.5 py-0.5 font-mono text-[10px] font-medium text-amber-300">
                          {rows}×{cols} · {rangeLabel}
                        </span>
                      ) : (
                        <span className="font-mono text-[10px] text-ink-subtle">
                          {t("gridMode.noGrid")}
                        </span>
                      )}
                    </div>
                    {dimCount > 0 && (
                      <span className="font-mono text-[10px] text-ink-subtle">
                        {t("gridMode.annotationCount", { count: dimCount })}
                      </span>
                    )}
                  </div>

                  {!readOnly && grid && (
                    <div
                      className="mt-2 flex flex-wrap items-center gap-1"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <button
                        type="button"
                        onClick={() => onTogglePageDirection(page, "row")}
                        title={t("gridMode.toggleRowDir")}
                        className="inline-flex items-center gap-0.5 rounded border border-border-subtle bg-surface-chrome px-1.5 py-0.5 font-mono text-[10px] text-ink-muted hover:border-border-control hover:text-ink-primary"
                      >
                        A
                        {grid.rowDirection === "bottom_to_top" ? (
                          <ArrowUp className="h-2.5 w-2.5" />
                        ) : (
                          <ArrowDown className="h-2.5 w-2.5" />
                        )}
                      </button>
                      <button
                        type="button"
                        onClick={() => onTogglePageDirection(page, "col")}
                        title={t("gridMode.toggleColDir")}
                        className="inline-flex items-center gap-0.5 rounded border border-border-subtle bg-surface-chrome px-1.5 py-0.5 font-mono text-[10px] text-ink-muted hover:border-border-control hover:text-ink-primary"
                      >
                        1
                        {grid.colDirection === "right_to_left" ? (
                          <ArrowLeft className="h-2.5 w-2.5" />
                        ) : (
                          <ArrowRight className="h-2.5 w-2.5" />
                        )}
                      </button>
                      <button
                        type="button"
                        onClick={() => onClearPageGrid(page)}
                        title={t("gridMode.clearGrid")}
                        aria-label={t("gridMode.clearGrid")}
                        className="ml-auto inline-flex items-center justify-center rounded border border-transparent p-1 text-ink-subtle hover:border-rose-500/40 hover:bg-rose-950/60 hover:text-rose-300"
                      >
                        <Trash2 className="h-3 w-3" />
                      </button>
                    </div>
                  )}

                  {/* Row & Column Name Editor + Divider Chips for the selected page */}
                  {isCurrent && grid && (
                    <div
                      className="mt-2 flex flex-col gap-2 border-t border-border-subtle/70 pt-2"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <div className="flex flex-col gap-1">
                        <span className="text-[10px] font-medium text-ink-subtle">
                          {t("gridMode.rowNamesLabel")}
                        </span>
                        <div className="flex flex-wrap items-center gap-1">
                          {rowLabels.map((lbl, idx) => (
                            <InlineLabelChip
                              key={`row-lbl-${idx}`}
                              value={lbl}
                              readOnly={readOnly}
                              ariaLabel={`Rename row ${idx + 1}`}
                              onCommit={(nextVal) =>
                                onRenameGridLabel(page, "row", idx, nextVal)
                              }
                            />
                          ))}
                        </div>
                      </div>

                      <div className="flex flex-col gap-1">
                        <span className="text-[10px] font-medium text-ink-subtle">
                          {t("gridMode.colNamesLabel")}
                        </span>
                        <div className="flex flex-wrap items-center gap-1">
                          {colLabels.map((lbl, idx) => (
                            <InlineLabelChip
                              key={`col-lbl-${idx}`}
                              value={lbl}
                              readOnly={readOnly}
                              ariaLabel={`Rename column ${idx + 1}`}
                              onCommit={(nextVal) =>
                                onRenameGridLabel(page, "col", idx, nextVal)
                              }
                            />
                          ))}
                        </div>
                      </div>

                      <div className="flex flex-col gap-1 border-t border-border-subtle/50 pt-1.5">
                        <div className="flex flex-wrap items-center gap-1">
                          <span className="font-mono text-[10px] text-ink-subtle">
                            X ({grid.xLines.length}):
                          </span>
                          {grid.xLines.length === 0 ? (
                            <span className="font-mono text-[10px] text-ink-disabled">
                              —
                            </span>
                          ) : (
                            grid.xLines.map((val, idx) => (
                              <span
                                key={`x-${idx}`}
                                className="inline-flex items-center gap-0.5 rounded bg-surface-chrome px-1.5 py-0.5 font-mono text-[10px] text-ink-secondary ring-1 ring-border-subtle"
                              >
                                {Math.round(val * 100)}%
                                {!readOnly && (
                                  <button
                                    type="button"
                                    aria-label={`Remove X divider ${idx + 1}`}
                                    onClick={() =>
                                      onRemoveGridLine(page, "x", idx)
                                    }
                                    className="text-ink-subtle hover:text-rose-400"
                                  >
                                    <X className="h-2.5 w-2.5" />
                                  </button>
                                )}
                              </span>
                            ))
                          )}
                        </div>
                        <div className="flex flex-wrap items-center gap-1">
                          <span className="font-mono text-[10px] text-ink-subtle">
                            Y ({grid.yLines.length}):
                          </span>
                          {grid.yLines.length === 0 ? (
                            <span className="font-mono text-[10px] text-ink-disabled">
                              —
                            </span>
                          ) : (
                            grid.yLines.map((val, idx) => (
                              <span
                                key={`y-${idx}`}
                                className="inline-flex items-center gap-0.5 rounded bg-surface-chrome px-1.5 py-0.5 font-mono text-[10px] text-ink-secondary ring-1 ring-border-subtle"
                              >
                                {Math.round(val * 100)}%
                                {!readOnly && (
                                  <button
                                    type="button"
                                    aria-label={`Remove Y divider ${idx + 1}`}
                                    onClick={() =>
                                      onRemoveGridLine(page, "y", idx)
                                    }
                                    className="text-ink-subtle hover:text-rose-400"
                                  >
                                    <X className="h-2.5 w-2.5" />
                                  </button>
                                )}
                              </span>
                            ))
                          )}
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      {contextMenu &&
        (() => {
          const menuGrid = gridByPage.get(contextMenu.page) ?? null;
          return (
            <FloatingMenu
              x={contextMenu.x}
              y={contextMenu.y}
              role="menu"
              aria-label={t("gridMode.pageActionsAria")}
              onPointerDown={(e) => e.stopPropagation()}
              className="w-52 rounded-md border border-border-control bg-surface-raised py-1 text-xs shadow-2xl"
            >
              <button
                type="button"
                role="menuitem"
                disabled={!menuGrid}
                onClick={() => {
                  if (!menuGrid) return;
                  setContextMenu(null);
                  onCopyPageGrid(contextMenu.page);
                }}
                className={
                  menuGrid
                    ? "flex w-full items-center gap-2 px-3 py-1.5 text-left text-ink-primary hover:bg-surface-hover"
                    : "flex w-full cursor-not-allowed items-center gap-2 px-3 py-1.5 text-left text-ink-disabled"
                }
              >
                <Copy
                  className={
                    menuGrid
                      ? "h-3.5 w-3.5 shrink-0 text-ink-muted"
                      : "h-3.5 w-3.5 shrink-0 text-ink-disabled"
                  }
                />
                <span className="flex-1 truncate">{t("gridMode.copyGrid")}</span>
                <span className="font-mono text-[10px] text-ink-subtle">
                  P{contextMenu.page}
                </span>
              </button>

              {!readOnly && (
                <button
                  type="button"
                  role="menuitem"
                  disabled={!copiedGridSummary}
                  onClick={() => {
                    if (!copiedGridSummary) return;
                    setContextMenu(null);
                    onPastePageGrid(contextMenu.page);
                  }}
                  className={
                    copiedGridSummary
                      ? "flex w-full items-center gap-2 px-3 py-1.5 text-left text-blue-300 hover:bg-blue-500/15 hover:text-blue-200"
                      : "flex w-full cursor-not-allowed items-center gap-2 px-3 py-1.5 text-left text-ink-disabled"
                  }
                >
                  <ClipboardPaste className="h-3.5 w-3.5 shrink-0" />
                  <span className="flex-1 truncate">
                    {t("gridMode.pasteGrid")}
                  </span>
                  {copiedGridSummary && (
                    <span className="font-mono text-[10px] text-blue-300/80">
                      {copiedGridSummary}
                    </span>
                  )}
                </button>
              )}

              {!readOnly && menuGrid && (
                <>
                  <div className="my-1 border-t border-border-subtle" />
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setContextMenu(null);
                      onClearPageGrid(contextMenu.page);
                    }}
                    className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-rose-400 hover:bg-rose-950/60 hover:text-rose-300"
                  >
                    <Trash2 className="h-3.5 w-3.5 shrink-0" />
                    <span className="truncate">{t("gridMode.clearGrid")}</span>
                  </button>
                </>
              )}
            </FloatingMenu>
          );
        })()}
    </div>
  );
}

import { useEffect, useRef, useState } from "react";
import { type PDFDocumentProxy } from "pdfjs-dist";
import { loadDrawing2dDocument } from "../lib/drawing2dDocument";
import { ChevronLeft, FileText } from "lucide-react";
import type { DrawingAnnotsetMode, PageGridConfig } from "../types/project";
import { useI18n } from "../contexts/I18nContext";
import { usePdfDisplay } from "../contexts/PdfDisplayContext";
import {
  buildPdfCanvasFilter,
  configureLineWeightContext,
} from "../lib/pdfDisplay";
import { AnnotsetModeMenu } from "./AnnotsetModeMenu";
import { EmptyState } from "./ui/EmptyState";

export interface PagesSidebarProps {
  isActive: boolean;
  pdfBytes: Uint8Array | null;
  drawingId: string | null;
  pageCount: number;
  currentPage: number;
  activeDrawingFilename?: string;
  pageGrids?: PageGridConfig[];
  annotationCount?: number;
  openDiscussionCount?: number;
  allowedModes?: DrawingAnnotsetMode[];
  onSelectMode: (mode: DrawingAnnotsetMode) => void;
  onJumpToPage: (page: number) => void;
  onBackToDrawings?: () => void;
}

const THUMB_TARGET_WIDTH = 280;

export function PagesSidebar({
  isActive,
  pdfBytes,
  drawingId,
  pageCount,
  currentPage,
  activeDrawingFilename,
  pageGrids,
  annotationCount,
  openDiscussionCount,
  allowedModes,
  onSelectMode,
  onJumpToPage,
  onBackToDrawings,
}: PagesSidebarProps) {
  const { t } = useI18n();
  const { displaySettings } = usePdfDisplay();
  const [thumbnails, setThumbnails] = useState<Record<number, string>>({});
  const [rendering, setRendering] = useState(false);
  const itemRefs = useRef<Map<number, HTMLButtonElement>>(new Map());

  // Render page thumbnails sequentially when active and PDF bytes change
  useEffect(() => {
    if (!isActive || !pdfBytes || pdfBytes.length === 0) {
      return;
    }
    let cancelled = false;
    let pdfDoc: PDFDocumentProxy | null = null;
    setThumbnails({});
    setRendering(true);

    const run = async () => {
      try {
        const loadingTask = loadDrawing2dDocument(pdfBytes);
        pdfDoc = await loadingTask.promise;
        if (cancelled) return;
        const total = pdfDoc.numPages;

        for (let p = 1; p <= total; p += 1) {
          if (cancelled) return;
          const page = await pdfDoc.getPage(p);
          if (cancelled) return;
          const baseViewport = page.getViewport({ scale: 1 });
          const scale = Math.min(
            1.2,
            THUMB_TARGET_WIDTH / Math.max(1, baseViewport.width),
          );
          const viewport = page.getViewport({ scale });
          const canvas = document.createElement("canvas");
          canvas.width = Math.max(1, Math.floor(viewport.width));
          canvas.height = Math.max(1, Math.floor(viewport.height));
          const ctx = canvas.getContext("2d");
          if (ctx) {
            ctx.fillStyle = "#ffffff";
            ctx.fillRect(0, 0, canvas.width, canvas.height);
            configureLineWeightContext(ctx, displaySettings, 1);
            await page.render({ canvasContext: ctx, viewport, canvas }).promise;
            if (cancelled) return;
            const dataUrl = canvas.toDataURL("image/jpeg", 0.78);
            setThumbnails((prev) => ({ ...prev, [p]: dataUrl }));
          }
        }
      } catch {
        // Ignore thumbnail rendering errors on aborted/invalid docs
      } finally {
        if (!cancelled) {
          setRendering(false);
        }
        if (pdfDoc) {
          void pdfDoc.destroy();
        }
      }
    };

    void run();

    return () => {
      cancelled = true;
      if (pdfDoc) {
        void pdfDoc.destroy();
      }
    };
  }, [
    isActive,
    pdfBytes,
    drawingId,
    displaySettings.lineWeightMode,
    displaySettings.customLineWidth,
    displaySettings.highContrast,
  ]);

  // Keep active page thumbnail visible when scrolling in the viewer
  useEffect(() => {
    if (!isActive) return;
    const el = itemRefs.current.get(currentPage);
    if (el) {
      el.scrollIntoView({ block: "nearest", behavior: "smooth" });
    }
  }, [isActive, currentPage]);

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
            activeMode="pages"
            onSelectMode={onSelectMode}
            allowedModes={allowedModes}
            pageCount={pageCount}
            griddedPageCount={pageGrids?.length ?? 0}
            annotationCount={annotationCount}
            openDiscussionCount={openDiscussionCount}
          />
          <span className="rounded-full bg-surface-raised px-2 py-0.5 font-mono text-[11px] text-ink-muted">
            {pageCount}
          </span>
        </div>
        <span className="font-mono text-[10px] text-ink-subtle">
          {t("pagesMode.cleanViewBadge")}
        </span>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto p-3">
        {pages.length === 0 ? (
          <EmptyState
            size="sm"
            icon={<FileText className="h-4 w-4" />}
            title={t("pagesMode.noPages")}
          />
        ) : (
          <div className="flex flex-col gap-3">
            {pages.map((page) => {
              const isCurrent = page === currentPage;
              const thumbUrl = thumbnails[page];
              return (
                <button
                  key={page}
                  ref={(node) => {
                    if (node) itemRefs.current.set(page, node);
                    else itemRefs.current.delete(page);
                  }}
                  type="button"
                  onClick={() => onJumpToPage(page)}
                  className={`group flex flex-col overflow-hidden rounded-lg border text-left transition-colors ${
                    isCurrent
                      ? "border-blue-500 bg-blue-500/10 ring-1 ring-blue-500/40"
                      : "border-border-subtle bg-surface-canvas/60 hover:border-border-control hover:bg-surface-canvas"
                  }`}
                >
                  <div className="relative flex min-h-[132px] w-full items-center justify-center bg-neutral-900 p-2">
                    {thumbUrl ? (
                      <img
                        src={thumbUrl}
                        alt={`Page ${page}`}
                        draggable={false}
                        style={{ filter: buildPdfCanvasFilter(displaySettings) }}
                        className="max-h-[210px] w-full rounded-sm object-contain shadow-sm"
                      />
                    ) : (
                      <div className="flex h-[132px] w-full items-center justify-center rounded-sm border border-dashed border-border-subtle bg-surface-chrome/40 font-mono text-[11px] text-ink-subtle">
                        {rendering ? t("pagesMode.rendering") : `P${page}`}
                      </div>
                    )}
                  </div>
                  <div className="flex items-center justify-between border-t border-border-subtle/80 px-2.5 py-1.5">
                    <span
                      className={`font-mono text-[11px] font-medium ${
                        isCurrent ? "text-blue-300" : "text-ink-secondary"
                      }`}
                    >
                      P{page}
                    </span>
                    <span className="text-[10px] text-ink-subtle">
                      {t("pagesMode.pageLabel", { page })}
                    </span>
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}

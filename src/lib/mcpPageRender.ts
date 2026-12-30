import { GlobalWorkerOptions } from "pdfjs-dist";
import { loadDrawing2dDocument } from "./drawing2dDocument";
import pdfWorkerUrl from "pdfjs-dist/build/pdf.worker.min.mjs?url";
import {
  computeRenderedGridLines,
  computeRenderedMarkers,
  type McpRenderPageRequest,
} from "./mcp";
import { getDrawingBytes } from "./tauriApi";
import type { Dimension, PageGridConfig } from "../types/project";

export type { McpRenderPageRequest };

const MAX_CANVAS_EDGE = 4096;

export function drawAnnotsetMarkersOnCanvas(
  ctx: CanvasRenderingContext2D,
  canvasWidth: number,
  canvasHeight: number,
  dimensions: readonly Dimension[],
): number {
  const markers = computeRenderedMarkers(dimensions, canvasWidth, canvasHeight);
  const baseFontSize = Math.max(11, Math.round(Math.min(canvasWidth, canvasHeight) * 0.011));
  const strokeWidth = Math.max(1.75, baseFontSize * 0.16);

  ctx.save();
  ctx.font = `700 ${baseFontSize}px ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace`;
  ctx.textBaseline = "middle";

  for (const m of markers) {
    const padX = Math.round(baseFontSize * 0.45);
    const pillH = Math.round(baseFontSize * 1.45);
    const textW = ctx.measureText(m.label).width;
    const pillW = Math.ceil(textW + padX * 2);

    if (m.isPoint) {
      const cx = m.x + m.width / 2;
      const cy = m.y + m.height / 2;
      const radius = Math.max(4, Math.round(baseFontSize * 0.35));

      ctx.beginPath();
      ctx.arc(cx, cy, radius, 0, Math.PI * 2);
      ctx.fillStyle = m.color;
      ctx.fill();
      ctx.lineWidth = Math.max(1.5, strokeWidth * 0.75);
      ctx.strokeStyle = "#ffffff";
      ctx.stroke();

      const pillX = Math.max(2, Math.min(canvasWidth - pillW - 2, cx - pillW / 2));
      const pillY = Math.max(2, cy - radius - pillH - 3);
      ctx.fillStyle = m.color;
      ctx.fillRect(pillX, pillY, pillW, pillH);
      ctx.fillStyle = "#ffffff";
      ctx.fillText(m.label, pillX + padX, pillY + pillH / 2);
    } else {
      ctx.fillStyle = m.fillColor;
      ctx.fillRect(m.x, m.y, m.width, m.height);
      ctx.lineWidth = strokeWidth;
      ctx.strokeStyle = m.color;
      ctx.strokeRect(m.x, m.y, m.width, m.height);

      const pillX = Math.max(2, Math.min(canvasWidth - pillW - 2, m.x));
      const pillY = m.y - pillH - 2 >= 2 ? m.y - pillH - 2 : m.y + 2;
      ctx.fillStyle = m.color;
      ctx.fillRect(pillX, pillY, pillW, pillH);
      ctx.fillStyle = "#ffffff";
      ctx.fillText(m.label, pillX + padX, pillY + pillH / 2);
    }
  }

  ctx.restore();
  return markers.length;
}

export function drawPageGridOnCanvas(
  ctx: CanvasRenderingContext2D,
  canvasWidth: number,
  canvasHeight: number,
  grid: PageGridConfig,
): boolean {
  const spec = computeRenderedGridLines(grid, canvasWidth, canvasHeight);
  const baseFontSize = Math.max(11, Math.round(Math.min(canvasWidth, canvasHeight) * 0.011));
  const lineWidth = Math.max(1.25, baseFontSize * 0.11);

  ctx.save();
  ctx.strokeStyle = "rgba(217, 119, 6, 0.55)";
  ctx.lineWidth = lineWidth;
  ctx.setLineDash([Math.round(lineWidth * 4), Math.round(lineWidth * 3)]);

  ctx.strokeRect(spec.bounds.x, spec.bounds.y, spec.bounds.width, spec.bounds.height);

  for (const v of spec.verticalLines) {
    ctx.beginPath();
    ctx.moveTo(v.x, v.y1);
    ctx.lineTo(v.x, v.y2);
    ctx.stroke();
  }
  for (const h of spec.horizontalLines) {
    ctx.beginPath();
    ctx.moveTo(h.x1, h.y);
    ctx.lineTo(h.x2, h.y);
    ctx.stroke();
  }

  ctx.setLineDash([]);
  ctx.font = `700 ${baseFontSize}px ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace`;
  ctx.textBaseline = "top";
  const padX = Math.round(baseFontSize * 0.35);
  const padY = Math.round(baseFontSize * 0.2);

  for (const lbl of spec.labels) {
    const textW = ctx.measureText(lbl.zone).width;
    const boxW = Math.ceil(textW + padX * 2);
    const boxH = Math.ceil(baseFontSize + padY * 2);
    const lx = lbl.x + 4;
    const ly = lbl.y + 4;
    ctx.fillStyle = "rgba(255, 251, 235, 0.85)";
    ctx.fillRect(lx, ly, boxW, boxH);
    ctx.fillStyle = "rgba(180, 83, 9, 0.92)";
    ctx.fillText(lbl.zone, lx + padX, ly + padY);
  }

  ctx.restore();
  return true;
}

export async function renderDrawingPageToPng(
  request: McpRenderPageRequest,
): Promise<{
  pngBase64: string;
  width: number;
  height: number;
  renderedMarkerCount: number;
  renderedGrid: boolean;
}> {
  if (!GlobalWorkerOptions.workerSrc) {
    GlobalWorkerOptions.workerSrc = pdfWorkerUrl;
  }

  const pdfBytes = await getDrawingBytes(request.drawingId);
  const loadingTask = loadDrawing2dDocument(pdfBytes);
  const pdfDoc = await loadingTask.promise;

  try {
    const page = await pdfDoc.getPage(request.page);
    const baseViewport = page.getViewport({ scale: 1 });
    const requestedScale = Math.max(0.5, Math.min(4.0, request.scale || 2.0));
    const maxEdge = Math.max(baseViewport.width, baseViewport.height);
    const clampedScale =
      maxEdge * requestedScale > MAX_CANVAS_EDGE
        ? MAX_CANVAS_EDGE / maxEdge
        : requestedScale;
    const viewport = page.getViewport({ scale: clampedScale });

    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(viewport.width));
    canvas.height = Math.max(1, Math.round(viewport.height));
    const ctx = canvas.getContext("2d");
    if (!ctx) {
      throw new Error("Unable to acquire 2D canvas context for MCP page render.");
    }

    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    await page.render({
      canvas,
      canvasContext: ctx,
      viewport,
    }).promise;

    const renderedGrid = request.pageGrid
      ? drawPageGridOnCanvas(ctx, canvas.width, canvas.height, request.pageGrid)
      : false;

    const renderedMarkerCount =
      request.dimensions.length > 0
        ? drawAnnotsetMarkersOnCanvas(
            ctx,
            canvas.width,
            canvas.height,
            request.dimensions,
          )
        : 0;

    const dataUrl = canvas.toDataURL("image/png");
    const prefix = "data:image/png;base64,";
    const pngBase64 = dataUrl.startsWith(prefix)
      ? dataUrl.slice(prefix.length)
      : dataUrl;

    return {
      pngBase64,
      width: canvas.width,
      height: canvas.height,
      renderedMarkerCount,
      renderedGrid,
    };
  } finally {
    await pdfDoc.destroy();
  }
}

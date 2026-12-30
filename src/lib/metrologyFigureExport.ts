import { GlobalWorkerOptions } from "pdfjs-dist";
import { loadDrawing2dDocument } from "./drawing2dDocument";
import pdfWorkerUrl from "pdfjs-dist/build/pdf.worker.min.mjs?url";
import type { MetrologyFigure } from "../types/project";
import { isValidMetrologyFigureFrame } from "./metrologyGeometry";
import { getOrLoadCachedPdfDoc } from "./metrologyPdfCache";
import {
  exportBinaryFile,
  getDrawingBytes,
  getProjectAssetBytes,
  isTauriRuntime,
  pickSaveImageFile,
} from "./tauriApi";

if (!GlobalWorkerOptions.workerSrc) {
  GlobalWorkerOptions.workerSrc = pdfWorkerUrl;
}

const MAX_EXPORT_EDGE = 2400;

function canvasToPngBlob(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (blob) {
        resolve(blob);
      } else {
        reject(new Error("Failed to encode PNG image."));
      }
    }, "image/png");
  });
}

function loadHtmlImageFromBlob(blob: Blob): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(blob);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error("Failed to decode image."));
    };
    img.src = url;
  });
}

export async function renderMetrologyFigureToPngBlob(
  figure: MetrologyFigure,
): Promise<Blob> {
  if (figure.sourceKind === "image") {
    if (!figure.assetId) {
      throw new Error("Missing image asset ID.");
    }
    const bytes = await getProjectAssetBytes(figure.assetId);
    const copy = new Uint8Array(bytes.byteLength);
    copy.set(bytes);
    const rawBlob = new Blob([copy.buffer]);
    const img = await loadHtmlImageFromBlob(rawBlob);
    const w = Math.max(1, img.naturalWidth || img.width || 1);
    const h = Math.max(1, img.naturalHeight || img.height || 1);
    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Failed to acquire 2D canvas context.");
    ctx.drawImage(img, 0, 0, w, h);
    return canvasToPngBlob(canvas);
  }

  if (!figure.drawingId) {
    throw new Error("Missing drawing ID for PDF figure.");
  }
  const drawingId = figure.drawingId;
  const doc = await getOrLoadCachedPdfDoc(drawingId, () =>
    getDrawingBytes(drawingId).then((bytes) =>
      loadDrawing2dDocument(bytes).promise,
    ),
  );
  const pageNum = Math.max(1, Math.min(doc.numPages, figure.page ?? 1));
  const page = await doc.getPage(pageNum);
  const baseVp = page.getViewport({ scale: 1 });
  const targetScale = Math.min(
    2.5,
    MAX_EXPORT_EDGE / Math.max(1, baseVp.width, baseVp.height),
  );
  const vp = page.getViewport({ scale: targetScale });

  const fullCanvas = document.createElement("canvas");
  fullCanvas.width = Math.max(1, Math.round(vp.width));
  fullCanvas.height = Math.max(1, Math.round(vp.height));
  const fullCtx = fullCanvas.getContext("2d");
  if (!fullCtx) throw new Error("Failed to acquire 2D canvas context.");
  fullCtx.fillStyle = "#ffffff";
  fullCtx.fillRect(0, 0, fullCanvas.width, fullCanvas.height);

  await page.render({
    canvasContext: fullCtx,
    canvas: fullCanvas,
    viewport: vp,
  }).promise;

  const frame = figure.view.frame;
  if (!isValidMetrologyFigureFrame(frame)) {
    return canvasToPngBlob(fullCanvas);
  }

  const x0 = Math.max(0, Math.min(1, frame.x0));
  const y0 = Math.max(0, Math.min(1, frame.y0));
  const x1 = Math.max(x0, Math.min(1, frame.x1));
  const y1 = Math.max(y0, Math.min(1, frame.y1));
  if (x1 - x0 < 0.01 || y1 - y0 < 0.01) {
    return canvasToPngBlob(fullCanvas);
  }

  const sx = Math.floor(x0 * fullCanvas.width);
  const sy = Math.floor(y0 * fullCanvas.height);
  const sw = Math.max(1, Math.round((x1 - x0) * fullCanvas.width));
  const sh = Math.max(1, Math.round((y1 - y0) * fullCanvas.height));

  const cropCanvas = document.createElement("canvas");
  cropCanvas.width = sw;
  cropCanvas.height = sh;
  const cropCtx = cropCanvas.getContext("2d");
  if (!cropCtx) throw new Error("Failed to acquire crop canvas context.");
  cropCtx.drawImage(fullCanvas, sx, sy, sw, sh, 0, 0, sw, sh);
  return canvasToPngBlob(cropCanvas);
}

export async function copyBlobToClipboard(blob: Blob): Promise<void> {
  if (
    typeof navigator === "undefined" ||
    !navigator.clipboard ||
    typeof navigator.clipboard.write !== "function" ||
    typeof ClipboardItem === "undefined"
  ) {
    throw new Error("Clipboard image write is not supported in this environment.");
  }
  await navigator.clipboard.write([
    new ClipboardItem({
      "image/png": blob,
    }),
  ]);
}

export async function savePngBlobToDisk(
  blob: Blob,
  defaultFilename: string,
  dialogTitle?: string,
): Promise<boolean> {
  const safeName = (defaultFilename.trim() || "figure").replace(
    /[/\\?%*:|"<>]/g,
    "_",
  );
  if (isTauriRuntime()) {
    const targetPath = await pickSaveImageFile(safeName, {
      title: dialogTitle,
    });
    if (!targetPath) return false;
    const buf = await blob.arrayBuffer();
    await exportBinaryFile(targetPath, new Uint8Array(buf));
    return true;
  }

  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = safeName.toLowerCase().endsWith(".png")
    ? safeName
    : `${safeName}.png`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
  return true;
}

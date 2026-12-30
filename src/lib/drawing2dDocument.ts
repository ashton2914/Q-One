import * as pdfjsLib from "pdfjs-dist";
import type { PDFDocumentProxy } from "pdfjs-dist";
import { createDxfDocumentHandle, isDxfBytes } from "./dxfDocument";

export { isDxfBytes as is2dDrawingDxf };

export interface Drawing2dLoadingTask {
  promise: Promise<PDFDocumentProxy>;
  destroy: () => Promise<void>;
}

/**
 * Unified native 2D drawing loader.
 * - For ASCII `.dxf` bytes: parses and renders natively via Canvas2D (`dxfDocument.ts`).
 * - For `.pdf` bytes: loads natively via `pdfjs-dist`.
 */
export function loadDrawing2dDocument(bytes: Uint8Array): Drawing2dLoadingTask {
  if (isDxfBytes(bytes)) {
    const doc = createDxfDocumentHandle(bytes);
    return {
      promise: Promise.resolve(doc),
      destroy: () => doc.destroy(),
    };
  }
  const task = pdfjsLib.getDocument({ data: bytes.slice() });
  return {
    promise: task.promise,
    destroy: () => task.destroy(),
  };
}

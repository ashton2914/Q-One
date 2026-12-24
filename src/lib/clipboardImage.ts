export const SUPPORTED_CLIPBOARD_IMAGE_TYPES = [
  "image/png",
  "image/jpeg",
  "image/webp",
  "image/gif",
] as const;

export interface ClipboardItemLike {
  types: readonly string[];
  getType: (type: string) => Promise<Blob>;
}

export interface ClipboardReaderLike {
  read?: () => Promise<Iterable<ClipboardItemLike>>;
}

export type ClipboardImageReadResult =
  | { ok: true; file: File }
  | { ok: false; reason: "unsupported" | "empty" | "permission" };

export function mimeTypeToExtension(mimeType: string): string {
  const normalized = mimeType.trim().toLowerCase();
  if (normalized === "image/jpeg" || normalized === "image/jpg") return "jpg";
  if (normalized === "image/webp") return "webp";
  if (normalized === "image/gif") return "gif";
  return "png";
}

export function pickClipboardImageType(types: readonly string[]): string | null {
  for (const preferred of SUPPORTED_CLIPBOARD_IMAGE_TYPES) {
    if (types.includes(preferred)) {
      return preferred;
    }
  }
  const fallback = types.find((t) => t.toLowerCase().startsWith("image/"));
  return fallback ?? null;
}

export async function readImageFileFromClipboard(
  clipboard: ClipboardReaderLike | undefined = typeof navigator !== "undefined"
    ? navigator.clipboard
    : undefined,
): Promise<ClipboardImageReadResult> {
  if (!clipboard || typeof clipboard.read !== "function") {
    return { ok: false, reason: "unsupported" };
  }
  try {
    const items = await clipboard.read();
    for (const item of items) {
      const matchedType = pickClipboardImageType(item.types);
      if (!matchedType) continue;
      const blob = await item.getType(matchedType);
      if (blob.size <= 0) continue;
      const resolvedType = blob.type || matchedType;
      const ext = mimeTypeToExtension(resolvedType);
      return {
        ok: true,
        file: new File([blob], `clipboard-image.${ext}`, {
          type: resolvedType,
        }),
      };
    }
    return { ok: false, reason: "empty" };
  } catch (err) {
    const name = err instanceof Error ? err.name : "";
    if (name === "NotAllowedError" || name === "SecurityError") {
      return { ok: false, reason: "permission" };
    }
    return { ok: false, reason: "empty" };
  }
}

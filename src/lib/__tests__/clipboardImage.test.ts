import { describe, expect, it } from "vitest";
import {
  mimeTypeToExtension,
  pickClipboardImageType,
  readImageFileFromClipboard,
} from "../clipboardImage";

describe("clipboardImage", () => {
  it("prioritizes supported image MIME types and falls back to any image/*", () => {
    expect(pickClipboardImageType(["text/plain", "image/jpeg", "image/png"])).toBe(
      "image/png",
    );
    expect(pickClipboardImageType(["text/html", "image/bmp"])).toBe("image/bmp");
    expect(pickClipboardImageType(["text/plain", "text/html"])).toBeNull();
  });

  it("maps MIME types to file extensions", () => {
    expect(mimeTypeToExtension("image/png")).toBe("png");
    expect(mimeTypeToExtension("image/jpeg")).toBe("jpg");
    expect(mimeTypeToExtension("image/webp")).toBe("webp");
    expect(mimeTypeToExtension("image/gif")).toBe("gif");
    expect(mimeTypeToExtension("image/bmp")).toBe("png");
  });

  it("reads an image File from clipboard items", async () => {
    const payload = new Uint8Array([137, 80, 78, 71]);
    const result = await readImageFileFromClipboard({
      read: async () => [
        {
          types: ["text/plain", "image/png"],
          getType: async () => new Blob([payload], { type: "image/png" }),
        },
      ],
    });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.file.name).toBe("clipboard-image.png");
      expect(result.file.type).toBe("image/png");
      expect(new Uint8Array(await result.file.arrayBuffer())).toEqual(payload);
    }
  });

  it("reports empty, unsupported, and permission errors cleanly", async () => {
    expect(await readImageFileFromClipboard(undefined)).toEqual({
      ok: false,
      reason: "unsupported",
    });

    expect(
      await readImageFileFromClipboard({
        read: async () => [
          {
            types: ["text/plain"],
            getType: async () => new Blob(["hello"], { type: "text/plain" }),
          },
        ],
      }),
    ).toEqual({
      ok: false,
      reason: "empty",
    });

    const denied = new Error("Clipboard read denied");
    denied.name = "NotAllowedError";
    expect(
      await readImageFileFromClipboard({
        read: async () => {
          throw denied;
        },
      }),
    ).toEqual({
      ok: false,
      reason: "permission",
    });
  });
});

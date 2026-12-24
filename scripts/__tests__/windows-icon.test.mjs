import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import { describe, expect, it } from "vitest";

const ICONS_DIR = path.resolve(process.cwd(), "src-tauri/icons");

function paethPredictor(a, b, c) {
  const p = a + b - c;
  const pa = Math.abs(p - a);
  const pb = Math.abs(p - b);
  const pc = Math.abs(p - c);
  if (pa <= pb && pa <= pc) return a;
  if (pb <= pc) return b;
  return c;
}

/**
 * Decode an 8-bit RGBA/RGB PNG buffer and return its width, height, and
 * non-transparent bounding box (pixels with alpha > 0).
 */
function measurePngFill(buf) {
  const pngSig = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  if (!buf.subarray(0, 8).equals(pngSig)) {
    throw new Error("Expected PNG data");
  }

  let width = 0;
  let height = 0;
  let bitDepth = 0;
  let colorType = 0;
  const idatChunks = [];

  let offset = 8;
  while (offset < buf.length) {
    const length = buf.readUInt32BE(offset);
    const type = buf.subarray(offset + 4, offset + 8).toString("ascii");
    const data = buf.subarray(offset + 8, offset + 8 + length);
    offset += 12 + length;

    if (type === "IHDR") {
      width = data.readUInt32BE(0);
      height = data.readUInt32BE(4);
      bitDepth = data[8];
      colorType = data[9];
    } else if (type === "IDAT") {
      idatChunks.push(data);
    } else if (type === "IEND") {
      break;
    }
  }

  if (bitDepth !== 8 || (colorType !== 6 && colorType !== 2)) {
    throw new Error(`Unsupported PNG format: bitDepth=${bitDepth}, colorType=${colorType}`);
  }

  if (colorType === 2) {
    // Opaque RGB has no alpha channel: full canvas is opaque.
    return { width, height, fillWidthRatio: 1, fillHeightRatio: 1 };
  }

  const bpp = 4;
  const stride = width * bpp;
  const raw = zlib.inflateSync(Buffer.concat(idatChunks));
  const recon = Buffer.alloc(height * stride);

  let minX = width;
  let minY = height;
  let maxX = -1;
  let maxY = -1;

  for (let y = 0; y < height; y++) {
    const filter = raw[y * (stride + 1)];
    const srcRow = y * (stride + 1) + 1;
    const dstRow = y * stride;

    for (let i = 0; i < stride; i++) {
      const xByte = raw[srcRow + i];
      const a = i >= bpp ? recon[dstRow + i - bpp] : 0;
      const b = y > 0 ? recon[dstRow - stride + i] : 0;
      const c = i >= bpp && y > 0 ? recon[dstRow - stride + i - bpp] : 0;

      let val = xByte;
      if (filter === 1) val = (xByte + a) & 0xff;
      else if (filter === 2) val = (xByte + b) & 0xff;
      else if (filter === 3) val = (xByte + ((a + b) >> 1)) & 0xff;
      else if (filter === 4) val = (xByte + paethPredictor(a, b, c)) & 0xff;
      else if (filter !== 0) throw new Error(`Unknown PNG filter: ${filter}`);

      recon[dstRow + i] = val;
    }

    for (let x = 0; x < width; x++) {
      const alpha = recon[dstRow + x * bpp + 3];
      if (alpha > 0) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }

  if (maxX < minX || maxY < minY) {
    return { width, height, fillWidthRatio: 0, fillHeightRatio: 0 };
  }

  return {
    width,
    height,
    fillWidthRatio: (maxX - minX + 1) / width,
    fillHeightRatio: (maxY - minY + 1) / height,
  };
}

function parseIcoEntries(icoBuf) {
  const type = icoBuf.readUInt16LE(2);
  const count = icoBuf.readUInt16LE(4);
  expect(type).toBe(1);

  const entries = [];
  for (let i = 0; i < count; i++) {
    const base = 6 + i * 16;
    const width = icoBuf[base] === 0 ? 256 : icoBuf[base];
    const height = icoBuf[base + 1] === 0 ? 256 : icoBuf[base + 1];
    const size = icoBuf.readUInt32LE(base + 8);
    const offset = icoBuf.readUInt32LE(base + 12);
    entries.push({
      width,
      height,
      data: icoBuf.subarray(offset, offset + size),
    });
  }
  return entries;
}

describe("Windows application icon sizing (#41)", () => {
  it("keeps macOS HIG-padded SVG source separate from full-bleed Windows SVG source", () => {
    const macSvg = fs.readFileSync(path.join(ICONS_DIR, "q-one-icon.svg"), "utf8");
    const winSvg = fs.readFileSync(path.join(ICONS_DIR, "q-one-icon-windows.svg"), "utf8");

    expect(macSvg).toContain('x="100" y="100" width="824" height="824"');
    expect(winSvg).toContain('x="0" y="0" width="1024" height="1024"');
  });

  it("embeds full-bleed Windows icon frames in icon.ico without macOS Dock padding", () => {
    const icoBuf = fs.readFileSync(path.join(ICONS_DIR, "icon.ico"));
    const entries = parseIcoEntries(icoBuf);
    const sizes = entries.map((e) => e.width).sort((a, b) => a - b);

    expect(sizes).toEqual(expect.arrayContaining([16, 24, 32, 48, 64, 256]));

    for (const entry of entries) {
      const { fillWidthRatio, fillHeightRatio } = measurePngFill(entry.data);
      expect(fillWidthRatio, `ICO ${entry.width}x${entry.height} width fill`).toBeGreaterThanOrEqual(0.95);
      expect(fillHeightRatio, `ICO ${entry.width}x${entry.height} height fill`).toBeGreaterThanOrEqual(0.95);
    }
  });

  it("uses full-bleed framing for Windows tile and runtime PNG icons", () => {
    const pngFiles = [
      "32x32.png",
      "64x64.png",
      "128x128.png",
      "128x128@2x.png",
      "icon.png",
      "Square44x44Logo.png",
      "Square150x150Logo.png",
      "Square310x310Logo.png",
      "StoreLogo.png",
    ];

    for (const file of pngFiles) {
      const buf = fs.readFileSync(path.join(ICONS_DIR, file));
      const { fillWidthRatio, fillHeightRatio } = measurePngFill(buf);
      expect(fillWidthRatio, `${file} width fill`).toBeGreaterThanOrEqual(0.95);
      expect(fillHeightRatio, `${file} height fill`).toBeGreaterThanOrEqual(0.95);
    }
  });

  it("preserves macOS icon.icns bundle asset", () => {
    const icnsPath = path.join(ICONS_DIR, "icon.icns");
    expect(fs.existsSync(icnsPath)).toBe(true);
    const icnsBuf = fs.readFileSync(icnsPath);
    expect(icnsBuf.subarray(0, 4).toString("ascii")).toBe("icns");
  });
});

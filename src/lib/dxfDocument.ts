import type { PDFDocumentProxy } from "pdfjs-dist";

const MAX_INSERT_DEPTH = 16;

interface Rgb {
  r: number;
  g: number;
  b: number;
}

interface Affine2D {
  a: number;
  b: number;
  c: number;
  d: number;
  e: number;
  f: number;
}

function affineIdentity(): Affine2D {
  return { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 };
}

function affineApply(m: Affine2D, x: number, y: number): [number, number] {
  return [m.a * x + m.c * y + m.e, m.b * x + m.d * y + m.f];
}

function affineMul(m1: Affine2D, m2: Affine2D): Affine2D {
  return {
    a: m1.a * m2.a + m1.c * m2.b,
    b: m1.b * m2.a + m1.d * m2.b,
    c: m1.a * m2.c + m1.c * m2.d,
    d: m1.b * m2.c + m1.d * m2.d,
    e: m1.a * m2.e + m1.c * m2.f + m1.e,
    f: m1.b * m2.e + m1.d * m2.f + m1.f,
  };
}

function affineFromInsert(
  tx: number,
  ty: number,
  sx: number,
  sy: number,
  rotDeg: number,
  bx: number,
  by: number,
): Affine2D {
  const rad = (rotDeg * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  const tPos: Affine2D = { a: 1, b: 0, c: 0, d: 1, e: tx, f: ty };
  const rot: Affine2D = { a: cos, b: sin, c: -sin, d: cos, e: 0, f: 0 };
  const scale: Affine2D = { a: sx, b: 0, c: 0, d: sy, e: 0, f: 0 };
  const tBase: Affine2D = { a: 1, b: 0, c: 0, d: 1, e: -bx, f: -by };
  return affineMul(affineMul(affineMul(tPos, rot), scale), tBase);
}

interface LayerInfo {
  color: Rgb;
  visible: boolean;
}

interface StyleInfo {
  fontName: string;
  widthFactor: number;
  isGdt: boolean;
}

const GDT_SHX_MAP: Record<string, string> = {
  "`": "±",
  "~": "°",
  n: "Ø",
  q: "℄",
  j: "⌖",
  d: "⌓",
  c: "⏥",
  u: "⏤",
  a: "∠",
  b: "⊥",
  e: "○",
  f: "∥",
  g: "⌭",
  h: "↗",
  i: "⌯",
  k: "⌒",
  l: "Ⓛ",
  m: "Ⓜ",
  o: "□",
  p: "Ⓟ",
  r: "◎",
  s: "Ⓢ",
  t: "⌰",
  v: "⌴",
  w: "⌵",
  x: "↧",
  y: "⌳",
  z: "∠",
};

function extractTopLevelWidthFactor(raw: string): number | undefined {
  let depth = 0;
  for (let i = 0; i < raw.length; i++) {
    const ch = raw[i];
    if (ch === "{") {
      depth++;
    } else if (ch === "}") {
      depth = Math.max(0, depth - 1);
    } else if (depth === 0 && ch === "\\" && i + 1 < raw.length && (raw[i + 1] === "W" || raw[i + 1] === "w")) {
      const end = raw.indexOf(";", i + 2);
      if (end > i + 2) {
        const val = Number.parseFloat(raw.slice(i + 2, end));
        if (Number.isFinite(val) && val >= 0.2 && val <= 3.0) {
          return val;
        }
        i = end;
      }
    }
  }
  return undefined;
}

interface DxfEntity {
  kind: string;
  pairs: Array<[number, string]>;
}

interface BlockDef {
  baseX: number;
  baseY: number;
  entities: DxfEntity[];
}

export type DxfDrawCmd =
  | {
      kind: "polyline";
      color: Rgb;
      points: Array<[number, number]>;
      closed: boolean;
    }
  | {
      kind: "fill";
      color: Rgb;
      loops: Array<Array<[number, number]>>;
    }
  | {
      kind: "circle";
      color: Rgb;
      cx: number;
      cy: number;
      r: number;
    }
  | {
      kind: "image";
      x: number;
      y: number;
      ux: number;
      uy: number;
      vx: number;
      vy: number;
      pixelW: number;
      pixelH: number;
      dataUrl: string;
    }
  | {
      kind: "text";
      color: Rgb;
      x: number;
      y: number;
      height: number;
      dirX: number;
      dirY: number;
      text: string;
      align?: "left" | "center" | "right";
      baseline?: "top" | "middle" | "alphabetic" | "bottom";
      widthFactor?: number;
      maxWidth?: number;
    };

export interface DxfViewportClip {
  clipRect: DxfBounds2D;
  commands: DxfDrawCmd[];
}

export interface ParsedDxfPage {
  name: string;
  commands: DxfDrawCmd[];
  viewports: DxfViewportClip[];
  bbox: { minX: number; minY: number; maxX: number; maxY: number };
  pageWidth: number;
  pageHeight: number;
  scale: number;
  offsetX: number;
  offsetY: number;
}

export interface ParsedDxfDocument {
  pages: ParsedDxfPage[];
  commands: DxfDrawCmd[];
  bbox: { minX: number; minY: number; maxX: number; maxY: number };
  pageWidth: number;
  pageHeight: number;
  scale: number;
  offsetX: number;
  offsetY: number;
}

const DEFAULT_INK: Rgb = { r: 20, g: 20, b: 20 };

function aciToRgb(aciRaw: number): Rgb {
  const aci = Math.abs(aciRaw);
  switch (aci) {
    case 1:
      return { r: 217, g: 31, b: 31 };
    case 2:
      return { r: 191, g: 148, b: 5 };
    case 3:
      return { r: 20, g: 158, b: 46 };
    case 4:
      return { r: 10, g: 148, b: 166 };
    case 5:
      return { r: 26, g: 77, b: 209 };
    case 6:
      return { r: 184, g: 31, b: 173 };
    case 7:
      return DEFAULT_INK;
    case 8:
      return { r: 115, g: 115, b: 115 };
    case 9:
      return { r: 158, g: 158, b: 158 };
    default:
      if (aci >= 250 && aci <= 255) return { r: 46, g: 46, b: 46 };
      return { r: 31, g: 31, b: 31 };
  }
}

function truecolorToRgb(val: number): Rgb {
  const r = (val >> 16) & 0xff;
  const g = (val >> 8) & 0xff;
  const b = val & 0xff;
  if (r > 230 && g > 230 && b > 230) return DEFAULT_INK;
  return { r, g, b };
}

function rgbCss(c: Rgb): string {
  return `rgb(${c.r}, ${c.g}, ${c.b})`;
}

/**
 * Detects whether raw bytes represent an ASCII DXF drawing (never a PDF).
 */
export function isDxfBytes(bytes: Uint8Array): boolean {
  if (bytes.byteLength < 12) return false;
  // Fast reject PDF magic header
  if (
    bytes[0] === 0x25 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x44 &&
    bytes[3] === 0x46 &&
    bytes[4] === 0x2d
  ) {
    return false;
  }
  const sampleLen = Math.min(bytes.byteLength, 4096);
  const sample = new TextDecoder("latin1").decode(bytes.subarray(0, sampleLen));
  if (sample.startsWith("AutoCAD Binary DXF")) return false;
  const upper = sample.toUpperCase();
  return upper.includes("SECTION") && (upper.includes("HEADER") || upper.includes("TABLES") || upper.includes("ENTITIES") || upper.includes("BLOCKS") || upper.includes("CLASSES"));
}

function decodeDxfBytes(bytes: Uint8Array): string {
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    try {
      return new TextDecoder("gbk").decode(bytes);
    } catch {
      return new TextDecoder("windows-1252").decode(bytes);
    }
  }
}

export function decodeDxfText(raw: string, isGdtStyle = false): string {
  const replaced = raw
    .replace(/\\U\+([0-9a-fA-F]{4})/g, (_, hex: string) =>
      String.fromCharCode(Number.parseInt(hex, 16)),
    )
    .replace(/%%[cC]/g, "Ø")
    .replace(/%%[pP]/g, "±")
    .replace(/%%[dD]/g, "°")
    .replace(/%%[uU]/g, "")
    .replace(/\\[pP]/g, "\n");

  let out = "";
  const gdtStack: boolean[] = [];
  let inGdt = isGdtStyle;
  for (let i = 0; i < replaced.length; ) {
    const ch = replaced[i];
    if (ch === "{") {
      gdtStack.push(inGdt);
      i++;
      continue;
    }
    if (ch === "}") {
      inGdt = gdtStack.length > 0 ? (gdtStack.pop() ?? isGdtStyle) : isGdtStyle;
      i++;
      continue;
    }
    if (ch === "\\" && i + 1 < replaced.length) {
      const next = replaced[i + 1];
      if (next === "f" || next === "F") {
        i += 2;
        const end = replaced.indexOf(";", i);
        const spec = end >= 0 ? replaced.slice(i, end) : replaced.slice(i);
        i = end >= 0 ? end + 1 : replaced.length;
        const fontBase = spec
          .split("|")[0]
          .trim()
          .toLowerCase()
          .replace(/\.shx$/i, "");
        inGdt = fontBase === "gdt";
        continue;
      }
      if (next === "S") {
        i += 2;
        const end = replaced.indexOf(";", i);
        const body = end >= 0 ? replaced.slice(i, end) : replaced.slice(i);
        i = end >= 0 ? end + 1 : replaced.length;
        if (body.includes("^")) {
          const [top, bot] = body.split("^");
          out += `${(top ?? "").trim()} ${(bot ?? "").trim()}`.trim();
        } else if (body.includes("#")) {
          const [top, bot] = body.split("#");
          out += `${(top ?? "").trim()}/${(bot ?? "").trim()}`;
        } else {
          out += body;
        }
        continue;
      }
      if ("HCWQTASLOlKoOk".includes(next)) {
        if ("LlOoKk".includes(next)) {
          i += 2;
          continue;
        }
        i += 2;
        while (i < replaced.length && replaced[i] !== ";") i++;
        if (i < replaced.length && replaced[i] === ";") i++;
        continue;
      }
      if (next === "~") {
        out += " ";
        i += 2;
        continue;
      }
      if (next === "\\") {
        out += "\\";
        i += 2;
        continue;
      }
    }
    out += inGdt && GDT_SHX_MAP[ch] ? GDT_SHX_MAP[ch] : ch;
    i++;
  }
  return out.replace(/[ \t]{2,}/g, " ");
}

function firstNum(pairs: Array<[number, string]>, code: number): number | undefined {
  for (const [c, v] of pairs) {
    if (c === code) {
      const n = Number(v);
      if (Number.isFinite(n)) return n;
    }
  }
  return undefined;
}

function firstStr(pairs: Array<[number, string]>, code: number): string | undefined {
  for (const [c, v] of pairs) {
    if (c === code) return v;
  }
  return undefined;
}

function resolveEntityColor(
  pairs: Array<[number, string]>,
  layers: Map<string, LayerInfo>,
  parentColor: Rgb,
): Rgb | null {
  const layerName = (firstStr(pairs, 8) ?? "0").toUpperCase();
  const layer = layers.get(layerName);
  if (layer && !layer.visible) return null;

  const tc = firstNum(pairs, 420);
  if (tc !== undefined) return truecolorToRgb(tc);

  const aci = firstNum(pairs, 62) ?? 256;
  if (aci < 0) return null;
  if (aci === 0) return parentColor;
  if (aci === 256) return layer ? layer.color : DEFAULT_INK;
  return aciToRgb(aci);
}

function appendBulgeSegment(
  out: Array<[number, number]>,
  p0: [number, number],
  p1: [number, number],
  bulge: number,
) {
  if (Math.abs(bulge) < 1e-6) {
    out.push(p1);
    return;
  }
  const dx = p1[0] - p0[0];
  const dy = p1[1] - p0[1];
  const chord = Math.hypot(dx, dy);
  if (chord < 1e-9) {
    out.push(p1);
    return;
  }
  const theta = 4 * Math.atan(bulge);
  const r = chord / (2 * Math.abs(Math.sin(theta / 2)));
  const mx = (p0[0] + p1[0]) * 0.5;
  const my = (p0[1] + p1[1]) * 0.5;
  const nx = -dy / chord;
  const ny = dx / chord;
  const h = r * Math.cos(theta / 2);
  const sign = bulge > 0 ? 1 : -1;
  const cx = mx + sign * h * nx;
  const cy = my + sign * h * ny;
  const a0 = Math.atan2(p0[1] - cy, p0[0] - cx);
  const steps = Math.max(4, Math.min(64, Math.ceil(Math.abs(theta) / (Math.PI / 16))));
  for (let s = 1; s <= steps; s++) {
    const a = a0 + theta * (s / steps);
    out.push([cx + r * Math.cos(a), cy + r * Math.sin(a)]);
  }
}

function collectEntities(
  entities: DxfEntity[],
  layers: Map<string, LayerInfo>,
  blocks: Map<string, BlockDef>,
  transform: Affine2D,
  parentColor: Rgb,
  depth: number,
  out: DxfDrawCmd[],
  imageDefs: Map<string, string> = new Map(),
  embeddedImages: Map<string, string> = new Map(),
  styles: Map<string, StyleInfo> = new Map(),
) {
  if (depth > MAX_INSERT_DEPTH) return;
  let idx = 0;
  while (idx < entities.length) {
    const ent = entities[idx++];
    const color = resolveEntityColor(ent.pairs, layers, parentColor);
    if (!color) {
      if (ent.kind === "POLYLINE") {
        while (idx < entities.length && entities[idx].kind !== "SEQEND") idx++;
        if (idx < entities.length) idx++;
      }
      continue;
    }

    switch (ent.kind) {
      case "LINE": {
        const x1 = firstNum(ent.pairs, 10);
        const y1 = firstNum(ent.pairs, 20);
        const x2 = firstNum(ent.pairs, 11);
        const y2 = firstNum(ent.pairs, 21);
        if (x1 !== undefined && y1 !== undefined && x2 !== undefined && y2 !== undefined) {
          out.push({
            kind: "polyline",
            color,
            points: [affineApply(transform, x1, y1), affineApply(transform, x2, y2)],
            closed: false,
          });
        }
        break;
      }
      case "POINT": {
        const x = firstNum(ent.pairs, 10);
        const y = firstNum(ent.pairs, 20);
        if (x !== undefined && y !== undefined) {
          const [px, py] = affineApply(transform, x, y);
          const d = 0.5;
          out.push({ kind: "polyline", color, points: [[px - d, py], [px + d, py]], closed: false });
          out.push({ kind: "polyline", color, points: [[px, py - d], [px, py + d]], closed: false });
        }
        break;
      }
      case "CIRCLE": {
        const cx = firstNum(ent.pairs, 10);
        const cy = firstNum(ent.pairs, 20);
        const r = firstNum(ent.pairs, 40);
        if (cx !== undefined && cy !== undefined && r !== undefined && r > 0) {
          const [tcx, tcy] = affineApply(transform, cx, cy);
          const sx = Math.hypot(transform.a, transform.b);
          const sy = Math.hypot(transform.c, transform.d);
          if (Math.abs(sx - sy) < 1e-4) {
            out.push({ kind: "circle", color, cx: tcx, cy: tcy, r: r * sx });
          } else {
            const steps = 48;
            const pts: Array<[number, number]> = [];
            for (let s = 0; s < steps; s++) {
              const a = (2 * Math.PI * s) / steps;
              pts.push(affineApply(transform, cx + r * Math.cos(a), cy + r * Math.sin(a)));
            }
            out.push({ kind: "polyline", color, points: pts, closed: true });
          }
        }
        break;
      }
      case "ARC": {
        const cx = firstNum(ent.pairs, 10);
        const cy = firstNum(ent.pairs, 20);
        const r = firstNum(ent.pairs, 40);
        const a0 = firstNum(ent.pairs, 50);
        const a1 = firstNum(ent.pairs, 51);
        if (
          cx !== undefined &&
          cy !== undefined &&
          r !== undefined &&
          a0 !== undefined &&
          a1 !== undefined
        ) {
          let sweep = a1 - a0;
          while (sweep <= 0) sweep += 360;
          const steps = Math.max(8, Math.min(96, Math.ceil(sweep / 7.5)));
          const pts: Array<[number, number]> = [];
          for (let s = 0; s <= steps; s++) {
            const rad = ((a0 + sweep * (s / steps)) * Math.PI) / 180;
            pts.push(affineApply(transform, cx + r * Math.cos(rad), cy + r * Math.sin(rad)));
          }
          out.push({ kind: "polyline", color, points: pts, closed: false });
        }
        break;
      }
      case "ELLIPSE": {
        const cx = firstNum(ent.pairs, 10);
        const cy = firstNum(ent.pairs, 20);
        const mx = firstNum(ent.pairs, 11);
        const my = firstNum(ent.pairs, 21);
        const ratio = firstNum(ent.pairs, 40);
        if (
          cx !== undefined &&
          cy !== undefined &&
          mx !== undefined &&
          my !== undefined &&
          ratio !== undefined
        ) {
          const t0 = firstNum(ent.pairs, 41) ?? 0;
          let t1 = firstNum(ent.pairs, 42) ?? 2 * Math.PI;
          if (t1 <= t0) t1 += 2 * Math.PI;
          const sweep = t1 - t0;
          const closed = Math.abs(sweep - 2 * Math.PI) < 1e-4;
          const steps = Math.max(12, Math.min(96, Math.ceil(sweep / (Math.PI / 24))));
          const minX = -my * ratio;
          const minY = mx * ratio;
          const pts: Array<[number, number]> = [];
          const end = closed ? steps : steps + 1;
          for (let s = 0; s < end; s++) {
            const t = t0 + sweep * (s / steps);
            pts.push(
              affineApply(
                transform,
                cx + mx * Math.cos(t) + minX * Math.sin(t),
                cy + my * Math.cos(t) + minY * Math.sin(t),
              ),
            );
          }
          out.push({ kind: "polyline", color, points: pts, closed });
        }
        break;
      }
      case "LWPOLYLINE": {
        const closed = ((firstNum(ent.pairs, 70) ?? 0) & 1) !== 0;
        const verts: Array<[number, number, number]> = [];
        let curX: number | undefined;
        let curY: number | undefined;
        let curB = 0;
        for (const [c, v] of ent.pairs) {
          if (c === 10) {
            if (curX !== undefined && curY !== undefined) {
              verts.push([curX, curY, curB]);
              curB = 0;
            }
            const n = Number(v);
            curX = Number.isFinite(n) ? n : undefined;
          } else if (c === 20) {
            const n = Number(v);
            curY = Number.isFinite(n) ? n : undefined;
          } else if (c === 42) {
            const n = Number(v);
            curB = Number.isFinite(n) ? n : 0;
          }
        }
        if (curX !== undefined && curY !== undefined) verts.push([curX, curY, curB]);
        if (verts.length >= 2) {
          const pts: Array<[number, number]> = [affineApply(transform, verts[0][0], verts[0][1])];
          const segCount = closed ? verts.length : verts.length - 1;
          for (let s = 0; s < segCount; s++) {
            const v0 = verts[s];
            const v1 = verts[(s + 1) % verts.length];
            appendBulgeSegment(
              pts,
              affineApply(transform, v0[0], v0[1]),
              affineApply(transform, v1[0], v1[1]),
              v0[2],
            );
          }
          out.push({ kind: "polyline", color, points: pts, closed });
        }
        break;
      }
      case "POLYLINE": {
        const closed = ((firstNum(ent.pairs, 70) ?? 0) & 1) !== 0;
        const verts: Array<[number, number, number]> = [];
        while (idx < entities.length) {
          const sub = entities[idx++];
          if (sub.kind === "SEQEND") break;
          if (sub.kind === "VERTEX") {
            const vx = firstNum(sub.pairs, 10);
            const vy = firstNum(sub.pairs, 20);
            if (vx !== undefined && vy !== undefined) {
              verts.push([vx, vy, firstNum(sub.pairs, 42) ?? 0]);
            }
          }
        }
        if (verts.length >= 2) {
          const pts: Array<[number, number]> = [affineApply(transform, verts[0][0], verts[0][1])];
          const segCount = closed ? verts.length : verts.length - 1;
          for (let s = 0; s < segCount; s++) {
            const v0 = verts[s];
            const v1 = verts[(s + 1) % verts.length];
            appendBulgeSegment(
              pts,
              affineApply(transform, v0[0], v0[1]),
              affineApply(transform, v1[0], v1[1]),
              v0[2],
            );
          }
          out.push({ kind: "polyline", color, points: pts, closed });
        }
        break;
      }
      case "SPLINE": {
        const fitPts: Array<[number, number]> = [];
        const ctrlPts: Array<[number, number]> = [];
        let fx: number | undefined;
        let cx: number | undefined;
        for (const [c, v] of ent.pairs) {
          const n = Number(v);
          if (!Number.isFinite(n)) continue;
          if (c === 11) fx = n;
          else if (c === 21 && fx !== undefined) {
            fitPts.push(affineApply(transform, fx, n));
            fx = undefined;
          } else if (c === 10) cx = n;
          else if (c === 20 && cx !== undefined) {
            ctrlPts.push(affineApply(transform, cx, n));
            cx = undefined;
          }
        }
        const pts = fitPts.length >= 2 ? fitPts : ctrlPts;
        if (pts.length >= 2) {
          out.push({ kind: "polyline", color, points: pts, closed: false });
        }
        break;
      }
      case "SOLID":
      case "TRACE":
      case "3DFACE": {
        const pts: Array<[number, number]> = [];
        for (const [xc, yc] of [
          [10, 20],
          [11, 21],
          [13, 23],
          [12, 22],
        ] as const) {
          const x = firstNum(ent.pairs, xc);
          const y = firstNum(ent.pairs, yc);
          if (x !== undefined && y !== undefined) pts.push(affineApply(transform, x, y));
        }
        if (pts.length >= 3) {
          out.push({ kind: "polyline", color, points: pts, closed: true });
        }
        break;
      }
      case "TEXT":
      case "ATTRIB": {
        const x10 = firstNum(ent.pairs, 10);
        const y20 = firstNum(ent.pairs, 20);
        const raw = firstStr(ent.pairs, 1);
        if (x10 !== undefined && y20 !== undefined && raw !== undefined) {
          const styleName = (firstStr(ent.pairs, 7) ?? "STANDARD").toUpperCase();
          const style = styles.get(styleName);
          const text = decodeDxfText(raw, style?.isGdt ?? false).trim();
          if (text) {
            const h = Math.max(0.1, firstNum(ent.pairs, 40) ?? 2.5);
            const hAlign = Math.floor(firstNum(ent.pairs, 72) ?? 0);
            const vAlign = Math.floor(firstNum(ent.pairs, 73) ?? 0);
            const widthFactor = Math.max(
              0.3,
              Math.min(3.0, firstNum(ent.pairs, 41) ?? style?.widthFactor ?? 1.0),
            );
            const x11 = firstNum(ent.pairs, 11);
            const y21 = firstNum(ent.pairs, 21);
            const rotRad = ((firstNum(ent.pairs, 50) ?? 0) * Math.PI) / 180;
            const sc = Math.max(1e-6, Math.hypot(transform.a, transform.b));

            let ax = x10;
            let ay = y20;
            let ux = Math.cos(rotRad);
            let uy = Math.sin(rotRad);
            let align: "left" | "center" | "right" = "left";
            let baseline: "top" | "middle" | "alphabetic" | "bottom" = "alphabetic";
            let maxWidth: number | undefined;

            if ((hAlign === 3 || hAlign === 5) && x11 !== undefined && y21 !== undefined) {
              const spanX = x11 - x10;
              const spanY = y21 - y20;
              const dist = Math.hypot(spanX, spanY);
              if (dist > 1e-6) {
                ux = spanX / dist;
                uy = spanY / dist;
                maxWidth = dist * sc;
              }
            } else if (hAlign !== 0 || vAlign !== 0) {
              if (x11 !== undefined && y21 !== undefined) {
                ax = x11;
                ay = y21;
              }
              if (hAlign === 1 || hAlign === 4) align = "center";
              else if (hAlign === 2) align = "right";
              if (vAlign === 3) baseline = "top";
              else if (vAlign === 2) baseline = "middle";
              else if (vAlign === 1) baseline = "bottom";
              else if (hAlign === 4) baseline = "middle";
            }

            const [px, py] = affineApply(transform, ax, ay);
            const dx = transform.a * ux + transform.c * uy;
            const dy = transform.b * ux + transform.d * uy;
            out.push({
              kind: "text",
              color,
              x: px,
              y: py,
              height: h * sc,
              dirX: dx,
              dirY: dy,
              text,
              align,
              baseline,
              widthFactor,
              ...(maxWidth !== undefined ? { maxWidth } : {}),
            });
          }
        }
        break;
      }
      case "MTEXT": {
        const x = firstNum(ent.pairs, 10);
        const y = firstNum(ent.pairs, 20);
        if (x !== undefined && y !== undefined) {
          let raw = "";
          for (const [c, v] of ent.pairs) {
            if (c === 3 || c === 1) raw += v;
          }
          const styleName = (firstStr(ent.pairs, 7) ?? "STANDARD").toUpperCase();
          const style = styles.get(styleName);
          const h = Math.max(0.1, firstNum(ent.pairs, 40) ?? 2.5);
          const refWidth = firstNum(ent.pairs, 41);
          const attach = Math.floor(firstNum(ent.pairs, 71) ?? 1);
          const widthFactor = Math.max(
            0.3,
            Math.min(3.0, extractTopLevelWidthFactor(raw) ?? style?.widthFactor ?? 1.0),
          );

          const vx = firstNum(ent.pairs, 11);
          const vy = firstNum(ent.pairs, 21);
          let ux = 1;
          let uy = 0;
          if (vx !== undefined && vy !== undefined && vx * vx + vy * vy > 1e-10) {
            ux = vx;
            uy = vy;
          } else {
            const rotRad = ((firstNum(ent.pairs, 50) ?? 0) * Math.PI) / 180;
            ux = Math.cos(rotRad);
            uy = Math.sin(rotRad);
          }
          const dx = transform.a * ux + transform.c * uy;
          const dy = transform.b * ux + transform.d * uy;
          const sc = Math.max(1e-6, Math.hypot(transform.a, transform.b));
          const norm = Math.max(1e-6, Math.hypot(dx, dy));
          const nx = -dy / norm;
          const ny = dx / norm;
          const [px, py] = affineApply(transform, x, y);

          const align: "left" | "center" | "right" =
            attach === 2 || attach === 5 || attach === 8
              ? "center"
              : attach === 3 || attach === 6 || attach === 9
                ? "right"
                : "left";
          const vGroup = attach >= 7 ? "bottom" : attach >= 4 ? "middle" : "top";
          const baseline: "top" | "middle" | "bottom" = vGroup;

          const lines = decodeDxfText(raw, style?.isGdt ?? false)
            .split(/\r?\n/)
            .map((l) => l.trim())
            .filter((l) => l.length > 0);
          const lineStep = h * sc * 1.25;
          const nLines = lines.length;
          lines.forEach((text, lineIdx) => {
            let off: number;
            if (vGroup === "top") {
              off = lineIdx * lineStep;
            } else if (vGroup === "middle") {
              off = (lineIdx - (nLines - 1) * 0.5) * lineStep;
            } else {
              off = (lineIdx - (nLines - 1)) * lineStep;
            }
            out.push({
              kind: "text",
              color,
              x: px - nx * off,
              y: py - ny * off,
              height: h * sc,
              dirX: dx,
              dirY: dy,
              text,
              align,
              baseline,
              widthFactor,
              ...(refWidth !== undefined && refWidth > 0 ? { maxWidth: refWidth * sc } : {}),
            });
          });
        }
        break;
      }
      case "LEADER": {
        const verts: Array<[number, number]> = [];
        for (let i = 0; i < ent.pairs.length; i++) {
          if (ent.pairs[i][0] === 10) {
            const x = Number(ent.pairs[i][1]);
            const y =
              i + 1 < ent.pairs.length && ent.pairs[i + 1][0] === 20
                ? Number(ent.pairs[i + 1][1])
                : 0;
            if (Number.isFinite(x) && Number.isFinite(y)) {
              verts.push(affineApply(transform, x, y));
            }
          }
        }
        if (verts.length >= 2) {
          out.push({ kind: "polyline", color, points: verts, closed: false });
          const hasArrow = (firstNum(ent.pairs, 71) ?? 1) !== 0;
          if (hasArrow) {
            const [x0, y0] = verts[0];
            const [x1, y1] = verts[1];
            const dx = x1 - x0;
            const dy = y1 - y0;
            const segLen = Math.hypot(dx, dy);
            if (segLen > 1e-4) {
              const ux = dx / segLen;
              const uy = dy / segLen;
              const px = -uy;
              const py = ux;
              const scaleMag = Math.max(1e-6, Math.hypot(transform.a, transform.b));
              const rawArrow = (firstNum(ent.pairs, 40) ?? 3.0) * scaleMag;
              const arrowLen = Math.min(Math.max(0.5, rawArrow), segLen * 0.35);
              const halfW = arrowLen * 0.28;
              out.push({
                kind: "fill",
                color,
                loops: [
                  [
                    [x0, y0],
                    [x0 + ux * arrowLen + px * halfW, y0 + uy * arrowLen + py * halfW],
                    [x0 + ux * arrowLen - px * halfW, y0 + uy * arrowLen - py * halfW],
                  ],
                ],
              });
            }
          }
        }
        break;
      }
      case "IMAGE": {
        const defHandle = firstStr(ent.pairs, 340)?.toUpperCase();
        const rawFilename = defHandle ? imageDefs.get(defHandle) : undefined;
        if (rawFilename) {
          const normalized = rawFilename.replace(/\\/g, "/").toLowerCase();
          const base = normalized.split("/").pop() ?? normalized;
          const dataUrl = embeddedImages.get(normalized) ?? embeddedImages.get(base);
          if (dataUrl) {
            const ix = firstNum(ent.pairs, 10) ?? 0;
            const iy = firstNum(ent.pairs, 20) ?? 0;
            const iux = firstNum(ent.pairs, 11) ?? 1;
            const iuy = firstNum(ent.pairs, 21) ?? 0;
            const ivx = firstNum(ent.pairs, 12) ?? 0;
            const ivy = firstNum(ent.pairs, 22) ?? 1;
            const pixelW = firstNum(ent.pairs, 13) ?? 0;
            const pixelH = firstNum(ent.pairs, 23) ?? 0;
            if (pixelW > 0 && pixelH > 0) {
              const [x, y] = affineApply(transform, ix, iy);
              const ux = transform.a * iux + transform.c * iuy;
              const uy = transform.b * iux + transform.d * iuy;
              const vx = transform.a * ivx + transform.c * ivy;
              const vy = transform.b * ivx + transform.d * ivy;
              out.push({
                kind: "image",
                x,
                y,
                ux,
                uy,
                vx,
                vy,
                pixelW,
                pixelH,
                dataUrl,
              });
            }
          }
        }
        break;
      }
      case "ACAD_TABLE": {
        const name = firstStr(ent.pairs, 2)?.toUpperCase();
        const block = name ? blocks.get(name) : undefined;
        if (block) {
          const tx = firstNum(ent.pairs, 10) ?? 0;
          const ty = firstNum(ent.pairs, 20) ?? 0;
          const sx = firstNum(ent.pairs, 41) ?? 1;
          const sy = firstNum(ent.pairs, 42) ?? 1;
          const rot = firstNum(ent.pairs, 50) ?? 0;
          const local = affineFromInsert(tx, ty, sx, sy, rot, block.baseX, block.baseY);
          collectEntities(
            block.entities,
            layers,
            blocks,
            affineMul(transform, local),
            color,
            depth + 1,
            out,
            imageDefs,
            embeddedImages,
            styles,
          );
        }
        break;
      }
      case "HATCH": {
        const isSolid = (firstNum(ent.pairs, 70) ?? 0) === 1;
        const loops: Array<Array<[number, number]>> = [];
        const pairs = ent.pairs;
        let pIdx = 0;
        while (pIdx < pairs.length && pairs[pIdx][0] !== 91) pIdx++;
        if (pIdx < pairs.length) {
          const numLoops = Math.max(0, Math.floor(Number(pairs[pIdx][1]) || 0));
          pIdx++;
          for (let l = 0; l < numLoops && pIdx < pairs.length; l++) {
            while (pIdx < pairs.length && pairs[pIdx][0] !== 92) pIdx++;
            if (pIdx >= pairs.length) break;
            const pathFlags = Number.parseInt(pairs[pIdx][1], 10) || 0;
            pIdx++;
            const isPolylinePath = (pathFlags & 2) !== 0;
            const pts: Array<[number, number]> = [];
            if (isPolylinePath) {
              while (pIdx < pairs.length && pairs[pIdx][0] !== 73 && pairs[pIdx][0] !== 93) pIdx++;
              let isClosed = true;
              while (pIdx < pairs.length && pairs[pIdx][0] !== 93 && pairs[pIdx][0] !== 92) {
                if (pairs[pIdx][0] === 73) isClosed = (Number.parseInt(pairs[pIdx][1], 10) || 0) !== 0;
                pIdx++;
              }
              if (pIdx < pairs.length && pairs[pIdx][0] === 93) {
                const vCount = Math.max(0, Math.floor(Number(pairs[pIdx][1]) || 0));
                pIdx++;
                const verts: Array<{ x: number; y: number; bulge: number }> = [];
                for (let v = 0; v < vCount && pIdx < pairs.length; v++) {
                  while (pIdx < pairs.length && pairs[pIdx][0] !== 10 && pairs[pIdx][0] !== 92) pIdx++;
                  if (pIdx >= pairs.length || pairs[pIdx][0] !== 10) break;
                  const vx = Number(pairs[pIdx++][1]) || 0;
                  const vy = pIdx < pairs.length && pairs[pIdx][0] === 20 ? Number(pairs[pIdx++][1]) || 0 : 0;
                  let bulge = 0;
                  if (pIdx < pairs.length && pairs[pIdx][0] === 42) bulge = Number(pairs[pIdx++][1]) || 0;
                  verts.push({ x: vx, y: vy, bulge });
                }
                for (let v = 0; v < verts.length; v++) {
                  const cur = verts[v];
                  const next = verts[(v + 1) % verts.length];
                  pts.push(affineApply(transform, cur.x, cur.y));
                  if (Math.abs(cur.bulge) > 1e-4 && (isClosed || v + 1 < verts.length)) {
                    const segs = 8;
                    const dx = next.x - cur.x;
                    const dy = next.y - cur.y;
                    const chord = Math.hypot(dx, dy);
                    if (chord > 1e-6) {
                      const theta = 4 * Math.atan(cur.bulge);
                      const radius = chord / (2 * Math.sin(Math.abs(theta) * 0.5));
                      const sagitta = (cur.bulge * chord) * 0.5;
                      const mx = (cur.x + next.x) * 0.5;
                      const my = (cur.y + next.y) * 0.5;
                      const nx = -dy / chord;
                      const ny = dx / chord;
                      const dist = radius - Math.abs(sagitta);
                      const sign = cur.bulge >= 0 ? 1 : -1;
                      const side = Math.abs(theta) <= Math.PI ? sign : -sign;
                      const cx = mx + nx * side * dist;
                      const cy = my + ny * side * dist;
                      const a0 = Math.atan2(cur.y - cy, cur.x - cx);
                      for (let s = 1; s < segs; s++) {
                        const a = a0 + (theta * s) / segs;
                        pts.push(affineApply(transform, cx + Math.cos(a) * radius, cy + Math.sin(a) * radius));
                      }
                    }
                  }
                }
              }
            } else {
              while (pIdx < pairs.length && pairs[pIdx][0] !== 93 && pairs[pIdx][0] !== 92) pIdx++;
              if (pIdx < pairs.length && pairs[pIdx][0] === 93) {
                const eCount = Math.max(0, Math.floor(Number(pairs[pIdx][1]) || 0));
                pIdx++;
                for (let e = 0; e < eCount && pIdx < pairs.length; e++) {
                  while (pIdx < pairs.length && pairs[pIdx][0] !== 72 && pairs[pIdx][0] !== 92) pIdx++;
                  if (pIdx >= pairs.length || pairs[pIdx][0] !== 72) break;
                  const edgeType = Number.parseInt(pairs[pIdx++][1], 10) || 0;
                  if (edgeType === 1) {
                    let x0 = 0, y0 = 0, x1 = 0, y1 = 0;
                    while (pIdx < pairs.length && ![72, 92, 97, 98].includes(pairs[pIdx][0])) {
                      const [ec, ev] = pairs[pIdx++];
                      if (ec === 10) x0 = Number(ev) || 0;
                      else if (ec === 20) y0 = Number(ev) || 0;
                      else if (ec === 11) x1 = Number(ev) || 0;
                      else if (ec === 21) y1 = Number(ev) || 0;
                    }
                    if (pts.length === 0) pts.push(affineApply(transform, x0, y0));
                    pts.push(affineApply(transform, x1, y1));
                  } else if (edgeType === 2) {
                    let cx = 0, cy = 0, r = 0, a0 = 0, a1 = 360, ccw = 1;
                    while (pIdx < pairs.length && ![72, 92, 97, 98].includes(pairs[pIdx][0])) {
                      const [ec, ev] = pairs[pIdx++];
                      if (ec === 10) cx = Number(ev) || 0;
                      else if (ec === 20) cy = Number(ev) || 0;
                      else if (ec === 40) r = Number(ev) || 0;
                      else if (ec === 50) a0 = Number(ev) || 0;
                      else if (ec === 51) a1 = Number(ev) || 0;
                      else if (ec === 73) ccw = Number.parseInt(ev, 10) || 0;
                    }
                    if (r > 1e-6) {
                      let sweep = ccw ? a1 - a0 : a0 - a1;
                      while (sweep <= 0) sweep += 360;
                      if (sweep > 360) sweep = 360;
                      const segs = Math.max(8, Math.ceil((sweep / 360) * 24));
                      for (let s = 0; s <= segs; s++) {
                        const deg = ccw ? a0 + (sweep * s) / segs : a0 - (sweep * s) / segs;
                        const rad = (deg * Math.PI) / 180;
                        pts.push(affineApply(transform, cx + Math.cos(rad) * r, cy + Math.sin(rad) * r));
                      }
                    }
                  } else if (edgeType === 3) {
                    let cx = 0, cy = 0, mx = 1, my = 0, ratio = 1, a0 = 0, a1 = 360, ccw = 1;
                    while (pIdx < pairs.length && ![72, 92, 97, 98].includes(pairs[pIdx][0])) {
                      const [ec, ev] = pairs[pIdx++];
                      if (ec === 10) cx = Number(ev) || 0;
                      else if (ec === 20) cy = Number(ev) || 0;
                      else if (ec === 11) mx = Number(ev) || 0;
                      else if (ec === 21) my = Number(ev) || 0;
                      else if (ec === 40) ratio = Number(ev) || 1;
                      else if (ec === 50) a0 = Number(ev) || 0;
                      else if (ec === 51) a1 = Number(ev) || 0;
                      else if (ec === 73) ccw = Number.parseInt(ev, 10) || 0;
                    }
                    const maj = Math.hypot(mx, my);
                    const min = maj * Math.abs(ratio);
                    if (maj > 1e-6) {
                      const rot = Math.atan2(my, mx);
                      const cr = Math.cos(rot);
                      const sr = Math.sin(rot);
                      let sweep = ccw ? a1 - a0 : a0 - a1;
                      while (sweep <= 0) sweep += 360;
                      if (sweep > 360) sweep = 360;
                      const segs = Math.max(8, Math.ceil((sweep / 360) * 24));
                      for (let s = 0; s <= segs; s++) {
                        const deg = ccw ? a0 + (sweep * s) / segs : a0 - (sweep * s) / segs;
                        const rad = (deg * Math.PI) / 180;
                        const lx = Math.cos(rad) * maj;
                        const ly = Math.sin(rad) * min;
                        pts.push(affineApply(transform, cx + lx * cr - ly * sr, cy + lx * sr + ly * cr));
                      }
                    }
                  } else {
                    while (pIdx < pairs.length && ![72, 92, 97, 98].includes(pairs[pIdx][0])) pIdx++;
                  }
                }
              }
            }
            if (pts.length >= 2) loops.push(pts);
          }
        }
        if (loops.length > 0) {
          if (isSolid) {
            out.push({ kind: "fill", color, loops });
          } else {
            for (const lp of loops) {
              out.push({ kind: "polyline", color, points: lp, closed: true });
            }
          }
        }
        break;
      }
      case "INSERT": {
        const name = firstStr(ent.pairs, 2)?.toUpperCase();
        const block = name ? blocks.get(name) : undefined;
        if (block) {
          const tx = firstNum(ent.pairs, 10) ?? 0;
          const ty = firstNum(ent.pairs, 20) ?? 0;
          const sx = firstNum(ent.pairs, 41) ?? 1;
          const sy = firstNum(ent.pairs, 42) ?? 1;
          const rot = firstNum(ent.pairs, 50) ?? 0;
          const cols = Math.max(1, Math.floor(firstNum(ent.pairs, 70) ?? 1));
          const rows = Math.max(1, Math.floor(firstNum(ent.pairs, 71) ?? 1));
          const colSp = firstNum(ent.pairs, 44) ?? 0;
          const rowSp = firstNum(ent.pairs, 45) ?? 0;
          for (let r = 0; r < rows; r++) {
            for (let c = 0; c < cols; c++) {
              const local = affineFromInsert(
                tx + c * colSp,
                ty + r * rowSp,
                sx,
                sy,
                rot,
                block.baseX,
                block.baseY,
              );
              collectEntities(
                block.entities,
                layers,
                blocks,
                affineMul(transform, local),
                color,
                depth + 1,
                out,
                imageDefs,
                embeddedImages,
                styles,
              );
            }
          }
        }
        break;
      }
      case "DIMENSION": {
        const blockName = firstStr(ent.pairs, 2)?.toUpperCase();
        const block = blockName ? blocks.get(blockName) : undefined;
        if (block) {
          collectEntities(block.entities, layers, blocks, transform, color, depth + 1, out, imageDefs, embeddedImages, styles);
          break;
        }
        const x = firstNum(ent.pairs, 11);
        const y = firstNum(ent.pairs, 21);
        const raw = firstStr(ent.pairs, 1);
        if (x !== undefined && y !== undefined && raw) {
          const text = decodeDxfText(raw).trim();
          if (text && text !== "<>") {
            const [px, py] = affineApply(transform, x, y);
            out.push({
              kind: "text",
              color,
              x: px,
              y: py,
              height: 2.5,
              dirX: transform.a,
              dirY: transform.b,
              text,
            });
          }
        }
        break;
      }
      default:
        break;
    }
  }
}

interface DxfBounds2D {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

interface DxfHeaderInfo {
  limMin?: [number, number];
  limMax?: [number, number];
  extMin?: [number, number];
  extMax?: [number, number];
  insUnits?: number;
  measurement?: number;
}

interface DxfLayoutInfo {
  name: string;
  tabOrder: number;
  blockRecordHandles?: string[];
  limits?: DxfBounds2D;
  extents?: DxfBounds2D;
  paperWidth?: number;
  paperHeight?: number;
  paperUnits?: number;
}

function affineFromViewport(
  vpCx: number,
  vpCy: number,
  vpHeight: number,
  viewCx: number,
  viewCy: number,
  targetX: number,
  targetY: number,
  viewHeight: number,
  twistDeg: number,
): Affine2D {
  const s = vpHeight / viewHeight;
  const rad = (twistDeg * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  const tPaper: Affine2D = { a: 1, b: 0, c: 0, d: 1, e: vpCx, f: vpCy };
  const scale: Affine2D = { a: s, b: 0, c: 0, d: s, e: 0, f: 0 };
  const rot: Affine2D = { a: cos, b: sin, c: -sin, d: cos, e: 0, f: 0 };
  const tModel: Affine2D = { a: 1, b: 0, c: 0, d: 1, e: -(targetX + viewCx), f: -(targetY + viewCy) };
  return affineMul(affineMul(affineMul(tPaper, scale), rot), tModel);
}

function transformCommand(cmd: DxfDrawCmd, m: Affine2D): DxfDrawCmd {
  if (cmd.kind === "polyline") {
    return {
      kind: "polyline",
      color: cmd.color,
      closed: cmd.closed,
      points: cmd.points.map(([x, y]) => affineApply(m, x, y)),
    };
  }
  if (cmd.kind === "fill") {
    return {
      kind: "fill",
      color: cmd.color,
      loops: cmd.loops.map((lp) => lp.map(([x, y]) => affineApply(m, x, y))),
    };
  }
  if (cmd.kind === "circle") {
    const [cx, cy] = affineApply(m, cmd.cx, cmd.cy);
    const mag = Math.max(1e-6, Math.hypot(m.a, m.b));
    return {
      kind: "circle",
      color: cmd.color,
      cx,
      cy,
      r: cmd.r * mag,
    };
  }
  if (cmd.kind === "image") {
    const [x, y] = affineApply(m, cmd.x, cmd.y);
    return {
      kind: "image",
      x,
      y,
      ux: m.a * cmd.ux + m.c * cmd.uy,
      uy: m.b * cmd.ux + m.d * cmd.uy,
      vx: m.a * cmd.vx + m.c * cmd.vy,
      vy: m.b * cmd.vx + m.d * cmd.vy,
      pixelW: cmd.pixelW,
      pixelH: cmd.pixelH,
      dataUrl: cmd.dataUrl,
    };
  }
  const [x, y] = affineApply(m, cmd.x, cmd.y);
  const dx = m.a * cmd.dirX + m.c * cmd.dirY;
  const dy = m.b * cmd.dirX + m.d * cmd.dirY;
  const mag = Math.max(1e-6, Math.hypot(m.a, m.b));
  return {
    kind: "text",
    color: cmd.color,
    x,
    y,
    height: cmd.height * mag,
    dirX: dx,
    dirY: dy,
    text: cmd.text,
    ...(cmd.align ? { align: cmd.align } : {}),
    ...(cmd.baseline ? { baseline: cmd.baseline } : {}),
    ...(cmd.widthFactor !== undefined ? { widthFactor: cmd.widthFactor } : {}),
    ...(cmd.maxWidth !== undefined ? { maxWidth: cmd.maxWidth * mag } : {}),
  };
}

function computeCommandsBbox(
  commands: DxfDrawCmd[],
  extraBounds: DxfBounds2D[] = [],
): DxfBounds2D {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  const inc = (x: number, y: number) => {
    if (Number.isFinite(x) && Number.isFinite(y)) {
      if (x < minX) minX = x;
      if (y < minY) minY = y;
      if (x > maxX) maxX = x;
      if (y > maxY) maxY = y;
    }
  };
  for (const cmd of commands) {
    if (cmd.kind === "polyline") {
      for (const [x, y] of cmd.points) inc(x, y);
    } else if (cmd.kind === "fill") {
      for (const lp of cmd.loops) {
        for (const [x, y] of lp) inc(x, y);
      }
    } else if (cmd.kind === "circle") {
      inc(cmd.cx - cmd.r, cmd.cy - cmd.r);
      inc(cmd.cx + cmd.r, cmd.cy + cmd.r);
    } else if (cmd.kind === "image") {
      const wX = cmd.ux * cmd.pixelW;
      const wY = cmd.uy * cmd.pixelW;
      const hX = cmd.vx * cmd.pixelH;
      const hY = cmd.vy * cmd.pixelH;
      inc(cmd.x, cmd.y);
      inc(cmd.x + wX, cmd.y + wY);
      inc(cmd.x + hX, cmd.y + hY);
      inc(cmd.x + wX + hX, cmd.y + wY + hY);
    } else {
      inc(cmd.x, cmd.y);
      inc(cmd.x + cmd.text.length * cmd.height * 0.6, cmd.y + cmd.height);
    }
  }
  for (const b of extraBounds) {
    inc(b.minX, b.minY);
    inc(b.maxX, b.maxY);
  }
  if (!Number.isFinite(minX)) {
    return { minX: 0, minY: 0, maxX: 100, maxY: 100 };
  }
  return { minX, minY, maxX, maxY };
}

function buildDxfPage(
  name: string,
  rawCommands: DxfDrawCmd[],
  rawViewports: DxfViewportClip[],
  printArea: DxfBounds2D | null,
  rawEntityBbox: DxfBounds2D,
  unitToPt: number | undefined,
): ParsedDxfPage {
  if (printArea) {
    const finalCommands = rawCommands.filter((cmd) => commandIntersectsBounds(cmd, printArea));
    const finalViewports = rawViewports
      .filter((vp) => boundsIntersect(vp.clipRect, printArea))
      .map((vp) => ({
        clipRect: vp.clipRect,
        commands: vp.commands.filter(
          (cmd) => commandIntersectsBounds(cmd, vp.clipRect) && commandIntersectsBounds(cmd, printArea),
        ),
      }));
    const rawW = Math.max(printArea.maxX - printArea.minX, 1e-3);
    const rawH = Math.max(printArea.maxY - printArea.minY, 1e-3);
    const physW = unitToPt !== undefined ? rawW * unitToPt : 0;
    const physH = unitToPt !== undefined ? rawH * unitToPt : 0;

    let pageWidth: number;
    let pageHeight: number;
    let scale: number;
    let offsetX: number;
    let offsetY: number;

    if (
      unitToPt !== undefined &&
      Math.min(physW, physH) >= 100 &&
      Math.max(physW, physH) <= 14400
    ) {
      pageWidth = physW;
      pageHeight = physH;
      scale = unitToPt;
      offsetX = -printArea.minX * scale;
      offsetY = -printArea.minY * scale;
    } else {
      const longEdge = 1190.55;
      if (rawW >= rawH) {
        pageWidth = longEdge;
        pageHeight = (longEdge * rawH) / rawW;
      } else {
        pageHeight = longEdge;
        pageWidth = (longEdge * rawW) / rawH;
      }
      scale = Math.min(pageWidth / rawW, pageHeight / rawH);
      offsetX = (pageWidth - rawW * scale) * 0.5 - printArea.minX * scale;
      offsetY = (pageHeight - rawH * scale) * 0.5 - printArea.minY * scale;
    }

    return {
      name,
      commands: finalCommands,
      viewports: finalViewports,
      bbox: printArea,
      pageWidth,
      pageHeight,
      scale,
      offsetX,
      offsetY,
    };
  }

  const rawW = Math.max(rawEntityBbox.maxX - rawEntityBbox.minX, 1e-3);
  const rawH = Math.max(rawEntityBbox.maxY - rawEntityBbox.minY, 1e-3);
  const longEdge = 1190.55;
  const margin = 24;
  let pageWidth: number;
  let pageHeight: number;
  if (rawW >= rawH) {
    const cw = longEdge - 2 * margin;
    const ch = Math.max(180, Math.min(longEdge - 2 * margin, (cw * rawH) / rawW));
    pageWidth = longEdge;
    pageHeight = ch + 2 * margin;
  } else {
    const ch = longEdge - 2 * margin;
    const cw = Math.max(180, Math.min(longEdge - 2 * margin, (ch * rawW) / rawH));
    pageWidth = cw + 2 * margin;
    pageHeight = longEdge;
  }

  const scale = Math.min((pageWidth - 2 * margin) / rawW, (pageHeight - 2 * margin) / rawH);
  const offsetX = margin + (pageWidth - 2 * margin - rawW * scale) * 0.5 - rawEntityBbox.minX * scale;
  const offsetY = margin + (pageHeight - 2 * margin - rawH * scale) * 0.5 - rawEntityBbox.minY * scale;

  return {
    name,
    commands: rawCommands,
    viewports: rawViewports,
    bbox: rawEntityBbox,
    pageWidth,
    pageHeight,
    scale,
    offsetX,
    offsetY,
  };
}

function isValidBounds(b: DxfBounds2D | undefined): b is DxfBounds2D {
  return (
    !!b &&
    Number.isFinite(b.minX) &&
    Number.isFinite(b.minY) &&
    Number.isFinite(b.maxX) &&
    Number.isFinite(b.maxY) &&
    b.maxX > b.minX &&
    b.maxY > b.minY
  );
}

function boundsIntersect(a: DxfBounds2D, b: DxfBounds2D, tol = 1e-3): boolean {
  return (
    a.maxX >= b.minX - tol &&
    a.minX <= b.maxX + tol &&
    a.maxY >= b.minY - tol &&
    a.minY <= b.maxY + tol
  );
}

function isStrictlySmaller(inner: DxfBounds2D, outer: DxfBounds2D, tol = 1e-3): boolean {
  return (
    inner.minX > outer.minX + tol ||
    inner.minY > outer.minY + tol ||
    inner.maxX < outer.maxX - tol ||
    inner.maxY < outer.maxY - tol
  );
}

function dxfUnitToPt(insUnits?: number, measurement?: number): number | undefined {
  switch (insUnits) {
    case 1:
      return 72; // inches
    case 2:
      return 864; // feet
    case 4:
      return 72 / 25.4; // mm
    case 5:
      return 72 / 2.54; // cm
    case 6:
      return 72 / 0.0254; // m
    default:
      break;
  }
  if (measurement === 1) return 72 / 25.4;
  if (measurement === 0) return 72;
  return undefined;
}

function resolveDxfPrintArea(
  header: DxfHeaderInfo,
  layouts: DxfLayoutInfo[],
  entityBbox: DxfBounds2D,
): DxfBounds2D | null {
  // 1. HEADER $LIMMIN / $LIMMAX
  if (header.limMin && header.limMax) {
    const lim: DxfBounds2D = {
      minX: header.limMin[0],
      minY: header.limMin[1],
      maxX: header.limMax[0],
      maxY: header.limMax[1],
    };
    if (isValidBounds(lim) && boundsIntersect(lim, entityBbox)) {
      return lim;
    }
  }

  // 2. LAYOUT limits or paper size (prefer "Model" layout if present)
  const orderedLayouts = [
    ...layouts.filter((l) => l.name.toUpperCase() === "MODEL"),
    ...layouts.filter((l) => l.name.toUpperCase() !== "MODEL"),
  ];
  for (const layout of orderedLayouts) {
    if (isValidBounds(layout.limits) && boundsIntersect(layout.limits, entityBbox)) {
      return layout.limits;
    }
    if (
      layout.paperWidth !== undefined &&
      layout.paperHeight !== undefined &&
      layout.paperWidth > 0 &&
      layout.paperHeight > 0
    ) {
      const paper: DxfBounds2D = {
        minX: 0,
        minY: 0,
        maxX: layout.paperWidth,
        maxY: layout.paperHeight,
      };
      if (isValidBounds(paper) && boundsIntersect(paper, entityBbox)) {
        return paper;
      }
    }
  }

  // 3. HEADER $EXTMIN / $EXTMAX (only when strictly smaller than raw entity bbox)
  if (header.extMin && header.extMax) {
    const ext: DxfBounds2D = {
      minX: header.extMin[0],
      minY: header.extMin[1],
      maxX: header.extMax[0],
      maxY: header.extMax[1],
    };
    if (
      isValidBounds(ext) &&
      boundsIntersect(ext, entityBbox) &&
      isStrictlySmaller(ext, entityBbox)
    ) {
      return ext;
    }
  }

  return null;
}

function commandIntersectsBounds(cmd: DxfDrawCmd, area: DxfBounds2D, tol = 1e-3): boolean {
  if (cmd.kind === "polyline") {
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (const [x, y] of cmd.points) {
      if (x < minX) minX = x;
      if (y < minY) minY = y;
      if (x > maxX) maxX = x;
      if (y > maxY) maxY = y;
    }
    return (
      Number.isFinite(minX) &&
      boundsIntersect({ minX, minY, maxX, maxY }, area, tol)
    );
  }
  if (cmd.kind === "fill") {
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (const lp of cmd.loops) {
      for (const [x, y] of lp) {
        if (x < minX) minX = x;
        if (y < minY) minY = y;
        if (x > maxX) maxX = x;
        if (y > maxY) maxY = y;
      }
    }
    return (
      Number.isFinite(minX) &&
      boundsIntersect({ minX, minY, maxX, maxY }, area, tol)
    );
  }
  if (cmd.kind === "circle") {
    return boundsIntersect(
      {
        minX: cmd.cx - cmd.r,
        minY: cmd.cy - cmd.r,
        maxX: cmd.cx + cmd.r,
        maxY: cmd.cy + cmd.r,
      },
      area,
      tol,
    );
  }
  if (cmd.kind === "image") {
    const wX = cmd.ux * cmd.pixelW;
    const wY = cmd.uy * cmd.pixelW;
    const hX = cmd.vx * cmd.pixelH;
    const hY = cmd.vy * cmd.pixelH;
    const xs = [cmd.x, cmd.x + wX, cmd.x + hX, cmd.x + wX + hX];
    const ys = [cmd.y, cmd.y + wY, cmd.y + hY, cmd.y + wY + hY];
    return boundsIntersect(
      {
        minX: Math.min(...xs),
        minY: Math.min(...ys),
        maxX: Math.max(...xs),
        maxY: Math.max(...ys),
      },
      area,
      tol,
    );
  }
  return (
    cmd.x >= area.minX - tol &&
    cmd.x <= area.maxX + tol &&
    cmd.y >= area.minY - tol &&
    cmd.y <= area.maxY + tol
  );
}

export function parseDxfDocument(bytes: Uint8Array): ParsedDxfDocument {
  const text = decodeDxfBytes(bytes);
  const rawLines = text.split(/\r?\n/);
  const pairs: Array<[number, string]> = [];
  for (let i = 0; i + 1 < rawLines.length; i += 2) {
    const code = Number.parseInt(rawLines[i].trim(), 10);
    if (Number.isFinite(code)) {
      pairs.push([code, rawLines[i + 1].trim()]);
    }
  }

  const header: DxfHeaderInfo = {};
  const layouts: DxfLayoutInfo[] = [];
  const blockRecords = new Map<string, string>();
  const imageDefs = new Map<string, string>();
  const embeddedImages = new Map<string, string>();
  const layers = new Map<string, LayerInfo>();
  const styles = new Map<string, StyleInfo>();
  const blocks = new Map<string, BlockDef>();
  const modelEntities: DxfEntity[] = [];
  const paperEntities: DxfEntity[] = [];

  // Extract Q-One embedded sidecar images stored in standard DXF 999 comments
  let embedName = "";
  let embedMime = "";
  let embedChunks: string[] = [];
  for (const [c, v] of pairs) {
    if (c !== 999) continue;
    if (v.startsWith("QONE_EMBEDDED_IMAGE_START:")) {
      const rest = v.slice("QONE_EMBEDDED_IMAGE_START:".length);
      const sep = rest.indexOf(":");
      if (sep > 0) {
        embedName = rest.slice(0, sep).trim().toLowerCase();
        embedMime = rest.slice(sep + 1).trim();
        embedChunks = [];
      }
    } else if (v.startsWith("QONE_EMBEDDED_IMAGE_DATA:") && embedName) {
      embedChunks.push(v.slice("QONE_EMBEDDED_IMAGE_DATA:".length));
    } else if (v === "QONE_EMBEDDED_IMAGE_END" && embedName && embedMime) {
      embeddedImages.set(embedName, `data:${embedMime};base64,${embedChunks.join("")}`);
      embedName = "";
      embedMime = "";
      embedChunks = [];
    }
  }

  for (let i = 0; i < pairs.length; i++) {
    if (pairs[i][0] === 0 && pairs[i][1].toUpperCase() === "SECTION") {
      const sectionName =
        i + 1 < pairs.length && pairs[i + 1][0] === 2 ? pairs[++i][1].toUpperCase() : "";
      i++;
      if (sectionName === "HEADER") {
        let curVar = "";
        let curX: number | undefined;
        let curY: number | undefined;
        const flushHeaderVar = () => {
          if (!curVar) return;
          if (curX !== undefined && curY !== undefined && Number.isFinite(curX) && Number.isFinite(curY)) {
            if (curVar === "$LIMMIN") header.limMin = [curX, curY];
            else if (curVar === "$LIMMAX") header.limMax = [curX, curY];
            else if (curVar === "$EXTMIN") header.extMin = [curX, curY];
            else if (curVar === "$EXTMAX") header.extMax = [curX, curY];
          }
          curX = undefined;
          curY = undefined;
        };
        while (i < pairs.length && !(pairs[i][0] === 0 && pairs[i][1].toUpperCase() === "ENDSEC")) {
          const [c, v] = pairs[i++];
          if (c === 9) {
            flushHeaderVar();
            curVar = v.toUpperCase();
          } else if (curVar === "$INSUNITS" && c === 70) {
            const n = Number.parseInt(v, 10);
            if (Number.isFinite(n)) header.insUnits = n;
          } else if (curVar === "$MEASUREMENT" && c === 70) {
            const n = Number.parseInt(v, 10);
            if (Number.isFinite(n)) header.measurement = n;
          } else if (c === 10) {
            curX = Number(v);
          } else if (c === 20) {
            curY = Number(v);
          }
        }
        flushHeaderVar();
      } else if (sectionName === "TABLES") {
        while (i < pairs.length && !(pairs[i][0] === 0 && pairs[i][1].toUpperCase() === "ENDSEC")) {
          if (pairs[i][0] === 0 && pairs[i][1].toUpperCase() === "LAYER") {
            i++;
            let name = "";
            let colorCode = 7;
            let flags = 0;
            while (i < pairs.length && pairs[i][0] !== 0) {
              if (pairs[i][0] === 2) name = pairs[i][1];
              else if (pairs[i][0] === 62) colorCode = Number.parseInt(pairs[i][1], 10) || 7;
              else if (pairs[i][0] === 70) flags = Number.parseInt(pairs[i][1], 10) || 0;
              i++;
            }
            if (name) {
              layers.set(name.toUpperCase(), {
                color: aciToRgb(colorCode),
                visible: colorCode >= 0 && (flags & 1) === 0,
              });
            }
          } else if (pairs[i][0] === 0 && pairs[i][1].toUpperCase() === "STYLE") {
            i++;
            let name = "";
            let fontName = "";
            let widthFactor = 1.0;
            while (i < pairs.length && pairs[i][0] !== 0) {
              const [c, v] = pairs[i++];
              if (c === 2) name = v.toUpperCase();
              else if (c === 3) fontName = v;
              else if (c === 41) {
                const n = Number(v);
                if (Number.isFinite(n) && n > 0) widthFactor = n;
              }
            }
            if (name) {
              const fontBase = fontName.trim().toLowerCase().replace(/\.shx$/i, "");
              styles.set(name, {
                fontName,
                widthFactor,
                isGdt: fontBase === "gdt",
              });
            }
          } else if (pairs[i][0] === 0 && pairs[i][1].toUpperCase() === "BLOCK_RECORD") {
            i++;
            let handle = "";
            let name = "";
            while (i < pairs.length && pairs[i][0] !== 0) {
              if (pairs[i][0] === 5) handle = pairs[i][1].toUpperCase();
              else if (pairs[i][0] === 2) name = pairs[i][1].toUpperCase();
              i++;
            }
            if (handle && name) {
              blockRecords.set(handle, name);
            }
          } else {
            i++;
          }
        }
      } else if (sectionName === "BLOCKS") {
        while (i < pairs.length && !(pairs[i][0] === 0 && pairs[i][1].toUpperCase() === "ENDSEC")) {
          if (pairs[i][0] === 0 && pairs[i][1].toUpperCase() === "BLOCK") {
            i++;
            let blockName = "";
            let baseX = 0;
            let baseY = 0;
            while (i < pairs.length && pairs[i][0] !== 0) {
              if (pairs[i][0] === 2) blockName = pairs[i][1];
              else if (pairs[i][0] === 10) baseX = Number(pairs[i][1]) || 0;
              else if (pairs[i][0] === 20) baseY = Number(pairs[i][1]) || 0;
              i++;
            }
            const blockEntities: DxfEntity[] = [];
            while (
              i < pairs.length &&
              !(pairs[i][0] === 0 && pairs[i][1].toUpperCase() === "ENDBLK") &&
              !(pairs[i][0] === 0 && pairs[i][1].toUpperCase() === "ENDSEC")
            ) {
              if (pairs[i][0] === 0) {
                const kind = pairs[i++][1].toUpperCase();
                const epairs: Array<[number, string]> = [];
                while (i < pairs.length && pairs[i][0] !== 0) epairs.push(pairs[i++]);
                blockEntities.push({ kind, pairs: epairs });
              } else {
                i++;
              }
            }
            if (blockName) {
              blocks.set(blockName.toUpperCase(), { baseX, baseY, entities: blockEntities });
            }
          } else {
            i++;
          }
        }
      } else if (sectionName === "ENTITIES") {
        while (i < pairs.length && !(pairs[i][0] === 0 && pairs[i][1].toUpperCase() === "ENDSEC")) {
          if (pairs[i][0] === 0) {
            const kind = pairs[i++][1].toUpperCase();
            const epairs: Array<[number, string]> = [];
            while (i < pairs.length && pairs[i][0] !== 0) epairs.push(pairs[i++]);
            const spaceFlag = firstNum(epairs, 67) ?? 0;
            if (spaceFlag === 1) {
              paperEntities.push({ kind, pairs: epairs });
            } else {
              modelEntities.push({ kind, pairs: epairs });
            }
          } else {
            i++;
          }
        }
      } else if (sectionName === "OBJECTS") {
        while (i < pairs.length && !(pairs[i][0] === 0 && pairs[i][1].toUpperCase() === "ENDSEC")) {
          if (pairs[i][0] === 0 && pairs[i][1].toUpperCase() === "LAYOUT") {
            i++;
            let name = "";
            let tabOrder = 0;
            const blockRecordHandles: string[] = [];
            let paperWidth: number | undefined;
            let paperHeight: number | undefined;
            let paperUnits: number | undefined;
            let limMinX: number | undefined;
            let limMinY: number | undefined;
            let limMaxX: number | undefined;
            let limMaxY: number | undefined;
            let extMinX: number | undefined;
            let extMinY: number | undefined;
            let extMaxX: number | undefined;
            let extMaxY: number | undefined;
            while (i < pairs.length && pairs[i][0] !== 0) {
              const [c, v] = pairs[i++];
              if (c === 1 && v) name = v;
              else if (c === 10) limMinX = Number(v);
              else if (c === 20) limMinY = Number(v);
              else if (c === 11) limMaxX = Number(v);
              else if (c === 21) limMaxY = Number(v);
              else if (c === 14) extMinX = Number(v);
              else if (c === 24) extMinY = Number(v);
              else if (c === 15) extMaxX = Number(v);
              else if (c === 25) extMaxY = Number(v);
              else if (c === 44) paperWidth = Number(v);
              else if (c === 45) paperHeight = Number(v);
              else if (c === 71) {
                const n = Number.parseInt(v, 10);
                if (Number.isFinite(n)) tabOrder = n;
              } else if (c === 72) {
                const n = Number.parseInt(v, 10);
                if (Number.isFinite(n)) paperUnits = n;
              } else if (c === 330 && v) {
                blockRecordHandles.push(v.toUpperCase());
              }
            }
            const limits: DxfBounds2D | undefined =
              limMinX !== undefined &&
              limMinY !== undefined &&
              limMaxX !== undefined &&
              limMaxY !== undefined
                ? { minX: limMinX, minY: limMinY, maxX: limMaxX, maxY: limMaxY }
                : undefined;
            const extents: DxfBounds2D | undefined =
              extMinX !== undefined &&
              extMinY !== undefined &&
              extMaxX !== undefined &&
              extMaxY !== undefined
                ? { minX: extMinX, minY: extMinY, maxX: extMaxX, maxY: extMaxY }
                : undefined;
            layouts.push({
              name,
              tabOrder,
              blockRecordHandles,
              limits,
              extents,
              paperWidth,
              paperHeight,
              paperUnits,
            });
          } else if (pairs[i][0] === 0 && pairs[i][1].toUpperCase() === "IMAGEDEF") {
            i++;
            let handle = "";
            let filename = "";
            while (i < pairs.length && pairs[i][0] !== 0) {
              const [c, v] = pairs[i++];
              if (c === 5 && v) handle = v.toUpperCase();
              else if (c === 1 && v) filename = v;
            }
            if (handle && filename) {
              imageDefs.set(handle, filename);
            }
          } else {
            i++;
          }
        }
      } else {
        while (i < pairs.length && !(pairs[i][0] === 0 && pairs[i][1].toUpperCase() === "ENDSEC")) {
          i++;
        }
      }
    }
  }

  const modelCommands: DxfDrawCmd[] = [];
  collectEntities(modelEntities, layers, blocks, affineIdentity(), DEFAULT_INK, 0, modelCommands, imageDefs, embeddedImages, styles);

  const paperLayouts = layouts
    .filter((l) => l.name.toUpperCase() !== "MODEL" && l.tabOrder > 0)
    .sort((a, b) => a.tabOrder - b.tabOrder);

  const resolvedBlocks: Array<string | undefined> = paperLayouts.map((layout, idx) => {
    const handles = layout.blockRecordHandles ?? [];
    for (const h of handles) {
      const matched = blockRecords.get(h);
      if (matched) return matched;
    }
    if (handles.length > 0) {
      const last = handles[handles.length - 1];
      const matched = blockRecords.get(last);
      if (matched) return matched;
    }
    return idx === 0 && blocks.has("*PAPER_SPACE") ? "*PAPER_SPACE" : undefined;
  });

  const activeIdxCandidate = resolvedBlocks.findIndex((b) => b === "*PAPER_SPACE");
  const activePaperLayoutIdx = activeIdxCandidate >= 0 ? activeIdxCandidate : 0;

  const usedPaperBlocks = new Set<string>();
  const sheetCandidates: Array<{ layout: DxfLayoutInfo; entities: DxfEntity[] }> = [];

  for (let idx = 0; idx < paperLayouts.length; idx++) {
    const layout = paperLayouts[idx];
    const layoutNameUpper = layout.name.toUpperCase();
    const resolvedBlock = resolvedBlocks[idx];

    const combined: DxfEntity[] = [];
    if (resolvedBlock) {
      usedPaperBlocks.add(resolvedBlock);
      const blk = blocks.get(resolvedBlock);
      if (blk) combined.push(...blk.entities);
    }

    for (const ent of paperEntities) {
      const entLayout = firstStr(ent.pairs, 410)?.toUpperCase();
      if (entLayout ? entLayout === layoutNameUpper : idx === activePaperLayoutIdx) {
        combined.push(ent);
      }
    }

    sheetCandidates.push({ layout, entities: combined });
  }

  // Fallback: discover any non-empty *PAPER_SPACE* blocks not linked by a LAYOUT record
  const extraPaperBlockNames = [...blocks.keys()]
    .filter((k) => k.startsWith("*PAPER_SPACE") && !usedPaperBlocks.has(k))
    .sort();
  for (let idx = 0; idx < extraPaperBlockNames.length; idx++) {
    const blkName = extraPaperBlockNames[idx];
    const blk = blocks.get(blkName);
    if (!blk || blk.entities.length === 0) continue;
    sheetCandidates.push({
      layout: { name: blkName, tabOrder: 1000 + idx },
      entities: blk.entities,
    });
  }

  const assembledPages: ParsedDxfPage[] = [];
  for (const { layout, entities: sheetEntities } of sheetCandidates) {
    const nonVpEntities = sheetEntities.filter((e) => e.kind !== "VIEWPORT");
    const sheetCommands: DxfDrawCmd[] = [];
    collectEntities(nonVpEntities, layers, blocks, affineIdentity(), DEFAULT_INK, 0, sheetCommands, imageDefs, embeddedImages, styles);

    const viewports: DxfViewportClip[] = [];
    if (modelCommands.length > 0) {
      for (const ent of sheetEntities) {
        if (ent.kind !== "VIEWPORT") continue;
        const vpId = firstNum(ent.pairs, 69);
        if (vpId === 1) continue; // paper-space container viewport itself
        const vpCx = firstNum(ent.pairs, 10) ?? 0;
        const vpCy = firstNum(ent.pairs, 20) ?? 0;
        const vpW = firstNum(ent.pairs, 40) ?? 0;
        const vpH = firstNum(ent.pairs, 41) ?? 0;
        const viewCx = firstNum(ent.pairs, 12) ?? 0;
        const viewCy = firstNum(ent.pairs, 22) ?? 0;
        const targetX = firstNum(ent.pairs, 17) ?? 0;
        const targetY = firstNum(ent.pairs, 27) ?? 0;
        const viewH = firstNum(ent.pairs, 45) ?? 0;
        const twistDeg = firstNum(ent.pairs, 51) ?? 0;
        if (vpW <= 0 || vpH <= 0 || viewH <= 0) continue;

        const clipRect: DxfBounds2D = {
          minX: vpCx - vpW * 0.5,
          minY: vpCy - vpH * 0.5,
          maxX: vpCx + vpW * 0.5,
          maxY: vpCy + vpH * 0.5,
        };
        const xf = affineFromViewport(
          vpCx,
          vpCy,
          vpH,
          viewCx,
          viewCy,
          targetX,
          targetY,
          viewH,
          twistDeg,
        );
        const projected = modelCommands
          .map((cmd) => transformCommand(cmd, xf))
          .filter((cmd) => commandIntersectsBounds(cmd, clipRect));
        viewports.push({ clipRect, commands: projected });
      }
    }

    if (sheetCommands.length === 0 && viewports.length === 0) continue;

    const rawEntityBbox = computeCommandsBbox(
      sheetCommands,
      viewports.map((vp) => vp.clipRect),
    );
    let printArea: DxfBounds2D | null = null;
    if (isValidBounds(layout.limits) && boundsIntersect(layout.limits, rawEntityBbox)) {
      printArea = layout.limits;
    } else if (
      layout.paperWidth !== undefined &&
      layout.paperHeight !== undefined &&
      layout.paperWidth > 0 &&
      layout.paperHeight > 0
    ) {
      const paper: DxfBounds2D = {
        minX: 0,
        minY: 0,
        maxX: layout.paperWidth,
        maxY: layout.paperHeight,
      };
      if (isValidBounds(paper) && boundsIntersect(paper, rawEntityBbox)) {
        printArea = paper;
      }
    } else if (isValidBounds(layout.extents) && boundsIntersect(layout.extents, rawEntityBbox)) {
      printArea = layout.extents;
    }

    const paperUnitToPt =
      layout.paperUnits === 0
        ? 72
        : layout.paperUnits === 1
          ? 72 / 25.4
          : dxfUnitToPt(header.insUnits, header.measurement);

    assembledPages.push(
      buildDxfPage(
        layout.name || `Sheet ${assembledPages.length + 1}`,
        sheetCommands,
        viewports,
        printArea,
        rawEntityBbox,
        paperUnitToPt,
      ),
    );
  }

  let pages: ParsedDxfPage[];
  if (assembledPages.length > 0) {
    pages = assembledPages;
  } else {
    const rawEntityBbox = computeCommandsBbox(modelCommands);
    const printArea = resolveDxfPrintArea(header, layouts, rawEntityBbox);
    const unitToPt = dxfUnitToPt(header.insUnits, header.measurement);
    pages = [
      buildDxfPage("Model", modelCommands, [], printArea, rawEntityBbox, unitToPt),
    ];
  }

  const first = pages[0];
  return {
    pages,
    commands: first.commands,
    bbox: first.bbox,
    pageWidth: first.pageWidth,
    pageHeight: first.pageHeight,
    scale: first.scale,
    offsetX: first.offsetX,
    offsetY: first.offsetY,
  };
}

function drawDxfCommands(
  ctx: CanvasRenderingContext2D,
  commands: DxfDrawCmd[],
  mapX: (x: number) => number,
  mapY: (y: number) => number,
  docScale: number,
  vpScale: number,
  decodedImages?: Map<string, HTMLImageElement | null>,
) {
  // Draw raster images first so vector lines, leaders, and text stay crisp on top
  if (decodedImages && decodedImages.size > 0) {
    for (const cmd of commands) {
      if (cmd.kind !== "image") continue;
      const img = decodedImages.get(cmd.dataUrl);
      if (!img) continue;
      const wX = cmd.ux * cmd.pixelW;
      const wY = cmd.uy * cmd.pixelW;
      const hX = cmd.vx * cmd.pixelH;
      const hY = cmd.vy * cmd.pixelH;
      // Canvas image (0,0) is top-left (DXF origin + V), (1,0) is top-right, (0,1) is bottom-left (DXF origin)
      const tlX = mapX(cmd.x + hX);
      const tlY = mapY(cmd.y + hY);
      const trX = mapX(cmd.x + wX + hX);
      const trY = mapY(cmd.y + wY + hY);
      const blX = mapX(cmd.x);
      const blY = mapY(cmd.y);
      ctx.save();
      ctx.transform(trX - tlX, trY - tlY, blX - tlX, blY - tlY, tlX, tlY);
      ctx.drawImage(img, 0, 0, 1, 1);
      ctx.restore();
    }
  }
  for (const cmd of commands) {
    if (cmd.kind === "image") continue;
    if (cmd.kind === "polyline") {
      if (cmd.points.length < 2) continue;
      ctx.strokeStyle = rgbCss(cmd.color);
      ctx.beginPath();
      ctx.moveTo(mapX(cmd.points[0][0]), mapY(cmd.points[0][1]));
      for (let i = 1; i < cmd.points.length; i++) {
        ctx.lineTo(mapX(cmd.points[i][0]), mapY(cmd.points[i][1]));
      }
      if (cmd.closed) ctx.closePath();
      ctx.stroke();
    } else if (cmd.kind === "fill") {
      ctx.fillStyle = rgbCss(cmd.color);
      ctx.beginPath();
      for (const lp of cmd.loops) {
        if (lp.length < 2) continue;
        ctx.moveTo(mapX(lp[0][0]), mapY(lp[0][1]));
        for (let i = 1; i < lp.length; i++) {
          ctx.lineTo(mapX(lp[i][0]), mapY(lp[i][1]));
        }
        ctx.closePath();
      }
      ctx.fill("evenodd");
    } else if (cmd.kind === "circle") {
      ctx.strokeStyle = rgbCss(cmd.color);
      ctx.beginPath();
      ctx.arc(mapX(cmd.cx), mapY(cmd.cy), Math.max(0.5, cmd.r * docScale * vpScale), 0, Math.PI * 2);
      ctx.stroke();
    } else {
      const px = mapX(cmd.x);
      const py = mapY(cmd.y);
      const fontPx = Math.max(4, (cmd.height * docScale * vpScale) / 0.72);
      const angle = Math.atan2(-cmd.dirY, cmd.dirX);
      ctx.save();
      ctx.translate(px, py);
      ctx.rotate(angle);
      ctx.fillStyle = rgbCss(cmd.color);
      ctx.font = `${fontPx}px "Bahnschrift", "Arial Narrow", "Segoe UI", "Microsoft YaHei", sans-serif`;
      ctx.textAlign = cmd.align ?? "left";
      ctx.textBaseline = cmd.baseline ?? "alphabetic";
      let sx = (cmd.widthFactor ?? 1) * 0.78;
      if (cmd.maxWidth !== undefined && cmd.maxWidth > 0 && typeof ctx.measureText === "function") {
        const measured = ctx.measureText(cmd.text).width;
        const maxPx = cmd.maxWidth * docScale * vpScale;
        if (measured > 0 && measured * sx > maxPx) {
          sx = maxPx / measured;
        }
      }
      if (Math.abs(sx - 1) > 0.01) {
        ctx.scale(sx, 1);
      }
      ctx.fillText(cmd.text, 0, 0);
      ctx.restore();
    }
  }
}

/**
 * Returns a PDFDocumentProxy-compatible native handle backed directly by parsed DXF geometry
 * and native Canvas2D vector rendering (no PDF conversion).
 */
export function createDxfDocumentHandle(bytes: Uint8Array): PDFDocumentProxy {
  const doc = parseDxfDocument(bytes);
  const imageDecodeCache = new Map<string, Promise<HTMLImageElement | null>>();

  const loadDecodedImage = (dataUrl: string): Promise<HTMLImageElement | null> => {
    const existing = imageDecodeCache.get(dataUrl);
    if (existing) return existing;
    if (typeof Image === "undefined") {
      return Promise.resolve(null);
    }
    const promise = new Promise<HTMLImageElement | null>((resolve) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => resolve(null);
      img.src = dataUrl;
    });
    imageDecodeCache.set(dataUrl, promise);
    return promise;
  };

  const pageHandles = doc.pages.map((dxfPage, pageIdx) => {
    const page = {
      pageNumber: pageIdx + 1,
      rotate: 0,
      view: [0, 0, dxfPage.pageWidth, dxfPage.pageHeight],
      getViewport({ scale = 1, rotation = 0 }: { scale?: number; rotation?: number } = {}) {
        const w = dxfPage.pageWidth * scale;
        const h = dxfPage.pageHeight * scale;
        const vp = {
          width: w,
          height: h,
          scale,
          rotation,
          userUnit: 1,
          offsetX: 0,
          offsetY: 0,
          viewBox: [0, 0, dxfPage.pageWidth, dxfPage.pageHeight],
          rawDims: {
            pageWidth: dxfPage.pageWidth,
            pageHeight: dxfPage.pageHeight,
            pageX: 0,
            pageY: 0,
          },
          transform: [scale, 0, 0, -scale, 0, h],
          convertToViewportPoint(x: number, y: number): [number, number] {
            return [x * scale, (dxfPage.pageHeight - y) * scale];
          },
          convertToPdfPoint(x: number, y: number): [number, number] {
            return [x / scale, dxfPage.pageHeight - y / scale];
          },
          clone(params: { scale?: number; rotation?: number } = {}) {
            return page.getViewport({
              scale: params.scale ?? scale,
              rotation: params.rotation ?? rotation,
            });
          },
        };
        return vp;
      },
      render({
        canvasContext,
        viewport,
        transform,
      }: {
        canvasContext: CanvasRenderingContext2D;
        viewport: { width: number; height: number; scale: number };
        transform?: number[];
      }) {
        const ctx = canvasContext;
        const vpScale = viewport.scale || 1;
        const mapX = (x: number) => (x * dxfPage.scale + dxfPage.offsetX) * vpScale;
        const mapY = (y: number) => (dxfPage.pageHeight - (y * dxfPage.scale + dxfPage.offsetY)) * vpScale;

        const drawFrame = (decodedImages?: Map<string, HTMLImageElement | null>) => {
          ctx.save();
          if (transform && transform.length === 6) {
            ctx.transform(
              transform[0],
              transform[1],
              transform[2],
              transform[3],
              transform[4],
              transform[5],
            );
          }
          ctx.fillStyle = "#ffffff";
          ctx.fillRect(0, 0, viewport.width, viewport.height);
          ctx.beginPath();
          ctx.rect(0, 0, viewport.width, viewport.height);
          ctx.clip();
          ctx.lineCap = "round";
          ctx.lineJoin = "round";
          ctx.lineWidth = Math.max(0.6, 0.7 * vpScale);

          for (const vpClip of dxfPage.viewports) {
            const rx1 = mapX(vpClip.clipRect.minX);
            const ry1 = mapY(vpClip.clipRect.maxY);
            const rw = mapX(vpClip.clipRect.maxX) - rx1;
            const rh = mapY(vpClip.clipRect.minY) - ry1;
            ctx.save();
            ctx.beginPath();
            ctx.rect(rx1, ry1, rw, rh);
            ctx.clip();
            drawDxfCommands(ctx, vpClip.commands, mapX, mapY, dxfPage.scale, vpScale, decodedImages);
            ctx.restore();
          }

          drawDxfCommands(ctx, dxfPage.commands, mapX, mapY, dxfPage.scale, vpScale, decodedImages);

          ctx.restore();
        };

        const imageUrls = new Set<string>();
        for (const cmd of dxfPage.commands) {
          if (cmd.kind === "image") imageUrls.add(cmd.dataUrl);
        }
        for (const vpClip of dxfPage.viewports) {
          for (const cmd of vpClip.commands) {
            if (cmd.kind === "image") imageUrls.add(cmd.dataUrl);
          }
        }

        if (imageUrls.size === 0 || typeof Image === "undefined") {
          drawFrame();
          return {
            promise: Promise.resolve(),
            cancel() {},
          };
        }

        let cancelled = false;
        const promise = Promise.all(
          [...imageUrls].map(async (url) => [url, await loadDecodedImage(url)] as const),
        ).then((entries) => {
          if (cancelled) return;
          const decoded = new Map<string, HTMLImageElement | null>(entries);
          drawFrame(decoded);
        });
        return {
          promise,
          cancel() {
            cancelled = true;
          },
        };
      },
      async getTextContent() {
        const allTextCommands: Array<Extract<DxfDrawCmd, { kind: "text" }>> = [];
        for (const vpClip of dxfPage.viewports) {
          for (const cmd of vpClip.commands) {
            if (cmd.kind === "text") allTextCommands.push(cmd);
          }
        }
        for (const cmd of dxfPage.commands) {
          if (cmd.kind === "text") allTextCommands.push(cmd);
        }
        const items = allTextCommands.map((cmd) => {
          const h = Math.max(2, cmd.height * dxfPage.scale);
          const wf = (cmd.widthFactor ?? 1) * 0.85;
          const estW = cmd.text.length * h * 0.58 * wf;
          const dlen = Math.max(1e-6, Math.hypot(cmd.dirX, cmd.dirY));
          const cos = cmd.dirX / dlen;
          const sin = cmd.dirY / dlen;
          let tx = cmd.x * dxfPage.scale + dxfPage.offsetX;
          let ty = cmd.y * dxfPage.scale + dxfPage.offsetY;
          if (cmd.align === "center") {
            tx -= cos * estW * 0.5;
            ty -= sin * estW * 0.5;
          } else if (cmd.align === "right") {
            tx -= cos * estW;
            ty -= sin * estW;
          }
          if (cmd.baseline === "top") {
            tx += sin * h * 0.85;
            ty -= cos * h * 0.85;
          } else if (cmd.baseline === "middle") {
            tx += sin * h * 0.35;
            ty -= cos * h * 0.35;
          }
          return {
            str: cmd.text,
            dir: "ltr",
            width: estW,
            height: h,
            transform: [h * cos, h * sin, -h * sin, h * cos, tx, ty],
            fontName: "dxf-sans",
            hasEOL: true,
          };
        });
        return {
          items,
          styles: {
            "dxf-sans": {
              fontFamily: "sans-serif",
              ascent: 0.8,
              descent: -0.2,
              vertical: false,
            },
          },
          lang: null,
        };
      },
      cleanup() {},
      destroy() {},
    };
    return page;
  });

  return {
    numPages: pageHandles.length,
    getPage: async (pageNumber: number) => {
      if (pageNumber < 1 || pageNumber > pageHandles.length) {
        throw new Error(`DXF drawing has ${pageHandles.length} page(s) (requested ${pageNumber}).`);
      }
      return pageHandles[pageNumber - 1];
    },
    destroy: async () => {},
    cleanup: async () => {},
  } as unknown as PDFDocumentProxy;
}

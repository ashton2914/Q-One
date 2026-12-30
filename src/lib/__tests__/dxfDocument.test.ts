import { describe, expect, it, vi } from "vitest";
import {
  createDxfDocumentHandle,
  decodeDxfText,
  isDxfBytes,
  parseDxfDocument,
} from "../dxfDocument";

const SAMPLE_DXF = `\
0
SECTION
2
TABLES
0
LAYER
2
VISIBLE
62
1
70
0
0
LAYER
2
HIDDEN
62
-3
70
0
0
ENDSEC
0
SECTION
2
BLOCKS
0
BLOCK
2
HOLEBLK
10
0
20
0
0
CIRCLE
8
VISIBLE
10
0
20
0
40
5
0
ENDBLK
0
ENDSEC
0
SECTION
2
ENTITIES
0
LINE
8
VISIBLE
10
0
20
0
11
100
21
0
0
LINE
8
HIDDEN
10
0
20
50
11
100
21
50
0
ARC
8
VISIBLE
10
50
20
20
40
10
50
0
51
180
0
LWPOLYLINE
8
VISIBLE
70
1
10
0
20
0
42
0.5
10
40
0
10
40
20
0
INSERT
8
VISIBLE
2
HOLEBLK
10
80
20
10
41
1
42
1
50
0
0
TEXT
8
VISIBLE
10
10
20
10
40
3.5
50
0
1
%%c12.5 %%p0.1
0
MTEXT
8
VISIBLE
10
20
20
20
40
3.0
1
{\\fArial;45%%d 孔深}
0
ENDSEC
0
EOF
`;

describe("dxfDocument (native 2D DXF parser & renderer)", () => {
  it("detects ASCII DXF vs PDF and binary/invalid bytes", () => {
    const enc = new TextEncoder();
    expect(isDxfBytes(enc.encode(SAMPLE_DXF))).toBe(true);
    expect(isDxfBytes(enc.encode("%PDF-1.4\n%%EOF\n"))).toBe(false);
    expect(isDxfBytes(enc.encode("AutoCAD Binary DXF\r\n"))).toBe(false);
    expect(isDxfBytes(enc.encode("hello"))).toBe(false);
  });

  it("decodes DXF symbol escapes and strips MTEXT formatting codes", () => {
    expect(decodeDxfText("%%c12.5 %%p0.1")).toBe("Ø12.5 ±0.1");
    expect(decodeDxfText("{\\fArial|b0|i0;\\H1.2x;45%%d 孔深}")).toBe("45° 孔深");
  });

  it("parses geometry, filters hidden layers, expands blocks, and extracts CJK text", () => {
    const bytes = new TextEncoder().encode(SAMPLE_DXF);
    const parsed = parseDxfDocument(bytes);

    expect(parsed.commands.some((c) => c.kind === "circle")).toBe(true);
    expect(parsed.commands.some((c) => c.kind === "polyline")).toBe(true);
    const texts = parsed.commands
      .filter((c) => c.kind === "text")
      .map((c) => c.text);
    expect(texts).toContain("Ø12.5 ±0.1");
    expect(texts).toContain("45° 孔深");

    // Hidden layer line (y = 50) must be excluded from bbox & commands
    expect(parsed.bbox.maxY).toBeLessThan(40);
  });

  it("exposes a PDFDocumentProxy-compatible handle with native Canvas2D render and text extraction", async () => {
    const bytes = new TextEncoder().encode(SAMPLE_DXF);
    const doc = createDxfDocumentHandle(bytes);
    expect(doc.numPages).toBe(1);

    const page = await doc.getPage(1);
    const vp = page.getViewport({ scale: 1 });
    expect(vp.width).toBeGreaterThan(100);
    expect(vp.height).toBeGreaterThan(100);

    const textContent = await page.getTextContent();
    const strings = textContent.items.map((item) =>
      "str" in item ? item.str : "",
    );
    expect(strings).toContain("Ø12.5 ±0.1");
    expect(strings).toContain("45° 孔深");

    const mockCtx = {
      save: vi.fn(),
      restore: vi.fn(),
      fillRect: vi.fn(),
      beginPath: vi.fn(),
      moveTo: vi.fn(),
      lineTo: vi.fn(),
      closePath: vi.fn(),
      arc: vi.fn(),
      stroke: vi.fn(),
      translate: vi.fn(),
      rotate: vi.fn(),
      fillText: vi.fn(),
      fillStyle: "",
      strokeStyle: "",
      lineCap: "",
      lineJoin: "",
      lineWidth: 1,
      font: "",
      textBaseline: "",
    };

    const task = page.render({
      canvas: null,
      canvasContext: mockCtx as unknown as CanvasRenderingContext2D,
      viewport: vp,
    });
    await task.promise;
    expect(mockCtx.stroke).toHaveBeenCalled();
    expect(mockCtx.fillText).toHaveBeenCalled();
    await doc.destroy();
  });
});

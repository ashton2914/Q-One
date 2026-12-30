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
    expect(vp.userUnit).toBe(1);
    expect(vp.rawDims).toEqual({
      pageWidth: vp.width,
      pageHeight: vp.height,
      pageX: 0,
      pageY: 0,
    });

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
      rect: vi.fn(),
      clip: vi.fn(),
      beginPath: vi.fn(),
      moveTo: vi.fn(),
      lineTo: vi.fn(),
      closePath: vi.fn(),
      arc: vi.fn(),
      stroke: vi.fn(),
      translate: vi.fn(),
      rotate: vi.fn(),
      scale: vi.fn(),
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
    expect(mockCtx.clip).toHaveBeenCalled();
    expect(mockCtx.stroke).toHaveBeenCalled();
    expect(mockCtx.fillText).toHaveBeenCalled();
    await doc.destroy();
  });

  it("clips geometry and text strictly to HEADER print-area limits and matches PDF physical page size", async () => {
    const printAreaDxf = `\
0
SECTION
2
HEADER
9
$INSUNITS
70
4
9
$LIMMIN
10
0.0
20
0.0
9
$LIMMAX
10
863.6
20
558.8
0
ENDSEC
0
SECTION
2
ENTITIES
0
LINE
8
0
10
100
20
100
11
500
21
300
0
LINE
8
0
10
950
20
100
11
1100
21
300
0
TEXT
8
0
10
200
20
200
40
5
1
IN_SHEET_NOTE
0
TEXT
8
0
10
-100
20
200
40
5
1
OFF_SHEET_LEFT
0
TEXT
8
0
10
950
20
200
40
5
1
OFF_SHEET_RIGHT
0
ENDSEC
0
EOF
`;
    const bytes = new TextEncoder().encode(printAreaDxf);
    const parsed = parseDxfDocument(bytes);

    expect(parsed.bbox).toEqual({
      minX: 0,
      minY: 0,
      maxX: 863.6,
      maxY: 558.8,
    });
    // ANSI D sheet (863.6 mm x 558.8 mm = 34 in x 22 in = 2448 pt x 1584 pt)
    expect(parsed.pageWidth).toBeCloseTo(2448, 1);
    expect(parsed.pageHeight).toBeCloseTo(1584, 1);

    // Off-sheet line (x=950..1100) must be excluded
    const polylines = parsed.commands.filter((c) => c.kind === "polyline");
    expect(polylines).toHaveLength(1);

    // Off-sheet text must be excluded from both commands and getTextContent()
    const texts = parsed.commands
      .filter((c) => c.kind === "text")
      .map((c) => c.text);
    expect(texts).toEqual(["IN_SHEET_NOTE"]);

    const doc = createDxfDocumentHandle(bytes);
    const page = await doc.getPage(1);
    const textContent = await page.getTextContent();
    const strings = textContent.items.map((item) =>
      "str" in item ? item.str : "",
    );
    expect(strings).toEqual(["IN_SHEET_NOTE"]);
    await doc.destroy();
  });

  it("parses multi-sheet Paper Space layouts with VIEWPORT projection in tabOrder order", async () => {
    const multiSheetDxf = `\
0
SECTION
2
HEADER
9
$INSUNITS
70
4
0
ENDSEC
0
SECTION
2
TABLES
0
BLOCK_RECORD
5
1F
2
*Paper_Space
0
BLOCK_RECORD
5
2F
2
*Paper_Space0
0
ENDSEC
0
SECTION
2
BLOCKS
0
BLOCK
2
*Paper_Space
10
0
20
0
0
TEXT
8
0
10
10
20
10
40
5
1
SHEET_ONE_TITLE
0
VIEWPORT
8
0
69
1
10
210
20
148.5
40
420
41
297
12
210
22
148.5
45
297
0
VIEWPORT
8
0
69
2
10
210
20
148.5
40
200
41
150
12
50
22
50
17
0
27
0
45
100
51
0
0
ENDBLK
0
BLOCK
2
*Paper_Space0
10
0
20
0
0
LINE
8
0
10
20
20
20
11
200
21
120
0
TEXT
8
0
10
30
20
30
40
5
1
SHEET_TWO_TITLE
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
0
10
20
20
20
11
80
21
80
0
TEXT
8
0
10
40
20
50
40
4
1
MODEL_VIEW_NOTE
0
ENDSEC
0
SECTION
2
OBJECTS
0
LAYOUT
1
Sheet2
71
2
72
1
44
297
45
210
330
2F
0
LAYOUT
1
Sheet1
71
1
72
1
44
420
45
297
330
1F
0
ENDSEC
0
EOF
`;
    const bytes = new TextEncoder().encode(multiSheetDxf);
    const parsed = parseDxfDocument(bytes);

    expect(parsed.pages).toHaveLength(2);
    expect(parsed.pages[0].name).toBe("Sheet1");
    expect(parsed.pages[1].name).toBe("Sheet2");
    // Sheet1 is A3 landscape (420x297 mm -> ~1190.55x841.89 pt)
    expect(parsed.pages[0].pageWidth).toBeCloseTo((420 * 72) / 25.4, 1);
    expect(parsed.pages[0].pageHeight).toBeCloseTo((297 * 72) / 25.4, 1);
    // Sheet2 is A4 landscape (297x210 mm -> ~841.89x595.28 pt)
    expect(parsed.pages[1].pageWidth).toBeCloseTo((297 * 72) / 25.4, 1);
    expect(parsed.pages[1].pageHeight).toBeCloseTo((210 * 72) / 25.4, 1);

    const doc = createDxfDocumentHandle(bytes);
    expect(doc.numPages).toBe(2);

    const p1 = await doc.getPage(1);
    const p1Text = (await p1.getTextContent()).items.map((it) => ("str" in it ? it.str : ""));
    expect(p1Text).toContain("SHEET_ONE_TITLE");
    expect(p1Text).toContain("MODEL_VIEW_NOTE");

    const p2 = await doc.getPage(2);
    const p2Text = (await p2.getTextContent()).items.map((it) => ("str" in it ? it.str : ""));
    expect(p2Text).toEqual(["SHEET_TWO_TITLE"]);

    await expect(doc.getPage(3)).rejects.toThrow();
    await doc.destroy();
  });

  it("routes untagged paper-space ENTITIES (67=1) to the active *Paper_Space layout, not Sheet 1", async () => {
    const dxf = `\
0
SECTION
2
HEADER
9
$INSUNITS
70
4
0
ENDSEC
0
SECTION
2
TABLES
0
BLOCK_RECORD
5
100
2
*Paper_Space0
0
BLOCK_RECORD
5
200
2
*Paper_Space
0
ENDSEC
0
SECTION
2
BLOCKS
0
BLOCK
2
*Paper_Space0
10
0
20
0
0
TEXT
8
0
10
20
20
20
40
5
1
ONLY_ON_SHEET_1
0
ENDBLK
0
BLOCK
2
*Paper_Space
10
0
20
0
0
ENDBLK
0
ENDSEC
0
SECTION
2
ENTITIES
0
TEXT
8
0
67
1
10
20
20
20
40
5
1
ONLY_ON_ACTIVE_SHEET_2
0
ENDSEC
0
SECTION
2
OBJECTS
0
LAYOUT
330
1A
1
Sheet1
71
1
72
1
44
420
45
297
330
100
0
LAYOUT
330
1A
1
Sheet2
71
2
72
1
44
420
45
297
330
200
0
ENDSEC
0
EOF
`;
    const bytes = new TextEncoder().encode(dxf);
    const doc = createDxfDocumentHandle(bytes);
    expect(doc.numPages).toBe(2);

    const p1 = await doc.getPage(1);
    const p1Text = (await p1.getTextContent()).items.map((it) => ("str" in it ? it.str : ""));
    expect(p1Text).toEqual(["ONLY_ON_SHEET_1"]);

    const p2 = await doc.getPage(2);
    const p2Text = (await p2.getTextContent()).items.map((it) => ("str" in it ? it.str : ""));
    expect(p2Text).toEqual(["ONLY_ON_ACTIVE_SHEET_2"]);

    await doc.destroy();
  });

  it("parses LEADER (with arrowhead), ACAD_TABLE (*T block), HATCH (solid fill), and applies render transform matrix", async () => {
    const richDxf = `\
0
SECTION
2
BLOCKS
0
BLOCK
2
*T1
10
0
20
0
0
LINE
8
0
10
0
20
0
11
40
21
0
0
LINE
8
0
10
0
20
10
11
40
21
10
0
ENDBLK
0
ENDSEC
0
SECTION
2
ENTITIES
0
LEADER
8
0
71
1
40
4.0
10
0
20
0
10
20
20
10
30
20
0
ACAD_TABLE
8
0
2
*T1
10
50
20
0
0
HATCH
8
0
70
1
91
1
92
1
93
4
72
1
10
10
20
10
11
20
21
10
72
1
10
20
20
11
20
21
20
72
1
10
20
20
11
10
21
20
72
1
10
10
20
20
11
10
21
10
0
ENDSEC
0
EOF
`;
    const bytes = new TextEncoder().encode(richDxf);
    const parsed = parseDxfDocument(bytes);

    // 1 LEADER polyline + 2 ACAD_TABLE lines
    expect(parsed.commands.filter((c) => c.kind === "polyline").length).toBe(3);
    // 1 LEADER arrowhead fill + 1 HATCH solid fill
    expect(parsed.commands.filter((c) => c.kind === "fill").length).toBe(2);

    const doc = createDxfDocumentHandle(bytes);
    const page = await doc.getPage(1);
    const vp = page.getViewport({ scale: 1 });
    const mockCtx = {
      save: vi.fn(),
      restore: vi.fn(),
      transform: vi.fn(),
      fillRect: vi.fn(),
      rect: vi.fn(),
      clip: vi.fn(),
      beginPath: vi.fn(),
      moveTo: vi.fn(),
      lineTo: vi.fn(),
      closePath: vi.fn(),
      arc: vi.fn(),
      stroke: vi.fn(),
      fill: vi.fn(),
      translate: vi.fn(),
      rotate: vi.fn(),
      scale: vi.fn(),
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
      transform: [2, 0, 0, 2, -100, -50],
    });
    await task.promise;
    expect(mockCtx.transform).toHaveBeenCalledWith(2, 0, 0, 2, -100, -50);
    expect(mockCtx.fill).toHaveBeenCalledWith("evenodd");
    expect(mockCtx.stroke).toHaveBeenCalled();
    await doc.destroy();
  });

  it("parses IMAGEDEF + IMAGE + embedded 999 comment raster preview", () => {
    const dxf = `\
0
SECTION
2
OBJECTS
0
IMAGEDEF
5
13E39
1
preview_img_1.png
0
ENDSEC
0
SECTION
2
ENTITIES
0
IMAGE
8
0
10
100
20
50
11
0.2
21
0
12
0
22
0.2
13
500
23
400
340
13E39
0
ENDSEC
999
QONE_EMBEDDED_IMAGE_START:preview_img_1.png:image/png
999
QONE_EMBEDDED_IMAGE_DATA:iVBORw0KGgo=
999
QONE_EMBEDDED_IMAGE_END
0
EOF
`;
    const parsed = parseDxfDocument(new TextEncoder().encode(dxf));
    const images = parsed.commands.filter((c) => c.kind === "image");
    expect(images).toHaveLength(1);
    expect(images[0].dataUrl).toBe("data:image/png;base64,iVBORw0KGgo=");
    expect(parsed.bbox.minX).toBeCloseTo(100, 1);
    expect(parsed.bbox.minY).toBeCloseTo(50, 1);
    expect(parsed.bbox.maxX).toBeCloseTo(200, 1);
    expect(parsed.bbox.maxY).toBeCloseTo(130, 1);
  });

  it("decodes Unicode/stacked escapes and preserves TEXT alignment and MTEXT attachment points", () => {
    expect(decodeDxfText("TOL \\U+00B10.15 \\S+0.20^-0.15;")).toBe(
      "TOL ±0.15 +0.20 -0.15",
    );

    const dxf = `\
0
SECTION
2
ENTITIES
0
TEXT
8
0
10
0
20
0
11
100
21
50
40
4
41
0.75
72
1
73
2
1
CENTERED_TEXT
0
MTEXT
8
0
10
200
20
100
40
5
41
60
71
5
1
\\W0.8;LINE1\\PLINE2
0
ENDSEC
0
EOF
`;
    const parsed = parseDxfDocument(new TextEncoder().encode(dxf));
    const texts = parsed.commands.filter((c) => c.kind === "text");
    const centered = texts.find((t) => t.text === "CENTERED_TEXT")!;
    expect(centered.x).toBeCloseTo(100, 3);
    expect(centered.y).toBeCloseTo(50, 3);
    expect(centered.align).toBe("center");
    expect(centered.baseline).toBe("middle");
    expect(centered.widthFactor).toBeCloseTo(0.75, 3);

    const line1 = texts.find((t) => t.text === "LINE1")!;
    const line2 = texts.find((t) => t.text === "LINE2")!;
    expect(line1.align).toBe("center");
    expect(line1.baseline).toBe("middle");
    expect(line1.widthFactor).toBeCloseTo(0.8, 3);
    expect(line1.maxWidth).toBeCloseTo(60, 3);
    // Middle-center 2-line block is centered vertically around y = 100
    expect((line1.y + line2.y) * 0.5).toBeCloseTo(100, 3);
    expect(line1.y).toBeGreaterThan(line2.y);
  });

  it("decodes gdt.shx symbols via STYLE table and inline \\fgdt; and ignores nested \\W0.0001; spacers", () => {
    expect(decodeDxfText("`", true)).toBe("±");
    expect(decodeDxfText("~", true)).toBe("°");
    expect(decodeDxfText("n", true)).toBe("Ø");
    expect(decodeDxfText("j", true)).toBe("⌖");
    expect(decodeDxfText("c", true)).toBe("⏥");
    expect(decodeDxfText("d", true)).toBe("⌓");
    expect(decodeDxfText("{\\fgdt;n}\\ftxt;{\\W0.8;11.01}")).toBe("Ø11.01");
    expect(decodeDxfText("{\\fgdt;q}")).toBe("℄");

    const dxf = `\
0
SECTION
2
TABLES
0
STYLE
2
STANDARD
3
txt
41
0.8
0
STYLE
2
TEXTSTYLE_7
3
gdt
41
1.0
0
ENDSEC
0
SECTION
2
ENTITIES
0
TEXT
8
0
7
TEXTSTYLE_7
10
10
20
10
40
4.0
1
\`
0
MTEXT
8
0
7
STANDARD
10
50
20
20
40
4.0
41
30.8
71
3
1
2X {\\ftxt;\\W0.0001;\\H0.0001;\\~}{\\ftxt;\\W0.5;\\H4.0; }150.00
0
ENDSEC
0
EOF
`;
    const parsed = parseDxfDocument(new TextEncoder().encode(dxf));
    const texts = parsed.commands.filter((c) => c.kind === "text");
    expect(texts.find((t) => t.text === "±")).toBeTruthy();
    const dim = texts.find((t) => t.text === "2X 150.00")!;
    expect(dim).toBeTruthy();
    // Must use STYLE widthFactor (0.8), NOT nested spacer \W0.0001;
    expect(dim.widthFactor).toBeCloseTo(0.8, 3);
  });
});

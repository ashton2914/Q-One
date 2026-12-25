import { describe, expect, it } from "vitest";
import type {
  Dimension,
  MetrologyDimensionEntry,
  PointGroup,
} from "../../types/project";
import {
  applyDirectMentionInsertion,
  applyMentionInsertion,
  buildMetrologyMentionCandidates,
  candidateToStepMention,
  detectActiveMentionQuery,
  filterMetrologyMentionCandidates,
  insertStepMentionInOrder,
  parseMetrologyStepSegments,
  pruneMetrologyStepMentions,
  resolveFigureElementClickMentionCandidate,
  resolvePointClickMentionCandidate,
} from "../metrologyMentions";

function makeEntry(): MetrologyDimensionEntry {
  return {
    dimensionId: "dim-1",
    lab: { equipmentName: "", fixtureName: "", steps: [] },
    gage: { gageName: "", inspectionFrequency: "", steps: [] },
    labFigures: [
      {
        id: "fig-lab-1",
        title: "Drawing P2",
        sourceKind: "pdf",
        drawingId: "drw-1",
        page: 2,
        view: { zoomFactor: 1, panX: 0, panY: 0 },
        points: [{ id: "pt-1", name: "P1", x: 0.2, y: 0.3 }],
        lines: [{ id: "ln-1", name: "L1", x1: 0.1, y1: 0.1, x2: 0.5, y2: 0.1 }],
        circles: [{ id: "cir-1", name: "C1", cx: 0.4, cy: 0.4, rx: 0.1, ry: 0.1 }],
        locked: false,
      },
    ],
    gageFigures: [
      {
        id: "fig-gage-1",
        title: "Gage Photo",
        sourceKind: "image",
        assetId: "asset-1",
        view: { zoomFactor: 1, panX: 0, panY: 0 },
        points: [{ id: "pt-2", name: "P2", x: 0.6, y: 0.6 }],
        lines: [],
        ellipses: [
          {
            id: "elp-1",
            name: "E1",
            cx: 0.5,
            cy: 0.5,
            rx: 0.2,
            ry: 0.1,
            rotationDeg: 0,
          },
        ],
        locked: false,
      },
    ],
  };
}

function makeDim(overrides: Partial<Dimension>): Dimension {
  return {
    id: "dim-1",
    drawingId: "drw-1",
    annotsetId: "as-1",
    page: 1,
    kind: "linear",
    balloonNumber: 1,
    dimensionType: "CTQ",
    name: "201",
    quantity: 1,
    nominal: "285.65",
    upperTol: "+0.15",
    lowerTol: "-0.15",
    unit: "mm",
    notes: "",
    marker: null,
    ...overrides,
  };
}

describe("metrologyMentions", () => {
  it("builds MTD and Annot candidates and prioritizes MTD elements in filtering", () => {
    const entry = makeEntry();
    const dims: Dimension[] = [
      makeDim({ id: "dim-1", balloonNumber: 1, name: "201" }),
      makeDim({ id: "dim-p1", balloonNumber: 2, name: "P1" }), // collides with MTD P1
      makeDim({ id: "dim-multi", balloonNumber: 3, name: "Outer Width" }),
    ];

    const candidates = buildMetrologyMentionCandidates({
      entry,
      scopedDimensions: dims,
    });

    const filteredP1 = filterMetrologyMentionCandidates(candidates, "p1");
    expect(filteredP1[0].group).toBe("mtd");
    expect(filteredP1[0].token).toBe("@P1");
    expect(filteredP1.some((c) => c.group === "annot")).toBe(true);

    // Multi-word dimension name uses @#<balloonNumber>
    const multi = candidates.find(
      (c) => c.group === "annot" && c.dimensionId === "dim-multi",
    );
    expect(multi?.token).toBe("@#3");
  });

  it("detects active @mention query and inserts token cleanly", () => {
    const q = detectActiveMentionQuery("Measure from @p", 15);
    expect(q).toEqual({ start: 13, end: 15, query: "p" });
    expect(detectActiveMentionQuery("email@domain.com", 16)).toBeNull();

    const applied = applyMentionInsertion("Measure from @p", q!, "@P1");
    expect(applied.nextText).toBe("Measure from @P1 ");
    expect(applied.nextCursor).toBe("Measure from @P1 ".length);
  });

  it("parses step text into text and mention segments preferring MTD on collision", () => {
    const entry = makeEntry();
    const dims: Dimension[] = [
      makeDim({ id: "dim-1", balloonNumber: 1, name: "201" }),
      makeDim({ id: "dim-p1", balloonNumber: 2, name: "P1" }),
    ];
    const candidates = buildMetrologyMentionCandidates({
      entry,
      scopedDimensions: dims,
    });

    const segments = parseMetrologyStepSegments(
      "Probe @P1 and @L1 then check @201.",
      candidates,
    );
    const mentions = segments.filter((s) => s.type === "mention");
    expect(mentions).toHaveLength(3);
    expect(mentions[0].candidate.group).toBe("mtd");
    expect(mentions[1].candidate.group).toBe("mtd");
    expect(mentions[2].candidate.group).toBe("annot");
    if (mentions[2].candidate.group === "annot") {
      expect(mentions[2].candidate.dimensionId).toBe("dim-1");
    }
  });

  it("disambiguates colliding @mention names using recorded step mentions", () => {
    const entry = makeEntry();
    const dims: Dimension[] = [
      makeDim({ id: "dim-p1", balloonNumber: 2, name: "P1" }),
    ];
    const candidates = buildMetrologyMentionCandidates({
      entry,
      scopedDimensions: dims,
    });

    const mtdP1 = candidates.find((c) => c.group === "mtd" && c.token === "@P1")!;
    const annotP1 = candidates.find((c) => c.group === "annot" && c.token === "@P1")!;

    const recorded = [
      candidateToStepMention(annotP1),
      candidateToStepMention(mtdP1),
    ];

    const segments = parseMetrologyStepSegments(
      "Compare @P1 against @P1",
      candidates,
      recorded,
    );
    const mentions = segments.filter((s) => s.type === "mention");
    expect(mentions).toHaveLength(2);
    expect(mentions[0].candidate.group).toBe("annot");
    if (mentions[0].candidate.group === "annot") {
      expect(mentions[0].candidate.dimensionId).toBe("dim-p1");
    }
    expect(mentions[1].candidate.group).toBe("mtd");
    if (mentions[1].candidate.group === "mtd") {
      expect(mentions[1].candidate.elementId).toBe("pt-1");
    }

    // Pruning drops removed tokens while preserving remaining order
    const pruned = pruneMetrologyStepMentions("Compare @P1 only", recorded);
    expect(pruned).toHaveLength(1);
    expect(pruned[0].group).toBe("annot");
    expect(pruned[0].dimensionId).toBe("dim-p1");
  });

  it("supports @mentioning drawing points and multi-word point groups", () => {
    const entry = makeEntry();
    const pt = makeDim({
      id: "pt-drw-1",
      kind: "point",
      balloonNumber: 10,
      name: "D1",
      page: 2,
      point: { x: "1.2", y: "3.4", z: "0", datums: [] },
    });
    const grp: PointGroup = {
      id: "grp-1",
      drawingId: "drw-1",
      annotsetId: "as-1",
      page: 2,
      name: "F1~F2, F5",
      pointIds: ["pt-drw-1"],
    };

    const candidates = buildMetrologyMentionCandidates({
      entry,
      scopedDimensions: [],
      drawingPoints: [pt],
      pointGroups: [grp],
    });

    const ptCand = candidates.find(
      (c) => c.group === "annot" && c.annotTargetKind === "point",
    )!;
    const grpCand = candidates.find(
      (c) => c.group === "annot" && c.annotTargetKind === "pointGroup",
    )!;
    expect(ptCand?.token).toBe("@D1");
    expect(grpCand?.token).toBe("@F1~F2, F5");

    const recorded = [
      candidateToStepMention(ptCand),
      candidateToStepMention(grpCand),
    ];
    const text = "Check @D1 and @F1~F2, F5 on P2.";
    const segments = parseMetrologyStepSegments(text, candidates, recorded);
    const mentions = segments.filter((s) => s.type === "mention");
    expect(mentions).toHaveLength(2);
    expect(mentions[0].text).toBe("@D1");
    expect(mentions[1].text).toBe("@F1~F2, F5");

    const pruned = pruneMetrologyStepMentions("Only @F1~F2, F5", recorded);
    expect(pruned).toHaveLength(1);
    expect(pruned[0].annotTargetKind).toBe("pointGroup");
    expect(pruned[0].pointGroupId).toBe("grp-1");
  });

  it("skips reference MetrologyPoints in step @mention candidates", () => {
    const entry = makeEntry();
    entry.gageFigures[0].points.push({
      id: "pt-ref-1",
      name: "P1",
      x: 0.3,
      y: 0.3,
      refPointId: "pt-1",
    });

    const candidates = buildMetrologyMentionCandidates({
      entry,
      scopedDimensions: [],
    });
    const mtdP1 = candidates.filter(
      (c) => c.group === "mtd" && c.elementKind === "point" && c.label === "P1",
    );
    expect(mtdP1).toHaveLength(1);
    expect(mtdP1[0].group === "mtd" && mtdP1[0].elementId).toBe("pt-1");
  });

  it("preserves annotTargetKind when resolving recorded mentions", () => {
    const entry = makeEntry();
    const pt = {
      id: "pt-drw-1",
      drawingId: "dwg-1",
      balloonNumber: 1,
      kind: "point" as const,
      name: "P1",
      dimensionType: "",
      nominal: "",
      upperTol: "",
      lowerTol: "",
      unit: "mm" as const,
      quantity: 1,
      notes: "",
      marker: { drawingId: "dwg-1", page: 1, x: 0.2, y: 0.3, width: 0, height: 0 },
    };
    const dim = {
      id: "dim-1",
      drawingId: "dwg-1",
      balloonNumber: 2,
      kind: "gdt" as const,
      name: "Flatness",
      dimensionType: "Flatness",
      nominal: "0.05",
      upperTol: "",
      lowerTol: "",
      unit: "mm" as const,
      quantity: 1,
      notes: "",
      marker: { drawingId: "dwg-1", page: 1, x: 0.5, y: 0.5, width: 0.1, height: 0.05 },
    };
    const candidates = buildMetrologyMentionCandidates({
      entry,
      scopedDimensions: [dim],
      drawingPoints: [pt],
    });
    const segments = parseMetrologyStepSegments("Measure @P1", candidates, [
      {
        group: "annot",
        token: "@P1",
        annotTargetKind: "point",
        dimensionId: "pt-drw-1",
      },
    ]);
    const mentionSeg = segments.find((s) => s.type === "mention");
    expect(mentionSeg?.type).toBe("mention");
    if (mentionSeg?.type === "mention" && mentionSeg.candidate.group === "annot") {
      expect(mentionSeg.candidate.annotTargetKind).toBe("point");
      expect(mentionSeg.candidate.dimensionId).toBe("pt-drw-1");
    }
  });

  describe("applyDirectMentionInsertion", () => {
    it("inserts into an empty string with trailing space", () => {
      expect(
        applyDirectMentionInsertion("", { start: 0, end: 0 }, "@P1"),
      ).toEqual({
        nextText: "@P1 ",
        nextCursor: 4,
        insertAt: 0,
      });
    });

    it("inserts after text without trailing space by prepending a space", () => {
      expect(
        applyDirectMentionInsertion("Measure", { start: 7, end: 7 }, "@P1"),
      ).toEqual({
        nextText: "Measure @P1 ",
        nextCursor: 12,
        insertAt: 8,
      });
    });

    it("inserts after text with trailing space without doubling space", () => {
      expect(
        applyDirectMentionInsertion("Measure ", { start: 8, end: 8 }, "@P1"),
      ).toEqual({
        nextText: "Measure @P1 ",
        nextCursor: 12,
        insertAt: 8,
      });
    });

    it("inserts mid-sentence before non-whitespace with trailing space", () => {
      expect(
        applyDirectMentionInsertion("From to", { start: 5, end: 5 }, "@P1"),
      ).toEqual({
        nextText: "From @P1 to",
        nextCursor: 9,
        insertAt: 5,
      });
    });

    it("inserts mid-sentence before existing space without duplicating trailing space", () => {
      expect(
        applyDirectMentionInsertion("From  to", { start: 5, end: 5 }, "@P1"),
      ).toEqual({
        nextText: "From @P1 to",
        nextCursor: 8,
        insertAt: 5,
      });
    });

    it("replaces a selected range cleanly", () => {
      expect(
        applyDirectMentionInsertion(
          "Measure ABC now",
          { start: 8, end: 11 },
          "@P1",
        ),
      ).toEqual({
        nextText: "Measure @P1 now",
        nextCursor: 11,
        insertAt: 8,
      });
    });

    it("replaces an active @query at cursor", () => {
      expect(
        applyDirectMentionInsertion("Measure @p", { start: 10, end: 10 }, "@P1"),
      ).toEqual({
        nextText: "Measure @P1 ",
        nextCursor: 12,
        insertAt: 8,
      });
    });
  });

  it("inserts duplicate step mentions in occurrence order", () => {
    const entry = makeEntry();
    const candidates = buildMetrologyMentionCandidates({
      entry,
      scopedDimensions: [],
    });
    const p1 = candidates.find(
      (c) => c.group === "mtd" && c.elementId === "pt-1",
    )!;
    const p2 = candidates.find(
      (c) => c.group === "mtd" && c.elementId === "pt-2",
    )!;
    const m1 = candidateToStepMention(p1);
    const m2 = candidateToStepMention(p2);

    const existing = [m1, m2];
    const next = insertStepMentionInOrder(existing, "Start @P1 to @P2", 0, m1);
    expect(next).toEqual([m1, m1, m2]);

    const after = insertStepMentionInOrder(existing, "@P1 to @P2 ", 11, m1);
    expect(after).toEqual([m1, m2, m1]);
  });

  it("resolves clicked MTD, reference, and drawing points to mention candidates", () => {
    const entry = makeEntry();
    const drwPt = makeDim({
      id: "pt-drw-1",
      kind: "point",
      balloonNumber: 1,
      name: "D1",
    });
    const candidates = buildMetrologyMentionCandidates({
      entry,
      scopedDimensions: [],
      drawingPoints: [drwPt],
    });

    expect(
      resolvePointClickMentionCandidate(
        { kind: "mtdPoint", pointId: "pt-1", figureId: "fig-lab-1" },
        candidates,
      )?.token,
    ).toBe("@P1");

    expect(
      resolvePointClickMentionCandidate(
        {
          kind: "mtdPoint",
          pointId: "pt-ref-mtd",
          figureId: "fig-gage-1",
          refPointId: "pt-1",
        },
        candidates,
      )?.token,
    ).toBe("@P1");

    expect(
      resolvePointClickMentionCandidate(
        {
          kind: "mtdPoint",
          pointId: "pt-ref-drw",
          figureId: "fig-gage-1",
          refDrawingPointId: "pt-drw-1",
        },
        candidates,
      )?.token,
    ).toBe("@D1");

    expect(
      resolvePointClickMentionCandidate(
        { kind: "drawingPoint", dimensionId: "pt-drw-1" },
        candidates,
      )?.token,
    ).toBe("@D1");

    expect(
      resolvePointClickMentionCandidate(
        { kind: "mtdPoint", pointId: "missing", figureId: "fig-lab-1" },
        candidates,
      ),
    ).toBeNull();
  });

  it("resolves clicked MTD lines, circles, ellipses, dimensions, and drawing notes", () => {
    const entry = makeEntry();
    const dim = makeDim({ id: "dim-1", balloonNumber: 1, name: "201" });
    const note = makeDim({
      id: "note-1",
      kind: "note",
      balloonNumber: 4,
      name: "N4",
      notes: "General note",
    });
    const candidates = buildMetrologyMentionCandidates({
      entry,
      scopedDimensions: [dim],
      drawingNotes: [note],
    });

    expect(
      resolveFigureElementClickMentionCandidate(
        {
          kind: "mtdElement",
          elementKind: "line",
          elementId: "ln-1",
          figureId: "fig-lab-1",
        },
        candidates,
      )?.token,
    ).toBe("@L1");

    expect(
      resolveFigureElementClickMentionCandidate(
        {
          kind: "mtdElement",
          elementKind: "circle",
          elementId: "cir-1",
          figureId: "fig-lab-1",
        },
        candidates,
      )?.token,
    ).toBe("@C1");

    expect(
      resolveFigureElementClickMentionCandidate(
        {
          kind: "mtdElement",
          elementKind: "ellipse",
          elementId: "elp-1",
          figureId: "fig-gage-1",
        },
        candidates,
      )?.token,
    ).toBe("@E1");

    expect(
      resolveFigureElementClickMentionCandidate(
        { kind: "annotElement", dimensionId: "dim-1" },
        candidates,
      )?.token,
    ).toBe("@201");

    expect(
      resolveFigureElementClickMentionCandidate(
        { kind: "annotElement", dimensionId: "note-1" },
        candidates,
      )?.token,
    ).toBe("@N4");
  });

  it("emits @figure and @plane mention candidates and resolves plane clicks (#321, #322)", () => {
    const entry = makeEntry();
    entry.labFigures[0] = {
      ...entry.labFigures[0],
      title: "Top View",
      planes: [
        {
          id: "pln-1",
          name: "PL1",
          vertices: [
            { x: 0.1, y: 0.1 },
            { x: 0.4, y: 0.1 },
            { x: 0.4, y: 0.4 },
          ],
        },
      ],
    };
    const candidates = buildMetrologyMentionCandidates({
      entry,
      scopedDimensions: [],
    });

    const figCandidate = candidates.find(
      (c) => c.group === "mtd" && c.elementKind === "figure",
    );
    expect(figCandidate?.token).toBe("@Top View");

    const planeCandidate = candidates.find(
      (c) => c.group === "mtd" && c.elementKind === "plane",
    );
    expect(planeCandidate?.token).toBe("@PL1");

    expect(
      resolveFigureElementClickMentionCandidate(
        {
          kind: "mtdElement",
          elementKind: "plane",
          elementId: "pln-1",
          figureId: "fig-lab-1",
        },
        candidates,
      )?.token,
    ).toBe("@PL1");

    const segments = parseMetrologyStepSegments(
      "Refer to @Top View and @PL1",
      candidates,
      [
        candidateToStepMention(figCandidate!),
        candidateToStepMention(planeCandidate!),
      ],
    );
    expect(segments).toHaveLength(4);
    expect(segments[1]).toMatchObject({
      type: "mention",
      text: "@Top View",
      candidate: { elementKind: "figure", figureId: "fig-lab-1" },
    });
    expect(segments[3]).toMatchObject({
      type: "mention",
      text: "@PL1",
      candidate: { elementKind: "plane", elementId: "pln-1" },
    });
  });
});

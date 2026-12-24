import { describe, expect, it } from "vitest";
import {
  addDiscussionComment,
  buildMentionCandidates,
  createDiscussionThread,
  deleteDiscussionComment,
  deleteDiscussionThread,
  extractActiveMentionQuery,
  insertMentionToken,
  parseDiscussionSegments,
  remapDiscussionMentions,
  resolveDiscussionMentionDimension,
  toggleDiscussionResolved,
} from "../discussions";
import { createEvenPageGrid } from "../drawingGrid";
import type { Dimension } from "../../types/project";

const sampleDims: Dimension[] = [
  {
    id: "dim-1",
    drawingId: "drw-1",
    annotsetId: "rev-1",
    page: 1,
    kind: "linear",
    balloonNumber: 157,
    dimensionType: "CTQ",
    name: "632",
    quantity: 1,
    nominal: "12.50",
    upperTol: "+0.05",
    lowerTol: "-0.05",
    unit: "mm",
    notes: "",
    marker: {
      drawingId: "drw-1",
      page: 1,
      x: 0.1,
      y: 0.1,
      width: 0.05,
      height: 0.03,
    },
  },
  {
    id: "dim-pt-1",
    drawingId: "drw-1",
    annotsetId: "rev-1",
    page: 1,
    kind: "point",
    balloonNumber: 0,
    dimensionType: "",
    name: "TP1",
    quantity: 1,
    nominal: "",
    upperTol: "",
    lowerTol: "",
    unit: "mm",
    notes: "",
    marker: {
      drawingId: "drw-1",
      page: 1,
      x: 0.6,
      y: 0.6,
      width: 0.02,
      height: 0.02,
    },
  },
];

describe("discussions", () => {
  it("creates threads, adds comments, toggles resolved/reopen, and deletes", () => {
    const thread = createDiscussionThread("Check @P1-A1 tolerance", [], "2026-12-01T10:00:00Z");
    expect(thread.status).toBe("open");
    expect(thread.comments).toEqual([]);

    const withComment = addDiscussionComment(
      [thread],
      thread.id,
      "Verified with supplier",
      [],
      "2026-12-01T10:05:00Z",
    );
    expect(withComment[0].comments).toHaveLength(1);
    expect(withComment[0].comments[0].content).toBe("Verified with supplier");

    const resolved = toggleDiscussionResolved(withComment, thread.id, "2026-12-01T10:10:00Z");
    expect(resolved[0].status).toBe("resolved");
    expect(resolved[0].resolvedAt).toBe("2026-12-01T10:10:00Z");

    const reopened = toggleDiscussionResolved(resolved, thread.id, "2026-12-01T10:15:00Z");
    expect(reopened[0].status).toBe("open");
    expect(reopened[0].resolvedAt).toBeUndefined();

    const afterDelComment = deleteDiscussionComment(
      reopened,
      thread.id,
      reopened[0].comments[0].id,
    );
    expect(afterDelComment[0].comments).toHaveLength(0);

    const afterDelThread = deleteDiscussionThread(afterDelComment, thread.id);
    expect(afterDelThread).toHaveLength(0);
  });

  it("extracts active @ mention query and inserts token cleanly", () => {
    expect(extractActiveMentionQuery("Check @P1", 9)).toEqual({
      startIndex: 6,
      query: "P1",
    });
    expect(extractActiveMentionQuery("email@domain.com", 16)).toBeNull();
    expect(extractActiveMentionQuery("Hello @", 7)).toEqual({
      startIndex: 6,
      query: "",
    });

    const inserted = insertMentionToken("Check @P1", 9, 6, "@P1-A1");
    expect(inserted.nextText).toBe("Check @P1-A1 ");
    expect(inserted.nextCursorPos).toBe(13);
  });

  it("builds page, grid, and annotation mention candidates and parses content segments", () => {
    const grids = [createEvenPageGrid(1, 2, 2)];
    const candidates = buildMentionCandidates({
      pageCount: 2,
      pageGrids: grids,
      dimensions: sampleDims,
    });
    expect(candidates.some((c) => c.token === "@P1" && c.kind === "page")).toBe(true);
    expect(candidates.some((c) => c.token === "@P1-A1" && c.kind === "grid")).toBe(true);
    expect(
      candidates.some(
        (c) => c.token === "@#632" && c.kind === "annotation" && c.dimensionId === "dim-1",
      ),
    ).toBe(true);
    expect(
      candidates.some(
        (c) => c.token === "@Pt:TP1" && c.kind === "annotation" && c.dimensionId === "dim-pt-1",
      ),
    ).toBe(true);

    const segments = parseDiscussionSegments(
      "Mismatch in @P1-A1 on @#632 and see @P2",
      [],
      { pageCount: 2, pageGrids: grids, dimensions: sampleDims },
    );
    const mentionSegs = segments.filter((s) => s.type === "mention");
    expect(mentionSegs).toHaveLength(3);
    expect(mentionSegs[0].mention.kind).toBe("grid");
    expect(mentionSegs[0].mention.zone).toBe("A1");
    expect(mentionSegs[1].mention.kind).toBe("annotation");
    expect(mentionSegs[1].mention.dimensionId).toBe("dim-1");
    expect(mentionSegs[2].mention.kind).toBe("page");
    expect(mentionSegs[2].mention.page).toBe(2);
  });

  it("does not let stale or missing recorded annotation dimensionId overwrite live candidates", () => {
    const dims: Dimension[] = [
      ...sampleDims,
      {
        id: "dim-701a",
        drawingId: "drw-1",
        annotsetId: "rev-1",
        page: 1,
        kind: "linear",
        balloonNumber: 158,
        dimensionType: "",
        name: "701-A",
        quantity: 1,
        nominal: "20.00",
        upperTol: "",
        lowerTol: "",
        unit: "mm",
        notes: "",
        marker: null,
      },
    ];

    const segments = parseDiscussionSegments(
      "Check @#632 and @#701-A",
      [
        {
          token: "@#632",
          kind: "annotation",
          dimensionId: "stale-dim-632",
          label: "#632",
        },
        {
          token: "@#701-A",
          kind: "annotation",
          label: "#701-A",
        },
      ],
      { pageCount: 1, dimensions: dims },
    );

    const mentionSegs = segments.filter((s) => s.type === "mention");
    expect(mentionSegs).toHaveLength(2);
    expect(mentionSegs[0].mention.dimensionId).toBe("dim-1");
    expect(mentionSegs[1].mention.dimensionId).toBe("dim-701a");
  });

  it("resolves annotation mentions by exact ID, normalized token, or stripped code/label", () => {
    const dims: Dimension[] = [
      ...sampleDims,
      {
        id: "dim-701a",
        drawingId: "drw-1",
        annotsetId: "rev-1",
        page: 2,
        kind: "linear",
        balloonNumber: 158,
        dimensionType: "",
        name: "701-A",
        quantity: 1,
        nominal: "20.00",
        upperTol: "",
        lowerTol: "",
        unit: "mm",
        notes: "",
        marker: null,
      },
      {
        id: "dim-balloon-only",
        drawingId: "drw-1",
        annotsetId: "rev-1",
        page: 2,
        kind: "linear",
        balloonNumber: 205,
        dimensionType: "",
        name: "",
        quantity: 1,
        nominal: "5.00",
        upperTol: "",
        lowerTol: "",
        unit: "mm",
        notes: "",
        marker: null,
      },
    ];

    // (a) Exact dimensionId
    expect(
      resolveDiscussionMentionDimension(
        { token: "@#old", kind: "annotation", dimensionId: "dim-1" },
        dims,
      )?.id,
    ).toBe("dim-1");

    // (b) Normalized formatAnnotationMentionToken match (case-insensitive)
    expect(
      resolveDiscussionMentionDimension(
        { token: " @#701-a ", kind: "annotation", dimensionId: "stale-id" },
        dims,
      )?.id,
    ).toBe("dim-701a");
    expect(
      resolveDiscussionMentionDimension(
        { token: "@pt:tp1", kind: "annotation", dimensionId: "stale-pt" },
        dims,
      )?.id,
    ).toBe("dim-pt-1");

    // (c) Stripped code/label matching d.name or String(d.balloonNumber) case-insensitively
    expect(
      resolveDiscussionMentionDimension(
        { token: "701-a", kind: "annotation" },
        dims,
      )?.id,
    ).toBe("dim-701a");
    expect(
      resolveDiscussionMentionDimension(
        { token: "#701-A", kind: "annotation", dimensionId: "missing" },
        dims,
      )?.id,
    ).toBe("dim-701a");
    expect(
      resolveDiscussionMentionDimension(
        { token: "@#999", kind: "annotation", label: "701-a" },
        dims,
      )?.id,
    ).toBe("dim-701a");
    expect(
      resolveDiscussionMentionDimension(
        { token: "@#205", kind: "annotation", dimensionId: "missing" },
        dims,
      )?.id,
    ).toBe("dim-balloon-only");

    // Non-annotation or unmatched returns null
    expect(
      resolveDiscussionMentionDimension(
        { token: "@P1", kind: "page", page: 1 },
        dims,
      ),
    ).toBeNull();
    expect(
      resolveDiscussionMentionDimension(
        { token: "@#does-not-exist", kind: "annotation", dimensionId: "missing" },
        dims,
      ),
    ).toBeNull();
  });

  it("remaps dimensionId on thread and comment mentions", () => {
    const threads = [
      {
        ...createDiscussionThread(
          "Check @#632 on @P1",
          [
            { token: "@#632", kind: "annotation" as const, dimensionId: "old-1", label: "#632" },
            { token: "@P1", kind: "page" as const, page: 1, label: "P1" },
          ],
          "2026-12-01T10:00:00Z",
        ),
        comments: [
          {
            id: "cmt-1",
            content: "Also @#701-A",
            mentions: [
              { token: "@#701-A", kind: "annotation" as const, dimensionId: "old-2", label: "#701-A" },
              { token: "@#999", kind: "annotation" as const, dimensionId: "unmapped", label: "#999" },
            ],
            createdAt: "2026-12-01T10:05:00Z",
          },
        ],
      },
    ];

    const dimIdMap = new Map([
      ["old-1", "new-1"],
      ["old-2", "new-2"],
    ]);

    const remapped = remapDiscussionMentions(threads, dimIdMap);
    expect(remapped[0].mentions?.[0].dimensionId).toBe("new-1");
    expect(remapped[0].mentions?.[1]).toEqual({ token: "@P1", kind: "page", page: 1, label: "P1" });
    expect(remapped[0].comments[0].mentions?.[0].dimensionId).toBe("new-2");
    expect(remapped[0].comments[0].mentions?.[1].dimensionId).toBe("unmapped");
    // Input remains unmutated
    expect(threads[0].mentions?.[0].dimensionId).toBe("old-1");
  });
});

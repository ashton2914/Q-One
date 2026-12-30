import { describe, expect, it } from "vitest";
import type { DrawingEntry } from "../../types/project";
import {
  addModelViewToAnnotset,
  applyDraftUpdatedToDrawingList,
  canCreateAnnotsetOnDrawing,
  canEditDrawingVersion,
  canModifyDrawing2d3d,
  canOpenPromoteModal,
  canPromoteDraftToOfficial,
  clampPageForUpdatedDrawing,
  collectRemoteCloneBlobTransfers,
  cloneOfficialToDraft,
  createBlankDraftDrawing,
  getBreadcrumbDraftState,
  getDraftSidebarState,
  isDraftDrawing,
  promoteDraftToOfficial,
  validateDrawingVersionUpdate,
  validateOfficialVersion,
} from "../draftDrawings";

describe("draftDrawings", () => {
  it("isDraftDrawing_returns_false_when_status_missing_or_official", () => {
    expect(isDraftDrawing(null)).toBe(false);
    expect(isDraftDrawing(undefined)).toBe(false);
    expect(isDraftDrawing({})).toBe(false);
    expect(isDraftDrawing({ status: undefined })).toBe(false);
    expect(isDraftDrawing({ status: "official" })).toBe(false);
    expect(isDraftDrawing({ status: "draft" })).toBe(true);
  });

  it("canCreateAnnotsetOnDrawing_blocks_draft_and_allows_official", () => {
    expect(canCreateAnnotsetOnDrawing(null)).toBe(false);
    expect(canCreateAnnotsetOnDrawing(undefined)).toBe(false);
    expect(canCreateAnnotsetOnDrawing({ status: "draft" })).toBe(false);
    expect(canCreateAnnotsetOnDrawing({ status: "official" })).toBe(true);
    expect(canCreateAnnotsetOnDrawing({})).toBe(true);
  });

  it("canEditDrawingVersion_and_validateDrawingVersionUpdate_lock_official_and_block_duplicates", () => {
    expect(canEditDrawingVersion(null)).toBe(false);
    expect(canEditDrawingVersion({ status: "official" })).toBe(false);
    expect(canEditDrawingVersion({})).toBe(false);
    expect(canEditDrawingVersion({ status: "draft" })).toBe(true);

    const siblings = [
      { id: "d1", version: "Rev A" },
      { id: "d2", version: "Rev B" },
    ];
    expect(
      validateDrawingVersionUpdate({
        version: "Rev C",
        drawingId: "d1",
        drawingStatus: "official",
        siblingDrawings: siblings,
      }),
    ).toEqual({ ok: false, reason: "official_locked" });

    expect(
      validateDrawingVersionUpdate({
        version: "   ",
        drawingId: "d2",
        drawingStatus: "draft",
        siblingDrawings: siblings,
      }),
    ).toEqual({ ok: false, reason: "empty" });

    expect(
      validateDrawingVersionUpdate({
        version: " rev a ",
        drawingId: "d2",
        drawingStatus: "draft",
        siblingDrawings: siblings,
      }),
    ).toEqual({ ok: false, reason: "duplicate" });

    expect(
      validateDrawingVersionUpdate({
        version: " Rev C ",
        drawingId: "d2",
        drawingStatus: "draft",
        siblingDrawings: siblings,
      }),
    ).toEqual({ ok: true, normalized: "Rev C" });
  });

  it("canPromoteDraftToOfficial_rejects_blank_and_3d_only_drafts_requiring_pageCount_gte_1", () => {
    const blankDraft = createBlankDraftDrawing({
      id: "drw-blank",
      version: "Rev A",
      createdBy: "ashton",
      nowIso: "2026-12-28T07:00:00Z",
    });
    expect(blankDraft.status).toBe("draft");
    expect(blankDraft.pageCount).toBe(0);
    expect(blankDraft.archivePath).toBe("");
    expect(blankDraft.annotsets).toEqual([]);
    expect(blankDraft.latestAnnotsetId).toBeNull();
    expect(blankDraft.model3d).toBeNull();
    expect(blankDraft.draftWorkspace?.sources).toEqual([]);
    expect(blankDraft.draftWorkspace?.revisions).toEqual([]);

    const blankCheck = canPromoteDraftToOfficial(blankDraft);
    expect(blankCheck.ok).toBe(false);
    if (!blankCheck.ok) {
      expect(blankCheck.reason.length).toBeGreaterThan(0);
    }

    const modelOnlyDraft: DrawingEntry = {
      ...blankDraft,
      id: "drw-3d-only",
      model3d: {
        filename: "bracket.step",
        archivePath: "models/drw-3d-only.step",
        format: "step",
        fileSize: 2048,
      },
    };
    const modelOnlyCheck = canPromoteDraftToOfficial(modelOnlyDraft);
    expect(modelOnlyCheck.ok).toBe(false);

    const zeroPageDraft: DrawingEntry = {
      ...blankDraft,
      filename: "bracket.pdf",
      archivePath: "drawings/drw-blank.pdf",
      pageCount: 0,
    };
    expect(canPromoteDraftToOfficial(zeroPageDraft).ok).toBe(false);

    const missingPathDraft: DrawingEntry = {
      ...blankDraft,
      filename: "bracket.pdf",
      archivePath: "   ",
      pageCount: 2,
    };
    expect(canPromoteDraftToOfficial(missingPathDraft).ok).toBe(false);

    const alreadyOfficial: DrawingEntry = {
      id: "drw-official",
      version: "Rev A",
      filename: "bracket.pdf",
      archivePath: "drawings/drw-official.pdf",
      pageCount: 1,
      status: "official",
    };
    expect(canPromoteDraftToOfficial(alreadyOfficial).ok).toBe(false);

    const readyDraft: DrawingEntry = {
      ...modelOnlyDraft,
      filename: "bracket.pdf",
      archivePath: "drawings/drw-3d-only.pdf",
      pageCount: 1,
    };
    expect(canPromoteDraftToOfficial(readyDraft)).toEqual({ ok: true });
  });

  it("cloneOfficialToDraft_copies_pdf_model3d_and_sources_but_strips_annotsets", () => {
    const source: DrawingEntry = {
      id: "drw-orig",
      version: "Rev A",
      filename: "bracket.pdf",
      archivePath: "drawings/drw-orig.pdf",
      pageCount: 3,
      status: "official",
      annotsets: [
        {
          id: "rev-drw-orig-1",
          name: "Annotset 1",
          createdAt: "2026-12-01T00:00:00Z",
          locked: true,
        },
        {
          id: "rev-drw-orig-2",
          name: "Annotset 2",
          createdAt: "2026-12-10T00:00:00Z",
        },
      ],
      latestAnnotsetId: "rev-drw-orig-2",
      model3d: {
        filename: "bracket.step",
        archivePath: "models/drw-orig.step",
        format: "step",
        fileSize: 4096,
        sha256: "sha-step",
        qmeshArchivePath: "models/drw-orig.qmesh",
        savedViews: [
          {
            id: "view-1",
            name: "Iso",
            createdAt: "2026-12-01T00:00:00Z",
            camera: {
              position: [10, 10, 10],
              target: [0, 0, 0],
              up: [0, 1, 0],
            },
          },
        ],
      },
      draftWorkspace: {
        adapterId: "mcad_opensource",
        entryPath: "src/bracket.py",
        sources: [
          {
            path: "src/bracket.py",
            kind: "python-build123d",
            archivePath: "drafts/drw-orig/src/bracket.py",
            sha256: "sha-py",
            updatedAt: "2026-12-01T00:00:00Z",
          },
        ],
        buildMetadata: { units: "mm" },
        revisions: [
          {
            id: "drev-1",
            createdAt: "2026-12-01T00:00:00Z",
            summary: "Initial bracket",
            actor: "ai",
            model3dSha256: "sha-step",
          },
        ],
        readOnly: true,
      },
    };

    const cloned = cloneOfficialToDraft({
      source,
      newId: "drw-draft-2",
      version: "Rev B (Draft)",
      createdBy: "alice",
      nowIso: "2026-12-28T07:10:00Z",
    });

    expect(cloned.id).toBe("drw-draft-2");
    expect(cloned.version).toBe("Rev B (Draft)");
    expect(cloned.status).toBe("draft");
    expect(cloned.filename).toBe("bracket.pdf");
    expect(cloned.pageCount).toBe(3);
    expect(cloned.archivePath).toBe("drawings/drw-draft-2.pdf");
    expect(cloned.annotsets).toEqual([]);
    expect(cloned.latestAnnotsetId).toBeNull();
    expect(cloned.createdAt).toBe("2026-12-28T07:10:00Z");
    expect(cloned.updatedAt).toBe("2026-12-28T07:10:00Z");
    expect(cloned.createdBy).toBe("alice");
    expect(cloned.updatedBy).toBe("alice");

    expect(cloned.model3d).not.toBeNull();
    expect(cloned.model3d?.archivePath).toBe("models/drw-draft-2.step");
    expect(cloned.model3d?.qmeshArchivePath).toBe("models/drw-draft-2.qmesh");
    expect(cloned.model3d?.sha256).toBe("sha-step");
    expect(cloned.model3d?.savedViews).toHaveLength(1);
    expect(cloned.model3d?.savedViews).not.toBe(source.model3d?.savedViews);

    expect(cloned.draftWorkspace?.readOnly).toBe(false);
    expect(cloned.draftWorkspace?.adapterId).toBe("mcad_opensource");
    expect(cloned.draftWorkspace?.entryPath).toBe("src/bracket.py");
    expect(cloned.draftWorkspace?.buildMetadata).toEqual({ units: "mm" });
    expect(cloned.draftWorkspace?.sources).toEqual([
      {
        path: "src/bracket.py",
        kind: "python-build123d",
        archivePath: "drafts/drw-draft-2/src/bracket.py",
        sha256: "sha-py",
        updatedAt: "2026-12-01T00:00:00Z",
      },
    ]);
    expect(cloned.draftWorkspace?.revisions).toEqual(source.draftWorkspace?.revisions);

    // Official drawing without prior draftWorkspace or model3d
    const pdfOnlyOfficial: DrawingEntry = {
      id: "drw-pdf-only",
      version: "Rev 1",
      filename: "plate.pdf",
      archivePath: "drawings/drw-pdf-only.pdf",
      pageCount: 1,
      annotsets: [
        { id: "rev-drw-pdf-only-1", name: "Annotset 1", createdAt: "2026-12-01T00:00:00Z" },
      ],
      latestAnnotsetId: "rev-drw-pdf-only-1",
    };
    const clonedPdfOnly = cloneOfficialToDraft({
      source: pdfOnlyOfficial,
      newId: "drw-pdf-draft",
      version: "Rev 2",
      nowIso: "2026-12-28T07:12:00Z",
    });
    expect(clonedPdfOnly.status).toBe("draft");
    expect(clonedPdfOnly.archivePath).toBe("drawings/drw-pdf-draft.pdf");
    expect(clonedPdfOnly.model3d).toBeNull();
    expect(clonedPdfOnly.annotsets).toEqual([]);
    expect(clonedPdfOnly.latestAnnotsetId).toBeNull();
    expect(clonedPdfOnly.draftWorkspace).toEqual({
      sources: [],
      revisions: [],
      readOnly: false,
    });
  });

  it("canModifyDrawing2d3d_allows_only_draft_and_validateOfficialVersion_checks_empty_and_duplicate", () => {
    expect(canModifyDrawing2d3d(null)).toBe(false);
    expect(canModifyDrawing2d3d({ status: "official" })).toBe(false);
    expect(canModifyDrawing2d3d({ status: "draft" })).toBe(true);

    expect(
      validateOfficialVersion({
        version: "   ",
        drawingId: "d1",
        siblingDrawings: [],
      }),
    ).toEqual({ ok: false, reason: "empty" });

    expect(
      validateOfficialVersion({
        version: " rev a ",
        drawingId: "d2",
        siblingDrawings: [
          { id: "d1", version: "Rev A" },
          { id: "d2", version: "Draft" },
        ],
      }),
    ).toEqual({ ok: false, reason: "duplicate" });

    expect(
      validateOfficialVersion({
        version: " Rev B ",
        drawingId: "d2",
        siblingDrawings: [
          { id: "d1", version: "Rev A" },
          { id: "d2", version: "Rev B" },
        ],
      }),
    ).toEqual({ ok: true, normalized: "Rev B" });
  });

  it("addModelViewToAnnotset_deep_clones_and_deduplicates_name", () => {
    const existing = [
      {
        id: "av-1",
        name: "Iso Front",
        createdAt: "2026-12-28T00:00:00Z",
        camera: {
          position: [1, 2, 3] as [number, number, number],
          target: [0, 0, 0] as [number, number, number],
          up: [0, 1, 0] as [number, number, number],
        },
      },
    ];
    const modelView = {
      id: "mv-1",
      name: "Iso Front",
      createdAt: "2026-12-27T00:00:00Z",
      camera: {
        position: [10, 20, 30] as [number, number, number],
        target: [0, 0, 0] as [number, number, number],
        up: [0, 1, 0] as [number, number, number],
      },
      hiddenNodeIds: ["n1"],
    };
    const next = addModelViewToAnnotset(
      existing,
      modelView,
      "av-2",
      "2026-12-29T00:00:00Z",
    );
    expect(next).toHaveLength(2);
    expect(next[1].id).toBe("av-2");
    expect(next[1].name).toBe("Iso Front (2)");
    expect(next[1].hiddenNodeIds).toEqual(["n1"]);
    expect(next[1].hiddenNodeIds).not.toBe(modelView.hiddenNodeIds);
  });

  it("promoteDraftToOfficial_sets_official_freezes_draftWorkspace_and_leaves_annotsets_empty", () => {
    const draft: DrawingEntry = {
      id: "drw-draft-1",
      version: "Rev A",
      filename: "housing.pdf",
      archivePath: "drawings/drw-draft-1.pdf",
      pageCount: 2,
      status: "draft",
      annotsets: [],
      latestAnnotsetId: null,
      draftWorkspace: {
        adapterId: "mcad_opensource",
        entryPath: "src/housing.py",
        sources: [
          {
            path: "src/housing.py",
            kind: "python-build123d",
            archivePath: "drafts/drw-draft-1/src/housing.py",
            updatedAt: "2026-12-28T06:50:00Z",
          },
        ],
        revisions: [],
        readOnly: false,
      },
      createdBy: "bob",
      createdAt: "2026-12-28T06:00:00Z",
    };

    const promoted = promoteDraftToOfficial({
      drawing: draft,
      version: " Rev B ",
      siblingDrawings: [{ id: "drw-old", version: "Rev A" }, draft],
      nowIso: "2026-12-28T07:15:00Z",
      updatedBy: "carol",
    });

    expect(promoted.status).toBe("official");
    expect(promoted.version).toBe("Rev B");
    expect(promoted.draftWorkspace?.readOnly).toBe(true);
    expect(promoted.draftWorkspace?.sources).toEqual(draft.draftWorkspace?.sources);
    expect(promoted.annotsets).toEqual([]);
    expect(promoted.latestAnnotsetId).toBeNull();
    expect(promoted.updatedAt).toBe("2026-12-28T07:15:00Z");
    expect(promoted.updatedBy).toBe("carol");

    // Input draft must not be mutated
    expect(draft.status).toBe("draft");
    expect(draft.draftWorkspace?.readOnly).toBe(false);
    expect(draft.annotsets).toEqual([]);

    // Rejects empty or duplicate version
    expect(() =>
      promoteDraftToOfficial({
        drawing: draft,
        version: "   ",
        nowIso: "2026-12-28T07:16:00Z",
      }),
    ).toThrow(/valid version/i);
    expect(() =>
      promoteDraftToOfficial({
        drawing: draft,
        version: "rev a",
        siblingDrawings: [{ id: "drw-old", version: "Rev A" }],
        nowIso: "2026-12-28T07:16:00Z",
      }),
    ).toThrow(/already exists/i);

    // Rejects invalid draft on promotion
    const blank = createBlankDraftDrawing({
      id: "drw-empty",
      version: "Rev 0",
      nowIso: "2026-12-28T07:00:00Z",
    });
    expect(canOpenPromoteModal(blank).ok).toBe(false);
    expect(() =>
      promoteDraftToOfficial({
        drawing: blank,
        nowIso: "2026-12-28T07:15:00Z",
      }),
    ).toThrow();
  });

  it("draft_drawing_displays_draft_badge_and_disables_annotset_creation", () => {
    const draftWithPdf: DrawingEntry = {
      id: "drw-draft-ui",
      version: "Rev A",
      filename: "bracket.pdf",
      archivePath: "drawings/drw-draft-ui.pdf",
      pageCount: 2,
      status: "draft",
      annotsets: [],
      latestAnnotsetId: null,
    };

    const sidebarState = getDraftSidebarState(draftWithPdf, true);
    expect(sidebarState).toEqual({
      isDraft: true,
      showDraftBadge: true,
      canCreateAnnotset: false,
      annotsetDisabledReason: "draft",
    });

    const breadcrumbState = getBreadcrumbDraftState(draftWithPdf);
    expect(breadcrumbState).toEqual({ showDraftBadge: true });

    const officialWithPdf: DrawingEntry = {
      ...draftWithPdf,
      status: "official",
    };
    expect(getDraftSidebarState(officialWithPdf, true)).toEqual({
      isDraft: false,
      showDraftBadge: false,
      canCreateAnnotset: true,
      annotsetDisabledReason: null,
    });
    expect(getBreadcrumbDraftState(officialWithPdf)).toEqual({
      showDraftBadge: false,
    });
    expect(getBreadcrumbDraftState(null)).toEqual({ showDraftBadge: false });
  });

  it("draft_updated_event_clamps_current_page_within_new_page_count", () => {
    expect(clampPageForUpdatedDrawing(5, 3)).toBe(3);
    expect(clampPageForUpdatedDrawing(2, 3)).toBe(2);
    expect(clampPageForUpdatedDrawing(0, 3)).toBe(1);
    expect(clampPageForUpdatedDrawing(4, 0)).toBe(1);

    const existingDraft = createBlankDraftDrawing({
      id: "drw-1",
      version: "Rev A",
      nowIso: "2026-12-28T07:00:00Z",
    });
    const updatedDraft: DrawingEntry = {
      ...existingDraft,
      filename: "bracket.pdf",
      archivePath: "drawings/drw-1.pdf",
      pageCount: 3,
      updatedAt: "2026-12-28T07:30:00Z",
    };

    const mergedExisting = applyDraftUpdatedToDrawingList(
      [existingDraft],
      updatedDraft,
    );
    expect(mergedExisting).toHaveLength(1);
    expect(mergedExisting[0].pageCount).toBe(3);

    const mergedCreated = applyDraftUpdatedToDrawingList([], updatedDraft);
    expect(mergedCreated).toHaveLength(1);
    expect(mergedCreated[0].id).toBe("drw-1");
  });

  it("collectRemoteCloneBlobTransfers_maps_pdf_model3d_qmesh_and_draft_sources", () => {
    const source: DrawingEntry = {
      id: "drw-src",
      version: "C",
      filename: "assy.pdf",
      archivePath: "drawings/drw-src.pdf",
      pageCount: 3,
      model3d: {
        filename: "assy.stp",
        archivePath: "models/drw-src.stp",
        format: "stp",
        fileSize: 1024,
        sha256: "sha-stp",
        qmeshArchivePath: "models/drw-src.qmesh",
      },
      draftWorkspace: {
        sources: [
          {
            path: "src/assy.py",
            kind: "python-build123d",
            archivePath: "drafts/drw-src/src/assy.py",
            updatedAt: "2026-12-28T00:00:00Z",
          },
        ],
        revisions: [],
      },
    };
    const cloned = cloneOfficialToDraft({
      source,
      newId: "drw-clone",
      version: "C (Draft)",
      nowIso: "2026-12-28T08:00:00Z",
    });

    expect(collectRemoteCloneBlobTransfers(source, cloned)).toEqual([
      { kind: "pdf", sourcePath: "drawings/drw-src.pdf", targetPath: "drawings/drw-clone.pdf" },
      { kind: "model3d", sourcePath: "models/drw-src.stp", targetPath: "models/drw-clone.stp" },
      { kind: "qmesh", sourcePath: "models/drw-src.qmesh", targetPath: "models/drw-clone.qmesh" },
      { kind: "draftSource", sourcePath: "drafts/drw-src/src/assy.py", targetPath: "drafts/drw-clone/src/assy.py" },
    ]);
  });
});

import { describe, expect, it } from "vitest";
import {
  DEFAULT_MCP_SETTINGS,
  buildMcpClientConfigSnippet,
  buildMcpEndpointUrl,
  generateMcpApiKey,
  isLoopbackHost,
  mergeMcpCreatedReview,
  normalizeMcpSettings,
  type McpCreatedReviewPayload,
} from "../mcp";
import type { ProjectData } from "../../types/project";

function makeSampleProject(): ProjectData {
  return {
    schemaVersion: 1,
    projectId: "proj-1",
    name: "Sample Project",
    createdAt: "2026-11-30T00:00:00Z",
    updatedAt: "2026-11-30T00:00:00Z",
    parts: [],
    drawings: [
      {
        id: "drw-1",
        version: "Rev A",
        filename: "part.pdf",
        archivePath: "drawings/drw-1.pdf",
        pageCount: 2,
        annotationRevisions: [
          {
            id: "rev-1",
            name: "Review 1",
            createdAt: "2026-11-30T00:00:00Z",
            updatedAt: "2026-11-30T00:00:00Z",
          },
        ],
        latestAnnotationRevisionId: "rev-1",
      },
    ],
    dimensions: [
      {
        id: "dim-existing",
        drawingId: "drw-1",
        annotationRevisionId: "rev-1",
        page: 1,
        kind: "linear",
        balloonNumber: 1,
        dimensionType: "CTQ",
        name: "101",
        quantity: 1,
        nominal: "25.00",
        upperTol: "+0.05",
        lowerTol: "-0.05",
        unit: "mm",
        notes: "User concurrent edit",
        gdt: null,
        point: null,
        linkedPointIds: [],
        linkedNoteIds: [],
        marker: null,
      },
    ],
    pointGroups: [],
  };
}

describe("MCP frontend helpers", () => {
  it("normalizes MCP settings with enabled=true default and clamps invalid ports", () => {
    expect(normalizeMcpSettings(undefined)).toEqual(DEFAULT_MCP_SETTINGS);
    expect(DEFAULT_MCP_SETTINGS).toEqual({
      enabled: true,
      host: "127.0.0.1",
      port: 47891,
      apiKey: "",
    });

    expect(
      normalizeMcpSettings({
        enabled: false,
        host: "  localhost  ",
        port: 0,
        apiKey: "secret",
      }),
    ).toEqual({
      enabled: false,
      host: "localhost",
      port: 47891,
      apiKey: "secret",
    });

    expect(normalizeMcpSettings({ port: 99999 }).port).toBe(65535);
    expect(normalizeMcpSettings({ host: "   " }).host).toBe("127.0.0.1");
  });

  it("identifies loopback hosts accurately", () => {
    expect(isLoopbackHost("127.0.0.1")).toBe(true);
    expect(isLoopbackHost("localhost")).toBe(true);
    expect(isLoopbackHost("::1")).toBe(true);
    expect(isLoopbackHost("[::1]")).toBe(true);
    expect(isLoopbackHost("0.0.0.0")).toBe(false);
    expect(isLoopbackHost("192.168.1.20")).toBe(false);
  });

  it("builds endpoint URLs and valid JSON client config snippets", () => {
    expect(buildMcpEndpointUrl("127.0.0.1", 47891)).toBe(
      "http://127.0.0.1:47891/mcp",
    );
    expect(buildMcpEndpointUrl("::1", 47891)).toBe("http://[::1]:47891/mcp");

    const noAuth = JSON.parse(
      buildMcpClientConfigSnippet({
        host: "127.0.0.1",
        port: 47891,
        apiKey: "",
      }),
    );
    expect(noAuth.mcpServers["q-one"].url).toBe("http://127.0.0.1:47891/mcp");
    expect(noAuth.mcpServers["q-one"].headers).toBeUndefined();

    const withAuth = JSON.parse(
      buildMcpClientConfigSnippet({
        host: "127.0.0.1",
        port: 47891,
        apiKey: "abc123",
      }),
    );
    expect(withAuth.mcpServers["q-one"].headers.Authorization).toBe(
      "Bearer abc123",
    );
  });

  it("generates 32-character hex API keys", () => {
    const key = generateMcpApiKey();
    expect(key).toMatch(/^[0-9a-f]{32}$/);
  });

  it("merges MCP-created review incrementally without clobbering existing edits or Selected review", () => {
    const base = makeSampleProject();
    const payload: McpCreatedReviewPayload = {
      drawingId: "drw-1",
      revision: {
        id: "rev-ai-1",
        name: "AI Generate - Pass 1",
        createdAt: "2026-11-30T01:00:00Z",
        updatedAt: "2026-11-30T01:00:00Z",
      },
      dimensions: [
        {
          id: "dim-ai-1",
          drawingId: "drw-1",
          annotationRevisionId: "rev-ai-1",
          page: 1,
          kind: "datum",
          balloonNumber: 1,
          dimensionType: "",
          name: "A",
          quantity: 1,
          nominal: "",
          upperTol: "",
          lowerTol: "",
          unit: "",
          notes: "",
          gdt: null,
          point: null,
          linkedPointIds: [],
          linkedNoteIds: [],
          marker: null,
        },
      ],
      pointGroups: [],
    };

    const res = mergeMcpCreatedReview(base, payload);
    expect(res).not.toBeNull();
    expect(res!.merged).toBe(true);
    expect(res!.project.drawings[0].annotationRevisions).toHaveLength(2);
    expect(res!.project.drawings[0].latestAnnotationRevisionId).toBe("rev-1");
    expect(res!.project.dimensions).toHaveLength(2);
    expect(res!.project.dimensions[0].notes).toBe("User concurrent edit");

    // Idempotent on duplicate revision ID
    const dup = mergeMcpCreatedReview(res!.project, payload);
    expect(dup).not.toBeNull();
    expect(dup!.merged).toBe(false);
    expect(dup!.project.drawings[0].annotationRevisions).toHaveLength(2);

    // Returns null for null project or unknown drawing
    expect(mergeMcpCreatedReview(null, payload)).toBeNull();
    expect(
      mergeMcpCreatedReview(base, { ...payload, drawingId: "missing" }),
    ).toBeNull();
  });

  it("detects Tauri runtime accurately", async () => {
    const { isTauriRuntime } = await import("../mcp");
    expect(isTauriRuntime({})).toBe(false);
    expect(isTauriRuntime({ __TAURI_INTERNALS__: {} })).toBe(true);
  });

  it("computes pixel overlay specs for placed review markers and skips unplaced ones", async () => {
    const { computeRenderedMarkers } = await import("../mcp");
    const base = makeSampleProject();
    const placedDims = [
      {
        ...base.dimensions[0],
        marker: {
          drawingId: "drw-1",
          page: 1,
          x: 0.25,
          y: 0.5,
          width: 0.1,
          height: 0.05,
        },
      },
      {
        ...base.dimensions[0],
        id: "dim-unplaced",
        name: "102",
        marker: null,
      },
      {
        ...base.dimensions[0],
        id: "dim-pt",
        kind: "point" as const,
        name: "P1",
        marker: {
          drawingId: "drw-1",
          page: 1,
          x: 0.5,
          y: 0.5,
          width: 0.02,
          height: 0.02,
        },
      },
    ];
    const specs = computeRenderedMarkers(placedDims, 1000, 800);
    expect(specs).toHaveLength(2);
    expect(specs[0]).toMatchObject({
      id: "dim-existing",
      label: "101",
      isPoint: false,
      x: 250,
      y: 400,
      width: 100,
      height: 40,
    });
    expect(specs[1]).toMatchObject({
      id: "dim-pt",
      label: "P1",
      isPoint: true,
    });
  });

  it("computes pixel grid lines and zone labels for page grid overlays", async () => {
    const { computeRenderedGridLines } = await import("../mcp");
    const spec = computeRenderedGridLines(
      {
        page: 1,
        xLines: [0.5],
        yLines: [0.5],
      },
      1000,
      800,
    );
    expect(spec.bounds).toEqual({ x: 0, y: 0, width: 1000, height: 800 });
    expect(spec.verticalLines).toEqual([{ x: 500, y1: 0, y2: 800 }]);
    expect(spec.horizontalLines).toEqual([{ y: 400, x1: 0, x2: 1000 }]);
    expect(spec.labels.map((l) => l.zone)).toEqual(["A1", "A2", "B1", "B2"]);
    expect(spec.labels[0]).toEqual({ zone: "A1", x: 0, y: 0 });
    expect(spec.labels[3]).toEqual({ zone: "B2", x: 500, y: 400 });
  });

  it("preserves pageGrids and discussions when merging MCP created reviews", () => {
    const base = makeSampleProject();
    const payload: McpCreatedReviewPayload = {
      drawingId: "drw-1",
      revision: {
        id: "rev-ai-disc",
        name: "AI Generate - Review 1 - Discussion",
        createdAt: "2026-12-03T00:00:00Z",
        pageGrids: [{ page: 1, xLines: [0.5], yLines: [0.5] }],
        discussions: [
          {
            id: "disc-1",
            content: "Check @P1-A1",
            status: "open",
            createdAt: "2026-12-03T00:00:00Z",
            comments: [],
          },
        ],
      },
      dimensions: [],
      pointGroups: [],
    };
    const res = mergeMcpCreatedReview(base, payload);
    expect(res?.merged).toBe(true);
    const mergedRev = res!.project.drawings[0].annotationRevisions?.[1];
    expect(mergedRev).toBeDefined();
    expect(mergedRev!.pageGrids).toHaveLength(1);
    expect(mergedRev!.discussions).toHaveLength(1);
    expect(mergedRev!.discussions![0].content).toBe("Check @P1-A1");
  });
});

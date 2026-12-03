import type {
  AnnotationKind,
  AnnotationRevision,
  Dimension,
  PageGridConfig,
  PointGroup,
  ProjectData,
} from "../types/project";
import { getAnnotationKind } from "./annotations";
import {
  getGridCells,
  normalizePageGrid,
  resolveGridBounds,
} from "./drawingGrid";

export interface McpRenderPageRequest {
  requestId: string;
  drawingId: string;
  page: number;
  scale: number;
  reviewId: string | null;
  reviewName: string | null;
  dimensions: Dimension[];
  pageGrid?: PageGridConfig | null;
}

export interface RenderedGridCellLabel {
  zone: string;
  x: number;
  y: number;
}

export interface RenderedGridSpec {
  bounds: { x: number; y: number; width: number; height: number };
  verticalLines: Array<{ x: number; y1: number; y2: number }>;
  horizontalLines: Array<{ y: number; x1: number; x2: number }>;
  labels: RenderedGridCellLabel[];
}

export interface RenderedMarkerSpec {
  id: string;
  kind: AnnotationKind;
  label: string;
  color: string;
  fillColor: string;
  isPoint: boolean;
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface McpSettings {
  enabled: boolean;
  host: string;
  port: number;
  apiKey: string;
}

export interface McpServerStatus {
  running: boolean;
  enabled: boolean;
  host: string;
  port: number;
  url: string;
  authEnabled: boolean;
  lastError: string | null;
}

export interface McpCreatedReviewPayload {
  drawingId: string;
  revision: AnnotationRevision;
  dimensions: Dimension[];
  pointGroups: PointGroup[];
}

export const DEFAULT_MCP_SETTINGS: McpSettings = {
  enabled: true,
  host: "127.0.0.1",
  port: 47891,
  apiKey: "",
};

export function normalizeMcpSettings(
  raw: Partial<McpSettings> | null | undefined,
): McpSettings {
  const enabled =
    raw?.enabled !== undefined ? Boolean(raw.enabled) : DEFAULT_MCP_SETTINGS.enabled;
  const trimmedHost = typeof raw?.host === "string" ? raw.host.trim() : "";
  const host = trimmedHost || DEFAULT_MCP_SETTINGS.host;

  let port = DEFAULT_MCP_SETTINGS.port;
  if (typeof raw?.port === "number" && Number.isFinite(raw.port)) {
    const rounded = Math.round(raw.port);
    if (rounded >= 1) {
      port = Math.min(65535, rounded);
    }
  }

  const apiKey = typeof raw?.apiKey === "string" ? raw.apiKey : "";
  return { enabled, host, port, apiKey };
}

export function isLoopbackHost(host: string): boolean {
  const normalized = host.trim().toLowerCase();
  return (
    normalized === "" ||
    normalized === "127.0.0.1" ||
    normalized === "localhost" ||
    normalized === "::1" ||
    normalized === "[::1]"
  );
}

export function buildMcpEndpointUrl(host: string, port: number): string {
  const trimmed = host.trim() || DEFAULT_MCP_SETTINGS.host;
  const formattedHost =
    trimmed.includes(":") && !trimmed.startsWith("[")
      ? `[${trimmed}]`
      : trimmed;
  return `http://${formattedHost}:${port}/mcp`;
}

export function buildMcpClientConfigSnippet(
  settings: Pick<McpSettings, "host" | "port" | "apiKey">,
): string {
  const url = buildMcpEndpointUrl(settings.host, settings.port);
  const serverEntry: Record<string, unknown> = {
    type: "http",
    url,
  };
  if (settings.apiKey.trim().length > 0) {
    serverEntry.headers = {
      Authorization: `Bearer ${settings.apiKey}`,
    };
  }
  return JSON.stringify(
    {
      mcpServers: {
        "q-one": serverEntry,
      },
    },
    null,
    2,
  );
}

export function isTauriRuntime(
  globalObj: Record<string, unknown> | undefined = typeof window !== "undefined"
    ? (window as unknown as Record<string, unknown>)
    : undefined,
): boolean {
  return Boolean(globalObj && "__TAURI_INTERNALS__" in globalObj);
}

export function generateMcpApiKey(): string {
  const bytes = new Uint8Array(16);
  if (typeof crypto !== "undefined" && typeof crypto.getRandomValues === "function") {
    crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < bytes.length; i += 1) {
      bytes[i] = Math.floor(Math.random() * 256);
    }
  }
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

export function mergeMcpCreatedReview(
  project: ProjectData | null,
  payload: McpCreatedReviewPayload,
): { project: ProjectData; merged: boolean } | null {
  if (!project) return null;
  const targetDrawing = project.drawings.find((d) => d.id === payload.drawingId);
  if (!targetDrawing) return null;

  const existingRevs = targetDrawing.annotationRevisions ?? [];
  if (existingRevs.some((r) => r.id === payload.revision.id)) {
    return { project, merged: false };
  }

  const nextDrawings = project.drawings.map((d) =>
    d.id === payload.drawingId
      ? {
          ...d,
          annotationRevisions: [...(d.annotationRevisions ?? []), payload.revision],
        }
      : d,
  );

  const existingDimIds = new Set(project.dimensions.map((d) => d.id));
  const addedDims = payload.dimensions.filter((d) => !existingDimIds.has(d.id));

  const existingGroups = project.pointGroups ?? [];
  const existingGroupIds = new Set(existingGroups.map((g) => g.id));
  const addedGroups = (payload.pointGroups ?? []).filter(
    (g) => !existingGroupIds.has(g.id),
  );

  return {
    merged: true,
    project: {
      ...project,
      updatedAt: new Date().toISOString(),
      drawings: nextDrawings,
      dimensions: [...project.dimensions, ...addedDims],
      pointGroups: [...existingGroups, ...addedGroups],
    },
  };
}

function markerStyleForKind(kind: AnnotationKind): {
  color: string;
  fillColor: string;
} {
  switch (kind) {
    case "point":
      return { color: "#9333ea", fillColor: "rgba(147, 51, 234, 0.16)" };
    case "note":
      return { color: "#0284c7", fillColor: "rgba(2, 132, 199, 0.12)" };
    case "datum":
      return { color: "#d97706", fillColor: "rgba(217, 119, 6, 0.14)" };
    case "gdt":
      return { color: "#0891b2", fillColor: "rgba(8, 145, 178, 0.12)" };
    default:
      return { color: "#e11d48", fillColor: "rgba(225, 29, 72, 0.10)" };
  }
}

export function computeRenderedMarkers(
  dimensions: readonly Dimension[],
  canvasWidth: number,
  canvasHeight: number,
): RenderedMarkerSpec[] {
  const specs: RenderedMarkerSpec[] = [];
  for (const dim of dimensions) {
    if (!dim.marker) continue;
    const kind = getAnnotationKind(dim);
    const { color, fillColor } = markerStyleForKind(kind);
    const label = dim.name.trim() || `#${dim.balloonNumber}`;
    specs.push({
      id: dim.id,
      kind,
      label,
      color,
      fillColor,
      isPoint: kind === "point",
      x: dim.marker.x * canvasWidth,
      y: dim.marker.y * canvasHeight,
      width: dim.marker.width * canvasWidth,
      height: dim.marker.height * canvasHeight,
    });
  }
  return specs;
}

/**
 * Computes pixel coordinates for drawing a page Grid overlay (bounds, dashed axis lines, and zone labels).
 */
export function computeRenderedGridLines(
  grid: PageGridConfig,
  canvasWidth: number,
  canvasHeight: number,
): RenderedGridSpec {
  const norm = normalizePageGrid(grid);
  const b = resolveGridBounds(norm.bounds);
  const bx = b.left * canvasWidth;
  const by = b.top * canvasHeight;
  const bw = (b.right - b.left) * canvasWidth;
  const bh = (b.bottom - b.top) * canvasHeight;

  const verticalLines = norm.xLines.map((xv) => ({
    x: xv * canvasWidth,
    y1: by,
    y2: by + bh,
  }));
  const horizontalLines = norm.yLines.map((yv) => ({
    y: yv * canvasHeight,
    x1: bx,
    x2: bx + bw,
  }));

  const labels = getGridCells(norm).map((cell) => ({
    zone: cell.zone,
    x: cell.x * canvasWidth,
    y: cell.y * canvasHeight,
  }));

  return {
    bounds: { x: bx, y: by, width: bw, height: bh },
    verticalLines,
    horizontalLines,
    labels,
  };
}

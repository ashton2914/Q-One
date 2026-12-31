import type {
  Annotset,
  Dimension,
  DrawingEntry,
  MeasurementDataset,
  MetrologyDesign,
  Part,
  PointGroup,
  ProjectAssetEntry,
  ProjectData,
  ToleranceAnalysis,
} from "../types/project";

export interface ServerInfo {
  serverVersion: string;
  protocolVersion: number;
  fingerprint: string;
  serverLocked: boolean;
  encryptedMode: boolean;
  registrationPolicy: "admin_only" | "approval_required" | "auto_approve";
  listenHost: string;
  listenPort: number;
}

export interface ServerUser {
  userId: string;
  username: string;
  displayName: string;
  isServerAdmin: boolean;
  mustChangePassword: boolean;
}

export interface ServerProjectSummary {
  id: string;
  name: string;
  createdAt: string;
  updatedAt: string;
  memberCount: number;
  blobBytes: number;
  encryptedMode: boolean;
  isProjectAdmin: boolean;
}

export interface ServerUnitSummary {
  unitKey: string;
  version: number;
  updatedAt: string;
  updatedBy: string;
}

export type ServerModuleAccessLevel = "none" | "access" | "maintainer" | "admin";

export interface ServerPartCapabilities {
  canView: boolean;
  canManageParts: boolean;
  canManageDrawings: boolean;
  canManageAnnotsets: boolean;
  canManageMetrology: boolean;
  canManageMeasurements: boolean;
  canManageSimulation?: boolean;
  canEditContents: boolean;
  drawingRole?: ServerModuleAccessLevel;
  annotsetRole?: ServerModuleAccessLevel;
  metrologyRole?: ServerModuleAccessLevel;
  measurementRole?: ServerModuleAccessLevel;
  simulationRole?: ServerModuleAccessLevel;
}

export type ServerResourceRole = "owner" | "contributor" | "other_owner";

export interface ServerCollabCandidate {
  userId: string;
  username: string;
  displayName: string;
  moduleRole: "maintainer" | "admin";
}

export interface ServerCollabMember {
  userId: string;
  username: string;
  displayName: string;
  role: ServerResourceRole;
}

export interface ServerResourceCollabState {
  projectId: string;
  resourceKind: "annotset" | "mtd" | "measurement";
  resourceId: string;
  resourceName: string;
  partId?: string | null;
  partName?: string | null;
  canManage: boolean;
  owners: ServerCollabMember[];
  collaborators: ServerCollabMember[];
  candidates: ServerCollabCandidate[];
}

export interface ServerCollabCandidateSearchResult {
  candidates: ServerCollabCandidate[];
  totalMatched: number;
}

export interface ServerProjectOutline {
  id: string;
  name: string;
  units: ServerUnitSummary[];
  partCapabilities?: Record<string, ServerPartCapabilities>;
  resourceRoles?: Record<string, ServerResourceRole>;
}

export interface ServerUnitEnvelope {
  unitKey: string;
  version: number;
  updatedAt: string;
  updatedBy: string;
  payload: unknown;
}

export interface ServerConflictPayload {
  unitKey: string;
  currentVersion: number;
  updatedBy?: string | null;
  updatedAt?: string | null;
  latestSnapshot: unknown;
}

export interface ServerAuditLogEntry {
  id: string;
  projectId: string;
  timestamp: string;
  actorUserId: string;
  actorUsername: string;
  resourceKind: string;
  resourceId: string;
  resourceName: string;
  action: string;
  summary: string;
}

export interface ServerMemberEntry {
  userId: string;
  username: string;
  displayName: string;
  isProjectAdmin: boolean;
}

export interface ServerPresenceEntry {
  userId: string;
  username: string;
  activeUnitKey: string | null;
}

interface AnnotsetUnitPayload {
  drawingId: string;
  annotset: Annotset;
  dimensions?: Dimension[];
  pointGroups?: PointGroup[];
}

export function extractUnitsFromProject(project: ProjectData): Record<string, unknown> {
  const units: Record<string, unknown> = {};
  units["part_tree"] = project.parts;

  const drawingToPartId = new Map<string, string>();
  for (const part of project.parts) {
    for (const drwId of part.drawingIds) {
      drawingToPartId.set(drwId, part.id);
    }
  }

  for (const drawing of project.drawings) {
    const partId = drawingToPartId.get(drawing.id);
    units[`drawing:${drawing.id}`] = {
      ...drawing,
      annotsets: [],
      ...(partId ? { partId } : {}),
    };
    for (const ann of drawing.annotsets ?? []) {
      const dims = project.dimensions.filter(
        (d) => d.drawingId === drawing.id && d.annotsetId === ann.id,
      );
      const groups = (project.pointGroups ?? []).filter(
        (g) => g.drawingId === drawing.id && g.annotsetId === ann.id,
      );
      units[`annotset:${ann.id}`] = {
        drawingId: drawing.id,
        annotset: ann,
        dimensions: dims,
        pointGroups: groups,
      } satisfies AnnotsetUnitPayload;
    }
  }

  for (const mtd of project.metrologyDesigns ?? []) {
    units[`mtd:${mtd.id}`] = mtd;
  }
  for (const meas of project.measurements ?? []) {
    units[`measurement:${meas.id}`] = meas;
  }
  for (const ta of project.toleranceAnalyses ?? []) {
    units[`simulation:${ta.id}`] = ta;
  }
  for (const asset of project.assets ?? []) {
    units[`asset:${asset.id}`] = asset;
  }
  return units;
}

export function diffDirtyUnits(
  prevUnits: Record<string, unknown>,
  nextUnits: Record<string, unknown>,
): string[] {
  const dirty: string[] = [];
  for (const [key, val] of Object.entries(nextUnits)) {
    const prevVal = prevUnits[key];
    if (prevVal === undefined || JSON.stringify(prevVal) !== JSON.stringify(val)) {
      dirty.push(key);
    }
  }
  return dirty;
}

export function diffDeletedUnits(
  prevUnits: Record<string, unknown>,
  nextUnits: Record<string, unknown>,
): string[] {
  const deleted: string[] = [];
  for (const key of Object.keys(prevUnits)) {
    if (key !== "part_tree" && !(key in nextUnits)) {
      deleted.push(key);
    }
  }
  return deleted;
}

export function assembleProjectFromUnits(
  outline: ServerProjectOutline,
  envelopes: ServerUnitEnvelope[],
): { project: ProjectData; versions: Record<string, number> } {
  const versions: Record<string, number> = {};
  let parts: Part[] = [];
  const drawingsMap = new Map<string, DrawingEntry>();
  const pendingAnnotsets: AnnotsetUnitPayload[] = [];
  const dimensions: Dimension[] = [];
  const pointGroups: PointGroup[] = [];
  const metrologyDesigns: MetrologyDesign[] = [];
  const measurements: MeasurementDataset[] = [];
  const toleranceAnalyses: ToleranceAnalysis[] = [];
  const assets: ProjectAssetEntry[] = [];

  for (const env of envelopes) {
    versions[env.unitKey] = env.version;
    if (env.unitKey === "part_tree") {
      parts = Array.isArray(env.payload) ? (env.payload as Part[]) : [];
    } else if (env.unitKey.startsWith("drawing:")) {
      const { partId: _partId, ...d } = env.payload as DrawingEntry & { partId?: string };
      drawingsMap.set(d.id, { ...d, annotsets: [] });
    } else if (env.unitKey.startsWith("annotset:")) {
      const p = env.payload as AnnotsetUnitPayload;
      pendingAnnotsets.push(p);
    } else if (env.unitKey.startsWith("mtd:")) {
      metrologyDesigns.push(env.payload as MetrologyDesign);
    } else if (env.unitKey.startsWith("measurement:")) {
      measurements.push(env.payload as MeasurementDataset);
    } else if (env.unitKey.startsWith("simulation:")) {
      toleranceAnalyses.push(env.payload as ToleranceAnalysis);
    } else if (env.unitKey.startsWith("asset:")) {
      assets.push(env.payload as ProjectAssetEntry);
    }
  }

  for (const p of pendingAnnotsets) {
    const drw = drawingsMap.get(p.drawingId);
    if (drw) {
      drw.annotsets = [...(drw.annotsets ?? []), p.annotset];
    }
    if (Array.isArray(p.dimensions)) {
      dimensions.push(...p.dimensions);
    }
    if (Array.isArray(p.pointGroups)) {
      pointGroups.push(...p.pointGroups);
    }
  }

  const now = new Date().toISOString();
  const project: ProjectData = {
    schemaVersion: 4,
    projectId: outline.id,
    name: outline.name,
    createdAt: now,
    updatedAt: now,
    parts,
    drawings: Array.from(drawingsMap.values()),
    dimensions,
    pointGroups,
    measurements,
    assets,
    metrologyDesigns,
    toleranceAnalyses,
    workspaceState: undefined,
  };
  return { project, versions };
}

export function applyRemoteUnitUpdate(
  project: ProjectData,
  unitKey: string,
  payload: unknown,
): ProjectData {
  if (payload === null) {
    if (unitKey.startsWith("drawing:")) {
      const id = unitKey.slice("drawing:".length);
      return {
        ...project,
        drawings: project.drawings.filter((d) => d.id !== id),
        dimensions: project.dimensions.filter((d) => d.drawingId !== id),
        pointGroups: (project.pointGroups ?? []).filter((g) => g.drawingId !== id),
      };
    }
    if (unitKey.startsWith("annotset:")) {
      const id = unitKey.slice("annotset:".length);
      return {
        ...project,
        drawings: project.drawings.map((d) => ({
          ...d,
          annotsets: (d.annotsets ?? []).filter((a) => a.id !== id),
        })),
        dimensions: project.dimensions.filter((d) => d.annotsetId !== id),
        pointGroups: (project.pointGroups ?? []).filter((g) => g.annotsetId !== id),
      };
    }
    if (unitKey.startsWith("mtd:")) {
      const id = unitKey.slice("mtd:".length);
      return {
        ...project,
        metrologyDesigns: (project.metrologyDesigns ?? []).filter((m) => m.id !== id),
      };
    }
    if (unitKey.startsWith("measurement:")) {
      const id = unitKey.slice("measurement:".length);
      return {
        ...project,
        measurements: (project.measurements ?? []).filter((m) => m.id !== id),
      };
    }
    if (unitKey.startsWith("simulation:")) {
      const id = unitKey.slice("simulation:".length);
      return {
        ...project,
        toleranceAnalyses: (project.toleranceAnalyses ?? []).filter((t) => t.id !== id),
      };
    }
    if (unitKey.startsWith("asset:")) {
      const id = unitKey.slice("asset:".length);
      return {
        ...project,
        assets: (project.assets ?? []).filter((a) => a.id !== id),
      };
    }
    return project;
  }
  if (unitKey === "part_tree") {
    return {
      ...project,
      parts: Array.isArray(payload) ? (payload as Part[]) : project.parts,
    };
  }
  if (unitKey.startsWith("drawing:")) {
    const incoming = payload as DrawingEntry;
    const idx = project.drawings.findIndex((d) => d.id === incoming.id);
    if (idx >= 0) {
      const next = [...project.drawings];
      next[idx] = { ...incoming, annotsets: next[idx].annotsets };
      return { ...project, drawings: next };
    }
    return { ...project, drawings: [...project.drawings, { ...incoming, annotsets: [] }] };
  }
  if (unitKey.startsWith("annotset:")) {
    const p = payload as AnnotsetUnitPayload;
    const drawings = project.drawings.map((d) => {
      if (d.id !== p.drawingId) return d;
      const currentAnnotsets = d.annotsets ?? [];
      const exists = currentAnnotsets.some((a) => a.id === p.annotset.id);
      const annotsets = exists
        ? currentAnnotsets.map((a) => (a.id === p.annotset.id ? p.annotset : a))
        : [...currentAnnotsets, p.annotset];
      return { ...d, annotsets };
    });
    const dimensions = [
      ...project.dimensions.filter(
        (d) => !(d.drawingId === p.drawingId && d.annotsetId === p.annotset.id),
      ),
      ...(p.dimensions ?? []),
    ];
    const pointGroups = [
      ...(project.pointGroups ?? []).filter(
        (g) => !(g.drawingId === p.drawingId && g.annotsetId === p.annotset.id),
      ),
      ...(p.pointGroups ?? []),
    ];
    return { ...project, drawings, dimensions, pointGroups };
  }
  if (unitKey.startsWith("mtd:")) {
    const incoming = payload as MetrologyDesign;
    const exists = (project.metrologyDesigns ?? []).some((m) => m.id === incoming.id);
    const metrologyDesigns = exists
      ? (project.metrologyDesigns ?? []).map((m) => (m.id === incoming.id ? incoming : m))
      : [...(project.metrologyDesigns ?? []), incoming];
    return { ...project, metrologyDesigns };
  }
  if (unitKey.startsWith("measurement:")) {
    const incoming = payload as MeasurementDataset;
    const exists = (project.measurements ?? []).some((m) => m.id === incoming.id);
    const measurements = exists
      ? (project.measurements ?? []).map((m) => (m.id === incoming.id ? incoming : m))
      : [...(project.measurements ?? []), incoming];
    return { ...project, measurements };
  }
  if (unitKey.startsWith("simulation:")) {
    const incoming = payload as ToleranceAnalysis;
    const exists = (project.toleranceAnalyses ?? []).some((t) => t.id === incoming.id);
    const toleranceAnalyses = exists
      ? (project.toleranceAnalyses ?? []).map((t) => (t.id === incoming.id ? incoming : t))
      : [...(project.toleranceAnalyses ?? []), incoming];
    return { ...project, toleranceAnalyses };
  }
  if (unitKey.startsWith("asset:")) {
    const incoming = payload as ProjectAssetEntry;
    const exists = (project.assets ?? []).some((a) => a.id === incoming.id);
    const assets = exists
      ? (project.assets ?? []).map((a) => (a.id === incoming.id ? incoming : a))
      : [...(project.assets ?? []), incoming];
    return { ...project, assets };
  }
  return project;
}

export interface InFlightUnitCommit {
  unitKey: string;
  expectedVersion: number;
}

export type RemoteUnitEventAction = "apply" | "ack_only" | "ignore";

/**
 * Classifies an incoming WebSocket `unitUpdated` event to prevent self-echoes
 * (from the current client's own commits) from overwriting newer local edits.
 */
export function classifyRemoteUnitEvent({
  unitKey,
  newVersion,
  isDelete,
  knownVersion,
  inFlightCommit,
}: {
  unitKey: string;
  newVersion: number;
  isDelete: boolean;
  knownVersion: number;
  inFlightCommit: InFlightUnitCommit | null;
}): RemoteUnitEventAction {
  if (!isDelete && newVersion <= knownVersion) {
    return "ignore";
  }
  if (
    !isDelete &&
    inFlightCommit &&
    inFlightCommit.unitKey === unitKey &&
    inFlightCommit.expectedVersion === newVersion
  ) {
    return "ack_only";
  }
  return "apply";
}

export const MAX_RECENT_PROJECTS = 10;

export type RecentProjectKind = "local" | "remote";

export interface RecentProjectEntry {
  id: string;
  kind: RecentProjectKind;
  name: string;
  lastOpenedAt: string;
  filePath?: string | null;
  serverId?: string | null;
  serverLabel?: string | null;
  serverUrl?: string | null;
  projectId?: string | null;
}

export function makeLocalRecentId(filePath: string): string {
  return `local:${filePath}`;
}

export function makeRemoteRecentId(serverId: string, projectId: string): string {
  return `remote:${serverId}:${projectId}`;
}

function parseTimestampMs(iso: string): number {
  const ms = Date.parse(iso);
  return Number.isFinite(ms) ? ms : 0;
}

export function normalizeRecentProjects(value: unknown): RecentProjectEntry[] {
  if (!Array.isArray(value)) return [];
  const byId = new Map<string, RecentProjectEntry>();

  for (const raw of value) {
    if (!raw || typeof raw !== "object") continue;
    const item = raw as Record<string, unknown>;
    const kind = item.kind === "local" || item.kind === "remote" ? item.kind : null;
    if (!kind) continue;

    const name = typeof item.name === "string" ? item.name.trim() : "";
    const lastOpenedAt =
      typeof item.lastOpenedAt === "string" ? item.lastOpenedAt.trim() : "";

    let entry: RecentProjectEntry | null = null;
    if (kind === "local") {
      const filePath = typeof item.filePath === "string" ? item.filePath.trim() : "";
      if (!filePath) continue;
      entry = {
        id: makeLocalRecentId(filePath),
        kind: "local",
        name: name || filePath.split(/[\\/]/).pop() || filePath,
        lastOpenedAt,
        filePath,
        serverId: null,
        serverLabel: null,
        serverUrl: null,
        projectId: null,
      };
    } else {
      const serverId = typeof item.serverId === "string" ? item.serverId.trim() : "";
      const projectId = typeof item.projectId === "string" ? item.projectId.trim() : "";
      if (!serverId || !projectId) continue;
      const serverLabel =
        typeof item.serverLabel === "string" ? item.serverLabel.trim() : null;
      const serverUrl =
        typeof item.serverUrl === "string" ? item.serverUrl.trim() : null;
      entry = {
        id: makeRemoteRecentId(serverId, projectId),
        kind: "remote",
        name: name || projectId,
        lastOpenedAt,
        filePath: null,
        serverId,
        serverLabel,
        serverUrl,
        projectId,
      };
    }

    const existing = byId.get(entry.id);
    if (
      !existing ||
      parseTimestampMs(entry.lastOpenedAt) >= parseTimestampMs(existing.lastOpenedAt)
    ) {
      byId.set(entry.id, entry);
    }
  }

  return Array.from(byId.values())
    .sort((a, b) => parseTimestampMs(b.lastOpenedAt) - parseTimestampMs(a.lastOpenedAt))
    .slice(0, MAX_RECENT_PROJECTS);
}

export function createLocalRecentProjectEntry(input: {
  name: string;
  filePath: string;
  openedAt?: string;
}): RecentProjectEntry | null {
  const filePath = input.filePath.trim();
  if (!filePath) return null;
  return {
    id: makeLocalRecentId(filePath),
    kind: "local",
    name: input.name.trim() || filePath.split(/[\\/]/).pop() || filePath,
    lastOpenedAt: input.openedAt ?? new Date().toISOString(),
    filePath,
    serverId: null,
    serverLabel: null,
    serverUrl: null,
    projectId: null,
  };
}

export function createRemoteRecentProjectEntry(input: {
  name: string;
  serverId: string;
  serverLabel?: string | null;
  serverUrl?: string | null;
  projectId: string;
  openedAt?: string;
}): RecentProjectEntry | null {
  const serverId = input.serverId.trim();
  const projectId = input.projectId.trim();
  if (!serverId || !projectId) return null;
  return {
    id: makeRemoteRecentId(serverId, projectId),
    kind: "remote",
    name: input.name.trim() || projectId,
    lastOpenedAt: input.openedAt ?? new Date().toISOString(),
    filePath: null,
    serverId,
    serverLabel: input.serverLabel?.trim() || null,
    serverUrl: input.serverUrl?.trim() || null,
    projectId,
  };
}

export function upsertRecentProject(
  list: RecentProjectEntry[],
  entry: RecentProjectEntry,
): RecentProjectEntry[] {
  const normalized = normalizeRecentProjects([entry]);
  if (normalized.length === 0) return normalizeRecentProjects(list);
  const validEntry = normalized[0];
  return normalizeRecentProjects([
    validEntry,
    ...list.filter((e) => e.id !== validEntry.id),
  ]);
}

export function upsertLocalRecentProject(
  list: RecentProjectEntry[],
  input: { name: string; filePath: string; openedAt?: string },
): RecentProjectEntry[] {
  const entry = createLocalRecentProjectEntry(input);
  if (!entry) return list;
  return upsertRecentProject(list, entry);
}

export function upsertRemoteRecentProject(
  list: RecentProjectEntry[],
  input: {
    name: string;
    serverId: string;
    serverLabel?: string | null;
    serverUrl?: string | null;
    projectId: string;
    openedAt?: string;
  },
): RecentProjectEntry[] {
  const entry = createRemoteRecentProjectEntry(input);
  if (!entry) return list;
  return upsertRecentProject(list, entry);
}

export function removeRecentProject(
  list: RecentProjectEntry[],
  id: string,
): RecentProjectEntry[] {
  return list.filter((e) => e.id !== id);
}

export function formatRecentOpenedAt(iso: string): string {
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return "";
  const d = new Date(ms);
  const yyyy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  const dd = String(d.getDate()).padStart(2, "0");
  const hh = String(d.getHours()).padStart(2, "0");
  const min = String(d.getMinutes()).padStart(2, "0");
  return `${yyyy}-${mm}-${dd} ${hh}:${min}`;
}

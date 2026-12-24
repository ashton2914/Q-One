import { describe, expect, it } from "vitest";
import {
  MAX_RECENT_PROJECTS,
  createLocalRecentProjectEntry,
  createRemoteRecentProjectEntry,
  formatRecentOpenedAt,
  makeLocalRecentId,
  makeRemoteRecentId,
  normalizeRecentProjects,
  removeRecentProject,
  upsertLocalRecentProject,
  upsertRecentProject,
  upsertRemoteRecentProject,
  type RecentProjectEntry,
} from "../recentProjects";

describe("recentProjects", () => {
  it("builds deterministic IDs for local and remote projects", () => {
    expect(makeLocalRecentId("/Users/test/a.qone")).toBe("local:/Users/test/a.qone");
    expect(makeRemoteRecentId("srv-1", "proj-9")).toBe("remote:srv-1:proj-9");
  });

  it("normalizes invalid entries, deduplicates keeping newest, sorts newest-first, and caps length", () => {
    const raw: unknown[] = [
      null,
      { id: "bad", kind: "local", name: "Missing path", lastOpenedAt: "2026-01-01T00:00:00Z" },
      {
        id: "remote:srv-1:",
        kind: "remote",
        name: "Missing projectId",
        serverId: "srv-1",
        projectId: "",
        lastOpenedAt: "2026-01-01T00:00:00Z",
      },
      {
        id: "local:/a.qone",
        kind: "local",
        name: "Older A",
        filePath: "/a.qone",
        lastOpenedAt: "2026-01-01T00:00:00Z",
      },
      {
        id: "local:/a.qone",
        kind: "local",
        name: "Newer A",
        filePath: "/a.qone",
        lastOpenedAt: "2026-01-05T00:00:00Z",
      },
    ];
    for (let i = 0; i < 12; i += 1) {
      raw.push({
        id: `local:/p${i}.qone`,
        kind: "local",
        name: `P${i}`,
        filePath: `/p${i}.qone`,
        lastOpenedAt: `2026-01-${String(10 + i).padStart(2, "0")}T00:00:00Z`,
      });
    }

    const normalized = normalizeRecentProjects(raw);
    expect(normalized).toHaveLength(MAX_RECENT_PROJECTS);
    expect(normalized[0]?.id).toBe("local:/p11.qone");
    expect(normalized.some((e) => e.name === "Older A")).toBe(false);
  });

  it("upserts local projects at the front and updates existing entries", () => {
    let list: RecentProjectEntry[] = [];
    list = upsertLocalRecentProject(list, {
      name: "Alpha",
      filePath: "/tmp/alpha.qone",
      openedAt: "2026-12-20T10:00:00Z",
    });
    list = upsertLocalRecentProject(list, {
      name: "Beta",
      filePath: "/tmp/beta.qone",
      openedAt: "2026-12-21T10:00:00Z",
    });
    expect(list.map((e) => e.name)).toEqual(["Beta", "Alpha"]);

    list = upsertLocalRecentProject(list, {
      name: "Alpha Renamed",
      filePath: "/tmp/alpha.qone",
      openedAt: "2026-12-22T10:00:00Z",
    });
    expect(list.map((e) => e.name)).toEqual(["Alpha Renamed", "Beta"]);
    expect(list).toHaveLength(2);
  });

  it("upserts remote projects and removes entries by id", () => {
    let list: RecentProjectEntry[] = [];
    list = upsertRemoteRecentProject(list, {
      name: "Q-One Remote",
      serverId: "srv-1",
      serverLabel: "Lab",
      serverUrl: "http://127.0.0.1:8742",
      projectId: "proj-42",
      openedAt: "2026-12-22T09:30:00Z",
    });
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({
      id: "remote:srv-1:proj-42",
      kind: "remote",
      name: "Q-One Remote",
      serverId: "srv-1",
      serverLabel: "Lab",
      serverUrl: "http://127.0.0.1:8742",
      projectId: "proj-42",
    });

    list = removeRecentProject(list, "remote:srv-1:proj-42");
    expect(list).toEqual([]);
  });

  it("formats ISO timestamps as YYYY-MM-DD HH:mm", () => {
    const formatted = formatRecentOpenedAt("2026-12-22T09:05:00Z");
    expect(formatted).toMatch(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/);
    expect(formatRecentOpenedAt("not-a-date")).toBe("");
  });

  it("creates local and remote entries and upserts a generic entry", () => {
    expect(createLocalRecentProjectEntry({ name: "Empty", filePath: "   " })).toBeNull();
    expect(
      createRemoteRecentProjectEntry({ name: "Empty", serverId: "", projectId: "p1" }),
    ).toBeNull();

    const localEntry = createLocalRecentProjectEntry({
      name: "  Widget  ",
      filePath: " /tmp/widget.qone ",
      openedAt: "2026-12-22T10:00:00Z",
    });
    expect(localEntry).toMatchObject({
      id: "local:/tmp/widget.qone",
      kind: "local",
      name: "Widget",
      filePath: "/tmp/widget.qone",
    });

    const remoteEntry = createRemoteRecentProjectEntry({
      name: "Cloud Widget",
      serverId: "srv-1",
      serverLabel: "Lab",
      serverUrl: "http://127.0.0.1:8742",
      projectId: "proj-1",
      openedAt: "2026-12-22T11:00:00Z",
    });
    expect(remoteEntry).not.toBeNull();

    let list = upsertRecentProject([], localEntry!);
    list = upsertRecentProject(list, remoteEntry!);
    expect(list.map((e) => e.id)).toEqual([
      "remote:srv-1:proj-1",
      "local:/tmp/widget.qone",
    ]);
  });
});

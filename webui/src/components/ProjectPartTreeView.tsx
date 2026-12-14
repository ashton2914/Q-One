import { useEffect, useMemo, useState, type ReactNode } from "react";
import { ArrowLeft, Plus, Save, Search, Shield, User, UsersRound, X } from "lucide-react";
import { PartTreeCanvas } from "@shared/components/shared/PartTreeCanvas";
import { E2eeRpcClient } from "../lib/e2eeClient";
import type {
  AdminUserSummary,
  AuthenticatedUser,
  EffectivePartCaps,
  PartGroupKey,
  PartGroupState,
  PartTreePart,
  ProjectListEntry,
  TeamSummary,
} from "../lib/types";
import { Badge, Button, Input, Switch } from "./ui";

interface PartTreePayload {
  parts: PartTreePart[];
  capabilities: Record<string, EffectivePartCaps>;
  partGroups: Record<string, PartGroupState[]>;
  teams: TeamSummary[];
  users: AdminUserSummary[];
}

const GROUP_META: {
  key: PartGroupKey;
  label: string;
  subtitle: string;
  isBaseAccess?: boolean;
}[] = [
  {
    key: "access",
    label: "Part Access",
    subtitle: "Base read-only visibility for this part.",
    isBaseAccess: true,
  },
  {
    key: "part_admin",
    label: "Part Admin",
    subtitle: "Create, edit, reparent, and delete parts & permissions.",
  },
  {
    key: "drawing_admin",
    label: "Drawing Admin",
    subtitle: "Upload, replace, and delete 2D drawings.",
  },
  {
    key: "annotset_admin",
    label: "Annotset Admin",
    subtitle: "Create, edit, and delete annotation sets.",
  },
  {
    key: "metrology_admin",
    label: "Metrology Admin",
    subtitle: "Create, edit, and delete metrology designs.",
  },
  {
    key: "measurement_admin",
    label: "Measurement Admin",
    subtitle: "Create, edit, and delete measurement datasets.",
  },
];

export function ProjectPartTreeView({
  client,
  project,
  currentUser,
  onBack,
}: {
  client: E2eeRpcClient;
  project: ProjectListEntry;
  currentUser: AuthenticatedUser;
  onBack: () => void;
}) {
  const [parts, setParts] = useState<PartTreePart[]>([]);
  const [caps, setCaps] = useState<Record<string, EffectivePartCaps>>({});
  const [partGroups, setPartGroups] = useState<Record<string, PartGroupState[]>>({});
  const [teams, setTeams] = useState<TeamSummary[]>([]);
  const [users, setUsers] = useState<AdminUserSummary[]>([]);
  const [selectedPartId, setSelectedPartId] = useState<string | null>(null);
  const [dirty, setDirty] = useState(false);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [openPickerGroup, setOpenPickerGroup] = useState<PartGroupKey | null>(null);
  const [pickerQuery, setPickerQuery] = useState("");

  async function loadTree() {
    setLoading(true);
    setError(null);
    try {
      const res = await client.call<PartTreePayload>("project.getPartTree", {
        projectId: project.id,
      });
      if (res.status !== 200 || !res.result) {
        setError(res.error ?? "Failed to load part tree.");
        return;
      }
      setParts(res.result.parts);
      setCaps(res.result.capabilities);
      setPartGroups(res.result.partGroups ?? {});
      setTeams(res.result.teams);
      setUsers(res.result.users);
      setDirty(false);
      setSelectedPartId((prev) =>
        prev && res.result!.parts.some((p) => p.id === prev)
          ? prev
          : res.result!.parts[0]?.id ?? null,
      );
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void loadTree();
  }, [project.id]);

  useEffect(() => {
    setOpenPickerGroup(null);
    setPickerQuery("");
  }, [selectedPartId]);

  const isProjectOrServerAdmin = currentUser.isServerAdmin || project.isProjectAdmin;

  const editablePartIds = useMemo(() => {
    const set = new Set<string>();
    for (const p of parts) {
      if (isProjectOrServerAdmin || caps[p.id]?.canManageParts) {
        set.add(p.id);
      }
    }
    return set;
  }, [parts, caps, isProjectOrServerAdmin]);

  const partBadges = useMemo(() => {
    const map: Record<string, ReactNode> = {};
    for (const p of parts) {
      const groups = partGroups[p.id] ?? [];
      const count = groups.reduce((acc, g) => acc + g.members.length, 0);
      if (count > 0) {
        map[p.id] = (
          <Badge tone="blue">
            <Shield className="h-2.5 w-2.5" /> {count}
          </Badge>
        );
      }
    }
    return map;
  }, [parts, partGroups]);

  const teamPathMap = useMemo(() => {
    const byId = new Map(teams.map((t) => [t.id, t]));
    const map = new Map<string, string>();
    for (const t of teams) {
      const segments: string[] = [];
      let cur: TeamSummary | undefined = t;
      const seen = new Set<string>();
      while (cur && !seen.has(cur.id)) {
        seen.add(cur.id);
        segments.unshift(cur.name);
        cur = cur.parentId ? byId.get(cur.parentId) : undefined;
      }
      map.set(t.id, segments.join(" / "));
    }
    return map;
  }, [teams]);

  // Compute which Teams and Users have effective Part Access on selectedPartId
  // (direct on selectedPartId or inherited from upstream parts with access.includeDownstream = true,
  // including nested sub-teams under any authorized parent team).
  const { accessTeamIds, accessUserIds } = useMemo(() => {
    const authTeams = new Set<string>();
    const authUsers = new Set<string>();
    if (!selectedPartId) return { accessTeamIds: authTeams, accessUserIds: authUsers };

    const partById = new Map(parts.map((p) => [p.id, p]));
    let curId: string | null = selectedPartId;
    const seenParts = new Set<string>();

    while (curId && !seenParts.has(curId)) {
      seenParts.add(curId);
      const isDirect = curId === selectedPartId;
      const groups = partGroups[curId] ?? [];
      const accessGroup = groups.find((g) => g.groupKey === "access");
      if (accessGroup && (isDirect || accessGroup.includeDownstream)) {
        for (const m of accessGroup.members) {
          if (m.principalType === "team") {
            authTeams.add(m.principalId);
          } else {
            authUsers.add(m.principalId);
          }
        }
      }
      curId = partById.get(curId)?.parentId ?? null;
    }

    // Expand nested sub-teams of any authorized team
    let changed = true;
    while (changed) {
      changed = false;
      for (const t of teams) {
        if (t.parentId && authTeams.has(t.parentId) && !authTeams.has(t.id)) {
          authTeams.add(t.id);
          changed = true;
        }
      }
    }

    // Expand users who belong to any authorized team
    for (const t of teams) {
      if (authTeams.has(t.id)) {
        for (const m of t.members) {
          authUsers.add(m.userId);
        }
      }
    }

    return { accessTeamIds: authTeams, accessUserIds: authUsers };
  }, [selectedPartId, parts, partGroups, teams]);

  function handleAddPart(parentId: string | null) {
    const id = `part-${crypto.randomUUID().slice(0, 8)}`;
    const nextPart: PartTreePart = {
      id,
      parentId,
      name: "New Part",
      partNumber: "",
      revision: "A",
      notes: "",
      drawingIds: [],
    };
    setParts((prev) => [...prev, nextPart]);
    setSelectedPartId(id);
    setDirty(true);
  }

  function handleUpdatePart(partId: string, patch: Partial<PartTreePart>) {
    setParts((prev) => prev.map((p) => (p.id === partId ? { ...p, ...patch } : p)));
    setDirty(true);
  }

  function handleReparentPart(partId: string, newParentId: string | null) {
    setParts((prev) =>
      prev.map((p) => (p.id === partId ? { ...p, parentId: newParentId } : p)),
    );
    setDirty(true);
  }

  function handleDeletePart(partId: string) {
    setParts((prev) => {
      const target = prev.find((p) => p.id === partId);
      const fallbackParent = target?.parentId ?? null;
      return prev
        .filter((p) => p.id !== partId)
        .map((p) => (p.parentId === partId ? { ...p, parentId: fallbackParent } : p));
    });
    if (selectedPartId === partId) {
      setSelectedPartId(null);
    }
    setDirty(true);
  }

  async function handleSaveTree() {
    setSaving(true);
    setError(null);
    try {
      const res = await client.call("project.savePartTree", {
        projectId: project.id,
        parts,
      });
      if (res.status !== 200) {
        setError(res.error ?? "Failed to save part tree.");
        return;
      }
      await loadTree();
    } finally {
      setSaving(false);
    }
  }

  async function handleToggleDownstream(groupKey: PartGroupKey, nextValue: boolean) {
    if (!selectedPartId) return;
    setSaving(true);
    setError(null);
    try {
      const res = await client.call("project.partGroups.setDownstream", {
        projectId: project.id,
        partId: selectedPartId,
        groupKey,
        includeDownstream: nextValue,
      });
      if (res.status !== 200) {
        setError(res.error ?? "Failed to update downstream setting.");
        return;
      }
      await loadTree();
    } finally {
      setSaving(false);
    }
  }

  async function handleAddGroupMember(
    groupKey: PartGroupKey,
    principalType: "team" | "user",
    principalId: string,
  ) {
    if (!selectedPartId) return;
    setSaving(true);
    setError(null);
    try {
      const res = await client.call("project.partGroups.addMember", {
        projectId: project.id,
        partId: selectedPartId,
        groupKey,
        principalType,
        principalId,
      });
      if (res.status !== 200) {
        setError(res.error ?? "Failed to add member to group.");
        return;
      }
      setOpenPickerGroup(null);
      setPickerQuery("");
      await loadTree();
    } finally {
      setSaving(false);
    }
  }

  async function handleRemoveGroupMember(
    groupKey: PartGroupKey,
    principalType: "team" | "user",
    principalId: string,
  ) {
    if (!selectedPartId) return;
    setSaving(true);
    setError(null);
    try {
      const res = await client.call("project.partGroups.removeMember", {
        projectId: project.id,
        partId: selectedPartId,
        groupKey,
        principalType,
        principalId,
      });
      if (res.status !== 200) {
        setError(res.error ?? "Failed to remove member from group.");
        return;
      }
      await loadTree();
    } finally {
      setSaving(false);
    }
  }

  const selectedPart = parts.find((p) => p.id === selectedPartId) ?? null;
  const selectedGroups = selectedPartId ? partGroups[selectedPartId] ?? [] : [];
  const canManageSelected =
    selectedPart !== null &&
    (isProjectOrServerAdmin || Boolean(caps[selectedPart.id]?.canManageParts));

  return (
    <div className="flex h-full min-h-[540px] flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <Button type="button" variant="ghost" onClick={onBack}>
            <ArrowLeft className="h-3.5 w-3.5" /> Projects
          </Button>
          <div>
            <h2 className="text-base font-semibold text-ink-primary">
              {project.name} — Part Tree &amp; Access
            </h2>
            <p className="text-xs text-ink-muted">
              Manage server-authoritative BOM parts, Part Access, and module admin groups.
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          {dirty && <Badge tone="amber">Unsaved Part Tree</Badge>}
          <Button
            type="button"
            variant="primary"
            disabled={!dirty || saving}
            onClick={() => void handleSaveTree()}
          >
            <Save className="h-3.5 w-3.5" /> {saving ? "Saving..." : "Save Part Tree"}
          </Button>
        </div>
      </div>

      {error && (
        <div className="rounded-md border border-accent-danger/40 bg-accent-danger/10 px-3 py-2 text-xs text-accent-danger">
          {error}
        </div>
      )}

      {loading ? (
        <div className="rounded-lg border border-border-subtle bg-surface-chrome p-6 text-center text-xs text-ink-muted">
          Loading part tree...
        </div>
      ) : (
        <div className="grid min-h-0 flex-1 grid-cols-1 gap-3 lg:grid-cols-3">
          <div className="flex min-h-[420px] flex-col lg:col-span-2">
            <PartTreeCanvas
              parts={parts}
              selectedPartId={selectedPartId}
              readOnly={editablePartIds.size === 0 && !isProjectOrServerAdmin}
              editablePartIds={editablePartIds}
              canAddRootPart={isProjectOrServerAdmin}
              partBadges={partBadges}
              onSelectPart={setSelectedPartId}
              onAddPart={handleAddPart}
              onUpdatePart={handleUpdatePart}
              onReparentPart={handleReparentPart}
              onDeletePart={handleDeletePart}
            />
          </div>

          <div className="flex max-h-[calc(100vh-190px)] flex-col gap-3 overflow-y-auto rounded-lg border border-border-subtle bg-surface-chrome p-4">
            <div className="flex items-center justify-between border-b border-border-subtle pb-2">
              <div className="flex items-center gap-2">
                <Shield className="h-4 w-4 text-ink-muted" />
                <span className="text-xs font-semibold text-ink-primary">
                  Part Permissions
                </span>
              </div>
              {selectedPart && (
                <span className="truncate font-mono text-[11px] text-ink-muted">
                  {selectedPart.name}
                </span>
              )}
            </div>

            {!selectedPart ? (
              <p className="text-xs text-ink-muted">
                Select a part node to configure Part Access and module admin groups.
              </p>
            ) : (
              <div className="space-y-3">
                {GROUP_META.map((meta) => {
                  const groupState = selectedGroups.find((g) => g.groupKey === meta.key) ?? {
                    groupKey: meta.key,
                    includeDownstream: false,
                    members: [],
                  };
                  const existingTeamIds = new Set(
                    groupState.members
                      .filter((m) => m.principalType === "team")
                      .map((m) => m.principalId),
                  );
                  const existingUserIds = new Set(
                    groupState.members
                      .filter((m) => m.principalType === "user")
                      .map((m) => m.principalId),
                  );

                  const isPickerOpen = openPickerGroup === meta.key;
                  const q = pickerQuery.trim().toLowerCase();

                  const candidateTeams = teams
                    .filter((t) => {
                      if (existingTeamIds.has(t.id)) return false;
                      if (!meta.isBaseAccess && !accessTeamIds.has(t.id)) return false;
                      if (!q) return true;
                      const path = (teamPathMap.get(t.id) ?? t.name).toLowerCase();
                      return path.includes(q);
                    })
                    .sort((a, b) =>
                      (teamPathMap.get(a.id) ?? a.name).localeCompare(
                        teamPathMap.get(b.id) ?? b.name,
                      ),
                    );

                  const candidateUsers = users
                    .filter((u) => {
                      if (existingUserIds.has(u.userId)) return false;
                      if (!meta.isBaseAccess && !accessUserIds.has(u.userId)) return false;
                      if (!q) return true;
                      return (
                        u.displayName.toLowerCase().includes(q) ||
                        u.username.toLowerCase().includes(q)
                      );
                    })
                    .sort((a, b) =>
                      (a.displayName || a.username).localeCompare(b.displayName || b.username),
                    );

                  const noBaseAccess =
                    !meta.isBaseAccess && accessTeamIds.size === 0 && accessUserIds.size === 0;

                  return (
                    <div
                      key={meta.key}
                      className="rounded-md border border-border-subtle bg-surface-panel p-3 space-y-2"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5">
                            <span className="text-xs font-semibold text-ink-primary">
                              {meta.label}
                            </span>
                            {meta.isBaseAccess && <Badge tone="neutral">Read-Only</Badge>}
                            {groupState.members.length > 0 && (
                              <Badge tone="blue" className="font-mono">
                                {groupState.members.length}
                              </Badge>
                            )}
                          </div>
                          <p className="text-[11px] text-ink-muted">{meta.subtitle}</p>
                        </div>
                        {canManageSelected && (
                          <Button
                            type="button"
                            variant="secondary"
                            size="sm"
                            onClick={() => {
                              setOpenPickerGroup(isPickerOpen ? null : meta.key);
                              setPickerQuery("");
                            }}
                          >
                            <Plus className="h-3 w-3" /> Add
                          </Button>
                        )}
                      </div>

                      <div className="flex items-center justify-between border-t border-border-subtle/60 pt-2">
                        <span className="text-[11px] text-ink-secondary">
                          Include Downstream Parts
                        </span>
                        <Switch
                          checked={groupState.includeDownstream}
                          disabled={!canManageSelected || saving}
                          onChange={(checked) => void handleToggleDownstream(meta.key, checked)}
                        />
                      </div>

                      {groupState.members.length > 0 && (
                        <div className="flex flex-wrap gap-1.5 pt-1">
                          {groupState.members.map((m) => (
                            <div
                              key={m.id}
                              className="flex items-center gap-1.5 rounded border border-border-subtle bg-surface-canvas px-2 py-0.5 text-[11px]"
                            >
                              {m.principalType === "team" ? (
                                <UsersRound className="h-3 w-3 text-accent-blue" />
                              ) : (
                                <User className="h-3 w-3 text-ink-muted" />
                              )}
                              <span className="font-medium text-ink-primary">
                                {m.principalType === "team"
                                  ? teamPathMap.get(m.principalId) ?? m.principalName
                                  : m.principalName}
                              </span>
                              {m.principalSubtitle && (
                                <span className="font-mono text-[10px] text-ink-muted">
                                  {m.principalSubtitle}
                                </span>
                              )}
                              {canManageSelected && (
                                <button
                                  type="button"
                                  disabled={saving}
                                  onClick={() =>
                                    void handleRemoveGroupMember(
                                      meta.key,
                                      m.principalType,
                                      m.principalId,
                                    )
                                  }
                                  className="ml-0.5 text-ink-muted hover:text-accent-danger cursor-pointer"
                                  title="Remove"
                                >
                                  <X className="h-3 w-3" />
                                </button>
                              )}
                            </div>
                          ))}
                        </div>
                      )}

                      {isPickerOpen && canManageSelected && (
                        <div className="mt-2 space-y-2 rounded-md border border-border-subtle bg-surface-canvas p-2.5">
                          <div className="relative">
                            <Search className="pointer-events-none absolute top-2 left-2.5 h-3.5 w-3.5 text-ink-muted" />
                            <Input
                              value={pickerQuery}
                              onChange={(e) => setPickerQuery(e.target.value)}
                              placeholder="Search teams or users..."
                              className="pl-8"
                              autoFocus
                            />
                          </div>

                          {noBaseAccess ? (
                            <p className="py-2 text-center text-[11px] text-ink-muted">
                              Add teams or users to Part Access first.
                            </p>
                          ) : candidateTeams.length === 0 && candidateUsers.length === 0 ? (
                            <p className="py-2 text-center text-[11px] text-ink-muted">
                              No matching teams or users available.
                            </p>
                          ) : (
                            <div className="max-h-48 space-y-2 overflow-y-auto pr-1">
                              {candidateTeams.length > 0 && (
                                <div className="space-y-1">
                                  <div className="px-1 text-[10px] font-semibold uppercase tracking-wider text-ink-muted">
                                    Teams
                                  </div>
                                  {candidateTeams.map((t) => (
                                    <button
                                      key={t.id}
                                      type="button"
                                      disabled={saving}
                                      onClick={() =>
                                        void handleAddGroupMember(meta.key, "team", t.id)
                                      }
                                      className="flex w-full items-center justify-between rounded px-2 py-1.5 text-left text-xs hover:bg-surface-raised cursor-pointer"
                                    >
                                      <span className="flex items-center gap-1.5 truncate text-ink-primary">
                                        <UsersRound className="h-3.5 w-3.5 shrink-0 text-accent-blue" />
                                        <span className="truncate">
                                          {teamPathMap.get(t.id) ?? t.name}
                                        </span>
                                      </span>
                                      <span className="ml-2 shrink-0 font-mono text-[10px] text-ink-muted">
                                        {t.members.length}
                                      </span>
                                    </button>
                                  ))}
                                </div>
                              )}

                              {candidateUsers.length > 0 && (
                                <div className="space-y-1">
                                  <div className="px-1 text-[10px] font-semibold uppercase tracking-wider text-ink-muted">
                                    Users
                                  </div>
                                  {candidateUsers.map((u) => (
                                    <button
                                      key={u.userId}
                                      type="button"
                                      disabled={saving}
                                      onClick={() =>
                                        void handleAddGroupMember(meta.key, "user", u.userId)
                                      }
                                      className="flex w-full items-center justify-between rounded px-2 py-1.5 text-left text-xs hover:bg-surface-raised cursor-pointer"
                                    >
                                      <span className="flex items-center gap-1.5 truncate text-ink-primary">
                                        <User className="h-3.5 w-3.5 shrink-0 text-ink-muted" />
                                        <span className="truncate">
                                          {u.displayName || u.username}
                                        </span>
                                      </span>
                                      <span className="ml-2 shrink-0 font-mono text-[10px] text-ink-muted">
                                        @{u.username}
                                      </span>
                                    </button>
                                  ))}
                                </div>
                              )}
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

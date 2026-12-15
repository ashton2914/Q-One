import { useEffect, useMemo, useState, type ReactNode } from "react";
import { ArrowLeft, FolderKanban, Lock, Plus, Save, Search, Shield, User, UsersRound, X } from "lucide-react";
import { PartTreeCanvas } from "@shared/components/shared/PartTreeCanvas";
import { E2eeRpcClient } from "../lib/e2eeClient";
import type {
  AdminUserSummary,
  AuthenticatedUser,
  EffectivePartCaps,
  PartGroupKey,
  PartGroupState,
  PartTreePart,
  ProjectGroupKey,
  ProjectGroupState,
  ProjectListEntry,
  TeamSummary,
} from "../lib/types";
import { Badge, Button, Input, Switch } from "./ui";

interface PartTreePayload {
  parts: PartTreePart[];
  capabilities: Record<string, EffectivePartCaps>;
  canEditPartTree?: boolean;
  canManageProjectPermissions?: boolean;
  projectGroups?: ProjectGroupState[];
  partGroups: Record<string, PartGroupState[]>;
  teams: TeamSummary[];
  users: AdminUserSummary[];
}

const PROJECT_GROUP_META: {
  key: ProjectGroupKey;
  label: string;
  subtitle: string;
  isReadOnly?: boolean;
}[] = [
  {
    key: "project_access",
    label: "Project Access",
    subtitle: "Global read-only visibility across the entire project.",
    isReadOnly: true,
  },
  {
    key: "project_admin",
    label: "Project Admin",
    subtitle: "Edit BOM part tree and manage global & part permissions.",
  },
];

const PART_GROUP_META: {
  key: PartGroupKey;
  label: string;
  subtitle: string;
  isBaseAccess?: boolean;
}[] = [
  {
    key: "access",
    label: "Part Access",
    subtitle: "Read-only visibility for this part.",
    isBaseAccess: true,
  },
  {
    key: "part_admin",
    label: "Part Admin",
    subtitle: "Assign module admins for this part (BOM stays read-only).",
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
  const [canEditPartTree, setCanEditPartTree] = useState(false);
  const [canManageProjectPermissions, setCanManageProjectPermissions] = useState(false);
  const [projectGroups, setProjectGroups] = useState<ProjectGroupState[]>([]);
  const [partGroups, setPartGroups] = useState<Record<string, PartGroupState[]>>({});
  const [teams, setTeams] = useState<TeamSummary[]>([]);
  const [users, setUsers] = useState<AdminUserSummary[]>([]);
  const [selectedPartId, setSelectedPartId] = useState<string | null>(null);
  const [dirty, setDirty] = useState(false);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [inspectorTab, setInspectorTab] = useState<"part" | "project">("part");
  const [openPickerKey, setOpenPickerKey] = useState<string | null>(null);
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
      const isPa =
        res.result.canEditPartTree ?? (currentUser.isServerAdmin || project.isProjectAdmin);
      setParts(res.result.parts);
      setCaps(res.result.capabilities);
      setCanEditPartTree(isPa);
      setCanManageProjectPermissions(res.result.canManageProjectPermissions ?? isPa);
      setProjectGroups(res.result.projectGroups ?? []);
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
    setOpenPickerKey(null);
    setPickerQuery("");
  }, [selectedPartId, inspectorTab]);

  const partBadges = useMemo(() => {
    const map: Record<string, ReactNode> = {};
    for (const p of parts) {
      const groups = partGroups[p.id] ?? [];
      const count = groups.reduce(
        (acc, g) => acc + g.members.filter((m) => !m.inherited).length,
        0,
      );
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
    const map = new Map<string, string>();
    const byId = new Map(teams.map((t) => [t.id, t]));
    for (const t of teams) {
      if (t.fullPath) {
        map.set(t.id, t.fullPath);
        continue;
      }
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

  // Compute Teams & Users that have effective Part Access on selectedPartId
  // (direct or inherited in `access`, or global `project_access` / `project_admin`,
  // including nested sub-teams under any authorized parent team).
  const { accessTeamIds, accessUserIds } = useMemo(() => {
    const authTeams = new Set<string>();
    const authUsers = new Set<string>();

    for (const pg of projectGroups) {
      for (const m of pg.members) {
        if (m.principalType === "team") authTeams.add(m.principalId);
        else authUsers.add(m.principalId);
      }
    }

    if (selectedPartId) {
      const groups = partGroups[selectedPartId] ?? [];
      const accessGroup = groups.find((g) => g.groupKey === "access");
      if (accessGroup) {
        for (const m of accessGroup.members) {
          if (m.principalType === "team") authTeams.add(m.principalId);
          else authUsers.add(m.principalId);
        }
      }
    }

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

    for (const t of teams) {
      if (authTeams.has(t.id)) {
        for (const m of t.members) {
          authUsers.add(m.userId);
        }
      }
    }

    return { accessTeamIds: authTeams, accessUserIds: authUsers };
  }, [selectedPartId, partGroups, projectGroups, teams]);

  function handleAddPart(parentId: string | null) {
    if (!canEditPartTree) return;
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
    if (!canEditPartTree) return;
    setParts((prev) => prev.map((p) => (p.id === partId ? { ...p, ...patch } : p)));
    setDirty(true);
  }

  function handleReparentPart(partId: string, newParentId: string | null) {
    if (!canEditPartTree) return;
    setParts((prev) =>
      prev.map((p) => (p.id === partId ? { ...p, parentId: newParentId } : p)),
    );
    setDirty(true);
  }

  function handleDeletePart(partId: string) {
    if (!canEditPartTree) return;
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
    if (!canEditPartTree) return;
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

  async function handleToggleMemberDownstream(
    groupKey: PartGroupKey,
    principalType: "team" | "user",
    principalId: string,
    nextValue: boolean,
  ) {
    if (!selectedPartId) return;
    setSaving(true);
    setError(null);
    try {
      const res = await client.call("project.partGroups.setMemberDownstream", {
        projectId: project.id,
        partId: selectedPartId,
        groupKey,
        principalType,
        principalId,
        includeDownstream: nextValue,
      });
      if (res.status !== 200) {
        setError(res.error ?? "Failed to update downstream inheritance.");
        return;
      }
      await loadTree();
    } finally {
      setSaving(false);
    }
  }

  async function handleAddPartGroupMember(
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
        includeDownstream: false,
      });
      if (res.status !== 200) {
        setError(res.error ?? "Failed to add member to group.");
        return;
      }
      setOpenPickerKey(null);
      setPickerQuery("");
      await loadTree();
    } finally {
      setSaving(false);
    }
  }

  async function handleRemovePartGroupMember(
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

  async function handleAddProjectGroupMember(
    groupKey: ProjectGroupKey,
    principalType: "team" | "user",
    principalId: string,
  ) {
    setSaving(true);
    setError(null);
    try {
      const res = await client.call("project.projectGroups.addMember", {
        projectId: project.id,
        groupKey,
        principalType,
        principalId,
      });
      if (res.status !== 200) {
        setError(res.error ?? "Failed to add project member.");
        return;
      }
      setOpenPickerKey(null);
      setPickerQuery("");
      await loadTree();
    } finally {
      setSaving(false);
    }
  }

  async function handleRemoveProjectGroupMember(
    groupKey: ProjectGroupKey,
    principalType: "team" | "user",
    principalId: string,
  ) {
    setSaving(true);
    setError(null);
    try {
      const res = await client.call("project.projectGroups.removeMember", {
        projectId: project.id,
        groupKey,
        principalType,
        principalId,
      });
      if (res.status !== 200) {
        setError(res.error ?? "Failed to remove project member.");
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
    (canEditPartTree || Boolean(caps[selectedPart.id]?.canManageParts));

  const renderUnifiedPicker = (
    pickerId: string,
    existingTeamIds: Set<string>,
    existingUserIds: Set<string>,
    restrictToAccess: boolean,
    onPick: (principalType: "team" | "user", principalId: string) => void,
  ) => {
    const q = pickerQuery.trim().toLowerCase();
    const candidateTeams = teams
      .filter((t) => {
        if (existingTeamIds.has(t.id)) return false;
        if (restrictToAccess && !accessTeamIds.has(t.id)) return false;
        if (!q) return true;
        return (teamPathMap.get(t.id) ?? t.name).toLowerCase().includes(q);
      })
      .sort((a, b) =>
        (teamPathMap.get(a.id) ?? a.name).localeCompare(teamPathMap.get(b.id) ?? b.name),
      );

    const candidateUsers = users
      .filter((u) => {
        if (existingUserIds.has(u.userId)) return false;
        if (restrictToAccess && !accessUserIds.has(u.userId)) return false;
        if (!q) return true;
        return (
          u.displayName.toLowerCase().includes(q) || u.username.toLowerCase().includes(q)
        );
      })
      .sort((a, b) =>
        (a.displayName || a.username).localeCompare(b.displayName || b.username),
      );

    const noBaseAccess =
      restrictToAccess && accessTeamIds.size === 0 && accessUserIds.size === 0;

    return (
      <div
        key={pickerId}
        className="mt-2 space-y-2 rounded-md border border-border-subtle bg-surface-canvas p-2.5"
      >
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
            Add teams or users to Part Access (or Project Access) first.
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
                    onClick={() => onPick("team", t.id)}
                    className="flex w-full items-center justify-between rounded px-2 py-1.5 text-left text-xs hover:bg-surface-raised cursor-pointer"
                  >
                    <span className="flex items-center gap-1.5 truncate text-ink-primary">
                      <UsersRound className="h-3.5 w-3.5 shrink-0 text-accent-blue" />
                      <span className="truncate">{teamPathMap.get(t.id) ?? t.name}</span>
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
                    onClick={() => onPick("user", u.userId)}
                    className="flex w-full items-center justify-between rounded px-2 py-1.5 text-left text-xs hover:bg-surface-raised cursor-pointer"
                  >
                    <span className="flex items-center gap-1.5 truncate text-ink-primary">
                      <User className="h-3.5 w-3.5 shrink-0 text-ink-muted" />
                      <span className="truncate">{u.displayName || u.username}</span>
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
    );
  };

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
              Manage server-authoritative BOM parts, global Project Access/Admin, and per-part permissions.
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          {!canEditPartTree && <Badge tone="neutral">BOM Read-Only (Part Admin)</Badge>}
          {dirty && <Badge tone="amber">Unsaved Part Tree</Badge>}
          {canEditPartTree && (
            <Button
              type="button"
              variant="primary"
              disabled={!dirty || saving}
              onClick={() => void handleSaveTree()}
            >
              <Save className="h-3.5 w-3.5" /> {saving ? "Saving..." : "Save Part Tree"}
            </Button>
          )}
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
              readOnly={!canEditPartTree}
              canAddRootPart={canEditPartTree}
              partBadges={partBadges}
              onSelectPart={setSelectedPartId}
              onAddPart={handleAddPart}
              onUpdatePart={handleUpdatePart}
              onReparentPart={handleReparentPart}
              onDeletePart={handleDeletePart}
            />
          </div>

          <div className="flex max-h-[calc(100vh-190px)] flex-col gap-3 overflow-y-auto rounded-lg border border-border-subtle bg-surface-chrome p-4">
            <div className="flex items-center justify-between gap-2 border-b border-border-subtle pb-2">
              <div className="flex items-center gap-1 rounded-md border border-border-subtle bg-surface-canvas p-0.5">
                <button
                  type="button"
                  onClick={() => setInspectorTab("part")}
                  className={`flex items-center gap-1.5 rounded px-2.5 py-1 text-xs font-medium cursor-pointer ${
                    inspectorTab === "part"
                      ? "bg-surface-raised text-ink-primary"
                      : "text-ink-muted hover:text-ink-primary"
                  }`}
                >
                  <Shield className="h-3.5 w-3.5" /> Part
                </button>
                {canManageProjectPermissions && (
                  <button
                    type="button"
                    onClick={() => setInspectorTab("project")}
                    className={`flex items-center gap-1.5 rounded px-2.5 py-1 text-xs font-medium cursor-pointer ${
                      inspectorTab === "project"
                        ? "bg-surface-raised text-ink-primary"
                        : "text-ink-muted hover:text-ink-primary"
                    }`}
                  >
                    <FolderKanban className="h-3.5 w-3.5" /> Project
                  </button>
                )}
              </div>
              {inspectorTab === "part" && selectedPart && (
                <span className="truncate font-mono text-[11px] text-ink-muted">
                  {selectedPart.name}
                </span>
              )}
            </div>

            {inspectorTab === "project" && canManageProjectPermissions ? (
              <div className="space-y-3">
                {PROJECT_GROUP_META.map((meta) => {
                  const groupState = projectGroups.find((g) => g.groupKey === meta.key) ?? {
                    groupKey: meta.key,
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
                  const pickerId = `proj:${meta.key}`;
                  const isPickerOpen = openPickerKey === pickerId;

                  return (
                    <div
                      key={meta.key}
                      className="space-y-2 rounded-md border border-border-subtle bg-surface-panel p-3"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5">
                            <span className="text-xs font-semibold text-ink-primary">
                              {meta.label}
                            </span>
                            {meta.isReadOnly && <Badge tone="neutral">Read-Only</Badge>}
                            {groupState.members.length > 0 && (
                              <Badge tone="blue" className="font-mono">
                                {groupState.members.length}
                              </Badge>
                            )}
                          </div>
                          <p className="text-[11px] text-ink-muted">{meta.subtitle}</p>
                        </div>
                        <Button
                          type="button"
                          variant="secondary"
                          size="sm"
                          onClick={() => {
                            setOpenPickerKey(isPickerOpen ? null : pickerId);
                            setPickerQuery("");
                          }}
                        >
                          <Plus className="h-3 w-3" /> Add
                        </Button>
                      </div>

                      {groupState.members.length > 0 && (
                        <div className="space-y-1.5 pt-1">
                          {groupState.members.map((m) => (
                            <div
                              key={m.id}
                              className="flex items-center justify-between gap-2 rounded border border-border-subtle bg-surface-canvas px-2.5 py-1.5 text-[11px]"
                            >
                              <div className="flex min-w-0 items-center gap-1.5">
                                {m.principalType === "team" ? (
                                  <UsersRound className="h-3 w-3 shrink-0 text-accent-blue" />
                                ) : (
                                  <User className="h-3 w-3 shrink-0 text-ink-muted" />
                                )}
                                <span className="truncate font-medium text-ink-primary">
                                  {m.principalType === "team"
                                    ? teamPathMap.get(m.principalId) ?? m.principalName
                                    : m.principalName}
                                </span>
                                {m.principalSubtitle && (
                                  <span className="shrink-0 font-mono text-[10px] text-ink-muted">
                                    {m.principalSubtitle}
                                  </span>
                                )}
                              </div>
                              <button
                                type="button"
                                disabled={saving}
                                onClick={() =>
                                  void handleRemoveProjectGroupMember(
                                    meta.key,
                                    m.principalType,
                                    m.principalId,
                                  )
                                }
                                className="shrink-0 text-ink-muted hover:text-accent-danger cursor-pointer"
                                title="Remove"
                              >
                                <X className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          ))}
                        </div>
                      )}

                      {isPickerOpen &&
                        renderUnifiedPicker(
                          pickerId,
                          existingTeamIds,
                          existingUserIds,
                          false,
                          (pt, pid) => void handleAddProjectGroupMember(meta.key, pt, pid),
                        )}
                    </div>
                  );
                })}
              </div>
            ) : !selectedPart ? (
              <p className="text-xs text-ink-muted">
                Select a part node to configure Part Access and module admin groups.
              </p>
            ) : (
              <div className="space-y-3">
                {PART_GROUP_META.map((meta) => {
                  const groupState = selectedGroups.find((g) => g.groupKey === meta.key) ?? {
                    groupKey: meta.key,
                    members: [],
                  };
                  const directMembers = groupState.members.filter((m) => !m.inherited);
                  const inheritedMembers = groupState.members.filter((m) => m.inherited);

                  const existingTeamIds = new Set(
                    directMembers
                      .filter((m) => m.principalType === "team")
                      .map((m) => m.principalId),
                  );
                  const existingUserIds = new Set(
                    directMembers
                      .filter((m) => m.principalType === "user")
                      .map((m) => m.principalId),
                  );

                  const pickerId = `part:${meta.key}`;
                  const isPickerOpen = openPickerKey === pickerId;

                  return (
                    <div
                      key={meta.key}
                      className="space-y-2 rounded-md border border-border-subtle bg-surface-panel p-3"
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
                              setOpenPickerKey(isPickerOpen ? null : pickerId);
                              setPickerQuery("");
                            }}
                          >
                            <Plus className="h-3 w-3" /> Add
                          </Button>
                        )}
                      </div>

                      {(directMembers.length > 0 || inheritedMembers.length > 0) && (
                        <div className="space-y-1.5 pt-1">
                          {inheritedMembers.map((m) => (
                            <div
                              key={m.id}
                              className="flex items-center justify-between gap-2 rounded border border-border-subtle/70 bg-surface-canvas/50 px-2.5 py-1.5 text-[11px] opacity-85"
                              title={`Inherited from ${m.inheritedFromPartName ?? "upstream part"} (read-only)`}
                            >
                              <div className="flex min-w-0 items-center gap-1.5">
                                <Lock className="h-3 w-3 shrink-0 text-ink-muted" />
                                {m.principalType === "team" ? (
                                  <UsersRound className="h-3 w-3 shrink-0 text-accent-blue" />
                                ) : (
                                  <User className="h-3 w-3 shrink-0 text-ink-muted" />
                                )}
                                <span className="truncate font-medium text-ink-primary">
                                  {m.principalType === "team"
                                    ? teamPathMap.get(m.principalId) ?? m.principalName
                                    : m.principalName}
                                </span>
                                {m.principalSubtitle && (
                                  <span className="shrink-0 font-mono text-[10px] text-ink-muted">
                                    {m.principalSubtitle}
                                  </span>
                                )}
                              </div>
                              <Badge tone="neutral" className="shrink-0 text-[10px]">
                                from {m.inheritedFromPartName ?? "upstream"}
                              </Badge>
                            </div>
                          ))}

                          {directMembers.map((m) => (
                            <div
                              key={m.id}
                              className="flex items-center justify-between gap-2 rounded border border-border-subtle bg-surface-canvas px-2.5 py-1.5 text-[11px]"
                            >
                              <div className="flex min-w-0 items-center gap-1.5">
                                {m.principalType === "team" ? (
                                  <UsersRound className="h-3 w-3 shrink-0 text-accent-blue" />
                                ) : (
                                  <User className="h-3 w-3 shrink-0 text-ink-muted" />
                                )}
                                <span className="truncate font-medium text-ink-primary">
                                  {m.principalType === "team"
                                    ? teamPathMap.get(m.principalId) ?? m.principalName
                                    : m.principalName}
                                </span>
                                {m.principalSubtitle && (
                                  <span className="shrink-0 font-mono text-[10px] text-ink-muted">
                                    {m.principalSubtitle}
                                  </span>
                                )}
                              </div>
                              <div className="flex shrink-0 items-center gap-2">
                                <label className="flex items-center gap-1.5 text-[10px] text-ink-muted">
                                  <span>Downstream</span>
                                  <Switch
                                    checked={m.includeDownstream}
                                    disabled={!canManageSelected || saving}
                                    onChange={(checked) =>
                                      void handleToggleMemberDownstream(
                                        meta.key,
                                        m.principalType,
                                        m.principalId,
                                        checked,
                                      )
                                    }
                                  />
                                </label>
                                {canManageSelected && (
                                  <button
                                    type="button"
                                    disabled={saving}
                                    onClick={() =>
                                      void handleRemovePartGroupMember(
                                        meta.key,
                                        m.principalType,
                                        m.principalId,
                                      )
                                    }
                                    className="text-ink-muted hover:text-accent-danger cursor-pointer"
                                    title="Remove"
                                  >
                                    <X className="h-3.5 w-3.5" />
                                  </button>
                                )}
                              </div>
                            </div>
                          ))}
                        </div>
                      )}

                      {isPickerOpen &&
                        canManageSelected &&
                        renderUnifiedPicker(
                          pickerId,
                          existingTeamIds,
                          existingUserIds,
                          !meta.isBaseAccess,
                          (pt, pid) => void handleAddPartGroupMember(meta.key, pt, pid),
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

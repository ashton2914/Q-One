import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { AlertTriangle, ArrowLeft, ChevronDown, ChevronRight, FolderKanban, Lock, Plus, Save, Search, Shield, User, UsersRound, X } from "lucide-react";
import { PartTreeCanvas } from "@shared/components/shared/PartTreeCanvas";
import { E2eeRpcClient } from "../lib/e2eeClient";
import type {
  AdminUserSummary,
  AuthenticatedUser,
  EffectivePartCaps,
  PartGroupKey,
  PartGroupMemberEntry,
  PartGroupState,
  PartTreePart,
  ProjectGroupKey,
  ProjectGroupState,
  ProjectListEntry,
  RoleLevel,
  TeamSummary,
} from "../lib/types";
import { Badge, Button, Input, Modal, Switch } from "./ui";

interface PendingPrereqFix {
  partId: string;
  partName: string;
  scopeKey: PartGroupKey;
  scopeLabel: string;
  principalType: "team" | "user";
  principalId: string;
  displayName: string;
  missingScopes: PartGroupKey[];
}

const SCOPE_LABELS: Record<PartGroupKey, string> = {
  part: "Part",
  drawing: "Drawing",
  annotset: "Annotset",
  metrology: "Metrology",
  measurement: "Measurement",
};

const PREREQ_SCOPES: Record<PartGroupKey, PartGroupKey[]> = {
  part: [],
  drawing: ["part"],
  annotset: ["part", "drawing"],
  metrology: ["part", "drawing"],
  measurement: ["part", "drawing"],
};

function getRoleCardClasses(roleLevel: RoleLevel, inherited: boolean): string {
  switch (roleLevel) {
    case "admin":
      return inherited
        ? "border-amber-500/15 bg-amber-500/5"
        : "border-amber-500/25 bg-amber-500/10";
    case "maintainer":
      return inherited
        ? "border-blue-500/15 bg-blue-500/5"
        : "border-blue-500/25 bg-blue-500/10";
    case "access":
    default:
      return inherited
        ? "border-accent-point/10 bg-accent-point/5"
        : "border-accent-point/20 bg-accent-point/10";
  }
}

type PendingRemoval =
  | {
      kind: "projectMember";
      groupKey: ProjectGroupKey;
      principalType: "team" | "user";
      principalId: string;
      displayName: string;
    }
  | {
      kind: "partMember";
      groupKey: PartGroupKey;
      scopeLabel: string;
      partName: string;
      principalType: "team" | "user";
      principalId: string;
      displayName: string;
    }
  | {
      kind: "part";
      partId: string;
      partName: string;
    };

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
  const [pendingPrereqFix, setPendingPrereqFix] = useState<PendingPrereqFix | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [openPickerKey, setOpenPickerKey] = useState<string | null>(null);
  const [pickerQuery, setPickerQuery] = useState("");
  const [pendingRemoval, setPendingRemoval] = useState<PendingRemoval | null>(null);
  const [collapsedScopes, setCollapsedScopes] = useState<Record<PartGroupKey, boolean>>({
    part: false,
    drawing: false,
    annotset: false,
    metrology: false,
    measurement: false,
  });

  function toggleScope(key: PartGroupKey) {
    setCollapsedScopes((prev) => ({ ...prev, [key]: !prev[key] }));
  }
  const [sidebarWidth, setSidebarWidth] = useState<number>(() => {
    try {
      const saved = Number(localStorage.getItem("qone.server.partInspectorWidth"));
      if (Number.isFinite(saved) && saved >= 360 && saved <= 760) return saved;
    } catch {
      // ignore storage errors
    }
    return 480;
  });
  const [isResizingSidebar, setIsResizingSidebar] = useState(false);
  const splitContainerRef = useRef<HTMLDivElement | null>(null);

  function startSidebarResize(e: React.PointerEvent<HTMLDivElement>) {
    if (e.button !== 0) return;
    e.preventDefault();
    const startX = e.clientX;
    const startWidth = sidebarWidth;
    setIsResizingSidebar(true);

    const onMove = (ev: PointerEvent) => {
      const containerWidth = splitContainerRef.current?.clientWidth ?? 1200;
      const maxAllowed = Math.min(760, Math.max(360, containerWidth - 320));
      const next = Math.round(Math.min(maxAllowed, Math.max(360, startWidth + (startX - ev.clientX))));
      setSidebarWidth(next);
    };
    const onUp = () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onUp);
      setIsResizingSidebar(false);
      setSidebarWidth((w) => {
        try {
          localStorage.setItem("qone.server.partInspectorWidth", String(w));
        } catch {
          // ignore
        }
        return w;
      });
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onUp);
  }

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
        prev && res.result!.parts.some((p) => p.id === prev) ? prev : null,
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
  }, [selectedPartId]);

  const teamUserIdsMap = useMemo(() => {
    const childrenByParent = new Map<string, TeamSummary[]>();
    const teamById = new Map<string, TeamSummary>();
    for (const t of teams) {
      teamById.set(t.id, t);
      if (t.parentId) {
        const list = childrenByParent.get(t.parentId) ?? [];
        list.push(t);
        childrenByParent.set(t.parentId, list);
      }
    }
    const collect = (teamId: string, visited = new Set<string>()): Set<string> => {
      const out = new Set<string>();
      if (visited.has(teamId)) return out;
      visited.add(teamId);
      const t = teamById.get(teamId);
      if (!t) return out;
      for (const m of t.members ?? []) {
        out.add(m.userId);
      }
      for (const child of childrenByParent.get(teamId) ?? []) {
        for (const uid of collect(child.id, visited)) {
          out.add(uid);
        }
      }
      return out;
    };
    const result = new Map<string, Set<string>>();
    for (const t of teams) {
      result.set(t.id, collect(t.id));
    }
    return result;
  }, [teams]);

  const partBadges = useMemo(() => {
    const map: Record<string, ReactNode> = {};
    for (const p of parts) {
      const groups = partGroups[p.id] ?? [];
      const teamIds = new Set<string>();
      const userIds = new Set<string>();
      for (const g of groups) {
        for (const m of g.members) {
          if (m.principalType === "team") {
            teamIds.add(m.principalId);
            const tUsers = teamUserIdsMap.get(m.principalId);
            if (tUsers) {
              for (const uid of tUsers) userIds.add(uid);
            }
          } else {
            userIds.add(m.principalId);
          }
        }
      }
      if (teamIds.size > 0 || userIds.size > 0) {
        map[p.id] = (
          <Badge tone="blue">
            <span
              className="inline-flex items-center gap-1.5 font-mono"
              title={`${teamIds.size} team(s), ${userIds.size} user(s) including team members`}
            >
              {teamIds.size > 0 && (
                <span className="inline-flex items-center gap-0.5">
                  <UsersRound className="h-2.5 w-2.5" />
                  {teamIds.size}
                </span>
              )}
              <span className="inline-flex items-center gap-0.5">
                <User className="h-2.5 w-2.5" />
                {userIds.size}
              </span>
            </span>
          </Badge>
        );
      }
    }
    return map;
  }, [parts, partGroups, teamUserIdsMap]);

  const getMissingPrerequisites = (
    partId: string,
    scopeKey: PartGroupKey,
    principalType: "team" | "user",
    principalId: string,
  ): PartGroupKey[] => {
    const reqs = PREREQ_SCOPES[scopeKey] ?? [];
    if (reqs.length === 0) return [];
    const groups = partGroups[partId] ?? [];
    const hasScopeAccess = (reqKey: PartGroupKey): boolean => {
      const grp = groups.find((g) => g.groupKey === reqKey);
      if (!grp) return false;
      return grp.members.some((gm) => {
        if (gm.principalType === principalType && gm.principalId === principalId) {
          return true;
        }
        if (principalType === "user" && gm.principalType === "team") {
          return Boolean(teamUserIdsMap.get(gm.principalId)?.has(principalId));
        }
        return false;
      });
    };
    const missing = reqs.filter((r) => !hasScopeAccess(r));
    if (missing.includes("part")) {
      return ["part"];
    }
    return missing;
  };

  const handleConfirmPrereqFix = async () => {
    if (!pendingPrereqFix) return;
    setSaving(true);
    setError(null);
    try {
      for (const reqScope of pendingPrereqFix.missingScopes) {
        const res = await client.call("project.partGroups.addMember", {
          projectId: project.id,
          partId: pendingPrereqFix.partId,
          groupKey: reqScope,
          roleLevel: "access",
          principalType: pendingPrereqFix.principalType,
          principalId: pendingPrereqFix.principalId,
          includeDownstream: false,
        });
        if (res.status !== 200) {
          setError(res.error ?? `Failed to add Access to ${SCOPE_LABELS[reqScope]}.`);
          return;
        }
      }
      setPendingPrereqFix(null);
      await loadTree();
    } finally {
      setSaving(false);
    }
  };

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
      const partGroup = groups.find((g) => g.groupKey === "part");
      if (partGroup) {
        for (const m of partGroup.members) {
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
    const target = parts.find((p) => p.id === partId);
    setPendingRemoval({
      kind: "part",
      partId,
      partName: target?.name || "this part",
    });
  }

  function executeDeletePart(partId: string) {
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

  async function confirmPendingRemoval() {
    if (!pendingRemoval) return;
    const item = pendingRemoval;
    if (item.kind === "part") {
      executeDeletePart(item.partId);
      setPendingRemoval(null);
      return;
    }
    if (item.kind === "projectMember") {
      await handleRemoveProjectGroupMember(item.groupKey, item.principalType, item.principalId);
      setPendingRemoval(null);
      return;
    }
    await handleRemovePartGroupMember(item.groupKey, item.principalType, item.principalId);
    setPendingRemoval(null);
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

  async function handleChangePartMemberRole(
    groupKey: PartGroupKey,
    principalType: "team" | "user",
    principalId: string,
    roleLevel: RoleLevel,
  ) {
    if (!selectedPartId) return;
    setSaving(true);
    setError(null);
    try {
      const res = await client.call("project.partGroups.setMemberRole", {
        projectId: project.id,
        partId: selectedPartId,
        groupKey,
        roleLevel,
        principalType,
        principalId,
      });
      if (res.status !== 200) {
        setError(res.error ?? "Failed to update member role.");
        return;
      }
      await loadTree();
    } finally {
      setSaving(false);
    }
  }

  async function handleAddPartGroupMember(
    groupKey: PartGroupKey,
    roleLevel: RoleLevel,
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
        roleLevel,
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
  const selectedCaps = selectedPart ? caps[selectedPart.id] : undefined;

  function canManageScopeRole(groupKey: PartGroupKey, roleLevel: RoleLevel): boolean {
    if (canEditPartTree) return true;
    if (!selectedCaps) return false;
    const isTargetAdmin = roleLevel === "admin";
    switch (groupKey) {
      case "part":
        return !isTargetAdmin && selectedCaps.canManageParts;
      case "drawing":
        return isTargetAdmin
          ? selectedCaps.canManageParts
          : selectedCaps.canManageParts || selectedCaps.drawingRole === "admin";
      case "annotset":
        return isTargetAdmin
          ? selectedCaps.canManageParts || selectedCaps.drawingRole === "admin"
          : selectedCaps.canManageParts ||
              selectedCaps.drawingRole === "admin" ||
              selectedCaps.annotsetRole === "admin";
      case "metrology":
        return isTargetAdmin
          ? selectedCaps.canManageParts
          : selectedCaps.canManageParts || selectedCaps.metrologyRole === "admin";
      case "measurement":
        return isTargetAdmin
          ? selectedCaps.canManageParts
          : selectedCaps.canManageParts || selectedCaps.measurementRole === "admin";
    }
  }

  const combinedProjectMembers = useMemo(() => {
    const list: (PartGroupMemberEntry & { groupKey: ProjectGroupKey })[] = [];
    for (const pg of projectGroups) {
      for (const m of pg.members) {
        list.push({ ...m, groupKey: pg.groupKey });
      }
    }
    list.sort((a, b) => {
      const aType = a.principalType === "team" ? 0 : 1;
      const bType = b.principalType === "team" ? 0 : 1;
      if (aType !== bType) return aType - bType;
      return a.principalName.toLowerCase().localeCompare(b.principalName.toLowerCase());
    });
    return list;
  }, [projectGroups]);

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
        <div
          ref={splitContainerRef}
          className={`flex min-h-0 flex-1 flex-col gap-3 lg:flex-row lg:gap-0 ${
            isResizingSidebar ? "select-none" : ""
          }`}
        >
          <div className="flex min-h-[420px] min-w-0 flex-1 flex-col">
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

          <div
            role="separator"
            aria-orientation="vertical"
            aria-label="Resize permissions sidebar"
            onPointerDown={startSidebarResize}
            className="group hidden w-3 shrink-0 cursor-col-resize items-center justify-center lg:flex"
            title="Drag to resize sidebar"
          >
            <div
              className={`h-full w-0.5 rounded-full transition-colors ${
                isResizingSidebar
                  ? "bg-accent-blue"
                  : "bg-transparent group-hover:bg-border-strong"
              }`}
            />
          </div>

          <div
            style={{ ["--inspector-w" as string]: `${sidebarWidth}px` }}
            className="flex max-h-[calc(100vh-190px)] w-full flex-col gap-3 overflow-y-auto rounded-lg border border-border-subtle bg-surface-chrome p-4 lg:w-[var(--inspector-w)] lg:shrink-0"
          >
            {!selectedPart ? (
              <>
                <div className="flex items-center justify-between gap-2 border-b border-border-subtle pb-2">
                  <div className="flex items-center gap-2">
                    <FolderKanban className="h-4 w-4 text-accent-blue" />
                    <span className="text-xs font-semibold text-ink-primary">
                      Project Permissions
                    </span>
                  </div>
                  <span className="text-[11px] text-ink-muted">
                    Select a part for part settings
                  </span>
                </div>

                {!canManageProjectPermissions ? (
                  <p className="text-xs text-ink-muted">
                    Only Project Admins or Server Admins can view and edit project-level permissions.
                  </p>
                ) : (
                  <>
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded border border-border-subtle/70 bg-surface-canvas/50 px-2.5 py-1.5 text-[11px] text-ink-muted">
                      <span><strong className="font-medium text-ink-primary">Admin</strong> Manage BOM tree, Project Admins, and Part Admins (read-only across project)</span>
                    </div>
                    <div className="space-y-2 rounded-md border border-border-subtle bg-surface-panel p-3">
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-1.5">
                          <span className="text-xs font-semibold text-ink-primary">Project Admin</span>
                          {combinedProjectMembers.length > 0 && (
                            <Badge tone="blue" className="font-mono">
                              {combinedProjectMembers.length}
                            </Badge>
                          )}
                        </div>
                        <Button
                          type="button"
                        variant="secondary"
                        size="sm"
                        onClick={() => {
                          setOpenPickerKey(openPickerKey === "proj" ? null : "proj");
                          setPickerQuery("");
                        }}
                      >
                        <Plus className="h-3 w-3" /> Add
                      </Button>
                    </div>

                    {combinedProjectMembers.length > 0 && (
                      <div className="space-y-1.5 pt-1">
                        {combinedProjectMembers.map((m) => {
                          const displayName =
                            m.principalType === "team"
                              ? teamPathMap.get(m.principalId) ?? m.principalName
                              : m.principalName;
                          return (
                            <div
                              key={`${m.groupKey}:${m.id}`}
                              className={`flex items-center justify-between gap-2 rounded border px-2.5 py-1.5 text-[11px] ${getRoleCardClasses("admin", false)}`}
                            >
                              <div
                                className="flex min-w-0 flex-1 items-center gap-1.5 overflow-hidden"
                                title={
                                  m.principalSubtitle
                                    ? `${displayName} (${m.principalSubtitle})`
                                    : displayName
                                }
                              >
                                {m.principalType === "team" ? (
                                  <UsersRound className="h-3 w-3 shrink-0 text-accent-blue" />
                                ) : (
                                  <User className="h-3 w-3 shrink-0 text-ink-muted" />
                                )}
                                <span className="truncate font-medium text-ink-primary">
                                  {displayName}
                                </span>
                                {m.principalSubtitle && (
                                  <span className="truncate font-mono text-[10px] text-ink-muted">
                                    {m.principalSubtitle}
                                  </span>
                                )}
                              </div>
                              <div className="flex w-4 shrink-0 items-center justify-center">
                                <button
                                  type="button"
                                  disabled={saving}
                                  onClick={() =>
                                    setPendingRemoval({
                                      kind: "projectMember",
                                      groupKey: m.groupKey,
                                      principalType: m.principalType,
                                      principalId: m.principalId,
                                      displayName,
                                    })
                                  }
                                  className="text-ink-muted hover:text-accent-danger cursor-pointer"
                                  title="Remove"
                                >
                                  <X className="h-3.5 w-3.5" />
                                </button>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}

                    {openPickerKey === "proj" &&
                      renderUnifiedPicker(
                        "proj",
                        new Set(
                          combinedProjectMembers
                            .filter((m) => m.principalType === "team")
                            .map((m) => m.principalId),
                        ),
                        new Set(
                          combinedProjectMembers
                            .filter((m) => m.principalType === "user")
                            .map((m) => m.principalId),
                        ),
                        false,
                        (pt, pid) => void handleAddProjectGroupMember("project_admin", pt, pid),
                      )}
                    </div>
                  </>
                )}
              </>
            ) : (
              <>
                <div className="flex items-center gap-2 border-b border-border-subtle pb-2">
                  <Shield className="h-4 w-4 shrink-0 text-accent-blue" />
                  <span className="truncate font-mono text-xs font-semibold text-ink-primary">
                    {selectedPart.name}
                  </span>
                </div>

                <div className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded border border-border-subtle/70 bg-surface-canvas/50 px-2.5 py-1.5 text-[11px] text-ink-muted">
                  <span><strong className="font-medium text-ink-primary">Access</strong> Read-only</span>
                  <span><strong className="font-medium text-ink-primary">Maintainer</strong> Read/write own</span>
                  <span><strong className="font-medium text-ink-primary">Admin</strong> Full control</span>
                </div>

                {(() => {
                  const renderScopeBox = (
                    groupKey: PartGroupKey,
                    label: string,
                    depth: 0 | 1 | 2,
                    containerClass: string,
                    children?: ReactNode,
                  ) => {
                    const groupState = selectedGroups.find((g) => g.groupKey === groupKey) ?? {
                      groupKey,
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

                    const pickerId = `part:${groupKey}`;
                    const isPickerOpen = openPickerKey === pickerId;
                    const isCollapsed = collapsedScopes[groupKey];
                    const roleRank = (rl: RoleLevel) =>
                      rl === "admin" ? 3 : rl === "maintainer" ? 2 : 1;
                    const inheritedRankMap = new Map<string, number>();
                    for (const m of inheritedMembers) {
                      const k = `${m.principalType}:${m.principalId}`;
                      const r = roleRank(m.roleLevel);
                      if (r > (inheritedRankMap.get(k) ?? 0)) {
                        inheritedRankMap.set(k, r);
                      }
                      if (m.principalType === "team") {
                        const tUsers = teamUserIdsMap.get(m.principalId);
                        if (tUsers) {
                          for (const uid of tUsers) {
                            const uk = `user:${uid}`;
                            if (r > (inheritedRankMap.get(uk) ?? 0)) {
                              inheritedRankMap.set(uk, r);
                            }
                          }
                        }
                      }
                    }
                    const blockedTeamIds = new Set(existingTeamIds);
                    const blockedUserIds = new Set(existingUserIds);
                    for (const [k, r] of inheritedRankMap.entries()) {
                      if (r >= 3 || (r === 2 && !canManageScopeRole(groupKey, "admin"))) {
                        const [pt, pid] = k.split(":");
                        if (pt === "team") blockedTeamIds.add(pid);
                        else blockedUserIds.add(pid);
                      }
                    }
                    const canAddInScope = canManageScopeRole(groupKey, "access");
                    const rowRightPad =
                      depth === 0 ? "pr-[32px]" : depth === 1 ? "pr-[21px]" : "pr-2.5";

                    return (
                      <div
                        key={groupKey}
                        className={`space-y-2 rounded-md border border-border-subtle p-2.5 ${containerClass}`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <button
                            type="button"
                            onClick={() => toggleScope(groupKey)}
                            className="flex min-w-0 items-center gap-1.5 text-left cursor-pointer"
                          >
                            {isCollapsed ? (
                              <ChevronRight className="h-3.5 w-3.5 shrink-0 text-ink-muted" />
                            ) : (
                              <ChevronDown className="h-3.5 w-3.5 shrink-0 text-ink-muted" />
                            )}
                            <span className="text-xs font-semibold text-ink-primary">{label}</span>
                            {groupState.members.length > 0 && (
                              <Badge tone="blue" className="font-mono">
                                {groupState.members.length}
                              </Badge>
                            )}
                          </button>
                          {canAddInScope && (
                            <Button
                              type="button"
                              variant="secondary"
                              size="sm"
                              onClick={() => {
                                if (isCollapsed) {
                                  setCollapsedScopes((prev) => ({ ...prev, [groupKey]: false }));
                                }
                                setOpenPickerKey(isPickerOpen ? null : pickerId);
                                setPickerQuery("");
                              }}
                            >
                              <Plus className="h-3 w-3" /> Add
                            </Button>
                          )}
                        </div>

                        {!isCollapsed && (
                          <>
                            {(directMembers.length > 0 || inheritedMembers.length > 0) && (
                              <div className="space-y-1.5">
                                {inheritedMembers.map((m) => {
                                  const srcGroupLabel =
                                    m.inheritedFromGroup === "part" ? "Part" : "Drawing";
                                  const sourceLabel = m.inheritedFromGroup
                                    ? m.inheritedFromPartName
                                      ? `${m.inheritedFromPartName} · ${srcGroupLabel}`
                                      : srcGroupLabel
                                    : m.inheritedFromPartName ?? "upstream";
                                  const displayName =
                                    m.principalType === "team"
                                      ? teamPathMap.get(m.principalId) ?? m.principalName
                                      : m.principalName;
                                  return (
                                    <div
                                      key={m.id}
                                      className={`flex items-center justify-between gap-2 rounded border py-1.5 pl-2.5 text-[11px] opacity-85 ${getRoleCardClasses(m.roleLevel, true)} ${rowRightPad}`}
                                      title={`Inherited from ${sourceLabel} (read-only)`}
                                    >
                                      <div className="flex min-w-0 flex-1 items-center gap-1.5 overflow-hidden">
                                        {m.principalType === "team" ? (
                                          <UsersRound className="h-3 w-3 shrink-0 text-accent-blue" />
                                        ) : (
                                          <User className="h-3 w-3 shrink-0 text-ink-muted" />
                                        )}
                                        <span className="truncate font-medium text-ink-primary">
                                          {displayName}
                                        </span>
                                        {m.principalSubtitle && (
                                          <span className="truncate font-mono text-[10px] text-ink-muted">
                                            {m.principalSubtitle}
                                          </span>
                                        )}
                                      </div>
                                      <div className="flex shrink-0 items-center gap-2 whitespace-nowrap">
                                        <select
                                          value={m.roleLevel}
                                          disabled
                                          className="w-[92px] cursor-not-allowed rounded border border-border-subtle bg-surface-panel px-1.5 py-0.5 text-[11px] text-ink-primary opacity-60"
                                        >
                                          <option value="access">Access</option>
                                          <option value="maintainer">Maintainer</option>
                                          <option value="admin">Admin</option>
                                        </select>
                                        <label className="flex w-[98px] items-center justify-end gap-1.5 text-[10px] text-ink-muted opacity-60">
                                          <span>Downstream</span>
                                          <Switch
                                            checked={m.includeDownstream}
                                            disabled
                                            onChange={() => {}}
                                          />
                                        </label>
                                        <div
                                          className="flex w-4 items-center justify-center text-ink-muted"
                                          title={`Inherited from ${sourceLabel}`}
                                        >
                                          <Lock className="h-3.5 w-3.5" />
                                        </div>
                                      </div>
                                    </div>
                                  );
                                })}

                                {directMembers.map((m) => {
                                  const canEditThisRow = canManageScopeRole(groupKey, m.roleLevel);
                                  const inheritedRank =
                                    inheritedRankMap.get(`${m.principalType}:${m.principalId}`) ?? 0;
                                  const displayName =
                                    m.principalType === "team"
                                      ? teamPathMap.get(m.principalId) ?? m.principalName
                                      : m.principalName;
                                  const showAccess =
                                    m.roleLevel === "access" || inheritedRank < 1;
                                  const showMaintainer =
                                    m.roleLevel === "maintainer" || inheritedRank < 2;
                                  const showAdmin =
                                    m.roleLevel === "admin" ||
                                    (inheritedRank < 3 && canManageScopeRole(groupKey, "admin"));
                                  const missingPrereqs = selectedPart
                                    ? getMissingPrerequisites(
                                        selectedPart.id,
                                        groupKey,
                                        m.principalType,
                                        m.principalId,
                                      )
                                    : [];
                                  return (
                                    <div
                                      key={m.id}
                                      className={`flex items-center justify-between gap-2 rounded border py-1.5 pl-2.5 text-[11px] ${getRoleCardClasses(m.roleLevel, false)} ${rowRightPad}`}
                                    >
                                      <div
                                        className="flex min-w-0 flex-1 items-center gap-1.5 overflow-hidden"
                                        title={
                                          m.principalSubtitle
                                            ? `${displayName} (${m.principalSubtitle})`
                                            : displayName
                                        }
                                      >
                                        {missingPrereqs.length > 0 && (
                                          <button
                                            type="button"
                                            onClick={() =>
                                              selectedPart &&
                                              setPendingPrereqFix({
                                                partId: selectedPart.id,
                                                partName: selectedPart.name,
                                                scopeKey: groupKey,
                                                scopeLabel: label,
                                                principalType: m.principalType,
                                                principalId: m.principalId,
                                                displayName,
                                                missingScopes: missingPrereqs,
                                              })
                                            }
                                            title={`Missing prerequisite Access (${missingPrereqs.map((s) => SCOPE_LABELS[s]).join(", ")}) — click for details & auto-fix`}
                                            className="shrink-0 rounded p-0.5 text-amber-400 hover:bg-amber-500/20 cursor-pointer"
                                          >
                                            <AlertTriangle className="h-3.5 w-3.5" />
                                          </button>
                                        )}
                                        {m.principalType === "team" ? (
                                          <UsersRound className="h-3 w-3 shrink-0 text-accent-blue" />
                                        ) : (
                                          <User className="h-3 w-3 shrink-0 text-ink-muted" />
                                        )}
                                        <span className="truncate font-medium text-ink-primary">
                                          {displayName}
                                        </span>
                                        {m.principalSubtitle && (
                                          <span className="truncate font-mono text-[10px] text-ink-muted">
                                            {m.principalSubtitle}
                                          </span>
                                        )}
                                      </div>
                                      <div className="flex shrink-0 items-center gap-2 whitespace-nowrap">
                                        <select
                                          value={m.roleLevel}
                                          disabled={!canEditThisRow || saving}
                                          onChange={(e) =>
                                            void handleChangePartMemberRole(
                                              groupKey,
                                              m.principalType,
                                              m.principalId,
                                              e.target.value as RoleLevel,
                                            )
                                          }
                                          className={`w-[92px] rounded border border-border-subtle bg-surface-panel px-1.5 py-0.5 text-[11px] text-ink-primary focus:outline-none focus:ring-1 focus:ring-accent-blue ${
                                            canEditThisRow
                                              ? "cursor-pointer"
                                              : "cursor-not-allowed opacity-60"
                                          }`}
                                        >
                                          {showAccess && <option value="access">Access</option>}
                                          {showMaintainer && (
                                            <option value="maintainer">Maintainer</option>
                                          )}
                                          {showAdmin && <option value="admin">Admin</option>}
                                        </select>
                                        <label
                                          className={`flex w-[98px] items-center justify-end gap-1.5 text-[10px] text-ink-muted ${
                                            canEditThisRow ? "" : "opacity-60"
                                          }`}
                                        >
                                          <span>Downstream</span>
                                          <Switch
                                            checked={m.includeDownstream}
                                            disabled={!canEditThisRow || saving}
                                            onChange={(checked) =>
                                              void handleToggleMemberDownstream(
                                                groupKey,
                                                m.principalType,
                                                m.principalId,
                                                checked,
                                              )
                                            }
                                          />
                                        </label>
                                        <div className="flex w-4 items-center justify-center">
                                          {canEditThisRow ? (
                                            <button
                                              type="button"
                                              disabled={saving}
                                              onClick={() =>
                                                setPendingRemoval({
                                                  kind: "partMember",
                                                  groupKey,
                                                  scopeLabel: label,
                                                  partName: selectedPart.name,
                                                  principalType: m.principalType,
                                                  principalId: m.principalId,
                                                  displayName,
                                                })
                                              }
                                              className="text-ink-muted hover:text-accent-danger cursor-pointer"
                                              title="Remove"
                                            >
                                              <X className="h-3.5 w-3.5" />
                                            </button>
                                          ) : (
                                            <Lock className="h-3.5 w-3.5 text-ink-muted" />
                                          )}
                                        </div>
                                      </div>
                                    </div>
                                  );
                                })}
                              </div>
                            )}

                            {isPickerOpen &&
                              canAddInScope &&
                              renderUnifiedPicker(
                                pickerId,
                                blockedTeamIds,
                                blockedUserIds,
                                false,
                                (pt, pid) => {
                                  const inh = inheritedRankMap.get(`${pt}:${pid}`) ?? 0;
                                  const nextRole: RoleLevel =
                                    inh >= 2 ? "admin" : inh === 1 ? "maintainer" : "access";
                                  void handleAddPartGroupMember(groupKey, nextRole, pt, pid);
                                },
                              )}

                            {children && <div className="space-y-2 pt-1">{children}</div>}
                          </>
                        )}
                      </div>
                    );
                  };

                  return renderScopeBox(
                    "part",
                    "Part",
                    0,
                    "bg-surface-panel",
                    <>
                      {renderScopeBox(
                        "drawing",
                        "Drawing",
                        1,
                        "bg-surface-canvas/60",
                        renderScopeBox("annotset", "Annotset", 2, "bg-surface-panel/80"),
                      )}
                      {renderScopeBox("metrology", "Metrology", 1, "bg-surface-canvas/60")}
                      {renderScopeBox("measurement", "Measurement", 1, "bg-surface-canvas/60")}
                    </>,
                  );
                })()}
              </>
            )}
          </div>
        </div>
      )}

      <Modal
        open={pendingRemoval !== null}
        onClose={() => {
          if (!saving) setPendingRemoval(null);
        }}
        title={
          pendingRemoval?.kind === "part" ? "Confirm Part Deletion" : "Confirm Permission Removal"
        }
      >
        {pendingRemoval && (
          <div className="space-y-4">
            <p className="text-xs leading-relaxed text-ink-secondary">
              {pendingRemoval.kind === "part" ? (
                <>
                  Delete part{" "}
                  <span className="font-mono font-semibold text-ink-primary">
                    {pendingRemoval.partName}
                  </span>
                  ? Child parts will be re-attached to its parent.
                </>
              ) : pendingRemoval.kind === "projectMember" ? (
                <>
                  Remove{" "}
                  <span className="font-semibold text-ink-primary">
                    {pendingRemoval.displayName}
                  </span>{" "}
                  from <span className="font-semibold text-ink-primary">Project Admin</span>?
                </>
              ) : (
                <>
                  Remove{" "}
                  <span className="font-semibold text-ink-primary">
                    {pendingRemoval.displayName}
                  </span>{" "}
                  from{" "}
                  <span className="font-semibold text-ink-primary">
                    {pendingRemoval.scopeLabel}
                  </span>{" "}
                  on{" "}
                  <span className="font-mono font-semibold text-ink-primary">
                    {pendingRemoval.partName}
                  </span>
                  ?
                </>
              )}
            </p>
            <div className="flex justify-end gap-2">
              <Button
                type="button"
                variant="secondary"
                disabled={saving}
                onClick={() => setPendingRemoval(null)}
              >
                Cancel
              </Button>
              <Button
                type="button"
                variant="danger"
                disabled={saving}
                onClick={() => void confirmPendingRemoval()}
              >
                {saving
                  ? "Removing..."
                  : pendingRemoval.kind === "part"
                    ? "Delete"
                    : "Remove"}
              </Button>
            </div>
          </div>
        )}
      </Modal>

      <Modal
        open={Boolean(pendingPrereqFix)}
        title="Missing Prerequisite Access"
        onClose={() => {
          if (!saving) setPendingPrereqFix(null);
        }}
      >
        {pendingPrereqFix && (
          <div className="space-y-4 p-4">
            <div className="space-y-2 text-xs text-ink-secondary">
              <p>
                <span className="font-semibold text-ink-primary">
                  {pendingPrereqFix.displayName}
                </span>{" "}
                has{" "}
                <span className="font-semibold text-ink-primary">
                  {pendingPrereqFix.scopeLabel}
                </span>{" "}
                permission on{" "}
                <span className="font-mono font-semibold text-ink-primary">
                  {pendingPrereqFix.partName}
                </span>
                , but is missing prerequisite{" "}
                <span className="font-semibold text-ink-primary">Access</span> on{" "}
                <span className="font-semibold text-amber-300">
                  {pendingPrereqFix.missingScopes
                    .map((s) => SCOPE_LABELS[s])
                    .join(" & ")}
                </span>
                .
              </p>
              <p className="text-ink-muted">
                {pendingPrereqFix.scopeKey === "metrology" ||
                pendingPrereqFix.scopeKey === "measurement"
                  ? "Metrology and Measurement rely on Drawing & Annotset references. Without at least Part & Drawing Access (which includes Annotset Access), this member cannot open or view the referenced content."
                  : "Inner scopes require at least Access on outer parent scopes so this member can navigate to the Part and view the content."}
              </p>
            </div>

            <div className="rounded-md border border-border-subtle bg-surface-chrome p-3 space-y-1.5">
              <div className="text-[10px] font-semibold uppercase tracking-wider text-ink-muted">
                Auto-Fix Will Apply
              </div>
              <ul className="space-y-1 text-xs text-ink-primary">
                {pendingPrereqFix.missingScopes.map((s) => (
                  <li key={s} className="flex items-center gap-2">
                    <span className="h-1.5 w-1.5 rounded-full bg-amber-400" />
                    <span>
                      Grant <span className="font-semibold">{SCOPE_LABELS[s]} Access</span>{" "}
                      to <span className="font-semibold">{pendingPrereqFix.displayName}</span>
                      {s === "part" && (
                        <span className="text-ink-muted">
                          {" "}
                          (includes Drawing, Annotset, Metrology &amp; Measurement Access)
                        </span>
                      )}
                      {s === "drawing" && (
                        <span className="text-ink-muted"> (includes Annotset Access)</span>
                      )}
                    </span>
                  </li>
                ))}
              </ul>
            </div>

            <div className="flex justify-end gap-2">
              <Button
                type="button"
                variant="secondary"
                disabled={saving}
                onClick={() => setPendingPrereqFix(null)}
              >
                Cancel
              </Button>
              <Button
                type="button"
                variant="primary"
                disabled={saving}
                onClick={() => void handleConfirmPrereqFix()}
              >
                {saving ? "Fixing..." : "Auto-Fix Permissions"}
              </Button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}

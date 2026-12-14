import { useEffect, useMemo, useState, type ReactNode } from "react";
import { ArrowLeft, Save, Shield, Trash2, UsersRound } from "lucide-react";
import { PartTreeCanvas } from "@shared/components/shared/PartTreeCanvas";
import { E2eeRpcClient } from "../lib/e2eeClient";
import type {
  AdminUserSummary,
  AuthenticatedUser,
  EffectivePartCaps,
  PartAclEntry,
  PartTreePart,
  ProjectListEntry,
  RolePreset,
  TeamSummary,
} from "../lib/types";
import { Badge, Button } from "./ui";

interface PartTreePayload {
  parts: PartTreePart[];
  capabilities: Record<string, EffectivePartCaps>;
  acls: PartAclEntry[];
  roles: RolePreset[];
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
  const [acls, setAcls] = useState<PartAclEntry[]>([]);
  const [roles, setRoles] = useState<RolePreset[]>([]);
  const [teams, setTeams] = useState<TeamSummary[]>([]);
  const [users, setUsers] = useState<AdminUserSummary[]>([]);
  const [selectedPartId, setSelectedPartId] = useState<string | null>(null);
  const [dirty, setDirty] = useState(false);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [principalType, setPrincipalType] = useState<"team" | "user">("team");
  const [principalId, setPrincipalId] = useState("");
  const [roleId, setRoleId] = useState("");
  const [scope, setScope] = useState<"subtree" | "self">("subtree");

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
      setAcls(res.result.acls);
      setRoles(res.result.roles);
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
      const count = acls.filter((a) => a.partId === p.id).length;
      if (count > 0) {
        map[p.id] = (
          <Badge tone="blue">
            <Shield className="h-2.5 w-2.5" /> {count}
          </Badge>
        );
      }
    }
    return map;
  }, [parts, acls]);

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

  async function handleGrantAccess() {
    if (!selectedPartId || !principalId) return;
    if (principalType === "user" && !roleId) return;
    setSaving(true);
    setError(null);
    try {
      const res = await client.call("project.partAcls.set", {
        projectId: project.id,
        partId: selectedPartId,
        principalType,
        principalId,
        roleId: roleId || null,
        scope,
      });
      if (res.status !== 200) {
        setError(res.error ?? "Failed to save part access rule.");
        return;
      }
      setPrincipalId("");
      setRoleId("");
      await loadTree();
    } finally {
      setSaving(false);
    }
  }

  async function handleRemoveAcl(aclId: string) {
    if (!selectedPartId) return;
    setSaving(true);
    setError(null);
    try {
      const res = await client.call("project.partAcls.remove", {
        projectId: project.id,
        partId: selectedPartId,
        aclId,
      });
      if (res.status !== 200) {
        setError(res.error ?? "Failed to remove access rule.");
        return;
      }
      await loadTree();
    } finally {
      setSaving(false);
    }
  }

  const selectedPart = parts.find((p) => p.id === selectedPartId) ?? null;
  const selectedAcls = acls.filter((a) => a.partId === selectedPartId);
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
              Manage server-authoritative BOM parts, downstream scope, and Team/Role permissions.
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

          <div className="flex flex-col gap-3 rounded-lg border border-border-subtle bg-surface-chrome p-4">
            <div className="flex items-center justify-between border-b border-border-subtle pb-2">
              <div className="flex items-center gap-2">
                <UsersRound className="h-4 w-4 text-ink-muted" />
                <span className="text-xs font-semibold text-ink-primary">
                  Part Access &amp; Roles
                </span>
              </div>
              {selectedPart && (
                <span className="max-w-[140px] truncate font-mono text-[11px] text-ink-muted">
                  {selectedPart.name || selectedPart.id}
                </span>
              )}
            </div>

            {!selectedPart ? (
              <p className="text-xs text-ink-muted">Select a part node to inspect or assign access.</p>
            ) : (
              <>
                <div className="space-y-2">
                  {selectedAcls.length === 0 ? (
                    <p className="text-xs text-ink-muted">
                      No direct part rules on this node (inherited rules from parent parts still apply).
                    </p>
                  ) : (
                    <div className="divide-y divide-border-subtle rounded-md border border-border-subtle bg-surface-canvas">
                      {selectedAcls.map((a) => (
                        <div
                          key={a.id}
                          className="flex items-center justify-between gap-2 px-3 py-2 text-xs"
                        >
                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <Badge tone={a.principalType === "team" ? "blue" : "neutral"}>
                                {a.principalType === "team" ? "Team" : "User"}
                              </Badge>
                              <span className="truncate font-medium text-ink-primary">
                                {a.principalLabel}
                              </span>
                            </div>
                            <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[11px] text-ink-muted">
                              <span>
                                Role:{" "}
                                {a.roleName ?? "Inherit Team member roles"}
                              </span>
                              <span>·</span>
                              <span className="font-mono">
                                {a.scope === "subtree" ? "Include Downstream" : "Current Part Only"}
                              </span>
                            </div>
                          </div>
                          {canManageSelected && (
                            <Button
                              type="button"
                              variant="ghost"
                              size="sm"
                              disabled={saving}
                              onClick={() => void handleRemoveAcl(a.id)}
                            >
                              <Trash2 className="h-3 w-3 text-accent-danger" />
                            </Button>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {canManageSelected && (
                  <div className="mt-2 space-y-2.5 border-t border-border-subtle pt-3">
                    <div className="text-xs font-medium text-ink-secondary">Grant Part Access</div>
                    <div className="grid grid-cols-2 gap-1.5">
                      <button
                        type="button"
                        onClick={() => {
                          setPrincipalType("team");
                          setPrincipalId("");
                          setRoleId("");
                        }}
                        className={`rounded-md border px-2 py-1 text-xs cursor-pointer ${
                          principalType === "team"
                            ? "border-accent-selection bg-accent-selection/15 text-ink-primary"
                            : "border-border-control bg-surface-canvas text-ink-muted"
                        }`}
                      >
                        Team
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setPrincipalType("user");
                          setPrincipalId("");
                          setRoleId(roles[0]?.id ?? "");
                        }}
                        className={`rounded-md border px-2 py-1 text-xs cursor-pointer ${
                          principalType === "user"
                            ? "border-accent-selection bg-accent-selection/15 text-ink-primary"
                            : "border-border-control bg-surface-canvas text-ink-muted"
                        }`}
                      >
                        User
                      </button>
                    </div>

                    <select
                      value={principalId}
                      onChange={(e) => setPrincipalId(e.target.value)}
                      className="w-full rounded-md border border-border-control bg-surface-canvas px-2.5 py-1.5 text-xs text-ink-primary focus:border-accent-selection focus:outline-none"
                    >
                      <option value="">
                        {principalType === "team" ? "Select Team..." : "Select User..."}
                      </option>
                      {principalType === "team"
                        ? teams.map((t) => (
                            <option key={t.id} value={t.id}>
                              {t.name} ({t.members.length} members)
                            </option>
                          ))
                        : users
                            .filter((u) => u.isActive && u.isApproved)
                            .map((u) => (
                              <option key={u.userId} value={u.userId}>
                                {u.displayName} (@{u.username})
                              </option>
                            ))}
                    </select>

                    <select
                      value={roleId}
                      onChange={(e) => setRoleId(e.target.value)}
                      className="w-full rounded-md border border-border-control bg-surface-canvas px-2.5 py-1.5 text-xs text-ink-primary focus:border-accent-selection focus:outline-none"
                    >
                      {principalType === "team" && (
                        <option value="">Inherit each member&apos;s Team role (Recommended)</option>
                      )}
                      {roles.map((r) => (
                        <option key={r.id} value={r.id}>
                          {r.name}
                        </option>
                      ))}
                    </select>

                    <select
                      value={scope}
                      onChange={(e) => setScope(e.target.value as "subtree" | "self")}
                      className="w-full rounded-md border border-border-control bg-surface-canvas px-2.5 py-1.5 text-xs text-ink-primary focus:border-accent-selection focus:outline-none"
                    >
                      <option value="subtree">Include Downstream (this part + sub-parts)</option>
                      <option value="self">Current Part Only</option>
                    </select>

                    <Button
                      type="button"
                      variant="primary"
                      className="w-full"
                      disabled={
                        saving || !principalId || (principalType === "user" && !roleId)
                      }
                      onClick={() => void handleGrantAccess()}
                    >
                      Assign Access
                    </Button>
                  </div>
                )}
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

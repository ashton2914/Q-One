import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import { ChevronRight, FolderTree, Pencil, Plus, Trash2, UserPlus, UsersRound, X } from "lucide-react";
import type { E2eeRpcClient } from "../lib/e2eeClient";
import type { AdminUserSummary, TeamSummary } from "../lib/types";
import { Badge, Button, Input, Modal } from "./ui";

interface TeamsViewProps {
  client: E2eeRpcClient;
}

interface TeamTreeNode {
  team: TeamSummary;
  children: TeamTreeNode[];
  depth: number;
}

function buildTeamTree(teams: TeamSummary[]): TeamTreeNode[] {
  const byId = new Map<string, TeamSummary>();
  for (const t of teams) byId.set(t.id, t);

  const childrenByParent = new Map<string | null, TeamSummary[]>();
  for (const t of teams) {
    const pid = t.parentId && byId.has(t.parentId) ? t.parentId : null;
    const list = childrenByParent.get(pid) ?? [];
    list.push(t);
    childrenByParent.set(pid, list);
  }

  const sortByName = (a: TeamSummary, b: TeamSummary) => a.name.localeCompare(b.name);
  const visited = new Set<string>();

  const build = (parentId: string | null, depth: number): TeamTreeNode[] => {
    const items = (childrenByParent.get(parentId) ?? []).slice().sort(sortByName);
    const out: TeamTreeNode[] = [];
    for (const item of items) {
      if (visited.has(item.id)) continue;
      visited.add(item.id);
      out.push({
        team: item,
        depth,
        children: build(item.id, depth + 1),
      });
    }
    return out;
  };

  return build(null, 0);
}

function collectDescendantIds(teamId: string, teams: TeamSummary[]): Set<string> {
  const result = new Set<string>([teamId]);
  let changed = true;
  while (changed) {
    changed = false;
    for (const t of teams) {
      if (t.parentId && result.has(t.parentId) && !result.has(t.id)) {
        result.add(t.id);
        changed = true;
      }
    }
  }
  return result;
}

async function rpcOrThrow<T>(
  client: E2eeRpcClient,
  method: string,
  params: Record<string, unknown> = {},
): Promise<T> {
  const res = await client.call<T>(method, params);
  if (res.status !== 200 || res.result === undefined) {
    throw new Error(res.error ?? `${method} failed (${res.status})`);
  }
  return res.result;
}

export function TeamsView({ client }: TeamsViewProps) {
  const [teams, setTeams] = useState<TeamSummary[]>([]);
  const [users, setUsers] = useState<AdminUserSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [modalOpen, setModalOpen] = useState(false);
  const [editingTeam, setEditingTeam] = useState<TeamSummary | null>(null);
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [parentId, setParentId] = useState<string>("");
  const [saving, setSaving] = useState(false);

  const [memberTeamId, setMemberTeamId] = useState<string | null>(null);
  const [addUserId, setAddUserId] = useState("");
  const [deleteTarget, setDeleteTarget] = useState<TeamSummary | null>(null);

  const loadAll = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [teamRows, userRows] = await Promise.all([
        rpcOrThrow<TeamSummary[]>(client, "admin.teams.list"),
        rpcOrThrow<AdminUserSummary[]>(client, "admin.listUsers"),
      ]);
      setTeams(teamRows);
      setUsers(userRows);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setLoading(false);
    }
  }, [client]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const treeNodes = useMemo(() => buildTeamTree(teams), [teams]);

  const flatTree = useMemo(() => {
    const out: TeamTreeNode[] = [];
    const walk = (nodes: TeamTreeNode[]) => {
      for (const n of nodes) {
        out.push(n);
        walk(n.children);
      }
    };
    walk(treeNodes);
    return out;
  }, [treeNodes]);

  const teamPathMap = useMemo(() => {
    const byId = new Map(teams.map((t) => [t.id, t]));
    const map = new Map<string, string>();
    for (const t of teams) {
      const parts: string[] = [];
      let cur: TeamSummary | undefined = t;
      const seen = new Set<string>();
      while (cur && !seen.has(cur.id)) {
        seen.add(cur.id);
        parts.unshift(cur.name);
        cur = cur.parentId ? byId.get(cur.parentId) : undefined;
      }
      map.set(t.id, parts.join(" / "));
    }
    return map;
  }, [teams]);

  const openCreate = (defaultParentId = "") => {
    setEditingTeam(null);
    setName("");
    setDescription("");
    setParentId(defaultParentId);
    setModalOpen(true);
  };

  const openEdit = (team: TeamSummary) => {
    setEditingTeam(team);
    setName(team.name);
    setDescription(team.description);
    setParentId(team.parentId ?? "");
    setModalOpen(true);
  };

  const handleSaveTeam = async (e: FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    setSaving(true);
    setError(null);
    try {
      const pid = parentId.trim() ? parentId.trim() : null;
      if (editingTeam) {
        await rpcOrThrow(client, "admin.teams.update", {
          id: editingTeam.id,
          name: name.trim(),
          description: description.trim(),
          parentId: pid,
        });
      } else {
        await rpcOrThrow(client, "admin.teams.create", {
          name: name.trim(),
          description: description.trim(),
          parentId: pid,
        });
      }
      setModalOpen(false);
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteTeam = async () => {
    if (!deleteTarget) return;
    try {
      await rpcOrThrow(client, "admin.teams.delete", { id: deleteTarget.id });
      setDeleteTarget(null);
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  const handleAddMember = async (teamId: string) => {
    if (!addUserId) return;
    try {
      await rpcOrThrow(client, "admin.teams.setMember", {
        teamId,
        userId: addUserId,
      });
      setAddUserId("");
      setMemberTeamId(null);
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  const handleRemoveMember = async (teamId: string, userId: string) => {
    try {
      await rpcOrThrow(client, "admin.teams.removeMember", { teamId, userId });
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  const excludedParentIds = useMemo(
    () => (editingTeam ? collectDescendantIds(editingTeam.id, teams) : new Set<string>()),
    [editingTeam, teams],
  );

  return (
    <div className="mx-auto max-w-5xl space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-lg font-semibold text-ink-primary">Teams</h1>
          <p className="text-xs text-ink-muted">
            Organize users into nested organizational teams (e.g. JDM1 Team &rarr; Fernvale Dev Team &rarr; PM / QE / PD Team).
          </p>
        </div>
        <Button variant="primary" size="sm" onClick={() => openCreate("")}>
          <Plus className="h-3.5 w-3.5" /> New Root Team
        </Button>
      </div>

      {error && (
        <div className="rounded-md border border-accent-danger/40 bg-accent-danger/10 px-3 py-2 text-xs text-accent-danger">
          {error}
        </div>
      )}

      {loading ? (
        <div className="rounded-lg border border-border-subtle bg-surface-panel p-8 text-center text-xs text-ink-muted">
          Loading teams...
        </div>
      ) : flatTree.length === 0 ? (
        <div className="flex flex-col items-center justify-center gap-3 rounded-lg border border-border-subtle bg-surface-panel p-8 text-center">
          <UsersRound className="h-8 w-8 text-ink-muted" />
          <div>
            <p className="text-sm font-medium text-ink-primary">No Teams yet</p>
            <p className="mt-1 text-xs text-ink-muted">
              Create nested teams to structure suppliers and engineering groups before assigning part access.
            </p>
          </div>
          <Button variant="primary" size="sm" onClick={() => openCreate("")}>
            <Plus className="h-3.5 w-3.5" /> New Root Team
          </Button>
        </div>
      ) : (
        <div className="space-y-2.5">
          {flatTree.map(({ team, depth, children }) => {
            const memberIds = new Set(team.members.map((m) => m.userId));
            const availableUsers = users.filter((u) => !memberIds.has(u.userId));
            const addingHere = memberTeamId === team.id;

            return (
              <div
                key={team.id}
                style={{ marginLeft: `${depth * 24}px` }}
                className="rounded-lg border border-border-subtle bg-surface-panel p-4"
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      {depth > 0 && <ChevronRight className="h-3.5 w-3.5 text-ink-muted" />}
                      <FolderTree className="h-3.5 w-3.5 text-ink-muted" />
                      <h2 className="text-sm font-semibold text-ink-primary">{team.name}</h2>
                      {depth > 0 && (
                        <span className="font-mono text-[11px] text-ink-muted">
                          {team.fullPath ?? teamPathMap.get(team.id) ?? team.name}
                        </span>
                      )}
                      <Badge tone="neutral" className="font-mono">
                        {team.members.length} {team.members.length === 1 ? "member" : "members"}
                      </Badge>
                      {children.length > 0 && (
                        <Badge tone="blue" className="font-mono">
                          {children.length} sub-{children.length === 1 ? "team" : "teams"}
                        </Badge>
                      )}
                    </div>
                    {team.description && (
                      <p className="mt-1 text-xs text-ink-muted">{team.description}</p>
                    )}
                  </div>
                  <div className="flex items-center gap-1.5">
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => openCreate(team.id)}
                      title="Create nested sub-team"
                    >
                      <Plus className="h-3.5 w-3.5" /> Sub-Team
                    </Button>
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={() => {
                        setMemberTeamId(addingHere ? null : team.id);
                        setAddUserId(availableUsers[0]?.userId ?? "");
                      }}
                    >
                      <UserPlus className="h-3.5 w-3.5" /> Add Member
                    </Button>
                    <Button variant="ghost" size="sm" title="Edit team" onClick={() => openEdit(team)}>
                      <Pencil className="h-3.5 w-3.5" />
                    </Button>
                    <Button variant="ghost" size="sm" title="Delete team" onClick={() => setDeleteTarget(team)}>
                      <Trash2 className="h-3.5 w-3.5 text-accent-danger" />
                    </Button>
                  </div>
                </div>

                {addingHere && (
                  <div className="mt-3 flex flex-wrap items-center gap-2 rounded-md border border-border-subtle bg-surface-canvas p-2.5">
                    <select
                      className="h-8 flex-1 rounded-md border border-border-subtle bg-surface-input px-2.5 text-xs text-ink-primary"
                      value={addUserId}
                      onChange={(e) => setAddUserId(e.target.value)}
                    >
                      {availableUsers.length === 0 ? (
                        <option value="">All users are already in this team</option>
                      ) : (
                        availableUsers.map((u) => (
                          <option key={u.userId} value={u.userId}>
                            {u.displayName || u.username} (@{u.username})
                          </option>
                        ))
                      )}
                    </select>
                    <Button
                      variant="primary"
                      size="sm"
                      disabled={!addUserId}
                      onClick={() => void handleAddMember(team.id)}
                    >
                      Add
                    </Button>
                    <Button variant="ghost" size="sm" onClick={() => setMemberTeamId(null)}>
                      Cancel
                    </Button>
                  </div>
                )}

                {team.members.length > 0 && (
                  <div className="mt-3 flex flex-wrap gap-1.5">
                    {team.members.map((m) => (
                      <div
                        key={m.userId}
                        className="flex items-center gap-1.5 rounded-md border border-border-subtle bg-surface-canvas px-2.5 py-1 text-xs"
                      >
                        <span className="font-medium text-ink-primary">
                          {m.displayName || m.username}
                        </span>
                        <span className="font-mono text-[11px] text-ink-muted">@{m.username}</span>
                        <button
                          type="button"
                          onClick={() => void handleRemoveMember(team.id, m.userId)}
                          className="ml-0.5 text-ink-muted hover:text-accent-danger cursor-pointer"
                          title="Remove from team"
                        >
                          <X className="h-3 w-3" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editingTeam ? `Edit Team — ${editingTeam.name}` : parentId ? "Create Sub-Team" : "Create Root Team"}
      >
        <form onSubmit={handleSaveTeam} className="space-y-3">
          <div>
            <label className="mb-1 block text-xs text-ink-secondary">Team Name</label>
            <Input
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. Fernvale Dev Team"
              required
              autoFocus
            />
          </div>
          <div>
            <label className="mb-1 block text-xs text-ink-secondary">Parent Team (optional)</label>
            <select
              className="h-8 w-full rounded-md border border-border-subtle bg-surface-input px-2.5 text-xs text-ink-primary"
              value={parentId}
              onChange={(e) => setParentId(e.target.value)}
            >
              <option value="">None (Root Team)</option>
              {teams
                .filter((t) => !excludedParentIds.has(t.id))
                .sort((a, b) => (teamPathMap.get(a.id) ?? a.name).localeCompare(teamPathMap.get(b.id) ?? b.name))
                .map((t) => (
                  <option key={t.id} value={t.id}>
                    {teamPathMap.get(t.id) ?? t.name}
                  </option>
                ))}
            </select>
          </div>
          <div>
            <label className="mb-1 block text-xs text-ink-secondary">Description</label>
            <Input
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Optional scope or organization notes"
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="ghost" onClick={() => setModalOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" disabled={saving || !name.trim()}>
              {saving ? "Saving..." : editingTeam ? "Save Changes" : "Create Team"}
            </Button>
          </div>
        </form>
      </Modal>

      <Modal
        open={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        title="Delete Team"
      >
        <div className="space-y-3">
          <p className="text-xs text-ink-secondary">
            Delete team <span className="font-semibold text-ink-primary">{deleteTarget?.name}</span>?
            Sub-teams will be promoted to its parent, and direct part access entries for this team will be removed.
          </p>
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setDeleteTarget(null)}>
              Cancel
            </Button>
            <Button variant="danger" onClick={() => void handleDeleteTeam()}>
              Delete Team
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}

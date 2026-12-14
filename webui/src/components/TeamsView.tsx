import { useEffect, useState, type FormEvent } from "react";
import { Plus, Trash2, UserPlus, UsersRound } from "lucide-react";
import { E2eeRpcClient } from "../lib/e2eeClient";
import type { AdminUserSummary, RolePreset, TeamSummary } from "../lib/types";
import { Badge, Button, Input, Modal } from "./ui";

export function TeamsView({ client }: { client: E2eeRpcClient }) {
  const [teams, setTeams] = useState<TeamSummary[]>([]);
  const [users, setUsers] = useState<AdminUserSummary[]>([]);
  const [roles, setRoles] = useState<RolePreset[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const [createOpen, setCreateOpen] = useState(false);
  const [teamName, setTeamName] = useState("");
  const [teamDesc, setTeamDesc] = useState("");

  const [memberDraft, setMemberDraft] = useState<Record<string, { userId: string; roleId: string }>>(
    {},
  );

  async function loadAll() {
    setLoading(true);
    setError(null);
    try {
      const [tRes, uRes, rRes] = await Promise.all([
        client.call<TeamSummary[]>("admin.teams.list"),
        client.call<AdminUserSummary[]>("admin.listUsers"),
        client.call<RolePreset[]>("admin.roles.list"),
      ]);
      if (tRes.status !== 200 || !tRes.result) {
        setError(tRes.error ?? "Failed to load teams.");
        return;
      }
      setTeams(tRes.result);
      if (uRes.status === 200 && uRes.result) setUsers(uRes.result);
      if (rRes.status === 200 && rRes.result) setRoles(rRes.result);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void loadAll();
  }, []);

  async function handleCreateTeam(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const res = await client.call("admin.teams.create", {
        name: teamName,
        description: teamDesc,
      });
      if (res.status !== 200) {
        setError(res.error ?? "Failed to create team.");
        return;
      }
      setCreateOpen(false);
      setTeamName("");
      setTeamDesc("");
      await loadAll();
    } finally {
      setBusy(false);
    }
  }

  async function handleDeleteTeam(teamId: string) {
    setBusy(true);
    setError(null);
    try {
      const res = await client.call("admin.teams.delete", { id: teamId });
      if (res.status !== 200) {
        setError(res.error ?? "Failed to delete team.");
        return;
      }
      await loadAll();
    } finally {
      setBusy(false);
    }
  }

  async function handleSetMember(teamId: string, userId: string, roleId: string) {
    if (!userId || !roleId) return;
    setBusy(true);
    setError(null);
    try {
      const res = await client.call("admin.teams.setMember", { teamId, userId, roleId });
      if (res.status !== 200) {
        setError(res.error ?? "Failed to update team member.");
        return;
      }
      setMemberDraft((prev) => ({ ...prev, [teamId]: { userId: "", roleId: "role_engineer" } }));
      await loadAll();
    } finally {
      setBusy(false);
    }
  }

  async function handleRemoveMember(teamId: string, userId: string) {
    setBusy(true);
    setError(null);
    try {
      const res = await client.call("admin.teams.removeMember", { teamId, userId });
      if (res.status !== 200) {
        setError(res.error ?? "Failed to remove team member.");
        return;
      }
      await loadAll();
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-4 max-w-4xl">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold text-ink-primary">Teams</h2>
          <p className="text-xs text-ink-muted">
            Group users into supply-chain or functional teams with preset member roles.
          </p>
        </div>
        <Button type="button" variant="primary" onClick={() => setCreateOpen(true)}>
          <Plus className="h-3.5 w-3.5" /> New Team
        </Button>
      </div>

      {error && (
        <div className="rounded-md border border-accent-danger/40 bg-accent-danger/10 px-3 py-2 text-xs text-accent-danger">
          {error}
        </div>
      )}

      {loading ? (
        <div className="rounded-lg border border-border-subtle bg-surface-chrome p-6 text-center text-xs text-ink-muted">
          Loading teams...
        </div>
      ) : teams.length === 0 ? (
        <div className="rounded-lg border border-border-subtle bg-surface-chrome p-6 text-center text-xs text-ink-muted">
          No teams created yet.
        </div>
      ) : (
        <div className="space-y-3">
          {teams.map((team) => {
            const draft = memberDraft[team.id] ?? { userId: "", roleId: "role_engineer" };
            const candidates = users.filter(
              (u) => u.isActive && u.isApproved && !team.members.some((m) => m.userId === u.userId),
            );
            return (
              <div
                key={team.id}
                className="rounded-lg border border-border-subtle bg-surface-chrome p-4 space-y-3"
              >
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-2">
                      <UsersRound className="h-4 w-4 text-ink-muted" />
                      <span className="text-sm font-semibold text-ink-primary">{team.name}</span>
                      <Badge tone="neutral">
                        <span className="font-mono">{team.members.length}</span> members
                      </Badge>
                    </div>
                    {team.description && (
                      <p className="mt-0.5 text-xs text-ink-muted">{team.description}</p>
                    )}
                  </div>
                  <Button
                    type="button"
                    variant="danger"
                    size="sm"
                    disabled={busy}
                    onClick={() => void handleDeleteTeam(team.id)}
                  >
                    <Trash2 className="h-3 w-3" /> Delete
                  </Button>
                </div>

                {team.members.length > 0 && (
                  <div className="divide-y divide-border-subtle rounded-md border border-border-subtle bg-surface-canvas">
                    {team.members.map((m) => (
                      <div
                        key={m.userId}
                        className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-xs"
                      >
                        <div className="flex items-center gap-2">
                          <span className="font-medium text-ink-primary">{m.displayName}</span>
                          <span className="font-mono text-ink-muted">@{m.username}</span>
                        </div>
                        <div className="flex items-center gap-2">
                          <select
                            value={m.roleId}
                            disabled={busy}
                            onChange={(e) =>
                              void handleSetMember(team.id, m.userId, e.target.value)
                            }
                            className="rounded border border-border-control bg-surface-chrome px-2 py-1 text-xs text-ink-primary focus:border-accent-selection focus:outline-none"
                          >
                            {roles.map((r) => (
                              <option key={r.id} value={r.id}>
                                {r.name}
                              </option>
                            ))}
                          </select>
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            disabled={busy}
                            onClick={() => void handleRemoveMember(team.id, m.userId)}
                          >
                            <Trash2 className="h-3 w-3 text-accent-danger" />
                          </Button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}

                <div className="flex flex-wrap items-center gap-2 pt-1">
                  <select
                    value={draft.userId}
                    disabled={busy || candidates.length === 0}
                    onChange={(e) =>
                      setMemberDraft((prev) => ({
                        ...prev,
                        [team.id]: { ...draft, userId: e.target.value },
                      }))
                    }
                    className="flex-1 min-w-[180px] rounded-md border border-border-control bg-surface-canvas px-2.5 py-1.5 text-xs text-ink-primary focus:border-accent-selection focus:outline-none"
                  >
                    <option value="">
                      {candidates.length === 0 ? "No more users to add" : "Select user to add..."}
                    </option>
                    {candidates.map((u) => (
                      <option key={u.userId} value={u.userId}>
                        {u.displayName} (@{u.username})
                      </option>
                    ))}
                  </select>
                  <select
                    value={draft.roleId}
                    disabled={busy}
                    onChange={(e) =>
                      setMemberDraft((prev) => ({
                        ...prev,
                        [team.id]: { ...draft, roleId: e.target.value },
                      }))
                    }
                    className="w-48 rounded-md border border-border-control bg-surface-canvas px-2.5 py-1.5 text-xs text-ink-primary focus:border-accent-selection focus:outline-none"
                  >
                    {roles.map((r) => (
                      <option key={r.id} value={r.id}>
                        {r.name}
                      </option>
                    ))}
                  </select>
                  <Button
                    type="button"
                    variant="secondary"
                    disabled={busy || !draft.userId}
                    onClick={() => void handleSetMember(team.id, draft.userId, draft.roleId)}
                  >
                    <UserPlus className="h-3.5 w-3.5" /> Add Member
                  </Button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      <Modal open={createOpen} onClose={() => setCreateOpen(false)} title="Create Team">
        <form onSubmit={handleCreateTeam} className="space-y-3">
          <div>
            <label className="mb-1 block text-xs text-ink-secondary">Team Name</label>
            <Input
              value={teamName}
              onChange={(e) => setTeamName(e.target.value)}
              placeholder="Vendor A - Sub-Assembly"
              required
              autoFocus
            />
          </div>
          <div>
            <label className="mb-1 block text-xs text-ink-secondary">Description</label>
            <Input
              value={teamDesc}
              onChange={(e) => setTeamDesc(e.target.value)}
              placeholder="Optional description"
            />
          </div>
          <div className="flex justify-end gap-2 pt-1">
            <Button type="button" variant="secondary" onClick={() => setCreateOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" disabled={busy || !teamName.trim()}>
              {busy ? "Creating..." : "Create Team"}
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}

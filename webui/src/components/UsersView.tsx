import { useEffect, useState, type FormEvent } from "react";
import { CheckCircle2, KeyRound, Plus, Shield, ShieldOff, Trash2 } from "lucide-react";
import { E2eeRpcClient } from "../lib/e2eeClient";
import type { AdminUserSummary, AuthenticatedUser } from "../lib/types";
import { Badge, Button, Input, Modal, Switch } from "./ui";

export function UsersView({
  client,
  currentUser,
}: {
  client: E2eeRpcClient;
  currentUser: AuthenticatedUser;
}) {
  const [users, setUsers] = useState<AdminUserSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [filterPending, setFilterPending] = useState(false);

  const [createOpen, setCreateOpen] = useState(false);
  const [newUsername, setNewUsername] = useState("");
  const [newDisplayName, setNewDisplayName] = useState("");
  const [newEmail, setNewEmail] = useState("");
  const [newPassword, setNewPassword] = useState("");

  const [tempPwModal, setTempPwModal] = useState<{
    mode: "reset" | "promote";
    user: AdminUserSummary;
  } | null>(null);
  const [tempPassword, setTempPassword] = useState("");
  const [confirmDelete, setConfirmDelete] = useState<AdminUserSummary | null>(null);
  const [busy, setBusy] = useState(false);

  async function loadUsers() {
    setLoading(true);
    setError(null);
    try {
      const res = await client.call<AdminUserSummary[]>("admin.listUsers");
      if (res.status !== 200 || !res.result) {
        setError(res.error ?? "Failed to load users.");
        return;
      }
      setUsers(res.result);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load users.");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void loadUsers();
  }, []);

  const pendingCount = users.filter((u) => !u.isApproved).length;
  const visibleUsers = filterPending ? users.filter((u) => !u.isApproved) : users;

  async function handleCreate(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const res = await client.call("admin.createUser", {
        username: newUsername,
        displayName: newDisplayName || newUsername,
        email: newEmail || undefined,
        password: newPassword,
      });
      if (res.status !== 200) {
        setError(res.error ?? "Failed to create user.");
        return;
      }
      setCreateOpen(false);
      setNewUsername("");
      setNewDisplayName("");
      setNewEmail("");
      setNewPassword("");
      await loadUsers();
    } finally {
      setBusy(false);
    }
  }

  async function handleStatusToggle(user: AdminUserSummary, patch: { isActive?: boolean; isApproved?: boolean }) {
    setError(null);
    const res = await client.call("admin.setUserStatus", {
      userId: user.userId,
      ...patch,
    });
    if (res.status !== 200) {
      setError(res.error ?? "Failed to update user status.");
      return;
    }
    await loadUsers();
  }

  async function handleTempPasswordSubmit(e: FormEvent) {
    e.preventDefault();
    if (!tempPwModal) return;
    setBusy(true);
    setError(null);
    try {
      const method =
        tempPwModal.mode === "promote" ? "admin.promoteUser" : "admin.resetUserPassword";
      const res = await client.call(method, {
        userId: tempPwModal.user.userId,
        tempPassword,
      });
      if (res.status !== 200) {
        setError(res.error ?? "Operation failed.");
        return;
      }
      setTempPwModal(null);
      setTempPassword("");
      await loadUsers();
    } finally {
      setBusy(false);
    }
  }

  async function handleDemote(user: AdminUserSummary) {
    setError(null);
    const res = await client.call("admin.demoteAdmin", { userId: user.userId });
    if (res.status !== 200) {
      setError(res.error ?? "Failed to demote Server Admin.");
      return;
    }
    await loadUsers();
  }

  async function handleDelete() {
    if (!confirmDelete) return;
    setBusy(true);
    setError(null);
    try {
      const res = await client.call("admin.deleteUser", { userId: confirmDelete.userId });
      if (res.status !== 200) {
        setError(res.error ?? "Failed to delete user.");
        return;
      }
      setConfirmDelete(null);
      await loadUsers();
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold text-ink-primary">User Management</h2>
          <p className="text-xs text-ink-muted">
            Manage accounts, pending registrations, and Server Admin privileges.
          </p>
        </div>
        <div className="flex items-center gap-2">
          {pendingCount > 0 && (
            <Button
              type="button"
              variant={filterPending ? "primary" : "secondary"}
              onClick={() => setFilterPending((v) => !v)}
            >
              Pending Approvals (<span className="font-mono">{pendingCount}</span>)
            </Button>
          )}
          <Button type="button" variant="primary" onClick={() => setCreateOpen(true)}>
            <Plus className="h-3.5 w-3.5" /> Create User
          </Button>
        </div>
      </div>

      {error && (
        <div className="rounded-md border border-accent-danger/40 bg-accent-danger/10 px-3 py-2 text-xs text-accent-danger">
          {error}
        </div>
      )}

      <div className="overflow-x-auto rounded-lg border border-border-subtle bg-surface-chrome">
        <table className="w-full border-separate border-spacing-0 text-left text-xs">
          <thead>
            <tr className="text-ink-subtle">
              <th className="border-b border-border-subtle bg-surface-chrome px-3 py-2.5 font-medium">
                User
              </th>
              <th className="border-b border-border-subtle bg-surface-chrome px-3 py-2.5 font-medium">
                Role
              </th>
              <th className="border-b border-border-subtle bg-surface-chrome px-3 py-2.5 font-medium">
                Approval
              </th>
              <th className="border-b border-border-subtle bg-surface-chrome px-3 py-2.5 font-medium">
                Active
              </th>
              <th className="border-b border-border-subtle bg-surface-chrome px-3 py-2.5 font-medium text-right">
                Actions
              </th>
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <tr>
                <td colSpan={5} className="px-3 py-6 text-center text-ink-muted">
                  Loading users...
                </td>
              </tr>
            ) : visibleUsers.length === 0 ? (
              <tr>
                <td colSpan={5} className="px-3 py-6 text-center text-ink-muted">
                  No users found.
                </td>
              </tr>
            ) : (
              visibleUsers.map((u) => (
                <tr key={u.userId} className="hover:bg-surface-canvas/70">
                  <td className="border-b border-border-subtle px-3 py-2.5">
                    <div className="font-medium text-ink-primary">{u.displayName}</div>
                    <div className="font-mono text-[11px] text-ink-muted">
                      @{u.username}
                      {u.email ? ` · ${u.email}` : ""}
                    </div>
                  </td>
                  <td className="border-b border-border-subtle px-3 py-2.5">
                    {u.isServerAdmin ? (
                      <Badge tone="blue">Server Admin</Badge>
                    ) : (
                      <Badge tone="neutral">User</Badge>
                    )}
                    {u.mustChangePassword && (
                      <Badge tone="amber" className="ml-1.5">
                        Temp PW
                      </Badge>
                    )}
                  </td>
                  <td className="border-b border-border-subtle px-3 py-2.5">
                    {u.isApproved ? (
                      <Badge tone="emerald">Approved</Badge>
                    ) : (
                      <Button
                        type="button"
                        variant="secondary"
                        onClick={() => handleStatusToggle(u, { isApproved: true })}
                      >
                        <CheckCircle2 className="h-3.5 w-3.5 text-accent-active" /> Approve
                      </Button>
                    )}
                  </td>
                  <td className="border-b border-border-subtle px-3 py-2.5">
                    <Switch
                      checked={u.isActive}
                      disabled={u.userId === currentUser.userId}
                      label={`Toggle active for ${u.username}`}
                      onChange={(next) => handleStatusToggle(u, { isActive: next })}
                    />
                  </td>
                  <td className="border-b border-border-subtle px-3 py-2.5 text-right">
                    <div className="inline-flex items-center gap-1">
                      <Button
                        type="button"
                        variant="ghost"
                        title="Reset password"
                        onClick={() => {
                          setTempPassword("");
                          setTempPwModal({ mode: "reset", user: u });
                        }}
                      >
                        <KeyRound className="h-3.5 w-3.5" /> Reset PW
                      </Button>
                      {u.isServerAdmin ? (
                        <Button
                          type="button"
                          variant="ghost"
                          disabled={u.userId === currentUser.userId}
                          title="Demote Server Admin"
                          onClick={() => handleDemote(u)}
                        >
                          <ShieldOff className="h-3.5 w-3.5" /> Demote
                        </Button>
                      ) : (
                        <Button
                          type="button"
                          variant="ghost"
                          title="Promote to Server Admin"
                          onClick={() => {
                            setTempPassword("");
                            setTempPwModal({ mode: "promote", user: u });
                          }}
                        >
                          <Shield className="h-3.5 w-3.5" /> Promote
                        </Button>
                      )}
                      <Button
                        type="button"
                        variant="ghost"
                        disabled={u.userId === currentUser.userId}
                        title="Delete user"
                        onClick={() => setConfirmDelete(u)}
                      >
                        <Trash2 className="h-3.5 w-3.5 text-accent-danger" />
                      </Button>
                    </div>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      <Modal open={createOpen} onClose={() => setCreateOpen(false)} title="Create User">
        <form onSubmit={handleCreate} className="space-y-3">
          <div>
            <label className="mb-1 block text-xs text-ink-secondary">Username</label>
            <Input
              value={newUsername}
              onChange={(e) => setNewUsername(e.target.value)}
              required
              autoFocus
            />
          </div>
          <div>
            <label className="mb-1 block text-xs text-ink-secondary">Display Name</label>
            <Input
              value={newDisplayName}
              onChange={(e) => setNewDisplayName(e.target.value)}
            />
          </div>
          <div>
            <label className="mb-1 block text-xs text-ink-secondary">Email (optional)</label>
            <Input
              type="email"
              value={newEmail}
              onChange={(e) => setNewEmail(e.target.value)}
            />
          </div>
          <div>
            <label className="mb-1 block text-xs text-ink-secondary">Initial Password</label>
            <Input
              type="password"
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              required
            />
          </div>
          <div className="flex justify-end gap-2 pt-1">
            <Button type="button" variant="secondary" onClick={() => setCreateOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" disabled={busy}>
              {busy ? "Creating..." : "Create User"}
            </Button>
          </div>
        </form>
      </Modal>

      <Modal
        open={tempPwModal !== null}
        onClose={() => setTempPwModal(null)}
        title={
          tempPwModal?.mode === "promote"
            ? `Promote ${tempPwModal.user.username} to Server Admin`
            : `Reset Password for ${tempPwModal?.user.username ?? ""}`
        }
      >
        <form onSubmit={handleTempPasswordSubmit} className="space-y-3">
          <p className="text-xs text-ink-muted">
            Set a one-time temporary password. Existing sessions will be revoked and the user will
            be forced to set a personal password on next sign-in.
          </p>
          <div>
            <label className="mb-1 block text-xs text-ink-secondary">Temporary Password</label>
            <Input
              type="password"
              value={tempPassword}
              onChange={(e) => setTempPassword(e.target.value)}
              required
              autoFocus
            />
          </div>
          <div className="flex justify-end gap-2 pt-1">
            <Button type="button" variant="secondary" onClick={() => setTempPwModal(null)}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" disabled={busy}>
              {busy ? "Saving..." : "Confirm"}
            </Button>
          </div>
        </form>
      </Modal>

      <Modal
        open={confirmDelete !== null}
        onClose={() => setConfirmDelete(null)}
        title="Delete User"
      >
        <div className="space-y-4">
          <p className="text-xs text-ink-secondary">
            Delete user <span className="font-mono text-ink-primary">{confirmDelete?.username}</span>?
            This removes all sessions and project memberships.
          </p>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={() => setConfirmDelete(null)}>
              Cancel
            </Button>
            <Button type="button" variant="danger" onClick={handleDelete} disabled={busy}>
              {busy ? "Deleting..." : "Delete User"}
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}

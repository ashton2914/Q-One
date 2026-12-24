import { useEffect, useState, type FormEvent } from "react";
import {
  Check,
  Copy,
  Download,
  FolderInput,
  FolderPlus,
  Key,
  Lock,
  Pencil,
  Shield,
  Trash2,
  Users,
} from "lucide-react";
import { E2eeRpcClient, fromBase64, toBase64 } from "../lib/e2eeClient";
import { ProjectPartTreeView } from "./ProjectPartTreeView";
import {
  formatBytes,
  type AdminUserSummary,
  type AuthenticatedUser,
  type ProjectListEntry,
  type ProjectMemberEntry,
} from "../lib/types";
import { Badge, Button, Input, Modal, Switch } from "./ui";

export function ProjectsView({
  client,
  currentUser,
  encryptedMode,
}: {
  client: E2eeRpcClient;
  currentUser: AuthenticatedUser;
  encryptedMode: boolean;
}) {
  const [projects, setProjects] = useState<ProjectListEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const [createOpen, setCreateOpen] = useState(false);
  const [newName, setNewName] = useState("");

  const [uploadOpen, setUploadOpen] = useState(false);
  const [uploadFile, setUploadFile] = useState<File | null>(null);
  const [uploadPassword, setUploadPassword] = useState("");
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [uploadProgress, setUploadProgress] = useState<{ sent: number; total: number } | null>(null);

  const [renameModal, setRenameModal] = useState<ProjectListEntry | null>(null);
  const [renameValue, setRenameValue] = useState("");

  const [exportModal, setExportModal] = useState<ProjectListEntry | null>(null);
  const [exportPassword, setExportPassword] = useState("");

  const [revealModal, setRevealModal] = useState<{ project: ProjectListEntry; key: string } | null>(
    null,
  );
  const [copiedKey, setCopiedKey] = useState(false);

  const [membersModal, setMembersModal] = useState<ProjectListEntry | null>(null);
  const [members, setMembers] = useState<ProjectMemberEntry[]>([]);
  const [allUsers, setAllUsers] = useState<AdminUserSummary[]>([]);
  const [addUserId, setAddUserId] = useState("");
  const [addIsAdmin, setAddIsAdmin] = useState(false);

  const [deleteModal, setDeleteModal] = useState<ProjectListEntry | null>(null);
  const [partTreeProject, setPartTreeProject] = useState<ProjectListEntry | null>(null);

  async function loadProjects() {
    setLoading(true);
    setError(null);
    try {
      const res = await client.call<ProjectListEntry[]>("project.list");
      if (res.status !== 200 || !res.result) {
        setError(res.error ?? "Failed to load projects.");
        return;
      }
      setProjects(res.result);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load projects.");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void loadProjects();
  }, []);

  async function handleCreate(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const res = await client.call("project.create", { name: newName });
      if (res.status !== 200) {
        setError(res.error ?? "Failed to create project.");
        return;
      }
      setCreateOpen(false);
      setNewName("");
      await loadProjects();
    } finally {
      setBusy(false);
    }
  }

  async function handleUpload(e: FormEvent) {
    e.preventDefault();
    if (!uploadFile) return;
    setBusy(true);
    setError(null);
    setUploadError(null);
    setUploadProgress({ sent: 0, total: uploadFile.size });
    let uploadId: string | null = null;
    try {
      const initRes = await client.call<{ uploadId: string }>("project.importInit");
      if (initRes.status !== 200 || !initRes.result) {
        const msg = initRes.error ?? "Failed to initialize import.";
        setUploadError(msg);
        return;
      }
      uploadId = initRes.result.uploadId;

      const CHUNK_BYTES = 4 * 1024 * 1024;
      for (let offset = 0; offset < uploadFile.size; offset += CHUNK_BYTES) {
        const end = Math.min(offset + CHUNK_BYTES, uploadFile.size);
        const chunkBuf = new Uint8Array(await uploadFile.slice(offset, end).arrayBuffer());
        const chunkRes = await client.call<{ receivedBytes: number }>("project.importChunk", {
          uploadId,
          chunkBase64: toBase64(chunkBuf),
        });
        if (chunkRes.status !== 200) {
          const msg = chunkRes.error ?? "Failed to upload .qone chunk.";
          setUploadError(msg);
          void client.call("project.importAbort", { uploadId }).catch(() => undefined);
          return;
        }
        setUploadProgress({ sent: end, total: uploadFile.size });
      }

      const finRes = await client.call("project.importFinish", {
        uploadId,
        password: uploadPassword.trim() ? uploadPassword : undefined,
      });
      if (finRes.status !== 200) {
        setUploadError(finRes.error ?? "Import failed.");
        return;
      }
      setUploadOpen(false);
      setUploadFile(null);
      setUploadPassword("");
      setUploadProgress(null);
      await loadProjects();
    } catch (err) {
      if (uploadId) {
        void client.call("project.importAbort", { uploadId }).catch(() => undefined);
      }
      setUploadError(err instanceof Error ? err.message : "Import failed.");
    } finally {
      setBusy(false);
    }
  }

  async function handleRename(e: FormEvent) {
    e.preventDefault();
    if (!renameModal) return;
    setBusy(true);
    setError(null);
    try {
      const res = await client.call("project.rename", {
        projectId: renameModal.id,
        name: renameValue,
      });
      if (res.status !== 200) {
        setError(res.error ?? "Failed to rename project.");
        return;
      }
      setRenameModal(null);
      setRenameValue("");
      await loadProjects();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to rename project.");
    } finally {
      setBusy(false);
    }
  }

  async function performExport(proj: ProjectListEntry, pw?: string) {
    setBusy(true);
    setError(null);
    try {
      const res = await client.call<{ qoneBytesBase64: string }>("project.exportQone", {
        projectId: proj.id,
        exportPassword: pw && pw.trim() ? pw : undefined,
      });
      if (res.status !== 200 || !res.result) {
        setError(res.error ?? "Export failed.");
        return;
      }
      const bytes = fromBase64(res.result.qoneBytesBase64);
      const blob = new Blob([bytes as BlobPart], { type: "application/octet-stream" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `${proj.name || proj.id}.qone`;
      a.click();
      URL.revokeObjectURL(url);
      setExportModal(null);
      setExportPassword("");
    } finally {
      setBusy(false);
    }
  }

  function handleExportClick(proj: ProjectListEntry) {
    if (encryptedMode && !currentUser.isServerAdmin) {
      setExportPassword("");
      setExportModal(proj);
    } else {
      void performExport(proj);
    }
  }

  async function handleRevealKey(proj: ProjectListEntry) {
    setError(null);
    const res = await client.call<{ qonePassword: string }>("admin.revealProjectKey", {
      projectId: proj.id,
    });
    if (res.status !== 200 || !res.result) {
      setError(res.error ?? "Failed to reveal project key.");
      return;
    }
    setCopiedKey(false);
    setRevealModal({ project: proj, key: res.result.qonePassword });
  }

  async function openMembers(proj: ProjectListEntry) {
    setMembersModal(proj);
    setError(null);
    const [mRes, uRes] = await Promise.all([
      client.call<ProjectMemberEntry[]>("project.listMembers", { projectId: proj.id }),
      currentUser.isServerAdmin
        ? client.call<AdminUserSummary[]>("admin.listUsers")
        : Promise.resolve({ status: 200, result: [] as AdminUserSummary[] }),
    ]);
    if (mRes.status === 200 && mRes.result) {
      setMembers(mRes.result);
    }
    if (uRes.status === 200 && uRes.result) {
      setAllUsers(uRes.result);
    }
    setAddUserId("");
    setAddIsAdmin(false);
  }

  async function handleAddOrUpdateMember(userId: string, isProjectAdmin: boolean) {
    if (!membersModal || !userId) return;
    const res = await client.call("project.setMember", {
      projectId: membersModal.id,
      userId,
      isProjectAdmin,
    });
    if (res.status !== 200) {
      setError(res.error ?? "Failed to update project member.");
      return;
    }
    await openMembers(membersModal);
    await loadProjects();
  }

  async function handleRemoveMember(userId: string) {
    if (!membersModal) return;
    const res = await client.call("project.removeMember", {
      projectId: membersModal.id,
      userId,
    });
    if (res.status !== 200) {
      setError(res.error ?? "Failed to remove member.");
      return;
    }
    await openMembers(membersModal);
    await loadProjects();
  }

  async function handleDelete() {
    if (!deleteModal) return;
    setBusy(true);
    setError(null);
    try {
      const res = await client.call("project.delete", { projectId: deleteModal.id });
      if (res.status !== 200) {
        setError(res.error ?? "Failed to delete project.");
        return;
      }
      setDeleteModal(null);
      await loadProjects();
    } finally {
      setBusy(false);
    }
  }

  const candidateUsers = allUsers.filter(
    (u) => u.isActive && u.isApproved && !members.some((m) => m.userId === u.userId),
  );

  if (partTreeProject) {
    return (
      <ProjectPartTreeView
        client={client}
        project={partTreeProject}
        currentUser={currentUser}
        onBack={() => {
          setPartTreeProject(null);
          void loadProjects();
        }}
      />
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold text-ink-primary">Projects</h2>
          <p className="text-xs text-ink-muted">
            Hosted <span className="font-mono">.qone</span> projects, members, and offline exports.
          </p>
        </div>
        {currentUser.isServerAdmin && (
          <div className="flex items-center gap-2">
            <Button
              type="button"
              variant="secondary"
              onClick={() => {
                setUploadError(null);
                setUploadProgress(null);
                setUploadOpen(true);
              }}
            >
              <FolderInput className="h-3.5 w-3.5" /> Import .qone
            </Button>
            <Button type="button" variant="primary" onClick={() => setCreateOpen(true)}>
              <FolderPlus className="h-3.5 w-3.5" /> New Project
            </Button>
          </div>
        )}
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
                Project
              </th>
              <th className="border-b border-border-subtle bg-surface-chrome px-3 py-2.5 font-medium">
                Storage
              </th>
              <th className="border-b border-border-subtle bg-surface-chrome px-3 py-2.5 font-medium">
                Members
              </th>
              <th className="border-b border-border-subtle bg-surface-chrome px-3 py-2.5 font-medium">
                Updated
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
                  Loading projects...
                </td>
              </tr>
            ) : projects.length === 0 ? (
              <tr>
                <td colSpan={5} className="px-3 py-6 text-center text-ink-muted">
                  No projects available.
                </td>
              </tr>
            ) : (
              projects.map((p) => (
                <tr key={p.id} className="hover:bg-surface-canvas/70">
                  <td className="border-b border-border-subtle px-3 py-2.5">
                    <div className="flex items-center gap-2">
                      <span className="font-medium text-ink-primary">{p.name}</span>
                      {p.encryptedMode && (
                        <Badge tone="emerald">
                          <Lock className="h-3 w-3" /> Encrypted
                        </Badge>
                      )}
                    </div>
                    <div className="font-mono text-[11px] text-ink-subtle">{p.id}</div>
                  </td>
                  <td className="border-b border-border-subtle px-3 py-2.5 font-mono text-ink-secondary">
                    {formatBytes(p.blobBytes)}
                  </td>
                  <td className="border-b border-border-subtle px-3 py-2.5 font-mono text-ink-secondary">
                    {p.memberCount}
                  </td>
                  <td className="border-b border-border-subtle px-3 py-2.5 font-mono text-[11px] text-ink-muted">
                    {p.updatedAt.slice(0, 19).replace("T", " ")}
                  </td>
                  <td className="border-b border-border-subtle px-3 py-2.5 text-right">
                    <div className="inline-flex items-center gap-1">
                      {(currentUser.isServerAdmin || p.isProjectAdmin || p.canManageParts) && (
                        <Button
                          type="button"
                          variant="secondary"
                          size="sm"
                          onClick={() => setPartTreeProject(p)}
                        >
                          <Shield className="h-3 w-3" /> Part Tree
                        </Button>
                      )}
                      {(currentUser.isServerAdmin || p.isProjectAdmin) && (
                        <Button
                          type="button"
                          variant="ghost"
                          onClick={() => {
                            setRenameModal(p);
                            setRenameValue(p.name);
                          }}
                        >
                          <Pencil className="h-3.5 w-3.5" /> Rename
                        </Button>
                      )}
                      <Button type="button" variant="ghost" onClick={() => openMembers(p)}>
                        <Users className="h-3.5 w-3.5" /> Members
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        disabled={busy}
                        onClick={() => handleExportClick(p)}
                      >
                        <Download className="h-3.5 w-3.5" /> Export
                      </Button>
                      {currentUser.isServerAdmin && encryptedMode && (
                        <Button type="button" variant="ghost" onClick={() => handleRevealKey(p)}>
                          <Key className="h-3.5 w-3.5 text-accent-warning" /> Key
                        </Button>
                      )}
                      {currentUser.isServerAdmin && (
                        <Button type="button" variant="ghost" onClick={() => setDeleteModal(p)}>
                          <Trash2 className="h-3.5 w-3.5 text-accent-danger" />
                        </Button>
                      )}
                    </div>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      <Modal open={createOpen} onClose={() => setCreateOpen(false)} title="Create Empty Project">
        <form onSubmit={handleCreate} className="space-y-3">
          <div>
            <label className="mb-1 block text-xs text-ink-secondary">Project Name</label>
            <Input
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              placeholder="Bracket Assembly Rev A"
              required
              autoFocus
            />
          </div>
          <div className="flex justify-end gap-2 pt-1">
            <Button type="button" variant="secondary" onClick={() => setCreateOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" disabled={busy}>
              {busy ? "Creating..." : "Create Project"}
            </Button>
          </div>
        </form>
      </Modal>

      <Modal
        open={uploadOpen}
        onClose={() => {
          if (!busy) setUploadOpen(false);
        }}
        title="Import .qone Project"
      >
        <form onSubmit={handleUpload} className="space-y-3">
          <div>
            <label className="mb-1 block text-xs text-ink-secondary">.qone Archive File</label>
            <input
              type="file"
              accept=".qone"
              required
              onChange={(e) => {
                setUploadFile(e.target.files?.[0] ?? null);
                setUploadError(null);
              }}
              className="block w-full text-xs text-ink-secondary file:mr-3 file:rounded file:border file:border-border-control file:bg-surface-raised file:px-3 file:py-1.5 file:text-xs file:text-ink-primary"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs text-ink-secondary">
              Archive Password (if encrypted)
            </label>
            <Input
              type="password"
              value={uploadPassword}
              onChange={(e) => setUploadPassword(e.target.value)}
              placeholder="Leave blank if unencrypted"
            />
          </div>
          {uploadProgress && busy && (
            <div className="space-y-1">
              <div className="flex justify-between font-mono text-[11px] text-ink-muted">
                <span>Uploading chunks...</span>
                <span>
                  {formatBytes(uploadProgress.sent)} / {formatBytes(uploadProgress.total)}
                </span>
              </div>
              <div className="h-1.5 w-full overflow-hidden rounded-full bg-surface-raised">
                <div
                  className="h-full bg-accent-selection transition-all"
                  style={{
                    width: `${
                      uploadProgress.total > 0
                        ? Math.round((uploadProgress.sent / uploadProgress.total) * 100)
                        : 100
                    }%`,
                  }}
                />
              </div>
            </div>
          )}
          {uploadError && (
            <div className="rounded-md border border-accent-danger/40 bg-accent-danger/10 px-3 py-2 text-xs text-accent-danger">
              {uploadError}
            </div>
          )}
          <div className="flex justify-end gap-2 pt-1">
            <Button
              type="button"
              variant="secondary"
              disabled={busy}
              onClick={() => setUploadOpen(false)}
            >
              Cancel
            </Button>
            <Button type="submit" variant="primary" disabled={busy || !uploadFile}>
              {busy ? "Importing..." : "Import"}
            </Button>
          </div>
        </form>
      </Modal>

      <Modal
        open={renameModal !== null}
        onClose={() => {
          if (!busy) setRenameModal(null);
        }}
        title="Rename Project"
      >
        <form onSubmit={handleRename} className="space-y-3">
          <div>
            <label className="mb-1 block text-xs text-ink-secondary">Project Name</label>
            <Input
              value={renameValue}
              onChange={(e) => setRenameValue(e.target.value)}
              placeholder="Project name"
              required
              autoFocus
            />
          </div>
          <div className="flex justify-end gap-2 pt-1">
            <Button
              type="button"
              variant="secondary"
              disabled={busy}
              onClick={() => setRenameModal(null)}
            >
              Cancel
            </Button>
            <Button type="submit" variant="primary" disabled={busy || !renameValue.trim()}>
              {busy ? "Saving..." : "Save Name"}
            </Button>
          </div>
        </form>
      </Modal>

      <Modal
        open={exportModal !== null}
        onClose={() => setExportModal(null)}
        title="Export Encrypted .qone"
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (exportModal) void performExport(exportModal, exportPassword);
          }}
          className="space-y-3"
        >
          <p className="text-xs text-ink-muted">
            Encrypted Mode is active. Choose an offline password to protect this exported{" "}
            <span className="font-mono">.qone</span> copy.
          </p>
          <div>
            <label className="mb-1 block text-xs text-ink-secondary">Export Password</label>
            <Input
              type="password"
              value={exportPassword}
              onChange={(e) => setExportPassword(e.target.value)}
              required
              autoFocus
            />
          </div>
          <div className="flex justify-end gap-2 pt-1">
            <Button type="button" variant="secondary" onClick={() => setExportModal(null)}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" disabled={busy}>
              {busy ? "Exporting..." : "Download .qone"}
            </Button>
          </div>
        </form>
      </Modal>

      <Modal
        open={revealModal !== null}
        onClose={() => setRevealModal(null)}
        title={`Project Encryption Key — ${revealModal?.project.name ?? ""}`}
      >
        <div className="space-y-3">
          <p className="text-xs text-ink-muted">
            This auto-assigned password opens the server&apos;s encrypted{" "}
            <span className="font-mono">.qone</span> copy locally in Q-One Desktop.
          </p>
          <div className="flex items-center gap-2 rounded-md border border-border-control bg-surface-chrome px-3 py-2">
            <span className="font-mono text-xs text-ink-primary break-all flex-1">
              {revealModal?.key}
            </span>
            <Button
              type="button"
              variant="ghost"
              onClick={async () => {
                if (!revealModal) return;
                await navigator.clipboard.writeText(revealModal.key);
                setCopiedKey(true);
              }}
            >
              {copiedKey ? <Check className="h-3.5 w-3.5 text-accent-active" /> : <Copy className="h-3.5 w-3.5" />}
            </Button>
          </div>
        </div>
      </Modal>

      <Modal
        open={membersModal !== null}
        onClose={() => setMembersModal(null)}
        title={`Project Members — ${membersModal?.name ?? ""}`}
      >
        <div className="space-y-4">
          {(currentUser.isServerAdmin || membersModal?.isProjectAdmin) && candidateUsers.length > 0 && (
            <div className="rounded-md border border-border-subtle bg-surface-chrome p-3 space-y-2">
              <div className="text-xs font-medium text-ink-secondary">Add Member</div>
              <div className="flex items-center gap-2">
                <select
                  value={addUserId}
                  onChange={(e) => setAddUserId(e.target.value)}
                  className="flex-1 rounded-md border border-border-control bg-surface-canvas px-2 py-1.5 text-xs text-ink-primary"
                >
                  <option value="">Select user...</option>
                  {candidateUsers.map((u) => (
                    <option key={u.userId} value={u.userId}>
                      {u.displayName} (@{u.username})
                    </option>
                  ))}
                </select>
                <label className="flex items-center gap-1.5 text-xs text-ink-muted">
                  <input
                    type="checkbox"
                    checked={addIsAdmin}
                    onChange={(e) => setAddIsAdmin(e.target.checked)}
                  />
                  Admin
                </label>
                <Button
                  type="button"
                  variant="primary"
                  disabled={!addUserId}
                  onClick={() => void handleAddOrUpdateMember(addUserId, addIsAdmin)}
                >
                  Add
                </Button>
              </div>
            </div>
          )}

          <div className="max-h-64 space-y-1.5 overflow-y-auto">
            {members.map((m) => (
              <div
                key={m.userId}
                className="flex items-center justify-between rounded-md border border-border-subtle bg-surface-chrome px-3 py-2 text-xs"
              >
                <div>
                  <div className="font-medium text-ink-primary">{m.displayName}</div>
                  <div className="font-mono text-[11px] text-ink-muted">@{m.username}</div>
                </div>
                <div className="flex items-center gap-2">
                  {(currentUser.isServerAdmin || membersModal?.isProjectAdmin) ? (
                    <>
                      <span className="text-[11px] text-ink-muted">Project Admin</span>
                      <Switch
                        checked={m.isProjectAdmin}
                        onChange={(next) => void handleAddOrUpdateMember(m.userId, next)}
                      />
                      <Button
                        type="button"
                        variant="ghost"
                        onClick={() => void handleRemoveMember(m.userId)}
                      >
                        <Trash2 className="h-3.5 w-3.5 text-accent-danger" />
                      </Button>
                    </>
                  ) : m.isProjectAdmin ? (
                    <Badge tone="blue">Project Admin</Badge>
                  ) : (
                    <Badge tone="neutral">Member</Badge>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>
      </Modal>

      <Modal
        open={deleteModal !== null}
        onClose={() => setDeleteModal(null)}
        title="Delete Project"
      >
        <div className="space-y-4">
          <p className="text-xs text-ink-secondary">
            Permanently delete <span className="font-medium text-ink-primary">{deleteModal?.name}</span>{" "}
            (<span className="font-mono">{deleteModal?.id}</span>)? All units and stored blobs will
            be removed.
          </p>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={() => setDeleteModal(null)}>
              Cancel
            </Button>
            <Button type="button" variant="danger" onClick={handleDelete} disabled={busy}>
              {busy ? "Deleting..." : "Delete Project"}
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}

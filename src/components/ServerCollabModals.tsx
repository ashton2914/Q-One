import { useEffect, useState, type FormEvent } from "react";
import { Download, History, Shield, Users } from "lucide-react";
import { useI18n } from "../contexts/I18nContext";
import { fromBase64, type QOneServerClient } from "../lib/serverClient";
import type { ServerAuditLogEntry, ServerMemberEntry } from "../lib/serverSync";
import { Badge, Button, Input, Modal, Switch } from "./ui";

export function AuditHistoryModal({
  open,
  client,
  projectId,
  onClose,
}: {
  open: boolean;
  client: QOneServerClient | null;
  projectId: string | null;
  onClose: () => void;
}) {
  const { t } = useI18n();
  const [logs, setLogs] = useState<ServerAuditLogEntry[]>([]);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!open || !client || !projectId) return;
    setLoading(true);
    void client
      .call<ServerAuditLogEntry[]>("project.auditLogs", { projectId, limit: 100 })
      .then((res) => {
        if (res.status === 200 && res.result) {
          setLogs(res.result);
        }
      })
      .finally(() => setLoading(false));
  }, [open, client, projectId]);

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={t("server.historyTitle")}
      icon={<History className="h-4 w-4 text-ink-secondary" />}
      size="lg"
    >
      <div className="h-[340px] overflow-y-auto space-y-2 pr-1">
        {loading ? (
          <p className="py-8 text-center text-xs text-ink-muted">Loading...</p>
        ) : logs.length === 0 ? (
          <p className="py-8 text-center text-xs text-ink-muted">No audit entries yet.</p>
        ) : (
          logs.map((log) => (
            <div
              key={log.id}
              className="rounded-md border border-border-subtle bg-surface-chrome px-3 py-2 text-xs"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="font-mono text-ink-primary">
                  @{log.actorUsername} · {log.action}
                </span>
                <span className="font-mono text-[11px] text-ink-subtle">
                  {log.timestamp.slice(0, 19).replace("T", " ")}
                </span>
              </div>
              <div className="mt-1 text-ink-secondary">{log.summary}</div>
              <div className="mt-0.5 font-mono text-[11px] text-ink-muted">
                {log.resourceKind}:{log.resourceId}
              </div>
            </div>
          ))
        )}
      </div>
    </Modal>
  );
}

export function SharePermissionsModal({
  open,
  client,
  projectId,
  canManageProjectMembers,
  onClose,
}: {
  open: boolean;
  client: QOneServerClient | null;
  projectId: string | null;
  canManageProjectMembers: boolean;
  onClose: () => void;
}) {
  const { t } = useI18n();
  const [members, setMembers] = useState<ServerMemberEntry[]>([]);
  const [aclKind, setAclKind] = useState<"annotset" | "mtd" | "measurement">("annotset");
  const [aclResourceId, setAclResourceId] = useState("");
  const [aclUserId, setAclUserId] = useState("");
  const [aclRole, setAclRole] = useState<"owner" | "contributor" | "none">("contributor");
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  async function loadMembers() {
    if (!client || !projectId) return;
    const res = await client.call<ServerMemberEntry[]>("project.listMembers", { projectId });
    if (res.status === 200 && res.result) {
      setMembers(res.result);
      if (!aclUserId && res.result.length > 0) {
        setAclUserId(res.result[0].userId);
      }
    }
  }

  useEffect(() => {
    if (open) {
      setError(null);
      setNotice(null);
      void loadMembers();
    }
  }, [open, projectId]);

  async function toggleProjectAdmin(member: ServerMemberEntry, next: boolean) {
    if (!client || !projectId) return;
    setError(null);
    const res = await client.call("project.setMember", {
      projectId,
      userId: member.userId,
      isProjectAdmin: next,
    });
    if (res.status !== 200) {
      setError(res.error ?? "Failed to update member role.");
      return;
    }
    await loadMembers();
  }

  async function applyResourceAcl(e: FormEvent) {
    e.preventDefault();
    if (!client || !projectId || !aclResourceId.trim() || !aclUserId) return;
    setError(null);
    setNotice(null);
    const res = await client.call("project.setResourceAcl", {
      projectId,
      resourceKind: aclKind,
      resourceId: aclResourceId.trim(),
      userId: aclUserId,
      role: aclRole === "none" ? null : aclRole,
    });
    if (res.status !== 200) {
      setError(res.error ?? "Failed to update resource ACL.");
      return;
    }
    setNotice("Updated resource permission.");
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={t("server.shareTitle")}
      icon={<Users className="h-4 w-4 text-ink-secondary" />}
      size="md"
    >
      <div className="space-y-4">
        {error && (
          <div className="rounded-md border border-accent-danger/40 bg-accent-danger/10 px-3 py-2 text-xs text-accent-danger">
            {error}
          </div>
        )}
        {notice && (
          <div className="rounded-md border border-accent-active/40 bg-accent-active/10 px-3 py-2 text-xs text-accent-active">
            {notice}
          </div>
        )}

        <div className="max-h-44 space-y-1.5 overflow-y-auto">
          {members.map((m) => (
            <div
              key={m.userId}
              className="flex items-center justify-between rounded-md border border-border-subtle bg-surface-chrome px-3 py-2 text-xs"
            >
              <div>
                <span className="font-medium text-ink-primary">{m.displayName}</span>{" "}
                <span className="font-mono text-ink-muted">(@{m.username})</span>
              </div>
              {canManageProjectMembers ? (
                <div className="flex items-center gap-2">
                  <span className="text-[11px] text-ink-muted">Project Admin</span>
                  <Switch
                    checked={m.isProjectAdmin}
                    aria-label={`Project Admin for ${m.username}`}
                    onCheckedChange={(next) => void toggleProjectAdmin(m, next)}
                  />
                </div>
              ) : (
                <Badge tone={m.isProjectAdmin ? "accent" : "neutral"}>
                  {m.isProjectAdmin ? "Project Admin" : "Member"}
                </Badge>
              )}
            </div>
          ))}
        </div>

        <form
          onSubmit={applyResourceAcl}
          className="space-y-2.5 rounded-md border border-border-subtle bg-surface-chrome p-3"
        >
          <div className="flex items-center gap-1.5 text-xs font-medium text-ink-secondary">
            <Shield className="h-3.5 w-3.5" /> Resource ACL (Owner / Contributor)
          </div>
          <div className="grid grid-cols-2 gap-2">
            <select
              value={aclKind}
              onChange={(e) => setAclKind(e.target.value as "annotset" | "mtd" | "measurement")}
              className="rounded-md border border-border-control bg-surface-canvas px-2 py-1.5 text-xs text-ink-primary"
            >
              <option value="annotset">Annotset</option>
              <option value="mtd">Metrology Design</option>
              <option value="measurement">Measurement</option>
            </select>
            <Input
              value={aclResourceId}
              onChange={(e) => setAclResourceId(e.target.value)}
              placeholder="Resource ID (e.g. ann-1)"
              className="font-mono"
              required
            />
          </div>
          <div className="grid grid-cols-2 gap-2">
            <select
              value={aclUserId}
              onChange={(e) => setAclUserId(e.target.value)}
              className="rounded-md border border-border-control bg-surface-canvas px-2 py-1.5 text-xs text-ink-primary"
            >
              {members.map((m) => (
                <option key={m.userId} value={m.userId}>
                  @{m.username}
                </option>
              ))}
            </select>
            <select
              value={aclRole}
              onChange={(e) => setAclRole(e.target.value as "owner" | "contributor" | "none")}
              className="rounded-md border border-border-control bg-surface-canvas px-2 py-1.5 text-xs text-ink-primary"
            >
              <option value="owner">Owner</option>
              <option value="contributor">Contributor</option>
              <option value="none">Revoke (Read-Only)</option>
            </select>
          </div>
          <div className="flex justify-end">
            <Button type="submit" variant="primary">
              Apply ACL
            </Button>
          </div>
        </form>
      </div>
    </Modal>
  );
}

export function RemoteExportModal({
  open,
  client,
  projectId,
  projectName,
  requirePassword,
  onClose,
}: {
  open: boolean;
  client: QOneServerClient | null;
  projectId: string | null;
  projectName: string;
  requirePassword: boolean;
  onClose: () => void;
}) {
  const { t } = useI18n();
  const [exportPassword, setExportPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleExport(e: FormEvent) {
    e.preventDefault();
    if (!client || !projectId) return;
    setBusy(true);
    setError(null);
    try {
      const res = await client.call<{ qoneBytesBase64: string }>("project.exportQone", {
        projectId,
        exportPassword: exportPassword.trim() ? exportPassword : undefined,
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
      a.download = `${projectName || projectId}.qone`;
      a.click();
      URL.revokeObjectURL(url);
      setExportPassword("");
      onClose();
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={t("server.exportTitle")}
      icon={<Download className="h-4 w-4 text-ink-secondary" />}
      size="sm"
    >
      <form onSubmit={handleExport} className="space-y-3">
        <p className="text-xs text-ink-muted">
          {requirePassword
            ? t("server.exportEncryptedHint")
            : t("server.exportOptionalHint")}
        </p>
        <Input
          type="password"
          value={exportPassword}
          onChange={(e) => setExportPassword(e.target.value)}
          placeholder="Export password"
          required={requirePassword}
          autoFocus
        />
        {error && <p className="text-xs text-accent-danger">{error}</p>}
        <div className="flex justify-end gap-2">
          <Button type="button" variant="secondary" onClick={onClose}>
            {t("common.cancel")}
          </Button>
          <Button type="submit" variant="primary" disabled={busy}>
            {t("server.exportBtn")}
          </Button>
        </div>
      </form>
    </Modal>
  );
}

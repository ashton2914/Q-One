import { useEffect, useState, type FormEvent } from "react";
import { Download, History } from "lucide-react";
import { useI18n } from "../contexts/I18nContext";
import { fromBase64, type QOneServerClient } from "../lib/serverClient";
import type { ServerAuditLogEntry } from "../lib/serverSync";
import { Button, Input, Modal } from "./ui";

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
      <div className="h-[340px] space-y-2 overflow-y-auto px-5 py-4">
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
      <form onSubmit={handleExport} className="space-y-4 px-5 py-4">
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

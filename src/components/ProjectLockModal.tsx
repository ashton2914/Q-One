import { AlertTriangle, Lock } from "lucide-react";
import { useI18n } from "../contexts/I18nContext";
import {
  extractProjectFilename,
  formatLockAcquiredAt,
  type ProjectLockConflict,
} from "../lib/projectLock";
import { Button, Modal } from "./ui";

export interface ProjectLockModalProps {
  conflict: ProjectLockConflict | null;
  busy?: boolean;
  onCancel: () => void;
  onForceUnlock: () => void;
}

export function ProjectLockModal({
  conflict,
  busy = false,
  onCancel,
  onForceUnlock,
}: ProjectLockModalProps) {
  const { t } = useI18n();

  if (!conflict) return null;

  const filename = extractProjectFilename(conflict.path);
  const holder = conflict.holder;

  return (
    <Modal
      open={Boolean(conflict)}
      onClose={busy ? () => {} : onCancel}
      title={t("projectLock.conflictTitle")}
      icon={<Lock className="h-4 w-4 text-amber-400" />}
      size="sm"
    >
      <div className="space-y-4 px-5 py-4 text-xs text-ink-secondary">
        <p className="leading-relaxed text-ink-primary">
          {conflict.sameHost
            ? t("projectLock.conflictDescriptionLocal", { name: filename })
            : t("projectLock.conflictDescriptionRemote", { name: filename })}
        </p>

        <div className="rounded-lg border border-border-subtle bg-surface-canvas/80 p-3">
          <dl className="grid grid-cols-[96px_1fr] gap-x-3 gap-y-1.5 text-[11px]">
            <dt className="text-ink-subtle">{t("projectLock.fieldFile")}</dt>
            <dd className="truncate font-mono text-ink-primary" title={conflict.path}>
              {filename}
            </dd>

            {holder ? (
              <>
                <dt className="text-ink-subtle">{t("projectLock.fieldUser")}</dt>
                <dd className="truncate font-mono text-ink-primary">
                  {holder.username}
                </dd>

                <dt className="text-ink-subtle">{t("projectLock.fieldHost")}</dt>
                <dd className="truncate font-mono text-ink-primary">
                  {holder.hostname}
                </dd>

                <dt className="text-ink-subtle">{t("projectLock.fieldPid")}</dt>
                <dd className="font-mono text-ink-primary">{holder.pid}</dd>

                <dt className="text-ink-subtle">
                  {t("projectLock.fieldOpenedAt")}
                </dt>
                <dd className="font-mono text-ink-primary">
                  {formatLockAcquiredAt(holder.acquiredAt)}
                </dd>
              </>
            ) : (
              <>
                <dt className="text-ink-subtle">{t("projectLock.fieldHolder")}</dt>
                <dd className="font-mono text-ink-muted">
                  {t("projectLock.unknownHolder")}
                </dd>
              </>
            )}
          </dl>
        </div>

        <div className="flex items-start gap-2 rounded-lg border border-rose-900/60 bg-rose-950/30 px-3 py-2.5 text-[11px] leading-relaxed text-rose-200/90">
          <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-rose-400" />
          <span>{t("projectLock.forceUnlockWarning")}</span>
        </div>
      </div>

      <div className="flex items-center justify-between gap-2 border-t border-border-subtle bg-surface-chrome px-5 py-3">
        <Button
          variant="danger"
          size="sm"
          disabled={busy}
          onClick={onForceUnlock}
        >
          {busy
            ? t("projectLock.unlocking")
            : t("projectLock.forceUnlockAction")}
        </Button>
        <Button
          variant="primary"
          size="sm"
          disabled={busy}
          onClick={onCancel}
        >
          {t("common.cancel")}
        </Button>
      </div>
    </Modal>
  );
}

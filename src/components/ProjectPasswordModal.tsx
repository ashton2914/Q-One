import { useEffect, useState, type FormEvent } from "react";
import { Eye, EyeOff, KeyRound, Lock, ShieldCheck } from "lucide-react";
import { useI18n } from "../contexts/I18nContext";
import { confirmAction } from "../lib/confirm";
import { validateNewProjectPassword } from "../lib/projectSecurity";
import { Badge, Button, Input, Modal } from "./ui";

export type ProjectPasswordModalState =
  | {
      mode: "unlock";
      path: string;
      forceUnlock?: boolean;
      errorMessage: string | null;
    }
  | {
      mode: "manage";
    };

export interface ProjectPasswordModalProps {
  state: ProjectPasswordModalState | null;
  isEncrypted: boolean;
  isSubmitting: boolean;
  onClose: () => void;
  onUnlockSubmit: (password: string) => void | Promise<void>;
  onSetOrChangePassword: (params: {
    currentPassword?: string;
    newPassword: string;
  }) => Promise<string | null>;
  onRemovePassword: (currentPassword: string) => Promise<string | null>;
}

function fileBasename(path: string): string {
  const parts = path.split(/[\\/]/);
  return parts[parts.length - 1] || path;
}

export function ProjectPasswordModal({
  state,
  isEncrypted,
  isSubmitting,
  onClose,
  onUnlockSubmit,
  onSetOrChangePassword,
  onRemovePassword,
}: ProjectPasswordModalProps) {
  const { t } = useI18n();
  const [unlockPassword, setUnlockPassword] = useState("");
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPasswords, setShowPasswords] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);

  useEffect(() => {
    setUnlockPassword("");
    setCurrentPassword("");
    setNewPassword("");
    setConfirmPassword("");
    setShowPasswords(false);
    setLocalError(null);
  }, [state?.mode, state?.mode === "unlock" ? state.path : ""]);

  if (!state) return null;

  const inputType = showPasswords ? "text" : "password";

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (isSubmitting) return;

    if (state.mode === "unlock") {
      if (unlockPassword.trim().length === 0) {
        setLocalError(t("security.emptyPassword"));
        return;
      }
      setLocalError(null);
      await onUnlockSubmit(unlockPassword);
      return;
    }

    if (isEncrypted && currentPassword.trim().length === 0) {
      setLocalError(t("security.emptyPassword"));
      return;
    }
    const validation = validateNewProjectPassword(newPassword, confirmPassword);
    if (validation === "empty") {
      setLocalError(t("security.emptyPassword"));
      return;
    }
    if (validation === "mismatch") {
      setLocalError(t("security.passwordMismatch"));
      return;
    }

    setLocalError(null);
    const err = await onSetOrChangePassword({
      currentPassword: isEncrypted ? currentPassword : undefined,
      newPassword,
    });
    if (err) {
      setLocalError(err);
    }
  };

  const handleRemove = async () => {
    if (isSubmitting) return;
    if (currentPassword.trim().length === 0) {
      setLocalError(t("security.emptyPassword"));
      return;
    }
    const confirmed = await confirmAction(t("security.removeConfirm"), {
      title: t("security.removePasswordAction"),
      kind: "warning",
    });
    if (!confirmed) return;

    setLocalError(null);
    const err = await onRemovePassword(currentPassword);
    if (err) {
      setLocalError(err);
    }
  };

  const activeError =
    localError ?? (state.mode === "unlock" ? state.errorMessage : null);

  return (
    <Modal
      open={true}
      onClose={onClose}
      size="sm"
      icon={
        state.mode === "unlock" ? (
          <Lock className="h-4 w-4 text-ink-secondary" />
        ) : (
          <KeyRound className="h-4 w-4 text-ink-secondary" />
        )
      }
      title={
        state.mode === "unlock"
          ? t("security.unlockTitle")
          : t("security.manageTitle")
      }
    >
      <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4 p-4">
        {state.mode === "unlock" ? (
          <div className="space-y-2">
            <p className="text-xs text-ink-secondary">
              {t("security.unlockDesc", { file: fileBasename(state.path) })}
            </p>
            <div className="truncate rounded border border-border-subtle bg-surface-canvas px-2.5 py-1.5 font-mono text-[11px] text-ink-muted">
              {state.path}
            </div>
          </div>
        ) : (
          <div className="flex items-start justify-between gap-3 rounded border border-border-subtle bg-surface-canvas/70 p-3">
            <p className="text-xs leading-relaxed text-ink-secondary">
              {isEncrypted
                ? t("security.manageDescEncrypted")
                : t("security.manageDescPlain")}
            </p>
            {isEncrypted && (
              <Badge tone="active" className="shrink-0 gap-1 font-mono">
                <ShieldCheck className="h-3 w-3" />
                {t("security.encryptedBadge")}
              </Badge>
            )}
          </div>
        )}

        {state.mode === "unlock" ? (
          <div className="space-y-1.5">
            <label className="block text-[11px] font-medium text-ink-secondary">
              {t("security.passwordLabel")}
            </label>
            <div className="relative flex items-center">
              <Input
                type={inputType}
                mono
                autoFocus
                value={unlockPassword}
                onChange={(e) => setUnlockPassword(e.target.value)}
                placeholder={t("security.passwordPlaceholder")}
                className="pr-8"
              />
              <button
                type="button"
                aria-label={
                  showPasswords
                    ? t("security.hidePassword")
                    : t("security.showPassword")
                }
                onClick={() => setShowPasswords((v) => !v)}
                className="absolute right-2 text-ink-muted hover:text-ink-primary"
              >
                {showPasswords ? (
                  <EyeOff className="h-3.5 w-3.5" />
                ) : (
                  <Eye className="h-3.5 w-3.5" />
                )}
              </button>
            </div>
          </div>
        ) : (
          <div className="space-y-3">
            {isEncrypted && (
              <div className="space-y-1">
                <label className="block text-[11px] font-medium text-ink-secondary">
                  {t("security.currentPassword")}
                </label>
                <Input
                  type={inputType}
                  mono
                  autoFocus
                  value={currentPassword}
                  onChange={(e) => setCurrentPassword(e.target.value)}
                  placeholder={t("security.passwordPlaceholder")}
                />
              </div>
            )}

            <div className="space-y-1">
              <label className="block text-[11px] font-medium text-ink-secondary">
                {t("security.newPassword")}
              </label>
              <Input
                type={inputType}
                mono
                autoFocus={!isEncrypted}
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                placeholder={t("security.passwordPlaceholder")}
              />
            </div>

            <div className="space-y-1">
              <label className="block text-[11px] font-medium text-ink-secondary">
                {t("security.confirmPassword")}
              </label>
              <Input
                type={inputType}
                mono
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                placeholder={t("security.passwordPlaceholder")}
              />
            </div>

            <button
              type="button"
              onClick={() => setShowPasswords((v) => !v)}
              className="inline-flex items-center gap-1.5 text-[11px] text-ink-muted hover:text-ink-primary"
            >
              {showPasswords ? (
                <EyeOff className="h-3.5 w-3.5" />
              ) : (
                <Eye className="h-3.5 w-3.5" />
              )}
              {showPasswords
                ? t("security.hidePassword")
                : t("security.showPassword")}
            </button>
          </div>
        )}

        {activeError && (
          <div
            role="alert"
            className="rounded border border-rose-500/40 bg-rose-950/50 px-2.5 py-1.5 text-xs text-rose-200"
          >
            {activeError}
          </div>
        )}

        <div className="flex items-center justify-between gap-2 border-t border-border-subtle pt-3">
          <div>
            {state.mode === "manage" && isEncrypted && (
              <Button
                variant="danger"
                size="sm"
                disabled={isSubmitting}
                onClick={() => void handleRemove()}
              >
                {t("security.removePasswordAction")}
              </Button>
            )}
          </div>
          <div className="flex items-center gap-2">
            <Button
              variant="ghost"
              size="sm"
              disabled={isSubmitting}
              onClick={onClose}
            >
              {t("common.cancel")}
            </Button>
            <Button
              type="submit"
              variant="primary"
              size="sm"
              disabled={isSubmitting}
            >
              {state.mode === "unlock"
                ? t("security.unlockAction")
                : isEncrypted
                  ? t("security.changePasswordAction")
                  : t("security.setPasswordAction")}
            </Button>
          </div>
        </div>
      </form>
    </Modal>
  );
}

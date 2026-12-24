export const LOCK_CONFLICT_PREFIX = "QONE_LOCK_CONFLICT:";
export const LOCK_LOST_PREFIX = "QONE_LOCK_LOST:";

export interface ProjectLockMetadata {
  lockId: string;
  pid: number;
  hostname: string;
  username: string;
  acquiredAt: string;
}

export interface ProjectLockConflict {
  path: string;
  lockPath: string;
  holder: ProjectLockMetadata | null;
  sameHost: boolean;
  osLocked: boolean;
}

export interface ProjectLockLost {
  path: string;
  lockPath: string;
  currentHolder: ProjectLockMetadata | null;
}

function extractErrorMessage(err: unknown): string | null {
  if (typeof err === "string") return err;
  if (err instanceof Error) return err.message;
  if (err && typeof err === "object" && "message" in err) {
    const msg = (err as { message?: unknown }).message;
    return typeof msg === "string" ? msg : null;
  }
  return null;
}

function normalizeMetadata(raw: unknown): ProjectLockMetadata | null {
  if (!raw || typeof raw !== "object") return null;
  const obj = raw as Record<string, unknown>;
  if (
    typeof obj.lockId !== "string" ||
    typeof obj.pid !== "number" ||
    typeof obj.hostname !== "string" ||
    typeof obj.username !== "string" ||
    typeof obj.acquiredAt !== "string"
  ) {
    return null;
  }
  return {
    lockId: obj.lockId,
    pid: obj.pid,
    hostname: obj.hostname,
    username: obj.username,
    acquiredAt: obj.acquiredAt,
  };
}

export function parseProjectLockConflict(
  err: unknown,
): ProjectLockConflict | null {
  const msg = extractErrorMessage(err);
  if (!msg) return null;
  const idx = msg.indexOf(LOCK_CONFLICT_PREFIX);
  if (idx === -1) return null;
  try {
    const parsed = JSON.parse(
      msg.slice(idx + LOCK_CONFLICT_PREFIX.length),
    ) as Record<string, unknown>;
    if (
      typeof parsed.path !== "string" ||
      typeof parsed.lockPath !== "string"
    ) {
      return null;
    }
    return {
      path: parsed.path,
      lockPath: parsed.lockPath,
      holder: normalizeMetadata(parsed.holder),
      sameHost: Boolean(parsed.sameHost),
      osLocked: Boolean(parsed.osLocked),
    };
  } catch {
    return null;
  }
}

export function parseProjectLockLost(err: unknown): ProjectLockLost | null {
  const msg = extractErrorMessage(err);
  if (!msg) return null;
  const idx = msg.indexOf(LOCK_LOST_PREFIX);
  if (idx === -1) return null;
  try {
    const parsed = JSON.parse(
      msg.slice(idx + LOCK_LOST_PREFIX.length),
    ) as Record<string, unknown>;
    if (
      typeof parsed.path !== "string" ||
      typeof parsed.lockPath !== "string"
    ) {
      return null;
    }
    return {
      path: parsed.path,
      lockPath: parsed.lockPath,
      currentHolder: normalizeMetadata(parsed.currentHolder),
    };
  } catch {
    return null;
  }
}

export function extractProjectFilename(filePath: string): string {
  const parts = filePath.split(/[/\\]/);
  return parts[parts.length - 1] || filePath;
}

export function formatLockHolderSummary(
  holder: ProjectLockMetadata | null,
): string {
  if (!holder) return "unknown";
  return `${holder.username}@${holder.hostname} (PID ${holder.pid})`;
}

export function formatLockAcquiredAt(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleString();
}

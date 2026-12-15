/**
 * Builds a stable per-machine storage key for a project's local UI/workspace state,
 * isolating local `.qone` projects from remote Q-One Server projects.
 */
export function buildWorkspaceStateKey(params: {
  projectId: string;
  remoteServerFingerprint?: string | null;
}): string {
  const pid = params.projectId.trim();
  const fp = params.remoteServerFingerprint?.trim();
  if (fp) {
    return `remote:${fp}:${pid}`;
  }
  return `local:${pid}`;
}

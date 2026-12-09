export type DroppedProjectResolution =
  | { kind: "empty" }
  | {
      kind: "valid";
      path: string;
      filename: string;
      totalCount: number;
      qoneCount: number;
    }
  | {
      kind: "invalid";
      totalCount: number;
      firstFilename: string;
    };

function normalizeDroppedPath(rawPath: string): string {
  let trimmed = rawPath.trim();
  if (
    (trimmed.startsWith('"') && trimmed.endsWith('"')) ||
    (trimmed.startsWith("'") && trimmed.endsWith("'"))
  ) {
    trimmed = trimmed.slice(1, -1).trim();
  }
  return trimmed;
}

/**
 * Extracts the file or folder basename from a POSIX or Windows path.
 */
export function extractDroppedFileName(rawPath: string): string {
  const normalized = normalizeDroppedPath(rawPath).replace(/[/\\]+$/, "");
  if (!normalized) return "";
  const parts = normalized.split(/[/\\]/);
  return parts[parts.length - 1] ?? "";
}

/**
 * Returns true when `rawPath` points to a `.qone` project file with a non-empty stem.
 */
export function isQoneProjectPath(rawPath: string): boolean {
  const normalized = normalizeDroppedPath(rawPath);
  if (!normalized || /[/\\]$/.test(normalized)) {
    return false;
  }
  const filename = extractDroppedFileName(normalized);
  if (!filename.toLowerCase().endsWith(".qone")) {
    return false;
  }
  const stem = filename.slice(0, -".qone".length);
  return stem.length > 0;
}

/**
 * Resolves a list of OS-dropped file paths into a valid `.qone` target, an invalid-file result, or empty.
 */
export function resolveDroppedProjectFile(
  paths: readonly string[],
): DroppedProjectResolution {
  const normalizedPaths = paths
    .map(normalizeDroppedPath)
    .filter((p) => p.length > 0);

  if (normalizedPaths.length === 0) {
    return { kind: "empty" };
  }

  const qonePaths = normalizedPaths.filter(isQoneProjectPath);
  if (qonePaths.length > 0) {
    const chosen = qonePaths[0]!;
    return {
      kind: "valid",
      path: chosen,
      filename: extractDroppedFileName(chosen),
      totalCount: normalizedPaths.length,
      qoneCount: qonePaths.length,
    };
  }

  return {
    kind: "invalid",
    totalCount: normalizedPaths.length,
    firstFilename: extractDroppedFileName(normalizedPaths[0]!),
  };
}

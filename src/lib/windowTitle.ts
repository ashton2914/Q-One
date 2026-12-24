/**
 * Resolves the label shown in the native system window titlebar.
 * When a project is backed by a `.qone` file on disk, the filename is shown
 * so renaming the file on disk is reflected immediately in the titlebar.
 * Otherwise falls back to the in-project name.
 */
export function resolveWindowTitleLabel(
  projectFilePath: string | null | undefined,
  projectName: string | null | undefined,
): string | null {
  const rawPath = projectFilePath?.trim();
  if (rawPath) {
    const fileName = rawPath.split(/[/\\]/).pop()?.trim();
    if (fileName) {
      return fileName;
    }
  }
  const trimmedName = projectName?.trim();
  return trimmedName ? trimmedName : null;
}

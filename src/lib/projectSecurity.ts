export type QonePasswordErrorKind = "password_required" | "wrong_password" | null;

/**
 * Classifies backend `.qone` open/rekey errors into structured password error kinds.
 */
export function parseQonePasswordError(error: unknown): QonePasswordErrorKind {
  const message =
    typeof error === "string"
      ? error
      : error instanceof Error
        ? error.message
        : String(error ?? "");
  if (message.includes("QONE_PASSWORD_REQUIRED")) {
    return "password_required";
  }
  if (message.includes("QONE_WRONG_PASSWORD")) {
    return "wrong_password";
  }
  return null;
}

/**
 * Validates a new `.qone` project password and its confirmation field.
 */
export function validateNewProjectPassword(
  password: string,
  confirmPassword: string,
): "empty" | "mismatch" | null {
  if (password.trim().length === 0) {
    return "empty";
  }
  if (password !== confirmPassword) {
    return "mismatch";
  }
  return null;
}

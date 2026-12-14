import { describe, expect, it } from "vitest";
import {
  parseQonePasswordError,
  validateNewProjectPassword,
} from "../projectSecurity";

describe("parseQonePasswordError", () => {
  it("detects password_required errors", () => {
    expect(parseQonePasswordError("QONE_PASSWORD_REQUIRED: This project file is encrypted.")).toBe(
      "password_required",
    );
  });

  it("detects wrong_password errors from Error or string", () => {
    expect(parseQonePasswordError(new Error("QONE_WRONG_PASSWORD: Incorrect password."))).toBe(
      "wrong_password",
    );
  });

  it("returns null for unrelated errors", () => {
    expect(parseQonePasswordError("Failed to open file")).toBeNull();
    expect(parseQonePasswordError(null)).toBeNull();
  });
});

describe("validateNewProjectPassword", () => {
  it("rejects empty or whitespace-only passwords", () => {
    expect(validateNewProjectPassword("", "")).toBe("empty");
    expect(validateNewProjectPassword("   \t ", "   \t ")).toBe("empty");
  });

  it("rejects mismatched confirmation passwords", () => {
    expect(validateNewProjectPassword("secret1", "secret2")).toBe("mismatch");
  });

  it("accepts matching non-empty passwords", () => {
    expect(validateNewProjectPassword("secret1", "secret1")).toBeNull();
  });
});

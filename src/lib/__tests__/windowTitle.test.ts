import { describe, expect, it } from "vitest";
import { resolveWindowTitleLabel } from "../windowTitle";

describe("resolveWindowTitleLabel", () => {
  it("extracts the filename from a POSIX .qone path even when project.name differs", () => {
    expect(
      resolveWindowTitleLabel("/Users/ashton/Desktop/Renamed_File.qone", "Original Project"),
    ).toBe("Renamed_File.qone");
  });

  it("extracts the filename from a Windows .qone path", () => {
    expect(
      resolveWindowTitleLabel("C:\\Users\\ashton\\Projects\\Part-B.qone", "Part-A"),
    ).toBe("Part-B.qone");
  });

  it("falls back to project.name when there is no file path (unsaved project)", () => {
    expect(resolveWindowTitleLabel(null, "New Inspection")).toBe("New Inspection");
    expect(resolveWindowTitleLabel("   ", "New Inspection")).toBe("New Inspection");
  });

  it("returns null when both file path and project name are missing or blank", () => {
    expect(resolveWindowTitleLabel(null, null)).toBeNull();
    expect(resolveWindowTitleLabel("", "   ")).toBeNull();
  });
});

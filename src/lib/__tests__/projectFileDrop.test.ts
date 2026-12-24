import { describe, expect, it } from "vitest";
import {
  extractDroppedFileName,
  isQoneProjectPath,
  resolveDroppedProjectFile,
} from "../projectFileDrop";

describe("isQoneProjectPath", () => {
  it("matches POSIX and Windows .qone paths case-insensitively", () => {
    expect(isQoneProjectPath("/Users/ashton/demo.qone")).toBe(true);
    expect(isQoneProjectPath("C:\\Projects\\My File.qone")).toBe(true);
    expect(isQoneProjectPath("/tmp/REV_B.QONE")).toBe(true);
    expect(isQoneProjectPath("D:\\Drawings\\Sample.QoNe")).toBe(true);
  });

  it("handles quoted and whitespace-padded paths", () => {
    expect(isQoneProjectPath('  "/Users/ashton/My Project.qone"  ')).toBe(true);
    expect(isQoneProjectPath("  'C:\\Projects\\part.qone'  ")).toBe(true);
  });

  it("rejects non-.qone files, directories, empty strings, and bare extensions", () => {
    expect(isQoneProjectPath("/Users/ashton/drawing.pdf")).toBe(false);
    expect(isQoneProjectPath("notes.txt")).toBe(false);
    expect(isQoneProjectPath("/Users/ashton/folder/")).toBe(false);
    expect(isQoneProjectPath("")).toBe(false);
    expect(isQoneProjectPath("   ")).toBe(false);
    expect(isQoneProjectPath(".qone")).toBe(false);
    expect(isQoneProjectPath("/Users/ashton/.qone")).toBe(false);
    expect(isQoneProjectPath("C:\\Projects\\.qone")).toBe(false);
  });
});

describe("extractDroppedFileName", () => {
  it("extracts basename from POSIX and Windows paths", () => {
    expect(extractDroppedFileName("/Users/ashton/Projects/widget.qone")).toBe(
      "widget.qone",
    );
    expect(extractDroppedFileName("C:\\Users\\Alice\\My Part.qone")).toBe(
      "My Part.qone",
    );
    expect(extractDroppedFileName("/Users/ashton/folder/")).toBe("folder");
    expect(extractDroppedFileName('  "/tmp/sample.qone"  ')).toBe(
      "sample.qone",
    );
  });

  it("returns empty string for blank input", () => {
    expect(extractDroppedFileName("")).toBe("");
    expect(extractDroppedFileName("   ")).toBe("");
  });
});

describe("resolveDroppedProjectFile", () => {
  it("returns empty when no valid paths are provided", () => {
    expect(resolveDroppedProjectFile([])).toEqual({ kind: "empty" });
    expect(resolveDroppedProjectFile(["", "   "])).toEqual({ kind: "empty" });
  });

  it("picks the first .qone file when one or multiple files are dropped", () => {
    expect(
      resolveDroppedProjectFile(["/Users/ashton/notes.pdf", "/Users/ashton/part.qone"]),
    ).toEqual({
      kind: "valid",
      path: "/Users/ashton/part.qone",
      filename: "part.qone",
      totalCount: 2,
      qoneCount: 1,
    });

    expect(
      resolveDroppedProjectFile([
        "C:\\Projects\\a.qone",
        "C:\\Projects\\b.qone",
      ]),
    ).toEqual({
      kind: "valid",
      path: "C:\\Projects\\a.qone",
      filename: "a.qone",
      totalCount: 2,
      qoneCount: 2,
    });
  });

  it("returns invalid when dropped files contain no .qone project", () => {
    expect(
      resolveDroppedProjectFile([
        "/Users/ashton/drawing.pdf",
        "/Users/ashton/notes.txt",
      ]),
    ).toEqual({
      kind: "invalid",
      totalCount: 2,
      firstFilename: "drawing.pdf",
    });
  });
});

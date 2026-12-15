import { describe, expect, it } from "vitest";
import { buildWorkspaceStateKey } from "../workspaceStateKey";

describe("buildWorkspaceStateKey", () => {
  it("isolates local projects from remote server projects", () => {
    expect(buildWorkspaceStateKey({ projectId: "proj-1" })).toBe("local:proj-1");
    expect(
      buildWorkspaceStateKey({
        projectId: "proj-1",
        remoteServerFingerprint: "SHA256:abc",
      }),
    ).toBe("remote:SHA256:abc:proj-1");
  });
});

import { describe, expect, it } from "vitest";
import {
  buildDetachedWindowLabel,
  isDetachableModule,
  parseDetachedWindowContext,
  resolveModuleNavigationTarget,
} from "../detachedModules";

describe("detachedModules", () => {
  it("recognizes all four detachable modules and rejects invalid values", () => {
    expect(isDetachableModule("project")).toBe(true);
    expect(isDetachableModule("drawing")).toBe(true);
    expect(isDetachableModule("annotations")).toBe(false);
    expect(isDetachableModule("metrology")).toBe(true);
    expect(isDetachableModule("measurement")).toBe(true);
    expect(isDetachableModule("unknown")).toBe(false);
    expect(isDetachableModule(null)).toBe(false);
  });

  it("parses detached window context from URL query", () => {
    expect(
      parseDetachedWindowContext("?detachedModule=metrology&hostWindow=main"),
    ).toEqual({
      module: "metrology",
      hostWindowLabel: "main",
      tabId: null,
    });
    expect(
      parseDetachedWindowContext(
        "?detachedModule=measurement&hostWindow=main&tabId=measurement-tab-2",
      ),
    ).toEqual({
      module: "measurement",
      hostWindowLabel: "main",
      tabId: "measurement-tab-2",
    });
    expect(
      parseDetachedWindowContext("?detachedModule=project&hostWindow=main"),
    ).toEqual({
      module: "project",
      hostWindowLabel: "main",
      tabId: null,
    });
    expect(
      parseDetachedWindowContext("?detachedModule=invalid&hostWindow=main"),
    ).toBeNull();
    expect(parseDetachedWindowContext("?detachedModule=drawing")).toBeNull();
    expect(parseDetachedWindowContext("")).toBeNull();
  });

  it("builds deterministic child window labels", () => {
    expect(buildDetachedWindowLabel("main", "drawing")).toBe(
      "panel-main-drawing",
    );
    expect(buildDetachedWindowLabel("project-1", "measurement")).toBe(
      "panel-project-1-measurement",
    );
  });

  it("routes cross-module navigation to detached windows when open", () => {
    const detached = new Set<"drawing" | "metrology">(["drawing", "metrology"]);

    expect(
      resolveModuleNavigationTarget({
        currentWindow: "host",
        targetModule: "drawing",
        hostDetachedModules: detached,
      }),
    ).toBe("focus_detached");

    expect(
      resolveModuleNavigationTarget({
        currentWindow: "host",
        targetModule: "measurement",
        hostDetachedModules: detached,
      }),
    ).toBe("switch_local");

    expect(
      resolveModuleNavigationTarget({
        currentWindow: "detached",
        detachedModule: "metrology",
        targetModule: "drawing",
        hostDetachedModules: detached,
      }),
    ).toBe("relay_to_host");

    expect(
      resolveModuleNavigationTarget({
        currentWindow: "detached",
        detachedModule: "drawing",
        targetModule: "drawing",
        hostDetachedModules: detached,
      }),
    ).toBe("noop");
  });
});

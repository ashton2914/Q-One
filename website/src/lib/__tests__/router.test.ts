import { describe, expect, it } from "vitest";
import { buildHashRoute, parseHashRoute } from "../router";

describe("router", () => {
  it("defaults empty or unknown hashes to about", () => {
    expect(parseHashRoute("")).toEqual({ tab: "about" });
    expect(parseHashRoute("#")).toEqual({ tab: "about" });
    expect(parseHashRoute("#/")).toEqual({ tab: "about" });
    expect(parseHashRoute("#/unknown")).toEqual({ tab: "about" });
  });

  it("parses top-level product tabs", () => {
    expect(parseHashRoute("#/about")).toEqual({ tab: "about" });
    expect(parseHashRoute("#/desktop")).toEqual({ tab: "desktop" });
    expect(parseHashRoute("#/server")).toEqual({ tab: "server" });
    expect(parseHashRoute("#/sfc")).toEqual({ tab: "sfc" });
    expect(parseHashRoute("#/doc")).toEqual({ tab: "doc" });
  });

  it("parses nested doc slugs", () => {
    expect(parseHashRoute("#/doc/README.md")).toEqual({
      tab: "doc",
      docSlug: "README.md",
    });
    expect(parseHashRoute("#/doc/qone-server-deployment.md")).toEqual({
      tab: "doc",
      docSlug: "qone-server-deployment.md",
    });
    expect(parseHashRoute("#/doc/nested/guide.md")).toEqual({
      tab: "doc",
      docSlug: "nested/guide.md",
    });
  });

  it("builds canonical hash routes", () => {
    expect(buildHashRoute("about")).toBe("#/about");
    expect(buildHashRoute("desktop")).toBe("#/desktop");
    expect(buildHashRoute("server")).toBe("#/server");
    expect(buildHashRoute("sfc")).toBe("#/sfc");
    expect(buildHashRoute("doc")).toBe("#/doc");
    expect(buildHashRoute("doc", "qone-server-deployment.md")).toBe(
      "#/doc/qone-server-deployment.md",
    );
  });
});

import { describe, expect, it } from "vitest";
import {
  buildDocEntries,
  extractDocTitle,
  normalizeGuideSlug,
  resolveDocLink,
  rewriteDocHtml,
} from "../docs";

describe("docs", () => {
  it("normalizes glob paths into guide slugs", () => {
    expect(normalizeGuideSlug("../../docs/guide/README.md")).toBe("README.md");
    expect(
      normalizeGuideSlug("../../docs/guide/qone-server-deployment.md"),
    ).toBe("qone-server-deployment.md");
  });

  it("extracts titles from markdown or html headings", () => {
    expect(extractDocTitle("# Q-One Server — Deployment Guide\n", "qone-server-deployment.md")).toBe(
      "Q-One Server — Deployment Guide",
    );
    expect(extractDocTitle("<div><h1>Q-One Documentation</h1></div>", "README.md")).toBe(
      "Overview",
    );
  });

  it("builds sorted doc entries with README.md first", () => {
    const entries = buildDocEntries({
      "../../docs/guide/qone-server-deployment.md": "# Q-One Server — Deployment Guide",
      "../../docs/guide/README.md": "<h1>Q-One Documentation</h1>",
    });

    expect(entries.map((e) => e.slug)).toEqual([
      "README.md",
      "qone-server-deployment.md",
    ]);
    expect(entries[0].title).toBe("Overview");
    expect(entries[1].title).toBe("Q-One Server — Deployment Guide");
  });

  it("resolves internal guide links and external repo links", () => {
    const slugs = new Set(["README.md", "qone-server-deployment.md"]);

    expect(resolveDocLink("./qone-server-deployment.md", "README.md", slugs)).toEqual({
      href: "#/doc/qone-server-deployment.md",
      external: false,
    });

    expect(resolveDocLink("../../README.md", "qone-server-deployment.md", slugs)).toEqual({
      href: "https://github.com/ashton2914/Q-One/blob/dev/README.md",
      external: true,
    });

    expect(
      resolveDocLink("../../deploy/qone-server/install.sh", "qone-server-deployment.md", slugs),
    ).toEqual({
      href: "https://github.com/ashton2914/Q-One/blob/dev/deploy/qone-server/install.sh",
      external: true,
    });

    expect(resolveDocLink("https://example.com", "README.md", slugs)).toEqual({
      href: "https://example.com",
      external: true,
    });
  });

  it("rewrites anchor links and q-one-icon.svg image paths in html", () => {
    const slugs = new Set(["README.md", "qone-server-deployment.md"]);
    const input =
      '<img src="../../src-tauri/icons/q-one-icon.svg" alt="Q-One" />' +
      '<a href="./qone-server-deployment.md">Deploy</a>' +
      '<a href="../../README.md">Repo</a>';

    const output = rewriteDocHtml(input, "README.md", slugs, "/assets/q-one-desktop.svg");

    expect(output).toContain('src="/assets/q-one-desktop.svg"');
    expect(output).toContain('href="#/doc/qone-server-deployment.md"');
    expect(output).toContain(
      'href="https://github.com/ashton2914/Q-One/blob/dev/README.md" target="_blank" rel="noopener noreferrer"',
    );
  });
});

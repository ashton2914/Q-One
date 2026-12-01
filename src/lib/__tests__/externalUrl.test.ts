import { describe, expect, it, vi } from "vitest";
import {
  normalizeExternalUrl,
  openExternalUrlWithAdapter,
} from "../externalUrl";

describe("normalizeExternalUrl", () => {
  it("accepts and trims valid http and https URLs", () => {
    expect(
      normalizeExternalUrl("https://github.com/ashton2914/Q-One"),
    ).toBe("https://github.com/ashton2914/Q-One");
    expect(
      normalizeExternalUrl(
        "  https://github.com/ashton2914/Q-One/releases/download/v0.2.0/Q-One_0.2.0_aarch64.dmg  ",
      ),
    ).toBe(
      "https://github.com/ashton2914/Q-One/releases/download/v0.2.0/Q-One_0.2.0_aarch64.dmg",
    );
    expect(normalizeExternalUrl("http://example.com/a?b=1&c=2#frag")).toBe(
      "http://example.com/a?b=1&c=2#frag",
    );
    expect(normalizeExternalUrl("HTTPS://GITHUB.COM/ashton2914/Q-One")).toBe(
      "HTTPS://GITHUB.COM/ashton2914/Q-One",
    );
  });

  it("rejects empty strings, unsafe schemes, control chars, and missing hosts", () => {
    expect(() => normalizeExternalUrl("")).toThrow();
    expect(() => normalizeExternalUrl("   ")).toThrow();
    expect(() => normalizeExternalUrl("file:///etc/passwd")).toThrow();
    expect(() => normalizeExternalUrl("javascript:alert(1)")).toThrow();
    expect(() => normalizeExternalUrl("data:text/html,hi")).toThrow();
    expect(() => normalizeExternalUrl("https://github.com/a b")).toThrow();
    expect(() => normalizeExternalUrl("https://github.com/\nfoo")).toThrow();
    expect(() => normalizeExternalUrl("https://")).toThrow();
    expect(() => normalizeExternalUrl("https:///path-only")).toThrow();
  });
});

describe("openExternalUrlWithAdapter", () => {
  it("invokes Tauri open_external_url command when running in Tauri", async () => {
    const invokeTauri = vi.fn().mockResolvedValue(undefined);
    const openBrowser = vi.fn();

    await openExternalUrlWithAdapter(
      "  https://github.com/ashton2914/Q-One/releases/tag/v0.2.0  ",
      {
        isTauri: true,
        invokeTauri,
        openBrowser,
      },
    );

    expect(invokeTauri).toHaveBeenCalledTimes(1);
    expect(invokeTauri).toHaveBeenCalledWith(
      "https://github.com/ashton2914/Q-One/releases/tag/v0.2.0",
    );
    expect(openBrowser).not.toHaveBeenCalled();
  });

  it("falls back to browser opener outside Tauri runtime", async () => {
    const invokeTauri = vi.fn();
    const openBrowser = vi.fn();

    await openExternalUrlWithAdapter("https://github.com/ashton2914/Q-One", {
      isTauri: false,
      invokeTauri,
      openBrowser,
    });

    expect(invokeTauri).not.toHaveBeenCalled();
    expect(openBrowser).toHaveBeenCalledTimes(1);
    expect(openBrowser).toHaveBeenCalledWith(
      "https://github.com/ashton2914/Q-One",
    );
  });

  it("rejects invalid URLs before calling either adapter", async () => {
    const invokeTauri = vi.fn();
    const openBrowser = vi.fn();

    await expect(
      openExternalUrlWithAdapter("javascript:alert(1)", {
        isTauri: true,
        invokeTauri,
        openBrowser,
      }),
    ).rejects.toThrow();

    expect(invokeTauri).not.toHaveBeenCalled();
    expect(openBrowser).not.toHaveBeenCalled();
  });
});

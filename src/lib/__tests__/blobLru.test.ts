import { describe, expect, it } from "vitest";
import { ByteLruCache } from "../blobLru";

describe("ByteLruCache", () => {
  it("evicts least recently used entries when byte budget is exceeded", () => {
    const cache = new ByteLruCache(10);
    cache.set("a", new Uint8Array(4));
    cache.set("b", new Uint8Array(4));
    expect(cache.bytes).toBe(8);

    // Touch "a" so "b" is evicted next
    expect(cache.get("a")?.byteLength).toBe(4);
    cache.set("c", new Uint8Array(5));

    expect(cache.get("b")).toBeUndefined();
    expect(cache.get("a")?.byteLength).toBe(4);
    expect(cache.get("c")?.byteLength).toBe(5);
    expect(cache.bytes).toBe(9);
  });

  it("ignores entries larger than maxBytes without corrupting existing items", () => {
    const cache = new ByteLruCache(8);
    cache.set("small", new Uint8Array(4));
    cache.set("huge", new Uint8Array(12));
    expect(cache.get("small")?.byteLength).toBe(4);
    expect(cache.get("huge")).toBeUndefined();
  });
});

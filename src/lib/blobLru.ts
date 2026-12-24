/**
 * Byte-bounded in-memory LRU cache for lazily loaded PDF drawings and image assets.
 */
export class ByteLruCache {
  private readonly maxBytes: number;
  private totalBytes = 0;
  private readonly entries = new Map<string, Uint8Array>();

  constructor(maxBytes: number) {
    this.maxBytes = Math.max(0, maxBytes);
  }

  get size(): number {
    return this.entries.size;
  }

  get bytes(): number {
    return this.totalBytes;
  }

  get(key: string): Uint8Array | undefined {
    const existing = this.entries.get(key);
    if (!existing) return undefined;
    // Refresh recency
    this.entries.delete(key);
    this.entries.set(key, existing);
    return existing;
  }

  set(key: string, value: Uint8Array): void {
    const prev = this.entries.get(key);
    if (prev) {
      this.totalBytes -= prev.byteLength;
      this.entries.delete(key);
    }
    if (this.maxBytes <= 0 || value.byteLength > this.maxBytes) {
      return;
    }
    while (this.totalBytes + value.byteLength > this.maxBytes) {
      const oldestKey = this.entries.keys().next().value;
      if (oldestKey === undefined) break;
      const oldestVal = this.entries.get(oldestKey);
      this.entries.delete(oldestKey);
      if (oldestVal) {
        this.totalBytes -= oldestVal.byteLength;
      }
    }
    this.entries.set(key, value);
    this.totalBytes += value.byteLength;
  }

  delete(key: string): void {
    const prev = this.entries.get(key);
    if (prev) {
      this.totalBytes -= prev.byteLength;
      this.entries.delete(key);
    }
  }

  clear(): void {
    this.entries.clear();
    this.totalBytes = 0;
  }
}

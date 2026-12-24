export interface ExternalUrlAdapter {
  isTauri: boolean;
  invokeTauri: (url: string) => Promise<void>;
  openBrowser: (url: string) => void;
}

const CONTROL_OR_WHITESPACE_RE = /[\u0000-\u0020\u007f]/;

/**
 * Validates and trims an external HTTP(S) URL before handing it to the OS or browser.
 */
export function normalizeExternalUrl(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) {
    throw new Error("URL cannot be empty.");
  }
  if (CONTROL_OR_WHITESPACE_RE.test(trimmed)) {
    throw new Error("URL contains invalid whitespace or control characters.");
  }

  const lower = trimmed.toLowerCase();
  let rest: string;
  if (lower.startsWith("https://")) {
    rest = trimmed.slice(8);
  } else if (lower.startsWith("http://")) {
    rest = trimmed.slice(7);
  } else {
    throw new Error("Only http:// and https:// URLs are allowed.");
  }

  const host = rest.split(/[/?#]/, 1)[0] ?? "";
  if (!host) {
    throw new Error("URL must include a valid host.");
  }

  return trimmed;
}

export async function openExternalUrlWithAdapter(
  rawUrl: string,
  adapter: ExternalUrlAdapter,
): Promise<void> {
  const validated = normalizeExternalUrl(rawUrl);
  if (adapter.isTauri) {
    await adapter.invokeTauri(validated);
    return;
  }
  adapter.openBrowser(validated);
}

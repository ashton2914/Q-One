export type TabId = "about" | "desktop" | "server" | "sfc" | "doc";

export interface RouteState {
  tab: TabId;
  docSlug?: string;
}

const VALID_TABS = new Set<TabId>(["about", "desktop", "server", "sfc", "doc"]);

/**
 * Parse window.location.hash into a normalized RouteState.
 * Defaults to the "about" tab for empty or unknown hashes.
 */
export function parseHashRoute(hash: string): RouteState {
  const cleaned = hash.replace(/^#\/?/, "").trim();
  if (!cleaned) {
    return { tab: "about" };
  }

  const parts = cleaned.split("/").filter(Boolean);
  const head = parts[0]?.toLowerCase() as TabId | undefined;
  if (!head || !VALID_TABS.has(head)) {
    return { tab: "about" };
  }

  if (head === "doc") {
    const rest = parts.slice(1).join("/");
    return rest ? { tab: "doc", docSlug: decodeURIComponent(rest) } : { tab: "doc" };
  }

  return { tab: head };
}

/**
 * Build a canonical hash route string for navigation.
 */
export function buildHashRoute(tab: TabId, docSlug?: string): string {
  if (tab === "doc" && docSlug) {
    return `#/doc/${docSlug}`;
  }
  return `#/${tab}`;
}

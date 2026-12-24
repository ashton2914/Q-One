import { buildDocEntries } from "./docs";

const rawGuideFiles = import.meta.glob("../../../docs/guide/**/*.md", {
  query: "?raw",
  import: "default",
  eager: true,
}) as Record<string, string>;

export const GUIDE_ENTRIES = buildDocEntries(rawGuideFiles);
export const GUIDE_AVAILABLE_SLUGS = new Set(
  GUIDE_ENTRIES.map((entry) => entry.slug),
);

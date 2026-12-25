import { execFileSync } from "node:child_process";
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { compareReleaseTags, pickLatestRelease } from "./src/lib/releases";

interface MinimalAsset {
  name: string;
  browser_download_url: string;
}

interface MinimalRelease {
  tag_name: string;
  html_url: string;
  prerelease?: boolean;
  draft?: boolean;
  assets: MinimalAsset[];
}

function toMinimalRelease(raw: MinimalRelease | null): MinimalRelease | null {
  if (!raw?.tag_name) return null;
  return {
    tag_name: raw.tag_name,
    html_url:
      raw.html_url ??
      `https://github.com/ashton2914/Q-One/releases/tag/${raw.tag_name}`,
    prerelease: Boolean(raw.prerelease),
    draft: Boolean(raw.draft),
    assets: Array.isArray(raw.assets)
      ? raw.assets
          .filter((a) => /\.(dmg|msi|exe)$/i.test(a.name))
          .map((a) => ({
            name: a.name,
            browser_download_url: a.browser_download_url,
          }))
      : [],
  };
}

function readGitTagFallback(): {
  stable: MinimalRelease | null;
  prerelease: MinimalRelease | null;
} {
  try {
    const out = execFileSync(
      "git",
      ["--no-pager", "tag", "--sort=-v:refname"],
      { cwd: "..", encoding: "utf8" },
    );
    const tags = out
      .split(/\r?\n/)
      .map((t) => t.trim())
      .filter(Boolean);

    const stableTag =
      tags
        .filter((t) => /^v\d+\.\d+\.\d+$/.test(t))
        .sort((a, b) => compareReleaseTags(b, a))[0] ?? null;
    const prereleaseTag =
      tags
        .filter((t) => /^v\d+\.\d+\.\d+-.+$/.test(t))
        .sort((a, b) => compareReleaseTags(b, a))[0] ?? null;

    return {
      stable: stableTag
        ? {
            tag_name: stableTag,
            html_url: `https://github.com/ashton2914/Q-One/releases/tag/${stableTag}`,
            prerelease: false,
            draft: false,
            assets: [],
          }
        : null,
      prerelease: prereleaseTag
        ? {
            tag_name: prereleaseTag,
            html_url: `https://github.com/ashton2914/Q-One/releases/tag/${prereleaseTag}`,
            prerelease: true,
            draft: false,
            assets: [],
          }
        : null,
    };
  } catch {
    return { stable: null, prerelease: null };
  }
}

async function resolveBuildTimeReleases(): Promise<{
  stable: MinimalRelease | null;
  prerelease: MinimalRelease | null;
}> {
  const headers: Record<string, string> = {
    Accept: "application/vnd.github+json",
    "User-Agent": "Q-One-Website-Build",
  };
  if (process.env.GITHUB_TOKEN) {
    headers.Authorization = `Bearer ${process.env.GITHUB_TOKEN}`;
  }

  let stable: MinimalRelease | null = null;
  let prerelease: MinimalRelease | null = null;

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 3000);
    const [latestRes, listRes] = await Promise.allSettled([
      fetch("https://api.github.com/repos/ashton2914/Q-One/releases/latest", {
        headers,
        signal: controller.signal,
      }),
      fetch(
        "https://api.github.com/repos/ashton2914/Q-One/releases?per_page=20",
        {
          headers,
          signal: controller.signal,
        },
      ),
    ]);
    clearTimeout(timer);

    if (latestRes.status === "fulfilled" && latestRes.value.ok) {
      const json = (await latestRes.value.json()) as MinimalRelease;
      if (!json.draft && !json.prerelease) {
        stable = toMinimalRelease(json);
      }
    }

    if (listRes.status === "fulfilled" && listRes.value.ok) {
      const list = (await listRes.value.json()) as MinimalRelease[];
      if (Array.isArray(list)) {
        if (!stable) {
          stable = toMinimalRelease(
            pickLatestRelease(list, (r) => !r.draft && !r.prerelease),
          );
        }
        prerelease = toMinimalRelease(
          pickLatestRelease(list, (r) => !r.draft && Boolean(r.prerelease)),
        );
      }
    }
  } catch {
    // Fall back to git tags below
  }

  if (!stable || !prerelease) {
    const fallback = readGitTagFallback();
    stable = stable ?? fallback.stable;
    prerelease = prerelease ?? fallback.prerelease;
  }

  if (
    stable &&
    prerelease &&
    compareReleaseTags(prerelease.tag_name, stable.tag_name) <= 0
  ) {
    prerelease = null;
  }

  return { stable, prerelease };
}

export default defineConfig(async () => {
  const initialReleases = await resolveBuildTimeReleases();

  return {
    base: process.env.VITE_BASE_PATH ?? "./",
    plugins: [react(), tailwindcss()],
    define: {
      __INITIAL_RELEASES__: JSON.stringify(initialReleases),
    },
    server: {
      port: 5179,
      fs: {
        allow: [".."],
      },
    },
  };
});

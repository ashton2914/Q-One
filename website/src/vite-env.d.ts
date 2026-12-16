/// <reference types="vite/client" />

import type { GitHubRelease } from "./lib/releases";

declare global {
  const __INITIAL_RELEASES__: {
    stable: GitHubRelease | null;
    prerelease: GitHubRelease | null;
  };
}

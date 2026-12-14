import { invoke } from "@tauri-apps/api/core";
import { open, save } from "@tauri-apps/plugin-dialog";
import {
  DEFAULT_PDF_DISPLAY_SETTINGS,
  normalizePdfDisplaySettings,
  type PdfDisplaySettings,
} from "./pdfDisplay";
import {
  DEFAULT_MCP_SETTINGS,
  buildMcpEndpointUrl,
  isTauriRuntime,
  normalizeMcpSettings,
  type McpServerStatus,
  type McpSettings,
} from "./mcp";
import type { DrawingSortMode } from "./partTree";
import {
  DEFAULT_LANGUAGE_PREFERENCE,
  normalizeLanguagePreference,
  type LanguagePreference,
} from "./i18n";
import type {
  ImportedPdfPayload,
  OpenedProjectPayload,
  ProjectAssetEntry,
  ProjectData,
} from "../types/project";
import type { GithubReleaseItem } from "./releaseVersion";
import { openExternalUrlWithAdapter } from "./externalUrl";
import { DEFAULT_UI_ZOOM, normalizeUiZoom } from "./uiZoom";

export interface SavedServerConnection {
  id: string;
  label: string;
  url: string;
  pinnedFingerprint?: string | null;
  lastUsername?: string | null;
}

export interface AppSettings {
  pdfDisplay: PdfDisplaySettings;
  drawingSortMode: DrawingSortMode;
  autoSaveEnabled: boolean;
  autoSaveDelaySeconds: number;
  receivePreReleases: boolean;
  language: LanguagePreference;
  uiZoom: number;
  mcp: McpSettings;
  savedServers: SavedServerConnection[];
}

function normalizeSavedServers(value: unknown): SavedServerConnection[] {
  if (!Array.isArray(value)) return [];
  return value
    .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === "object"))
    .map((item) => ({
      id: typeof item.id === "string" ? item.id : "",
      label: typeof item.label === "string" ? item.label : "",
      url: typeof item.url === "string" ? item.url : "",
      pinnedFingerprint:
        typeof item.pinnedFingerprint === "string" ? item.pinnedFingerprint : null,
      lastUsername: typeof item.lastUsername === "string" ? item.lastUsername : null,
    }))
    .filter((item) => item.id && item.url);
}

function normalizeDrawingSortMode(value: unknown): DrawingSortMode {
  if (value === "alpha_asc" || value === "alpha_desc" || value === "custom") {
    return value;
  }
  return "custom";
}

function normalizeAutoSaveDelaySeconds(value: unknown): number {
  const num = typeof value === "number" ? Math.round(value) : 5;
  if (!Number.isFinite(num)) return 5;
  return Math.max(1, Math.min(300, num));
}

const LOCAL_SETTINGS_STORAGE_KEY = "qone.appSettings.v1";

interface RawImportedPdfPayload {
  drawingId: string;
  filename: string;
  pdfBytes: number[];
}

interface RawOpenedProjectPayload {
  project: ProjectData;
  activeDrawingId: string | null;
  pdfBytes: number[] | null;
  isEncrypted?: boolean;
}

export async function pickPdfFile(
  options?: { title?: string; filterName?: string },
): Promise<string | null> {
  const selected = await open({
    title: options?.title ?? "Open PDF Drawing",
    multiple: false,
    directory: false,
    filters: [{ name: options?.filterName ?? "PDF Drawing", extensions: ["pdf"] }],
  });
  return typeof selected === "string" ? selected : null;
}

export async function pickOpenProjectFile(
  options?: { title?: string; filterName?: string },
): Promise<string | null> {
  const selected = await open({
    title: options?.title ?? "Open Q-One Project",
    multiple: false,
    directory: false,
    filters: [{ name: options?.filterName ?? "Q-One Project", extensions: ["qone"] }],
  });
  return typeof selected === "string" ? selected : null;
}

export async function pickSaveProjectFile(
  defaultName: string,
  options?: { title?: string; filterName?: string },
): Promise<string | null> {
  const safeBase = defaultName.trim() || "project";
  const defaultPath = safeBase.toLowerCase().endsWith(".qone")
    ? safeBase
    : `${safeBase}.qone`;
  const selected = await save({
    title: options?.title ?? "Save Q-One Project",
    defaultPath,
    filters: [{ name: options?.filterName ?? "Q-One Project", extensions: ["qone"] }],
  });
  if (!selected) return null;
  return selected.toLowerCase().endsWith(".qone")
    ? selected
    : `${selected}.qone`;
}

export async function importPdf(path: string): Promise<ImportedPdfPayload> {
  const raw = await invoke<RawImportedPdfPayload>("import_pdf", { path });
  return {
    drawingId: raw.drawingId,
    filename: raw.filename,
    pdfBytes: new Uint8Array(raw.pdfBytes),
  };
}

const fallbackDrawingMemory = new Map<string, Uint8Array>();

export function setRemoteCachedDrawingBytes(drawingId: string, bytes: Uint8Array): void {
  fallbackDrawingMemory.set(drawingId, bytes);
}

export function setRemoteCachedAssetBytes(assetId: string, bytes: Uint8Array): void {
  fallbackAssetMemory.set(assetId, bytes);
}

export function clearRemoteCachedBlobs(): void {
  fallbackDrawingMemory.clear();
  fallbackAssetMemory.clear();
}

const FALLBACK_SERVER_TOKEN_PREFIX = "qone.serverSessionToken.";

export async function saveServerSessionToken(
  serverId: string,
  token: string,
): Promise<void> {
  if (!isTauriRuntime()) {
    try {
      window.sessionStorage.setItem(`${FALLBACK_SERVER_TOKEN_PREFIX}${serverId}`, token);
    } catch {
      // ignore storage failure
    }
    return;
  }
  await invoke<void>("save_server_session_token", { serverId, token });
}

export async function loadServerSessionToken(serverId: string): Promise<string | null> {
  if (!isTauriRuntime()) {
    try {
      return window.sessionStorage.getItem(`${FALLBACK_SERVER_TOKEN_PREFIX}${serverId}`);
    } catch {
      return null;
    }
  }
  return invoke<string | null>("load_server_session_token", { serverId });
}

export async function deleteServerSessionToken(serverId: string): Promise<void> {
  if (!isTauriRuntime()) {
    try {
      window.sessionStorage.removeItem(`${FALLBACK_SERVER_TOKEN_PREFIX}${serverId}`);
    } catch {
      // ignore storage failure
    }
    return;
  }
  await invoke<void>("delete_server_session_token", { serverId });
}

export async function getDrawingBytes(drawingId: string): Promise<Uint8Array> {
  const remoteCached = fallbackDrawingMemory.get(drawingId);
  if (remoteCached) {
    return remoteCached;
  }
  const raw = await invoke<number[]>("get_drawing_bytes", { drawingId });
  return new Uint8Array(raw);
}

export async function removeDrawingBytes(drawingId: string): Promise<void> {
  await invoke<void>("remove_drawing_bytes", { drawingId });
}

export async function clearDrawings(): Promise<void> {
  await invoke<void>("clear_drawings");
}

const fallbackAssetMemory = new Map<string, Uint8Array>();

function inferImageExtension(mimeType: string, filename: string): string {
  const mime = mimeType.trim().toLowerCase();
  if (mime === "image/png") return "png";
  if (mime === "image/jpeg" || mime === "image/jpg") return "jpg";
  if (mime === "image/webp") return "webp";
  if (mime === "image/gif") return "gif";
  const lower = filename.trim().toLowerCase();
  if (lower.endsWith(".jpg") || lower.endsWith(".jpeg")) return "jpg";
  if (lower.endsWith(".webp")) return "webp";
  if (lower.endsWith(".gif")) return "gif";
  return "png";
}

export async function pickImageFile(
  options?: { title?: string; filterName?: string },
): Promise<string | null> {
  const selected = await open({
    title: options?.title ?? "Select Image",
    multiple: false,
    directory: false,
    filters: [
      {
        name: options?.filterName ?? "Images",
        extensions: ["png", "jpg", "jpeg", "webp", "gif"],
      },
    ],
  });
  return typeof selected === "string" ? selected : null;
}

export async function importProjectAssetBytes(params: {
  filename: string;
  mimeType: string;
  bytes: Uint8Array;
}): Promise<ProjectAssetEntry> {
  if (!isTauriRuntime()) {
    const ext = inferImageExtension(params.mimeType, params.filename);
    const id = `asset-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    fallbackAssetMemory.set(id, params.bytes);
    return {
      id,
      filename: params.filename || `image.${ext}`,
      mimeType: params.mimeType || "image/png",
      archivePath: `assets/${id}.${ext}`,
    };
  }
  return await invoke<ProjectAssetEntry>("import_project_asset_bytes", {
    filename: params.filename,
    mimeType: params.mimeType,
    bytes: Array.from(params.bytes),
  });
}

export async function getProjectAssetBytes(assetId: string): Promise<Uint8Array> {
  const remoteCached = fallbackAssetMemory.get(assetId);
  if (remoteCached) {
    return remoteCached;
  }
  if (!isTauriRuntime()) {
    throw new Error(`Asset '${assetId}' is not loaded in memory.`);
  }
  const raw = await invoke<number[]>("get_project_asset_bytes", { assetId });
  return new Uint8Array(raw);
}

export async function removeProjectAssetBytes(assetId: string): Promise<void> {
  if (!isTauriRuntime()) {
    fallbackAssetMemory.delete(assetId);
    return;
  }
  await invoke<void>("remove_project_asset_bytes", { assetId });
}

export async function clearProjectAssets(): Promise<void> {
  if (!isTauriRuntime()) {
    fallbackAssetMemory.clear();
    return;
  }
  await invoke<void>("clear_project_assets");
}

export async function saveProject(
  path: string,
  project: ProjectData,
): Promise<void> {
  await invoke<void>("save_project", { path, project });
}

export async function openProject(
  path: string,
  options?: { forceUnlock?: boolean; password?: string },
): Promise<OpenedProjectPayload> {
  const raw = await invoke<RawOpenedProjectPayload>("open_project", {
    path,
    forceUnlock: options?.forceUnlock ?? false,
    password: options?.password ?? null,
  });
  return {
    project: raw.project,
    activeDrawingId: raw.activeDrawingId,
    pdfBytes: raw.pdfBytes ? new Uint8Array(raw.pdfBytes) : null,
    isEncrypted: Boolean(raw.isEncrypted),
  };
}

export async function setProjectPassword(params: {
  path: string | null;
  currentPassword?: string;
  newPassword: string | null;
}): Promise<boolean> {
  return await invoke<boolean>("set_project_password", {
    path: params.path,
    currentPassword: params.currentPassword ?? null,
    newPassword: params.newPassword,
  });
}

export async function clearProjectPassword(): Promise<void> {
  await invoke<void>("clear_project_password");
}

export async function releaseProjectLock(): Promise<void> {
  await invoke<void>("release_project_lock");
}

export async function takeStartupProjectPath(): Promise<string | null> {
  try {
    const path = await invoke<string | null>("take_startup_project_path");
    return typeof path === "string" && path.trim().length > 0 ? path : null;
  } catch {
    return null;
  }
}

export async function loadAppSettings(): Promise<AppSettings> {
  try {
    const raw = await invoke<Partial<AppSettings>>("load_app_settings");
    return {
      pdfDisplay: normalizePdfDisplaySettings(raw?.pdfDisplay),
      drawingSortMode: normalizeDrawingSortMode(raw?.drawingSortMode),
      autoSaveEnabled: Boolean(raw?.autoSaveEnabled),
      autoSaveDelaySeconds: normalizeAutoSaveDelaySeconds(
        raw?.autoSaveDelaySeconds,
      ),
      receivePreReleases: Boolean(raw?.receivePreReleases),
      language: normalizeLanguagePreference(raw?.language),
      uiZoom: normalizeUiZoom(raw?.uiZoom),
      mcp: normalizeMcpSettings(raw?.mcp),
      savedServers: normalizeSavedServers(raw?.savedServers),
    };
  } catch {
    try {
      const stored = window.localStorage.getItem(LOCAL_SETTINGS_STORAGE_KEY);
      if (stored) {
        const parsed = JSON.parse(stored) as Partial<AppSettings>;
        return {
          pdfDisplay: normalizePdfDisplaySettings(parsed?.pdfDisplay),
          drawingSortMode: normalizeDrawingSortMode(parsed?.drawingSortMode),
          autoSaveEnabled: Boolean(parsed?.autoSaveEnabled),
          autoSaveDelaySeconds: normalizeAutoSaveDelaySeconds(
            parsed?.autoSaveDelaySeconds,
          ),
          receivePreReleases: Boolean(parsed?.receivePreReleases),
          language: normalizeLanguagePreference(parsed?.language),
          uiZoom: normalizeUiZoom(parsed?.uiZoom),
          mcp: normalizeMcpSettings(parsed?.mcp),
          savedServers: normalizeSavedServers(parsed?.savedServers),
        };
      }
    } catch {
      // Ignore storage failures
    }
    return {
      pdfDisplay: { ...DEFAULT_PDF_DISPLAY_SETTINGS },
      drawingSortMode: "custom",
      autoSaveEnabled: false,
      autoSaveDelaySeconds: 5,
      receivePreReleases: false,
      language: DEFAULT_LANGUAGE_PREFERENCE,
      uiZoom: DEFAULT_UI_ZOOM,
      mcp: { ...DEFAULT_MCP_SETTINGS },
      savedServers: [],
    };
  }
}

export async function saveAppSettings(
  patch: Partial<AppSettings>,
): Promise<void> {
  const existing = await loadAppSettings();
  const normalized: AppSettings = {
    pdfDisplay: patch.pdfDisplay
      ? normalizePdfDisplaySettings(patch.pdfDisplay)
      : existing.pdfDisplay,
    drawingSortMode:
      patch.drawingSortMode !== undefined
        ? normalizeDrawingSortMode(patch.drawingSortMode)
        : existing.drawingSortMode,
    autoSaveEnabled:
      patch.autoSaveEnabled !== undefined
        ? Boolean(patch.autoSaveEnabled)
        : existing.autoSaveEnabled,
    autoSaveDelaySeconds:
      patch.autoSaveDelaySeconds !== undefined
        ? normalizeAutoSaveDelaySeconds(patch.autoSaveDelaySeconds)
        : existing.autoSaveDelaySeconds,
    receivePreReleases:
      patch.receivePreReleases !== undefined
        ? Boolean(patch.receivePreReleases)
        : existing.receivePreReleases,
    language:
      patch.language !== undefined
        ? normalizeLanguagePreference(patch.language)
        : existing.language,
    uiZoom:
      patch.uiZoom !== undefined
        ? normalizeUiZoom(patch.uiZoom)
        : existing.uiZoom,
    mcp:
      patch.mcp !== undefined
        ? normalizeMcpSettings(patch.mcp)
        : existing.mcp,
    savedServers:
      patch.savedServers !== undefined
        ? normalizeSavedServers(patch.savedServers)
        : existing.savedServers,
  };
  try {
    await invoke<void>("save_app_settings", { settings: normalized });
  } catch {
    try {
      window.localStorage.setItem(
        LOCAL_SETTINGS_STORAGE_KEY,
        JSON.stringify(normalized),
      );
    } catch {
      // Ignore storage failures outside Tauri
    }
  }
}

export async function applyUiZoom(scaleFactor: number): Promise<number> {
  const normalized = normalizeUiZoom(scaleFactor);
  if (isTauriRuntime()) {
    try {
      return await invoke<number>("set_ui_zoom", { scaleFactor: normalized });
    } catch {
      return normalized;
    }
  }
  if (typeof document !== "undefined") {
    document.documentElement.style.zoom =
      normalized === DEFAULT_UI_ZOOM ? "" : String(normalized);
  }
  return normalized;
}

export async function syncMcpProjectState(
  project: ProjectData | null,
): Promise<void> {
  try {
    await invoke<void>("sync_mcp_project_state", { project });
  } catch {
    // Ignore outside Tauri runtime
  }
}

export async function getMcpStatus(): Promise<McpServerStatus> {
  try {
    return await invoke<McpServerStatus>("get_mcp_status");
  } catch {
    return {
      running: false,
      enabled: DEFAULT_MCP_SETTINGS.enabled,
      host: DEFAULT_MCP_SETTINGS.host,
      port: DEFAULT_MCP_SETTINGS.port,
      url: buildMcpEndpointUrl(
        DEFAULT_MCP_SETTINGS.host,
        DEFAULT_MCP_SETTINGS.port,
      ),
      authEnabled: false,
      lastError: null,
    };
  }
}

export async function applyMcpSettings(
  settings: McpSettings,
): Promise<McpServerStatus> {
  const normalized = normalizeMcpSettings(settings);
  if (!isTauriRuntime()) {
    await saveAppSettings({ mcp: normalized });
    return {
      running: false,
      enabled: normalized.enabled,
      host: normalized.host,
      port: normalized.port,
      url: buildMcpEndpointUrl(normalized.host, normalized.port),
      authEnabled: normalized.apiKey.length > 0,
      lastError: null,
    };
  }
  try {
    return await invoke<McpServerStatus>("apply_mcp_settings", {
      settings: normalized,
    });
  } catch (err) {
    return {
      running: false,
      enabled: normalized.enabled,
      host: normalized.host,
      port: normalized.port,
      url: buildMcpEndpointUrl(normalized.host, normalized.port),
      authEnabled: normalized.apiKey.length > 0,
      lastError: err instanceof Error ? err.message : String(err),
    };
  }
}

export async function completeMcpRenderRequest(payload: {
  requestId: string;
  pngBase64?: string;
  width?: number;
  height?: number;
  renderedMarkerCount?: number;
  renderedGrid?: boolean;
  error?: string;
}): Promise<void> {
  try {
    await invoke<void>("complete_mcp_render_request", { payload });
  } catch {
    // Ignore outside Tauri runtime
  }
}

const GITHUB_RELEASES_API =
  "https://api.github.com/repos/ashton2914/Q-One/releases?per_page=25";

export async function fetchGithubReleases(
  includePreReleases: boolean,
): Promise<GithubReleaseItem[]> {
  if (isTauriRuntime()) {
    const items = await invoke<GithubReleaseItem[]>("fetch_github_releases", {
      includePreReleases,
    });
    return Array.isArray(items) ? items : [];
  }

  const resp = await fetch(GITHUB_RELEASES_API, {
    headers: { Accept: "application/vnd.github+json" },
  });
  if (!resp.ok) {
    if (resp.status === 404) {
      return [];
    }
    throw new Error(`GitHub API returned HTTP ${resp.status}`);
  }
  const data = (await resp.json()) as GithubReleaseItem[];
  return Array.isArray(data) ? data : [];
}

export async function openExternalUrl(url: string): Promise<void> {
  await openExternalUrlWithAdapter(url, {
    isTauri: isTauriRuntime(),
    invokeTauri: (validated) =>
      invoke<void>("open_external_url", { url: validated }),
    openBrowser: (validated) => {
      window.open(validated, "_blank", "noopener,noreferrer");
    },
  });
}

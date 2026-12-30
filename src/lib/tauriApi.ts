import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { open, save } from "@tauri-apps/plugin-dialog";
import pkg from "../../package.json";
import { ByteLruCache } from "./blobLru";
import {
  DEFAULT_PDF_DISPLAY_SETTINGS,
  normalizePdfDisplaySettings,
  type PdfDisplaySettings,
} from "./pdfDisplay";
import {
  DEFAULT_GEOMETRY_DISPLAY_SETTINGS,
  normalizeGeometryDisplaySettings,
  type GeometryDisplaySettings,
} from "./geometryState";
import {
  DEFAULT_MCP_SETTINGS,
  buildMcpEndpointUrl,
  isTauriRuntime,
  normalizeMcpSettings,
  type McpCreatedAnnotsetPayload,
  type McpServerStatus,
  type McpSettings,
} from "./mcp";
export { isTauriRuntime };
import type { DrawingSortMode } from "./partTree";
import {
  DEFAULT_LANGUAGE_PREFERENCE,
  normalizeLanguagePreference,
  type LanguagePreference,
} from "./i18n";
import type {
  DrawingEntry,
  ImportedPdfPayload,
  Model3dAttachment,
  OpenedProjectPayload,
  ProjectAssetEntry,
  ProjectData,
  ProjectWorkspaceState,
} from "../types/project";
import {
  selectLatestGithubRelease,
  type GithubReleaseItem,
} from "./releaseVersion";
import {
  INITIAL_UPDATE_STATE,
  type UpdateStateSnapshot,
} from "./updateState";
import { openExternalUrlWithAdapter } from "./externalUrl";
import { DEFAULT_UI_ZOOM, normalizeUiZoom } from "./uiZoom";
import {
  normalizeRecentProjects,
  removeRecentProject,
  upsertRecentProject,
  type RecentProjectEntry,
} from "./recentProjects";
export type { RecentProjectEntry };

export interface SavedServerConnection {
  id: string;
  label: string;
  url: string;
  pinnedFingerprint?: string | null;
  lastUsername?: string | null;
}

export interface AppSettings {
  pdfDisplay: PdfDisplaySettings;
  geometryDisplay: GeometryDisplaySettings;
  drawingSortMode: DrawingSortMode;
  autoSaveEnabled: boolean;
  receivePreReleases: boolean;
  autoDownloadUpdates: boolean;
  language: LanguagePreference;
  uiZoom: number;
  mcp: McpSettings;
  savedServers: SavedServerConnection[];
  recentProjects: RecentProjectEntry[];
  preferHighPerformanceGpu: boolean;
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
    title: options?.title ?? "Open 2D Drawing (PDF / DXF)",
    multiple: false,
    directory: false,
    filters: [
      {
        name: options?.filterName ?? "2D Drawing (PDF / DXF)",
        extensions: ["pdf", "dxf"],
      },
    ],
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

export async function pickSaveImageFile(
  defaultName: string,
  options?: { title?: string; filterName?: string },
): Promise<string | null> {
  const safeBase = (defaultName.trim() || "figure").replace(/[/\\?%*:|"<>]/g, "_");
  const defaultPath = safeBase.toLowerCase().endsWith(".png")
    ? safeBase
    : `${safeBase}.png`;
  const selected = await save({
    title: options?.title ?? "Export Figure Image",
    defaultPath,
    filters: [{ name: options?.filterName ?? "PNG Image", extensions: ["png"] }],
  });
  if (!selected) return null;
  return selected.toLowerCase().endsWith(".png")
    ? selected
    : `${selected}.png`;
}

export async function exportBinaryFile(
  path: string,
  bytes: Uint8Array,
): Promise<void> {
  await invoke("export_binary_file", {
    path,
    bytes: Array.from(bytes),
  });
}

export async function importPdf(
  path: string,
  drawingId?: string,
): Promise<ImportedPdfPayload> {
  const raw = await invoke<RawImportedPdfPayload>("import_pdf", {
    path,
    drawingId: drawingId ?? null,
  });
  return {
    drawingId: raw.drawingId,
    filename: raw.filename,
    pdfBytes: new Uint8Array(raw.pdfBytes),
  };
}

export async function pickModel3dFile(): Promise<string | null> {
  const selected = await open({
    multiple: false,
    filters: [
      {
        name: "3D CAD & Mesh Models",
        extensions: [
          "step",
          "stp",
          "iges",
          "igs",
          "brep",
          "glb",
          "gltf",
          "obj",
          "stl",
          "3mf",
        ],
      },
    ],
  });
  return typeof selected === "string" ? selected : null;
}

export async function attachDrawingModel3d(
  drawingId: string,
  filePath: string,
  taskId?: string,
): Promise<Model3dAttachment> {
  return invoke<Model3dAttachment>("attach_drawing_model3d", {
    drawingId,
    filePath,
    taskId: taskId ?? null,
  });
}

export async function cancelGeometryTask(taskId: string): Promise<void> {
  await invoke("cancel_geometry_task", { taskId });
}

export async function removeDrawingModel3d(drawingId: string): Promise<void> {
  await invoke("remove_drawing_model3d", { drawingId });
}

export async function cacheDrawingModel3dBlob(
  drawingId: string,
  archivePath: string,
  sha256: string | undefined,
  bytes: Uint8Array,
): Promise<void> {
  await invoke("cache_drawing_model3d_blob", {
    drawingId,
    archivePath,
    sha256: sha256 ?? null,
    bytes: Array.from(bytes),
  });
}

export async function cacheDrawingModel3dQmeshBlob(
  drawingId: string,
  qmeshArchivePath: string,
  sha256: string | undefined,
  bytes: Uint8Array,
): Promise<void> {
  await invoke("cache_drawing_model3d_qmesh_blob", {
    drawingId,
    qmeshArchivePath,
    sha256: sha256 ?? null,
    bytes: Array.from(bytes),
  });
}

export async function loadDrawingModel3dQmesh(
  drawingId: string,
  archivePath: string,
  sha256?: string,
  qmeshArchivePath?: string | null,
): Promise<ArrayBuffer> {
  return invoke<ArrayBuffer>("load_drawing_model3d_qmesh", {
    drawingId,
    archivePath,
    sha256: sha256 ?? null,
    qmeshArchivePath: qmeshArchivePath ?? null,
  });
}

export async function loadDrawingModel3dRaw(
  drawingId: string,
  archivePath: string,
  sha256?: string,
): Promise<ArrayBuffer> {
  return invoke<ArrayBuffer>("load_drawing_model3d_raw", {
    drawingId,
    archivePath,
    sha256: sha256 ?? null,
  });
}

const remoteDrawingLru = new ByteLruCache(256 * 1024 * 1024);
const remoteAssetLru = new ByteLruCache(64 * 1024 * 1024);
const inflightBlobFetches = new Map<string, Promise<Uint8Array>>();

export interface RemoteBlobResolver {
  cacheNamespace: string;
  fetchBlob: (archivePath: string) => Promise<Uint8Array>;
  resolveDrawingPath: (drawingId: string) => string | null;
  resolveAssetPath: (assetId: string) => string | null;
}

let activeRemoteResolver: RemoteBlobResolver | null = null;

export function setRemoteBlobResolver(resolver: RemoteBlobResolver | null): void {
  activeRemoteResolver = resolver;
  if (!resolver) {
    inflightBlobFetches.clear();
  }
}

export function setRemoteCachedDrawingBytes(drawingId: string, bytes: Uint8Array): void {
  remoteDrawingLru.set(drawingId, bytes);
}

export function setRemoteCachedAssetBytes(assetId: string, bytes: Uint8Array): void {
  remoteAssetLru.set(assetId, bytes);
}

export function clearRemoteCachedBlobs(): void {
  activeRemoteResolver = null;
  remoteDrawingLru.clear();
  remoteAssetLru.clear();
  inflightBlobFetches.clear();
}

async function getDiskCachedBlob(cacheKey: string): Promise<Uint8Array | null> {
  if (!isTauriRuntime()) return null;
  try {
    const buf = await invoke<ArrayBuffer>("get_cached_blob", { cacheKey });
    if (buf && buf.byteLength > 0) {
      return new Uint8Array(buf);
    }
  } catch {
    // Ignore disk cache miss/error
  }
  return null;
}

function putDiskCachedBlob(cacheKey: string, bytes: Uint8Array): void {
  if (!isTauriRuntime() || bytes.byteLength === 0) return;
  void invoke<void>("put_cached_blob", bytes, {
    headers: { "x-cache-key": cacheKey },
  }).catch(() => undefined);
}

const FALLBACK_WORKSPACE_STATE_PREFIX = "qone.workspaceState.v1.";

export async function loadLocalWorkspaceState(
  projectKey: string,
): Promise<ProjectWorkspaceState | null> {
  if (!projectKey.trim()) return null;
  if (!isTauriRuntime()) {
    try {
      const raw = window.localStorage.getItem(
        `${FALLBACK_WORKSPACE_STATE_PREFIX}${projectKey}`,
      );
      return raw ? (JSON.parse(raw) as ProjectWorkspaceState) : null;
    } catch {
      return null;
    }
  }
  try {
    return await invoke<ProjectWorkspaceState | null>("load_workspace_state", {
      projectKey,
    });
  } catch {
    return null;
  }
}

export async function saveLocalWorkspaceState(
  projectKey: string,
  state: ProjectWorkspaceState,
): Promise<void> {
  if (!projectKey.trim()) return;
  if (!isTauriRuntime()) {
    try {
      window.localStorage.setItem(
        `${FALLBACK_WORKSPACE_STATE_PREFIX}${projectKey}`,
        JSON.stringify(state),
      );
    } catch {
      // ignore storage quota errors
    }
    return;
  }
  await invoke<void>("save_workspace_state", { projectKey, state }).catch(
    () => undefined,
  );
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
  const remoteCached = remoteDrawingLru.get(drawingId);
  if (remoteCached) {
    return remoteCached;
  }
  const resolver = activeRemoteResolver;
  if (resolver) {
    const archivePath = resolver.resolveDrawingPath(drawingId);
    if (!archivePath) {
      throw new Error(`Drawing '${drawingId}' has no archive path.`);
    }
    const inflightKey = `drw:${drawingId}`;
    const existing = inflightBlobFetches.get(inflightKey);
    if (existing) return existing;
    const task = (async () => {
      const diskKey = `${resolver.cacheNamespace}|${archivePath}`;
      const diskHit = await getDiskCachedBlob(diskKey);
      if (diskHit) {
        remoteDrawingLru.set(drawingId, diskHit);
        return diskHit;
      }
      const bytes = await resolver.fetchBlob(archivePath);
      remoteDrawingLru.set(drawingId, bytes);
      putDiskCachedBlob(diskKey, bytes);
      return bytes;
    })().finally(() => {
      inflightBlobFetches.delete(inflightKey);
    });
    inflightBlobFetches.set(inflightKey, task);
    return task;
  }
  const buf = await invoke<ArrayBuffer>("get_drawing_bytes", { drawingId });
  return new Uint8Array(buf);
}

export async function removeDrawingBytes(drawingId: string): Promise<void> {
  remoteDrawingLru.delete(drawingId);
  await invoke<void>("remove_drawing_bytes", { drawingId });
}

export async function clearDrawings(): Promise<void> {
  remoteDrawingLru.clear();
  remoteAssetLru.clear();
  await invoke<void>("clear_drawings");
}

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
    remoteAssetLru.set(id, params.bytes);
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
  const remoteCached = remoteAssetLru.get(assetId);
  if (remoteCached) {
    return remoteCached;
  }
  const resolver = activeRemoteResolver;
  if (resolver) {
    const archivePath = resolver.resolveAssetPath(assetId);
    if (!archivePath) {
      throw new Error(`Asset '${assetId}' has no archive path.`);
    }
    const inflightKey = `ast:${assetId}`;
    const existing = inflightBlobFetches.get(inflightKey);
    if (existing) return existing;
    const task = (async () => {
      const diskKey = `${resolver.cacheNamespace}|${archivePath}`;
      const diskHit = await getDiskCachedBlob(diskKey);
      if (diskHit) {
        remoteAssetLru.set(assetId, diskHit);
        return diskHit;
      }
      const bytes = await resolver.fetchBlob(archivePath);
      remoteAssetLru.set(assetId, bytes);
      putDiskCachedBlob(diskKey, bytes);
      return bytes;
    })().finally(() => {
      inflightBlobFetches.delete(inflightKey);
    });
    inflightBlobFetches.set(inflightKey, task);
    return task;
  }
  if (!isTauriRuntime()) {
    throw new Error(`Asset '${assetId}' is not loaded in memory.`);
  }
  const buf = await invoke<ArrayBuffer>("get_project_asset_bytes", { assetId });
  return new Uint8Array(buf);
}

export async function removeProjectAssetBytes(assetId: string): Promise<void> {
  remoteAssetLru.delete(assetId);
  if (!isTauriRuntime()) {
    return;
  }
  await invoke<void>("remove_project_asset_bytes", { assetId });
}

export async function clearProjectAssets(): Promise<void> {
  remoteAssetLru.clear();
  if (!isTauriRuntime()) {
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

export async function createNewWindow(): Promise<string | null> {
  if (!isTauriRuntime()) return null;
  return await invoke<string>("create_new_window");
}

export async function openProjectInNewWindow(path: string): Promise<string | null> {
  if (!isTauriRuntime()) return null;
  return await invoke<string>("open_project_in_new_window", { path });
}

export async function focusProjectWindowIfOpen(path: string): Promise<boolean> {
  if (!isTauriRuntime()) return false;
  try {
    return await invoke<boolean>("focus_project_window_if_open", { path });
  } catch {
    return false;
  }
}

export async function setWindowTitle(projectName: string | null): Promise<void> {
  if (!isTauriRuntime()) return;
  try {
    await invoke<void>("set_window_title", { projectName });
  } catch {
    // Ignore outside Tauri runtime
  }
}

export interface PersistedWindowBoundsPayload {
  x: number;
  y: number;
  width: number;
  height: number;
}

export async function openModuleWindow(params: {
  module: string;
  projectName?: string | null;
  moduleLabel?: string | null;
  tabId?: string | null;
  bounds?: PersistedWindowBoundsPayload | null;
}): Promise<string | null> {
  if (!isTauriRuntime()) return null;
  return await invoke<string>("open_module_window", {
    module: params.module,
    projectName: params.projectName ?? null,
    moduleLabel: params.moduleLabel ?? null,
    tabId: params.tabId ?? null,
    bounds: params.bounds ?? null,
  });
}

export async function openPartWindow(params: {
  partId: string;
  projectName?: string | null;
  partName?: string | null;
  bounds?: PersistedWindowBoundsPayload | null;
}): Promise<string | null> {
  if (!isTauriRuntime()) return null;
  return await invoke<string>("open_part_window", {
    partId: params.partId,
    projectName: params.projectName ?? null,
    partName: params.partName ?? null,
    bounds: params.bounds ?? null,
  });
}

export async function getProjectWindowBounds(): Promise<
  Record<string, PersistedWindowBoundsPayload>
> {
  if (!isTauriRuntime()) return {};
  try {
    return await invoke<Record<string, PersistedWindowBoundsPayload>>(
      "get_project_window_bounds",
    );
  } catch {
    return {};
  }
}

export async function applyWindowBounds(
  bounds: PersistedWindowBoundsPayload,
): Promise<void> {
  if (!isTauriRuntime()) return;
  try {
    await invoke<void>("apply_window_bounds", { bounds });
  } catch {
    // Ignore outside Tauri runtime
  }
}

export async function closeModuleWindow(
  module: string,
  tabId?: string | null,
): Promise<void> {
  if (!isTauriRuntime()) return;
  try {
    await invoke<void>("close_module_window", {
      module,
      tabId: tabId ?? null,
    });
  } catch {
    // Ignore outside Tauri runtime
  }
}

export async function focusWindowByLabel(label: string): Promise<void> {
  if (!isTauriRuntime()) return;
  try {
    await invoke<void>("focus_window_by_label", { label });
  } catch {
    // Ignore outside Tauri runtime
  }
}

export async function closeAllDetachedWindows(): Promise<void> {
  if (!isTauriRuntime()) return;
  try {
    await invoke<void>("close_all_detached_windows");
  } catch {
    // Ignore outside Tauri runtime
  }
}

export async function focusHostWindow(): Promise<void> {
  if (!isTauriRuntime()) return;
  try {
    await invoke<void>("focus_host_window");
  } catch {
    // Ignore outside Tauri runtime
  }
}

export async function relayWindowMessage(
  targetLabel: string,
  eventName: string,
  payload: unknown,
): Promise<void> {
  if (!isTauriRuntime()) return;
  try {
    await invoke<void>("relay_window_message", {
      targetLabel,
      eventName,
      payload,
    });
  } catch {
    // Ignore if target window closed
  }
}

export async function loadAppSettings(): Promise<AppSettings> {
  try {
    const raw = await invoke<Partial<AppSettings>>("load_app_settings");
    return {
      pdfDisplay: normalizePdfDisplaySettings(raw?.pdfDisplay),
      geometryDisplay: normalizeGeometryDisplaySettings(raw?.geometryDisplay),
      drawingSortMode: normalizeDrawingSortMode(raw?.drawingSortMode),
      autoSaveEnabled: Boolean(raw?.autoSaveEnabled),
      receivePreReleases: Boolean(raw?.receivePreReleases),
      autoDownloadUpdates:
        raw?.autoDownloadUpdates !== undefined
          ? Boolean(raw.autoDownloadUpdates)
          : true,
      language: normalizeLanguagePreference(raw?.language),
      uiZoom: normalizeUiZoom(raw?.uiZoom),
      mcp: normalizeMcpSettings(raw?.mcp),
      savedServers: normalizeSavedServers(raw?.savedServers),
      recentProjects: normalizeRecentProjects(raw?.recentProjects),
      preferHighPerformanceGpu: Boolean(raw?.preferHighPerformanceGpu),
    };
  } catch {
    try {
      const stored = window.localStorage.getItem(LOCAL_SETTINGS_STORAGE_KEY);
      if (stored) {
        const parsed = JSON.parse(stored) as Partial<AppSettings>;
        return {
          pdfDisplay: normalizePdfDisplaySettings(parsed?.pdfDisplay),
          geometryDisplay: normalizeGeometryDisplaySettings(
            parsed?.geometryDisplay,
          ),
          drawingSortMode: normalizeDrawingSortMode(parsed?.drawingSortMode),
          autoSaveEnabled: Boolean(parsed?.autoSaveEnabled),
          receivePreReleases: Boolean(parsed?.receivePreReleases),
          autoDownloadUpdates:
            parsed?.autoDownloadUpdates !== undefined
              ? Boolean(parsed.autoDownloadUpdates)
              : true,
          language: normalizeLanguagePreference(parsed?.language),
          uiZoom: normalizeUiZoom(parsed?.uiZoom),
          mcp: normalizeMcpSettings(parsed?.mcp),
          savedServers: normalizeSavedServers(parsed?.savedServers),
          recentProjects: normalizeRecentProjects(parsed?.recentProjects),
          preferHighPerformanceGpu: Boolean(parsed?.preferHighPerformanceGpu),
        };
      }
    } catch {
      // Ignore storage failures
    }
    return {
      pdfDisplay: { ...DEFAULT_PDF_DISPLAY_SETTINGS },
      geometryDisplay: { ...DEFAULT_GEOMETRY_DISPLAY_SETTINGS },
      drawingSortMode: "custom",
      autoSaveEnabled: false,
      receivePreReleases: false,
      autoDownloadUpdates: true,
      language: DEFAULT_LANGUAGE_PREFERENCE,
      uiZoom: DEFAULT_UI_ZOOM,
      mcp: { ...DEFAULT_MCP_SETTINGS },
      savedServers: [],
      recentProjects: [],
      preferHighPerformanceGpu: false,
    };
  }
}

export async function checkFilesExist(
  paths: string[],
): Promise<Record<string, boolean>> {
  if (!isTauriRuntime() || paths.length === 0) return {};
  try {
    return await invoke<Record<string, boolean>>("check_files_exist", { paths });
  } catch {
    return {};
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
    geometryDisplay: patch.geometryDisplay
      ? normalizeGeometryDisplaySettings(patch.geometryDisplay)
      : existing.geometryDisplay,
    drawingSortMode:
      patch.drawingSortMode !== undefined
        ? normalizeDrawingSortMode(patch.drawingSortMode)
        : existing.drawingSortMode,
    autoSaveEnabled:
      patch.autoSaveEnabled !== undefined
        ? Boolean(patch.autoSaveEnabled)
        : existing.autoSaveEnabled,
    receivePreReleases:
      patch.receivePreReleases !== undefined
        ? Boolean(patch.receivePreReleases)
        : existing.receivePreReleases,
    autoDownloadUpdates:
      patch.autoDownloadUpdates !== undefined
        ? Boolean(patch.autoDownloadUpdates)
        : existing.autoDownloadUpdates,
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
    recentProjects:
      patch.recentProjects !== undefined
        ? normalizeRecentProjects(patch.recentProjects)
        : existing.recentProjects,
    preferHighPerformanceGpu:
      patch.preferHighPerformanceGpu !== undefined
        ? Boolean(patch.preferHighPerformanceGpu)
        : existing.preferHighPerformanceGpu,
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
  filePath?: string | null,
): Promise<McpCreatedAnnotsetPayload[]> {
  try {
    return await invoke<McpCreatedAnnotsetPayload[]>("sync_mcp_project_state", {
      project,
      filePath: filePath ?? null,
    });
  } catch {
    // Ignore outside Tauri runtime
    return [];
  }
}

export async function getPendingMcpAnnotsets(): Promise<
  McpCreatedAnnotsetPayload[]
> {
  try {
    return await invoke<McpCreatedAnnotsetPayload[]>(
      "get_pending_mcp_annotsets",
    );
  } catch {
    return [];
  }
}

export async function ackMcpAnnotsetCreated(payload: {
  ackedIds: string[];
  rejected?: Array<{ annotsetId: string; reason: string }>;
}): Promise<void> {
  try {
    await invoke<void>("ack_mcp_annotset_created", {
      payload: {
        ackedIds: payload.ackedIds,
        rejected: payload.rejected ?? [],
      },
    });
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

export interface EditPermissionInput {
  isMember: boolean;
  isProjectAdmin: boolean;
  isPartDrawingAdmin: boolean;
}

export interface DraftMutationResult {
  project: ProjectData;
  drawing: DrawingEntry;
}

export async function createBlankDraftDrawing(params: {
  project: ProjectData;
  partId?: string | null;
  version?: string | null;
  filename?: string | null;
  actor?: string | null;
  permission?: EditPermissionInput | null;
}): Promise<DraftMutationResult> {
  return invoke<DraftMutationResult>("create_blank_draft_drawing", {
    project: params.project,
    partId: params.partId ?? null,
    version: params.version ?? null,
    filename: params.filename ?? null,
    actor: params.actor ?? null,
    permission: params.permission ?? null,
  });
}

export async function cloneDrawingToDraft(params: {
  project: ProjectData;
  sourceDrawingId: string;
  version?: string | null;
  actor?: string | null;
  permission?: EditPermissionInput | null;
}): Promise<DraftMutationResult> {
  return invoke<DraftMutationResult>("clone_drawing_to_draft", {
    project: params.project,
    sourceDrawingId: params.sourceDrawingId,
    version: params.version ?? null,
    actor: params.actor ?? null,
    permission: params.permission ?? null,
  });
}

export async function promoteDraftToOfficial(params: {
  project: ProjectData;
  drawingId: string;
  version?: string | null;
  actor?: string | null;
  permission?: EditPermissionInput | null;
}): Promise<DraftMutationResult> {
  return invoke<DraftMutationResult>("promote_draft_to_official", {
    project: params.project,
    drawingId: params.drawingId,
    version: params.version ?? null,
    actor: params.actor ?? null,
    permission: params.permission ?? null,
  });
}

export async function ackCaptureDraftViewport(payload: {
  requestId: string;
  pngBase64?: string;
  width?: number;
  height?: number;
  mode?: string;
  error?: string;
}): Promise<void> {
  try {
    await invoke<void>("ack_capture_draft_viewport", { payload });
  } catch {
    // Ignore outside Tauri runtime
  }
}

export async function ackCloneDrawingToDraft(payload: {
  requestId: string;
  drawing?: DrawingEntry;
  error?: string;
}): Promise<void> {
  try {
    await invoke<void>("ack_clone_drawing_to_draft", { payload });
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

export const ANNOTSET_CLIPBOARD_CHANGED_EVENT =
  "qone://annotset-clipboard-changed";
export const ANNOTSET_CLIPBOARD_STORAGE_KEY = "qone:annotset-clipboard";

export async function setSharedAnnotsetClipboard(
  payload: unknown | null,
): Promise<void> {
  if (isTauriRuntime()) {
    await invoke<void>("set_annotset_clipboard", { payload });
    return;
  }
  try {
    if (payload === null) {
      window.localStorage.removeItem(ANNOTSET_CLIPBOARD_STORAGE_KEY);
    } else {
      window.localStorage.setItem(
        ANNOTSET_CLIPBOARD_STORAGE_KEY,
        JSON.stringify(payload),
      );
    }
  } catch {
    // Ignore storage quota/availability errors outside Tauri
  }
}

export async function getSharedAnnotsetClipboard(): Promise<unknown | null> {
  if (isTauriRuntime()) {
    try {
      return await invoke<unknown | null>("get_annotset_clipboard");
    } catch {
      return null;
    }
  }
  try {
    const raw = window.localStorage.getItem(ANNOTSET_CLIPBOARD_STORAGE_KEY);
    return raw ? (JSON.parse(raw) as unknown) : null;
  } catch {
    return null;
  }
}

export const UPDATE_STATE_EVENT = "qone://update-state";

export async function getUpdateState(): Promise<UpdateStateSnapshot> {
  if (isTauriRuntime()) {
    try {
      return await invoke<UpdateStateSnapshot>("get_update_state");
    } catch {
      return { ...INITIAL_UPDATE_STATE, currentVersion: pkg.version };
    }
  }
  return { ...INITIAL_UPDATE_STATE, currentVersion: pkg.version };
}

export async function checkForUpdates(options: {
  includePreReleases: boolean;
  autoDownload: boolean;
  silent: boolean;
}): Promise<UpdateStateSnapshot> {
  if (isTauriRuntime()) {
    return await invoke<UpdateStateSnapshot>("check_for_updates", {
      includePreReleases: options.includePreReleases,
      autoDownload: options.autoDownload,
      silent: options.silent,
    });
  }

  const list = await fetchGithubReleases(options.includePreReleases);
  const selected = selectLatestGithubRelease(
    list,
    pkg.version,
    options.includePreReleases,
  );
  return {
    ...INITIAL_UPDATE_STATE,
    status: selected.hasUpdate
      ? "available"
      : options.silent
        ? "idle"
        : "upToDate",
    currentVersion: selected.currentVersion,
    latestTag: selected.latestTag,
    latestVersion: selected.latestVersion,
    isPrerelease: selected.isPrerelease,
    releaseNotes: selected.releaseNotes,
    releaseUrl: selected.releaseUrl,
    publishedAt: selected.publishedAt,
    assets: selected.assets,
    canAutoInstall: false,
  };
}

export async function downloadAvailableUpdate(
  includePreReleases: boolean,
): Promise<UpdateStateSnapshot> {
  if (isTauriRuntime()) {
    return await invoke<UpdateStateSnapshot>("download_available_update", {
      includePreReleases,
    });
  }
  return checkForUpdates({
    includePreReleases,
    autoDownload: false,
    silent: false,
  });
}

export async function installDownloadedUpdate(): Promise<void> {
  if (isTauriRuntime()) {
    await invoke<void>("install_downloaded_update");
  }
}

export const RECENT_PROJECTS_UPDATED_EVENT = "qone://recent-projects-updated";

export async function upsertRecentProjectSetting(
  entry: RecentProjectEntry,
): Promise<RecentProjectEntry[]> {
  if (isTauriRuntime()) {
    try {
      const updated = await invoke<RecentProjectEntry[]>("upsert_recent_project", {
        entry,
      });
      return normalizeRecentProjects(updated);
    } catch {
      // Fallback to read-modify-write if command is unavailable
    }
  }
  const existing = await loadAppSettings();
  const next = upsertRecentProject(existing.recentProjects, entry);
  await saveAppSettings({ recentProjects: next });
  return next;
}

export async function removeRecentProjectSetting(
  id: string,
): Promise<RecentProjectEntry[]> {
  if (isTauriRuntime()) {
    try {
      const updated = await invoke<RecentProjectEntry[]>("remove_recent_project", {
        id,
      });
      return normalizeRecentProjects(updated);
    } catch {
      // Fallback to read-modify-write if command is unavailable
    }
  }
  const existing = await loadAppSettings();
  const next = removeRecentProject(existing.recentProjects, id);
  await saveAppSettings({ recentProjects: next });
  return next;
}

export async function subscribeRecentProjectsUpdated(
  callback: (entries: RecentProjectEntry[]) => void,
): Promise<() => void> {
  if (!isTauriRuntime()) {
    return () => {};
  }
  return await listen<RecentProjectEntry[]>(RECENT_PROJECTS_UPDATED_EVENT, (event) => {
    if (Array.isArray(event.payload)) {
      callback(normalizeRecentProjects(event.payload));
    }
  });
}

export async function subscribeUpdateState(
  callback: (snapshot: UpdateStateSnapshot) => void,
): Promise<() => void> {
  if (!isTauriRuntime()) {
    return () => {};
  }
  return await listen<UpdateStateSnapshot>(UPDATE_STATE_EVENT, (event) => {
    if (event.payload) {
      callback(event.payload);
    }
  });
}

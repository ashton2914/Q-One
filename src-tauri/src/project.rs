use crate::blob_cache::{
    BoundedByteLru, DiskBlobCache, DEFAULT_ASSET_RAM_CACHE_BYTES, DEFAULT_DRAWING_RAM_CACHE_BYTES,
};
use crate::project_lock::{
    acquire_project_lock, canonical_project_path, ActiveProjectLock,
};
pub use qone_core::archive::*;
pub use qone_core::model::*;
use serde::Serialize;
use std::collections::HashMap;
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};
use uuid::Uuid;

#[derive(Clone, Debug)]
pub struct OpenArchiveHandle {
    pub path: PathBuf,
    pub password: Option<String>,
    pub drawing_paths: HashMap<String, String>,
    pub asset_paths: HashMap<String, String>,
}

pub struct WindowProjectState {
    pub drawings: Arc<Mutex<HashMap<String, Vec<u8>>>>,
    pub assets: Arc<Mutex<HashMap<String, Vec<u8>>>>,
    pub dirty_model_paths: Arc<Mutex<HashMap<String, PathBuf>>>,
    pub draft_sources: Arc<Mutex<HashMap<String, Vec<u8>>>>,
    pub drawing_cache: Mutex<BoundedByteLru>,
    pub asset_cache: Mutex<BoundedByteLru>,
    pub open_archive: Mutex<Option<OpenArchiveHandle>>,
    pub active_lock: Mutex<Option<ActiveProjectLock>>,
    pub active_password: Mutex<Option<String>>,
    pub project_path: Mutex<Option<PathBuf>>,
}

impl Default for WindowProjectState {
    fn default() -> Self {
        Self {
            drawings: Arc::new(Mutex::new(HashMap::new())),
            assets: Arc::new(Mutex::new(HashMap::new())),
            dirty_model_paths: Arc::new(Mutex::new(HashMap::new())),
            draft_sources: Arc::new(Mutex::new(HashMap::new())),
            drawing_cache: Mutex::new(BoundedByteLru::new(DEFAULT_DRAWING_RAM_CACHE_BYTES)),
            asset_cache: Mutex::new(BoundedByteLru::new(DEFAULT_ASSET_RAM_CACHE_BYTES)),
            open_archive: Mutex::new(None),
            active_lock: Mutex::new(None),
            active_password: Mutex::new(None),
            project_path: Mutex::new(None),
        }
    }
}

impl WindowProjectState {
    pub fn release_active_lock(&self) {
        if let Ok(mut guard) = self.active_lock.lock() {
            if let Some(mut lock) = guard.take() {
                lock.release();
            }
        }
        self.set_project_path(None);
    }

    pub fn set_project_path(&self, path: Option<PathBuf>) {
        if let Ok(mut guard) = self.project_path.lock() {
            *guard = path;
        }
    }

    pub fn current_project_path(&self) -> Option<PathBuf> {
        self.project_path
            .lock()
            .ok()
            .and_then(|guard| guard.clone())
    }
}

pub type WindowStateMap = Arc<Mutex<HashMap<String, Arc<WindowProjectState>>>>;

#[derive(Default)]
pub struct AppState {
    windows: WindowStateMap,
    pub disk_cache: DiskBlobCache,
}

impl AppState {
    pub fn windows_map(&self) -> WindowStateMap {
        self.windows.clone()
    }

    pub fn window_state(&self, label: &str) -> Arc<WindowProjectState> {
        let mut guard = match self.windows.lock() {
            Ok(g) => g,
            Err(poisoned) => poisoned.into_inner(),
        };
        guard
            .entry(label.to_string())
            .or_insert_with(|| Arc::new(WindowProjectState::default()))
            .clone()
    }

    pub fn get_window_state(&self, label: &str) -> Option<Arc<WindowProjectState>> {
        let guard = match self.windows.lock() {
            Ok(g) => g,
            Err(poisoned) => poisoned.into_inner(),
        };
        guard.get(label).cloned()
    }

    pub fn remove_window(&self, label: &str) {
        let removed = {
            let mut guard = match self.windows.lock() {
                Ok(g) => g,
                Err(poisoned) => poisoned.into_inner(),
            };
            guard.remove(label)
        };
        if let Some(win_state) = removed {
            win_state.release_active_lock();
        }
    }

    pub fn release_all_locks(&self) {
        let states: Vec<Arc<WindowProjectState>> = {
            let guard = match self.windows.lock() {
                Ok(g) => g,
                Err(poisoned) => poisoned.into_inner(),
            };
            guard.values().cloned().collect()
        };
        for win_state in states {
            win_state.release_active_lock();
        }
    }

    pub fn find_window_by_project_path(&self, target: &Path) -> Option<String> {
        let target_canon = canonical_project_path(target);
        let guard = match self.windows.lock() {
            Ok(g) => g,
            Err(poisoned) => poisoned.into_inner(),
        };
        for (label, win_state) in guard.iter() {
            if win_state
                .current_project_path()
                .is_some_and(|p| p == target_canon)
            {
                return Some(label.clone());
            }
            if let Ok(lock_guard) = win_state.active_lock.lock() {
                if lock_guard
                    .as_ref()
                    .is_some_and(|lock| lock.project_path() == target_canon)
                {
                    return Some(label.clone());
                }
            }
        }
        None
    }

    pub fn window_has_project_path(&self, label: &str) -> bool {
        self.get_window_state(label)
            .is_some_and(|win_state| win_state.current_project_path().is_some())
    }
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ImportedPdfPayload {
    pub drawing_id: String,
    pub filename: String,
    pub pdf_bytes: Vec<u8>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct OpenedProjectPayload {
    pub project: ProjectData,
    pub active_drawing_id: Option<String>,
    pub pdf_bytes: Option<Vec<u8>>,
    pub is_encrypted: bool,
}


#[derive(Debug, Clone, serde::Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EditPermissionInput {
    pub is_member: bool,
    pub is_project_admin: bool,
    pub is_part_drawing_admin: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DraftMutationResult {
    pub project: ProjectData,
    pub drawing: DrawingEntry,
}

fn authorize_draft_edit(permission: Option<EditPermissionInput>) -> Result<(), String> {
    if let Some(perm) = permission {
        let ctx = qone_core::permissions::PermissionContext {
            is_member: perm.is_member,
            is_project_admin: perm.is_project_admin,
            is_part_drawing_admin: perm.is_part_drawing_admin,
            resource_role: None,
            is_locked: false,
        };
        qone_core::permissions::authorize(&ctx, qone_core::permissions::ProjectAction::EditDrawingFiles)
            .map_err(|e| e.to_string())?;
    }
    Ok(())
}

pub fn create_blank_draft_drawing_inner(
    project: &mut ProjectData,
    part_id: Option<&str>,
    version: Option<&str>,
    filename: Option<&str>,
    adapter_id: Option<&str>,
    entry_path: Option<&str>,
    actor: Option<&str>,
) -> Result<DrawingEntry, String> {
    if let Some(pid) = part_id.map(str::trim).filter(|s| !s.is_empty()) {
        if !project.parts.iter().any(|p| p.id == pid) {
            return Err(format!("Part '{pid}' not found in the project."));
        }
    }

    let now = crate::mcp::validation::current_iso_timestamp();
    let drawing_id = format!("drw-{}", Uuid::new_v4());
    let clean_version = version
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .unwrap_or("Draft")
        .to_string();
    let clean_filename = filename
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .unwrap_or("Draft Drawing")
        .to_string();

    let workspace = DraftWorkspace {
        adapter_id: adapter_id
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(str::to_string),
        entry_path: entry_path
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(str::to_string),
        ..Default::default()
    };

    let actor_opt = actor
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_string);

    let entry = DrawingEntry {
        id: drawing_id.clone(),
        version: clean_version,
        filename: clean_filename,
        archive_path: String::new(),
        page_count: 0,
        status: DrawingStatus::Draft,
        draft_workspace: Some(workspace),
        annotsets: Vec::new(),
        latest_annotset_id: None,
        model3d: None,
        created_by: actor_opt.clone(),
        created_at: Some(now.clone()),
        updated_by: actor_opt,
        updated_at: Some(now.clone()),
    };

    if let Some(pid) = part_id.map(str::trim).filter(|s| !s.is_empty()) {
        if let Some(part) = project.parts.iter_mut().find(|p| p.id == pid) {
            part.drawing_ids.push(drawing_id);
            part.updated_at = Some(now.clone());
            // Never update Part.latest_drawing_id for Draft drawings
        }
    }

    project.drawings.push(entry.clone());
    project.updated_at = now;
    Ok(entry)
}

#[tauri::command]
pub fn create_blank_draft_drawing(
    mut project: ProjectData,
    part_id: Option<String>,
    version: Option<String>,
    filename: Option<String>,
    actor: Option<String>,
    permission: Option<EditPermissionInput>,
) -> Result<DraftMutationResult, String> {
    authorize_draft_edit(permission)?;
    let drawing = create_blank_draft_drawing_inner(
        &mut project,
        part_id.as_deref(),
        version.as_deref(),
        filename.as_deref(),
        None,
        None,
        actor.as_deref(),
    )?;
    Ok(DraftMutationResult { project, drawing })
}

pub fn clone_drawing_to_draft_inner(
    project: &mut ProjectData,
    win_state: Option<&WindowProjectState>,
    source_drawing_id: &str,
    version: Option<&str>,
    actor: Option<&str>,
) -> Result<DrawingEntry, String> {
    let source = project
        .drawings
        .iter()
        .find(|d| d.id == source_drawing_id)
        .cloned()
        .ok_or_else(|| format!("Source drawing '{source_drawing_id}' not found."))?;

    let now = crate::mcp::validation::current_iso_timestamp();
    let draft_id = format!("drw-{}", Uuid::new_v4());
    let clean_version = version
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_string)
        .unwrap_or_else(|| format!("{} (Draft)", source.version));

    let (archive_path, page_count) = if !source.archive_path.trim().is_empty() {
        if let Some(ws) = win_state {
            let bytes = get_drawing_bytes_inner(&source.id, ws)?;
            let mut guard = ws
                .drawings
                .lock()
                .map_err(|_| "Internal state lock poisoned.".to_string())?;
            guard.insert(draft_id.clone(), bytes);
        }
        let ext = Path::new(&source.archive_path)
            .extension()
            .and_then(|e| e.to_str())
            .filter(|s| !s.is_empty())
            .unwrap_or("pdf");
        (format!("drawings/{draft_id}.{ext}"), source.page_count)
    } else {
        (String::new(), 0)
    };

    let cloned_model3d = if let Some(ref src_model) = source.model3d {
        let ext = Path::new(&src_model.archive_path)
            .extension()
            .and_then(|e| e.to_str())
            .filter(|s| !s.is_empty())
            .unwrap_or(src_model.format.as_str());
        let new_model_archive_path = if !src_model.archive_path.trim().is_empty() {
            if ext.is_empty() {
                format!("models/{draft_id}")
            } else {
                format!("models/{draft_id}.{ext}")
            }
        } else {
            String::new()
        };
        let new_qmesh_archive_path = src_model
            .qmesh_archive_path
            .as_ref()
            .filter(|p| !p.trim().is_empty())
            .map(|_| format!("models/{draft_id}.qmesh"));

        if let Some(ws) = win_state {
            let open_handle = ws
                .open_archive
                .lock()
                .map_err(|_| "Internal state lock poisoned.".to_string())?
                .clone();

            if !new_model_archive_path.is_empty() {
                let staged_src = {
                    let guard = ws
                        .dirty_model_paths
                        .lock()
                        .map_err(|_| "Internal state lock poisoned.".to_string())?;
                    guard
                        .get(&src_model.archive_path)
                        .or_else(|| guard.get(&source.id))
                        .cloned()
                };
                let dest_name = if ext.is_empty() {
                    format!("qone-clone-{draft_id}.bin")
                } else {
                    format!("qone-clone-{draft_id}.{ext}")
                };
                let dest_path = std::env::temp_dir().join(dest_name);
                if let Some(src_disk) = staged_src.filter(|p| p.is_file()) {
                    fs::copy(&src_disk, &dest_path).map_err(|e| {
                        format!("Failed to copy 3D model for draft clone: {e}")
                    })?;
                    let mut guard = ws
                        .dirty_model_paths
                        .lock()
                        .map_err(|_| "Internal state lock poisoned.".to_string())?;
                    guard.insert(new_model_archive_path.clone(), dest_path.clone());
                    guard.insert(draft_id.clone(), dest_path);
                } else if let Some(ref handle) = open_handle {
                    if let Ok(bytes) = read_qone_entry(
                        &handle.path,
                        handle.password.as_deref(),
                        &src_model.archive_path,
                    ) {
                        fs::write(&dest_path, &bytes).map_err(|e| {
                            format!("Failed to write cloned 3D model: {e}")
                        })?;
                        let mut guard = ws
                            .dirty_model_paths
                            .lock()
                            .map_err(|_| "Internal state lock poisoned.".to_string())?;
                        guard.insert(new_model_archive_path.clone(), dest_path.clone());
                        guard.insert(draft_id.clone(), dest_path);
                    }
                }
            }

            if let (Some(ref src_qmesh), Some(ref new_qmesh)) =
                (&src_model.qmesh_archive_path, &new_qmesh_archive_path)
            {
                let staged_qmesh = ws
                    .dirty_model_paths
                    .lock()
                    .map_err(|_| "Internal state lock poisoned.".to_string())?
                    .get(src_qmesh)
                    .cloned();
                let dest_qmesh =
                    std::env::temp_dir().join(format!("qone-clone-{draft_id}.qmesh"));
                if let Some(src_disk) = staged_qmesh.filter(|p| p.is_file()) {
                    fs::copy(&src_disk, &dest_qmesh).map_err(|e| {
                        format!("Failed to copy 3D qmesh for draft clone: {e}")
                    })?;
                    let mut guard = ws
                        .dirty_model_paths
                        .lock()
                        .map_err(|_| "Internal state lock poisoned.".to_string())?;
                    guard.insert(new_qmesh.clone(), dest_qmesh);
                } else if let Some(ref handle) = open_handle {
                    if let Ok(bytes) =
                        read_qone_entry(&handle.path, handle.password.as_deref(), src_qmesh)
                    {
                        fs::write(&dest_qmesh, &bytes).map_err(|e| {
                            format!("Failed to write cloned 3D qmesh: {e}")
                        })?;
                        let mut guard = ws
                            .dirty_model_paths
                            .lock()
                            .map_err(|_| "Internal state lock poisoned.".to_string())?;
                        guard.insert(new_qmesh.clone(), dest_qmesh);
                    }
                }
            }
        }

        let mut cloned = src_model.clone();
        cloned.archive_path = new_model_archive_path;
        cloned.qmesh_archive_path = new_qmesh_archive_path;
        Some(cloned)
    } else {
        None
    };

    let cloned_workspace = if let Some(ref src_ws) = source.draft_workspace {
        let mut cloned_ws = src_ws.clone();
        cloned_ws.read_only = None;
        let open_handle = if let Some(ws) = win_state {
            ws.open_archive
                .lock()
                .map_err(|_| "Internal state lock poisoned.".to_string())?
                .clone()
        } else {
            None
        };
        for src in &mut cloned_ws.sources {
            let old_archive_path = src.archive_path.clone();
            let rel = src.path.trim_start_matches('/');
            let new_archive_path = format!("drafts/{draft_id}/{rel}");
            validate_draft_archive_path(&new_archive_path)?;
            if let Some(ws) = win_state {
                let maybe_bytes = {
                    let guard = ws
                        .draft_sources
                        .lock()
                        .map_err(|_| "Internal state lock poisoned.".to_string())?;
                    guard.get(&old_archive_path).cloned()
                }
                .or_else(|| {
                    open_handle.as_ref().and_then(|handle| {
                        read_qone_entry(&handle.path, handle.password.as_deref(), &old_archive_path)
                            .ok()
                    })
                });
                if let Some(bytes) = maybe_bytes {
                    let mut guard = ws
                        .draft_sources
                        .lock()
                        .map_err(|_| "Internal state lock poisoned.".to_string())?;
                    guard.insert(new_archive_path.clone(), bytes);
                }
            }
            src.archive_path = new_archive_path;
        }
        Some(cloned_ws)
    } else {
        Some(DraftWorkspace::default())
    };

    let actor_opt = actor
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_string);

    let entry = DrawingEntry {
        id: draft_id.clone(),
        version: clean_version,
        filename: source.filename.clone(),
        archive_path,
        page_count,
        status: DrawingStatus::Draft,
        draft_workspace: cloned_workspace,
        annotsets: Vec::new(),
        latest_annotset_id: None,
        model3d: cloned_model3d,
        created_by: actor_opt.clone(),
        created_at: Some(now.clone()),
        updated_by: actor_opt,
        updated_at: Some(now.clone()),
    };

    for part in &mut project.parts {
        if part.drawing_ids.iter().any(|id| id == source_drawing_id) {
            part.drawing_ids.push(draft_id.clone());
            part.updated_at = Some(now.clone());
            // Never update Part.latest_drawing_id for Draft clones
        }
    }

    project.drawings.push(entry.clone());
    project.updated_at = now;
    Ok(entry)
}

#[tauri::command]
pub fn clone_drawing_to_draft(
    mut project: ProjectData,
    source_drawing_id: String,
    version: Option<String>,
    actor: Option<String>,
    permission: Option<EditPermissionInput>,
    window: tauri::WebviewWindow,
    state: tauri::State<'_, AppState>,
    registry: tauri::State<'_, crate::windows::WindowRegistry>,
) -> Result<DraftMutationResult, String> {
    authorize_draft_edit(permission)?;
    let win_state = state.window_state(&registry.owner_label_for(window.label()));
    let drawing = clone_drawing_to_draft_inner(
        &mut project,
        Some(&win_state),
        &source_drawing_id,
        version.as_deref(),
        actor.as_deref(),
    )?;
    Ok(DraftMutationResult { project, drawing })
}

pub fn promote_draft_to_official_inner(
    project: &mut ProjectData,
    drawing_id: &str,
    version: Option<&str>,
    actor: Option<&str>,
) -> Result<DrawingEntry, String> {
    let now = crate::mcp::validation::current_iso_timestamp();
    let actor_opt = actor
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_string);

    let (current_version, is_draft, has_pdf) = {
        let drawing = project
            .drawings
            .iter()
            .find(|d| d.id == drawing_id)
            .ok_or_else(|| format!("Drawing '{drawing_id}' not found."))?;
        (
            drawing.version.clone(),
            drawing.status == DrawingStatus::Draft,
            !drawing.archive_path.trim().is_empty() && drawing.page_count >= 1,
        )
    };

    if !is_draft {
        return Err(format!("Drawing '{drawing_id}' is already Official."));
    }
    if !has_pdf {
        return Err(format!(
            "Draft drawing '{drawing_id}' has no 2D PDF attached (page_count < 1). Attach a 2D PDF before promoting to Official."
        ));
    }

    let effective_version = version
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_string)
        .unwrap_or_else(|| current_version.trim().to_string());
    if effective_version.is_empty() {
        return Err(
            "A valid version number is required before promoting a draft to official.".to_string(),
        );
    }

    let owner_part_drawing_ids: Vec<String> = project
        .parts
        .iter()
        .find(|p| p.drawing_ids.iter().any(|id| id == drawing_id))
        .map(|p| p.drawing_ids.clone())
        .unwrap_or_default();
    let needle = effective_version.to_lowercase();
    let has_duplicate = project.drawings.iter().any(|d| {
        d.id != drawing_id
            && (owner_part_drawing_ids.is_empty()
                || owner_part_drawing_ids.iter().any(|pid| pid == &d.id))
            && d.version.trim().to_lowercase() == needle
    });
    if has_duplicate {
        return Err(format!(
            "Version '{effective_version}' already exists in this part."
        ));
    }

    let drawing = project
        .drawings
        .iter_mut()
        .find(|d| d.id == drawing_id)
        .ok_or_else(|| format!("Drawing '{drawing_id}' not found."))?;

    drawing.status = DrawingStatus::Official;
    if let Some(ref mut ws) = drawing.draft_workspace {
        ws.read_only = Some(true);
    }
    drawing.annotsets = vec![];
    drawing.latest_annotset_id = None;
    drawing.version = effective_version;
    if let Some(ref a) = actor_opt {
        drawing.updated_by = Some(a.clone());
    }
    drawing.updated_at = Some(now.clone());
    let updated_drawing = drawing.clone();

    for part in &mut project.parts {
        if part.drawing_ids.iter().any(|id| id == drawing_id) {
            part.latest_drawing_id = Some(drawing_id.to_string());
            part.updated_at = Some(now.clone());
        }
    }
    project.updated_at = now;
    Ok(updated_drawing)
}

#[tauri::command]
pub fn promote_draft_to_official(
    mut project: ProjectData,
    drawing_id: String,
    version: Option<String>,
    actor: Option<String>,
    permission: Option<EditPermissionInput>,
) -> Result<DraftMutationResult, String> {
    authorize_draft_edit(permission)?;
    let drawing = promote_draft_to_official_inner(
        &mut project,
        &drawing_id,
        version.as_deref(),
        actor.as_deref(),
    )?;
    Ok(DraftMutationResult { project, drawing })
}

fn encode_base64_standard(bytes: &[u8]) -> String {
    const TABLE: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    let mut out = String::with_capacity(((bytes.len() + 2) / 3) * 4);
    for chunk in bytes.chunks(3) {
        let b0 = chunk[0] as u32;
        let b1 = if chunk.len() > 1 { chunk[1] as u32 } else { 0 };
        let b2 = if chunk.len() > 2 { chunk[2] as u32 } else { 0 };
        let triple = (b0 << 16) | (b1 << 8) | b2;
        out.push(TABLE[((triple >> 18) & 0x3f) as usize] as char);
        out.push(TABLE[((triple >> 12) & 0x3f) as usize] as char);
        if chunk.len() > 1 {
            out.push(TABLE[((triple >> 6) & 0x3f) as usize] as char);
        } else {
            out.push('=');
        }
        if chunk.len() > 2 {
            out.push(TABLE[(triple & 0x3f) as usize] as char);
        } else {
            out.push('=');
        }
    }
    out
}

fn image_mime_for_path(path: &Path) -> Option<&'static str> {
    match path
        .extension()
        .and_then(|e| e.to_str())
        .map(|s| s.to_ascii_lowercase())
        .as_deref()
    {
        Some("png") => Some("image/png"),
        Some("jpg") | Some("jpeg") => Some("image/jpeg"),
        Some("webp") => Some("image/webp"),
        Some("gif") => Some("image/gif"),
        Some("bmp") => Some("image/bmp"),
        _ => None,
    }
}

pub fn embed_dxf_sidecar_images(dxf_bytes: &[u8], dxf_path: &Path) -> Vec<u8> {
    const MAX_IMAGE_BYTES: u64 = 20 * 1024 * 1024;
    let dxf_dir = match dxf_path.parent() {
        Some(p) if !p.as_os_str().is_empty() => p,
        _ => Path::new("."),
    };
    let text = String::from_utf8_lossy(dxf_bytes);
    if text.contains("QONE_EMBEDDED_IMAGE_START:") {
        return dxf_bytes.to_vec();
    }

    let lines: Vec<&str> = text.split('\n').collect();
    let mut image_refs: Vec<String> = Vec::new();
    let mut seen: std::collections::HashSet<String> = std::collections::HashSet::new();
    let mut i = 0;
    while i + 1 < lines.len() {
        let code = lines[i].trim();
        let val = lines[i + 1].trim();
        if code == "0" && val.eq_ignore_ascii_case("IMAGEDEF") {
            i += 2;
            while i + 1 < lines.len() {
                let c = lines[i].trim();
                let v = lines[i + 1].trim();
                if c == "0" {
                    break;
                }
                if c == "1" && !v.is_empty() {
                    let key = v.to_ascii_lowercase();
                    if seen.insert(key) {
                        image_refs.push(v.to_string());
                    }
                }
                i += 2;
            }
            continue;
        }
        i += 2;
    }

    if image_refs.is_empty() {
        return dxf_bytes.to_vec();
    }

    let mut appendix = String::new();
    for raw_ref in &image_refs {
        let direct = dxf_dir.join(raw_ref);
        let fallback_name = Path::new(raw_ref)
            .file_name()
            .and_then(|n| n.to_str())
            .unwrap_or(raw_ref.as_str());
        let resolved = if direct.is_file() {
            direct
        } else {
            let alt = dxf_dir.join(fallback_name);
            if alt.is_file() {
                alt
            } else {
                continue;
            }
        };
        let Some(mime) = image_mime_for_path(&resolved) else {
            continue;
        };
        let Ok(meta) = fs::metadata(&resolved) else {
            continue;
        };
        if meta.len() == 0 || meta.len() > MAX_IMAGE_BYTES {
            continue;
        }
        let Ok(img_bytes) = fs::read(&resolved) else {
            continue;
        };
        let basename_lower = resolved
            .file_name()
            .and_then(|n| n.to_str())
            .unwrap_or(fallback_name)
            .to_ascii_lowercase();
        let b64 = encode_base64_standard(&img_bytes);
        appendix.push_str(&format!(
            "999\nQONE_EMBEDDED_IMAGE_START:{basename_lower}:{mime}\n"
        ));
        for chunk in b64.as_bytes().chunks(1000) {
            if let Ok(s) = std::str::from_utf8(chunk) {
                appendix.push_str("999\nQONE_EMBEDDED_IMAGE_DATA:");
                appendix.push_str(s);
                appendix.push('\n');
            }
        }
        appendix.push_str("999\nQONE_EMBEDDED_IMAGE_END\n");
    }

    if appendix.is_empty() {
        return dxf_bytes.to_vec();
    }

    // Insert standard 999 comment pairs right before the trailing 0\nEOF
    let mut eof_byte_idx: Option<usize> = None;
    let mut offset = 0usize;
    let mut li = 0usize;
    while li + 1 < lines.len() {
        let l0 = lines[li];
        let l1 = lines[li + 1];
        if l0.trim() == "0" && l1.trim().eq_ignore_ascii_case("EOF") {
            eof_byte_idx = Some(offset);
        }
        offset += l0.len() + 1;
        li += 1;
    }

    let mut result = Vec::with_capacity(dxf_bytes.len() + appendix.len() + 1);
    if let Some(idx) = eof_byte_idx {
        result.extend_from_slice(&dxf_bytes[..idx]);
        if !result.ends_with(b"\n") {
            result.push(b'\n');
        }
        result.extend_from_slice(appendix.as_bytes());
        result.extend_from_slice(&dxf_bytes[idx..]);
    } else {
        result.extend_from_slice(dxf_bytes);
        if !result.ends_with(b"\n") {
            result.push(b'\n');
        }
        result.extend_from_slice(appendix.as_bytes());
    }
    result
}

#[tauri::command]
pub fn import_pdf(
    path: String,
    drawing_id: Option<String>,
    window: tauri::WebviewWindow,
    state: tauri::State<'_, AppState>,
    registry: tauri::State<'_, crate::windows::WindowRegistry>,
) -> Result<ImportedPdfPayload, String> {
    let win_state = state.window_state(&registry.owner_label_for(window.label()));
    let pdf_path = Path::new(&path);
    let raw_bytes = fs::read(pdf_path)
        .map_err(|e| format!("Failed to read 2D drawing '{}': {}", pdf_path.display(), e))?;
    validate_2d_drawing_bytes(&raw_bytes, &path)?;
    let is_dxf = path.trim().to_ascii_lowercase().ends_with(".dxf");
    let pdf_bytes = if is_dxf {
        embed_dxf_sidecar_images(&raw_bytes, pdf_path)
    } else {
        raw_bytes
    };

    let filename = pdf_path
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or("drawing.pdf")
        .to_string();
    let drawing_id = drawing_id
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_string)
        .unwrap_or_else(|| Uuid::new_v4().to_string());

    {
        let mut guard = win_state
            .drawings
            .lock()
            .map_err(|_| "Internal state lock poisoned.".to_string())?;
        guard.insert(drawing_id.clone(), pdf_bytes.clone());
    }
    if let Ok(mut cache) = win_state.drawing_cache.lock() {
        cache.remove(&drawing_id);
    }

    Ok(ImportedPdfPayload {
        drawing_id,
        filename,
        pdf_bytes,
    })
}

pub fn get_drawing_bytes_inner(
    drawing_id: &str,
    state: &WindowProjectState,
) -> Result<Vec<u8>, String> {
    {
        let guard = state
            .drawings
            .lock()
            .map_err(|_| "Internal state lock poisoned.".to_string())?;
        if let Some(bytes) = guard.get(drawing_id) {
            return Ok(bytes.clone());
        }
    }
    {
        let mut cache = state
            .drawing_cache
            .lock()
            .map_err(|_| "Internal state lock poisoned.".to_string())?;
        if let Some(bytes) = cache.get(drawing_id) {
            return Ok(bytes);
        }
    }
    let handle = {
        let guard = state
            .open_archive
            .lock()
            .map_err(|_| "Internal state lock poisoned.".to_string())?;
        guard.clone()
    };
    if let Some(h) = handle {
        if let Some(entry_path) = h.drawing_paths.get(drawing_id) {
            let bytes = read_qone_entry(&h.path, h.password.as_deref(), entry_path)
                .map_err(format_qone_open_error)?;
            validate_2d_drawing_bytes(&bytes, entry_path)?;
            if let Ok(mut cache) = state.drawing_cache.lock() {
                cache.insert(drawing_id.to_string(), bytes.clone());
            }
            return Ok(bytes);
        }
    }
    Err(format!("Drawing '{}' is not loaded in memory.", drawing_id))
}

#[tauri::command]
pub fn get_drawing_bytes(
    drawing_id: String,
    window: tauri::WebviewWindow,
    state: tauri::State<'_, AppState>,
    registry: tauri::State<'_, crate::windows::WindowRegistry>,
) -> Result<tauri::ipc::Response, String> {
    let win_state = state.window_state(&registry.owner_label_for(window.label()));
    let bytes = get_drawing_bytes_inner(&drawing_id, &win_state)?;
    Ok(tauri::ipc::Response::new(bytes))
}

#[tauri::command]
pub fn remove_drawing_bytes(
    drawing_id: String,
    window: tauri::WebviewWindow,
    state: tauri::State<'_, AppState>,
    registry: tauri::State<'_, crate::windows::WindowRegistry>,
) -> Result<(), String> {
    let win_state = state.window_state(&registry.owner_label_for(window.label()));
    if let Ok(mut guard) = win_state.drawings.lock() {
        guard.remove(&drawing_id);
    }
    if let Ok(mut cache) = win_state.drawing_cache.lock() {
        cache.remove(&drawing_id);
    }
    Ok(())
}

#[tauri::command]
pub fn clear_drawings(
    window: tauri::WebviewWindow,
    state: tauri::State<'_, AppState>,
    registry: tauri::State<'_, crate::windows::WindowRegistry>,
) -> Result<(), String> {
    let win_state = state.window_state(&registry.owner_label_for(window.label()));
    if let Ok(mut guard) = win_state.drawings.lock() {
        guard.clear();
    }
    if let Ok(mut cache) = win_state.drawing_cache.lock() {
        cache.clear();
    }
    if let Ok(mut guard) = win_state.assets.lock() {
        guard.clear();
    }
    if let Ok(mut cache) = win_state.asset_cache.lock() {
        cache.clear();
    }
    if let Ok(mut oa) = win_state.open_archive.lock() {
        *oa = None;
    }
    win_state.set_project_path(None);
    Ok(())
}

#[tauri::command]
pub fn import_project_asset_bytes(
    filename: String,
    mime_type: String,
    bytes: Vec<u8>,
    window: tauri::WebviewWindow,
    state: tauri::State<'_, AppState>,
    registry: tauri::State<'_, crate::windows::WindowRegistry>,
) -> Result<ProjectAssetEntry, String> {
    if bytes.is_empty() {
        return Err("Image asset cannot be empty.".to_string());
    }
    let win_state = state.window_state(&registry.owner_label_for(window.label()));
    let ext = asset_extension_for_mime(&mime_type, &filename)?;
    let asset_id = Uuid::new_v4().to_string();
    let archive_path = format!("assets/{}.{}", asset_id, ext);
    let normalized_filename = if filename.trim().is_empty() {
        format!("image.{}", ext)
    } else {
        filename.trim().to_string()
    };

    {
        let mut guard = win_state
            .assets
            .lock()
            .map_err(|_| "Internal state lock poisoned.".to_string())?;
        guard.insert(asset_id.clone(), bytes);
    }

    Ok(ProjectAssetEntry {
        id: asset_id,
        filename: normalized_filename,
        mime_type,
        archive_path,
    })
}

pub fn get_project_asset_bytes_inner(
    asset_id: &str,
    state: &WindowProjectState,
) -> Result<Vec<u8>, String> {
    {
        let guard = state
            .assets
            .lock()
            .map_err(|_| "Internal state lock poisoned.".to_string())?;
        if let Some(bytes) = guard.get(asset_id) {
            return Ok(bytes.clone());
        }
    }
    {
        let mut cache = state
            .asset_cache
            .lock()
            .map_err(|_| "Internal state lock poisoned.".to_string())?;
        if let Some(bytes) = cache.get(asset_id) {
            return Ok(bytes);
        }
    }
    let handle = {
        let guard = state
            .open_archive
            .lock()
            .map_err(|_| "Internal state lock poisoned.".to_string())?;
        guard.clone()
    };
    if let Some(h) = handle {
        if let Some(entry_path) = h.asset_paths.get(asset_id) {
            let bytes = read_qone_entry(&h.path, h.password.as_deref(), entry_path)
                .map_err(format_qone_open_error)?;
            if let Ok(mut cache) = state.asset_cache.lock() {
                cache.insert(asset_id.to_string(), bytes.clone());
            }
            return Ok(bytes);
        }
    }
    Err(format!("Asset '{}' is not loaded in memory.", asset_id))
}

#[tauri::command]
pub fn get_project_asset_bytes(
    asset_id: String,
    window: tauri::WebviewWindow,
    state: tauri::State<'_, AppState>,
    registry: tauri::State<'_, crate::windows::WindowRegistry>,
) -> Result<tauri::ipc::Response, String> {
    let win_state = state.window_state(&registry.owner_label_for(window.label()));
    let bytes = get_project_asset_bytes_inner(&asset_id, &win_state)?;
    Ok(tauri::ipc::Response::new(bytes))
}

#[tauri::command]
pub fn remove_project_asset_bytes(
    asset_id: String,
    window: tauri::WebviewWindow,
    state: tauri::State<'_, AppState>,
    registry: tauri::State<'_, crate::windows::WindowRegistry>,
) -> Result<(), String> {
    let win_state = state.window_state(&registry.owner_label_for(window.label()));
    if let Ok(mut guard) = win_state.assets.lock() {
        guard.remove(&asset_id);
    }
    if let Ok(mut cache) = win_state.asset_cache.lock() {
        cache.remove(&asset_id);
    }
    Ok(())
}

#[tauri::command]
pub fn clear_project_assets(
    window: tauri::WebviewWindow,
    state: tauri::State<'_, AppState>,
    registry: tauri::State<'_, crate::windows::WindowRegistry>,
) -> Result<(), String> {
    let win_state = state.window_state(&registry.owner_label_for(window.label()));
    if let Ok(mut guard) = win_state.assets.lock() {
        guard.clear();
    }
    if let Ok(mut cache) = win_state.asset_cache.lock() {
        cache.clear();
    }
    Ok(())
}

#[tauri::command]
pub fn release_project_lock(
    window: tauri::WebviewWindow,
    state: tauri::State<'_, AppState>,
    registry: tauri::State<'_, crate::windows::WindowRegistry>,
) -> Result<(), String> {
    let win_state = state.window_state(&registry.owner_label_for(window.label()));
    win_state.release_active_lock();
    Ok(())
}

pub fn save_project_inner(
    target_path: &Path,
    project: ProjectData,
    state: &WindowProjectState,
) -> Result<(), String> {
    let target_canon = canonical_project_path(target_path);

    let snapshot = {
        let guard = state
            .drawings
            .lock()
            .map_err(|_| "Internal state lock poisoned.".to_string())?;
        guard.clone()
    };

    let assets_snapshot = {
        let guard = state
            .assets
            .lock()
            .map_err(|_| "Internal state lock poisoned.".to_string())?;
        guard.clone()
    };

    let models_snapshot = {
        let guard = state
            .dirty_model_paths
            .lock()
            .map_err(|_| "Internal state lock poisoned.".to_string())?;
        guard.clone()
    };

    let draft_sources_snapshot = {
        let guard = state
            .draft_sources
            .lock()
            .map_err(|_| "Internal state lock poisoned.".to_string())?;
        guard.clone()
    };

    let mut lock_guard = state
        .active_lock
        .lock()
        .map_err(|_| "Internal state lock poisoned.".to_string())?;

    let active_password = {
        let guard = state
            .active_password
            .lock()
            .map_err(|_| "Internal state lock poisoned.".to_string())?;
        guard.clone()
    };

    let source_handle = {
        let guard = state
            .open_archive
            .lock()
            .map_err(|_| "Internal state lock poisoned.".to_string())?;
        guard.clone()
    };

    let already_holds_target = lock_guard
        .as_ref()
        .map(|lock| lock.project_path() == target_canon)
        .unwrap_or(false);

    if already_holds_target {
        if let Some(ref existing) = *lock_guard {
            existing.verify_ownership()?;
        }
        write_qone_atomic_streaming_with_models_and_drafts(
            target_path,
            source_handle
                .as_ref()
                .map(|h| (h.path.as_path(), h.password.as_deref())),
            &project,
            &snapshot,
            &assets_snapshot,
            &models_snapshot,
            &draft_sources_snapshot,
            active_password.as_deref(),
        )?;
    } else {
        // First Save of a new project or Save As to a different file:
        // acquire lock on target first so we never overwrite a project open elsewhere.
        let new_lock = acquire_project_lock(target_path, false)?;
        write_qone_atomic_streaming_with_models_and_drafts(
            target_path,
            source_handle
                .as_ref()
                .map(|h| (h.path.as_path(), h.password.as_deref())),
            &project,
            &snapshot,
            &assets_snapshot,
            &models_snapshot,
            &draft_sources_snapshot,
            active_password.as_deref(),
        )?;
        // Swap to the new lock (dropping and cleaning up the previous project's lock).
        *lock_guard = Some(new_lock);
    }

    // Update open_archive handle to the saved file and clear dirty blobs from RAM so memory stays bounded.
    {
        let drawing_paths = project
            .drawings
            .iter()
            .map(|d| (d.id.clone(), d.archive_path.clone()))
            .collect();
        let asset_paths = project
            .assets
            .iter()
            .map(|a| (a.id.clone(), a.archive_path.clone()))
            .collect();
        if let Ok(mut oa) = state.open_archive.lock() {
            *oa = Some(OpenArchiveHandle {
                path: target_path.to_path_buf(),
                password: active_password.clone(),
                drawing_paths,
                asset_paths,
            });
        }
        if let Ok(mut guard) = state.drawings.lock() {
            guard.clear();
        }
        if let Ok(mut cache) = state.drawing_cache.lock() {
            for id in snapshot.keys() {
                cache.remove(id);
            }
        }
        if let Ok(mut guard) = state.assets.lock() {
            guard.clear();
        }
        if let Ok(mut cache) = state.asset_cache.lock() {
            for id in assets_snapshot.keys() {
                cache.remove(id);
            }
        }
        if let Ok(mut guard) = state.dirty_model_paths.lock() {
            guard.clear();
        }
        if let Ok(mut guard) = state.draft_sources.lock() {
            guard.clear();
        }
    }
    state.set_project_path(Some(target_canon));

    Ok(())
}

#[tauri::command]
pub async fn save_project(
    path: String,
    project: ProjectData,
    window: tauri::WebviewWindow,
    state: tauri::State<'_, AppState>,
    registry: tauri::State<'_, crate::windows::WindowRegistry>,
) -> Result<(), String> {
    let win_state = state.window_state(&registry.owner_label_for(window.label()));
    tauri::async_runtime::spawn_blocking(move || {
        save_project_inner(Path::new(&path), project, &win_state)
    })
    .await
    .map_err(|e| format!("Failed to join save task: {e}"))?
}

fn format_qone_open_error(err: QoneOpenError) -> String {
    match err {
        QoneOpenError::PasswordRequired => format!("QONE_PASSWORD_REQUIRED: {err}"),
        QoneOpenError::WrongPassword => format!("QONE_WRONG_PASSWORD: {err}"),
        QoneOpenError::Other(msg) => msg,
    }
}

pub fn open_project_inner(
    target_path: &Path,
    force_unlock: Option<bool>,
    password: Option<String>,
    state: &WindowProjectState,
) -> Result<OpenedProjectPayload, String> {
    let target_canon = canonical_project_path(target_path);
    let force = force_unlock.unwrap_or(false);
    let normalized_pw = password.filter(|pw| !pw.trim().is_empty());

    let mut lock_guard = state
        .active_lock
        .lock()
        .map_err(|_| "Internal state lock poisoned.".to_string())?;

    let reuse_existing_lock = lock_guard
        .as_ref()
        .map(|lock| lock.project_path() == target_canon && lock.verify_ownership().is_ok())
        .unwrap_or(false);

    let acquired_new_lock = if reuse_existing_lock {
        None
    } else {
        Some(acquire_project_lock(target_path, force)?)
    };

    let format = inspect_qone_file(target_path)?;
    let is_encrypted = matches!(
        format,
        qone_core::crypto::QoneContainerFormat::Encrypted(_)
    );

    let (project, needs_migration) =
        read_qone_metadata_only(target_path, normalized_pw.as_deref())
            .map_err(format_qone_open_error)?;

    let effective_password = if is_encrypted { normalized_pw } else { None };
    if needs_migration {
        // Best-effort auto-migration of legacy keys on open, preserving encryption via streaming copy.
        let empty_map = HashMap::new();
        let _ = write_qone_atomic_streaming(
            target_path,
            Some((target_path, effective_password.as_deref())),
            &project,
            &empty_map,
            &empty_map,
            effective_password.as_deref(),
        );
    }
    let active_drawing_id = project.drawings.first().map(|d| d.id.clone());

    let drawing_paths = project
        .drawings
        .iter()
        .map(|d| (d.id.clone(), d.archive_path.clone()))
        .collect();
    let asset_paths = project
        .assets
        .iter()
        .map(|a| (a.id.clone(), a.archive_path.clone()))
        .collect();

    if let Ok(mut guard) = state.drawings.lock() {
        guard.clear();
    }
    if let Ok(mut guard) = state.assets.lock() {
        guard.clear();
    }
    if let Ok(mut guard) = state.dirty_model_paths.lock() {
        guard.clear();
    }
    if let Ok(mut cache) = state.drawing_cache.lock() {
        cache.clear();
    }
    if let Ok(mut cache) = state.asset_cache.lock() {
        cache.clear();
    }
    {
        let mut oa = state
            .open_archive
            .lock()
            .map_err(|_| "Internal state lock poisoned.".to_string())?;
        *oa = Some(OpenArchiveHandle {
            path: target_path.to_path_buf(),
            password: effective_password.clone(),
            drawing_paths,
            asset_paths,
        });
    }

    {
        let mut guard = state
            .active_password
            .lock()
            .map_err(|_| "Internal state lock poisoned.".to_string())?;
        *guard = effective_password;
    }

    if let Some(new_lock) = acquired_new_lock {
        *lock_guard = Some(new_lock);
    }
    state.set_project_path(Some(target_canon));

    Ok(OpenedProjectPayload {
        project,
        active_drawing_id,
        pdf_bytes: None,
        is_encrypted,
    })
}

#[tauri::command]
pub fn open_project(
    path: String,
    force_unlock: Option<bool>,
    password: Option<String>,
    window: tauri::WebviewWindow,
    state: tauri::State<'_, AppState>,
    registry: tauri::State<'_, crate::windows::WindowRegistry>,
) -> Result<OpenedProjectPayload, String> {
    let win_state = state.window_state(&registry.owner_label_for(window.label()));
    open_project_inner(Path::new(&path), force_unlock, password, &win_state)
}

pub fn set_project_password_inner(
    path: Option<&Path>,
    current_password: Option<&str>,
    new_password: Option<&str>,
    state: &WindowProjectState,
) -> Result<bool, String> {
    let normalized_new = match new_password {
        Some(pw) if pw.trim().is_empty() => {
            return Err("Project password cannot be empty.".to_string());
        }
        Some(pw) => Some(pw.to_string()),
        None => None,
    };

    let lock_guard = state
        .active_lock
        .lock()
        .map_err(|_| "Internal state lock poisoned.".to_string())?;

    if let Some(target_path) = path {
        let target_canon = canonical_project_path(target_path);
        if let Some(ref existing) = *lock_guard {
            if existing.project_path() == target_canon {
                existing.verify_ownership()?;
            }
        }
    }

    let mut pw_guard = state
        .active_password
        .lock()
        .map_err(|_| "Internal state lock poisoned.".to_string())?;

    if let Some(ref existing) = *pw_guard {
        if current_password != Some(existing.as_str()) {
            return Err("QONE_WRONG_PASSWORD: Incorrect current project password.".to_string());
        }
    }

    if let Some(target_path) = path {
        if target_path.exists() {
            rekey_qone_file(target_path, pw_guard.as_deref(), normalized_new.as_deref())
                .map_err(format_qone_open_error)?;
        }
    }

    let is_encrypted = normalized_new.is_some();
    if let Ok(mut oa) = state.open_archive.lock() {
        if let Some(ref mut handle) = *oa {
            if path.map(|p| p == handle.path).unwrap_or(true) {
                handle.password = normalized_new.clone();
            }
        }
    }
    *pw_guard = normalized_new;
    Ok(is_encrypted)
}

#[tauri::command]
pub fn set_project_password(
    path: Option<String>,
    current_password: Option<String>,
    new_password: Option<String>,
    window: tauri::WebviewWindow,
    state: tauri::State<'_, AppState>,
    registry: tauri::State<'_, crate::windows::WindowRegistry>,
) -> Result<bool, String> {
    let win_state = state.window_state(&registry.owner_label_for(window.label()));
    set_project_password_inner(
        path.as_deref().map(Path::new),
        current_password.as_deref(),
        new_password.as_deref(),
        &win_state,
    )
}

pub fn clear_project_password_inner(state: &WindowProjectState) -> Result<(), String> {
    let mut guard = state
        .active_password
        .lock()
        .map_err(|_| "Internal state lock poisoned.".to_string())?;
    *guard = None;
    Ok(())
}

#[tauri::command]
pub fn clear_project_password(
    window: tauri::WebviewWindow,
    state: tauri::State<'_, AppState>,
    registry: tauri::State<'_, crate::windows::WindowRegistry>,
) -> Result<(), String> {
    let win_state = state.window_state(&registry.owner_label_for(window.label()));
    clear_project_password_inner(&win_state)
}

#[tauri::command]
pub fn export_binary_file(path: String, bytes: Vec<u8>) -> Result<(), String> {
    std::fs::write(&path, &bytes).map_err(|e| format!("Failed to write file: {e}"))
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs::{self, File};
    use std::io::Write;
    use tempfile::tempdir;
    use zip::write::SimpleFileOptions;
    use zip::{CompressionMethod, ZipWriter};

    fn sample_pdf(tag: &str) -> Vec<u8> {
        format!("%PDF-1.7\n% {}\n1 0 obj << /Type /Catalog >> endobj\n%%EOF\n", tag).into_bytes()
    }

    fn sample_multi_drawing_project() -> (ProjectData, HashMap<String, Vec<u8>>) {
        let mut map = HashMap::new();
        map.insert("drw-1".to_string(), sample_pdf("ASM"));
        map.insert("drw-2".to_string(), sample_pdf("SUB"));

        let project = ProjectData {
            schema_version: CURRENT_SCHEMA_VERSION,
            project_id: "proj-1".to_string(),
            name: "C-Cover-Assembly".to_string(),
            created_at: "2026-11-25T07:00:00Z".to_string(),
            updated_at: "2026-11-25T07:15:00Z".to_string(),
            parts: vec![
                Part {
                    id: "part-1".to_string(),
                    parent_id: None,
                    name: "C-Cover Assembly".to_string(),
                    part_number: "M1292339".to_string(),
                    notes: String::new(),
                    drawing_ids: vec!["drw-1".to_string()],
                    latest_drawing_id: Some("drw-1".to_string()),
                    created_by: None,
                    created_at: None,
                    updated_by: None,
                    updated_at: None,
                },
                Part {
                    id: "part-2".to_string(),
                    parent_id: Some("part-1".to_string()),
                    name: "Metal C-Cover".to_string(),
                    part_number: "M1292340".to_string(),
                    notes: "CNC machined".to_string(),
                    drawing_ids: vec!["drw-2".to_string()],
                    latest_drawing_id: None,
                    created_by: None,
                    created_at: None,
                    updated_by: None,
                    updated_at: None,
                },
            ],
            drawings: vec![
                DrawingEntry {
                    id: "drw-1".to_string(),
                    version: "Rev B".to_string(),
                    filename: "c_cover_asm.pdf".to_string(),
                    archive_path: "drawings/drw-1.pdf".to_string(),
                    page_count: 10,
                    status: DrawingStatus::Official,
                    draft_workspace: None,
                    model3d: None,
                    annotsets: vec![
                        Annotset {
                            id: "rev-drw-1-1".to_string(),
                            name: "Rev 1".to_string(),
                            created_at: "2026-11-28T00:00:00Z".to_string(),
                            updated_at: Some("2026-11-28T00:30:00Z".to_string()),
                            created_by: None,
                            updated_by: None,
                            locked: true,
                            locked_at: Some("2026-11-28T00:45:00Z".to_string()),
                            review_results: HashMap::from([(
                                "dim-1".to_string(),
                                DimensionReviewEntry {
                                    dimension_id: "dim-1".to_string(),
                                    status: "flagged".to_string(),
                                    diffs: vec!["Nominal: 25.00 → 25.10".to_string()],
                                    flagged_snapshot: Some("{\"nominal\":\"25.00\"}".to_string()),
                                },
                            )]),
                            page_grids: vec![PageGridConfig {
                                page: 1,
                                x_lines: vec![0.25, 0.5, 0.75],
                                y_lines: vec![0.5],
                                bounds: Some(PageGridBounds {
                                    left: 0.02,
                                    right: 0.98,
                                    top: 0.02,
                                    bottom: 0.98,
                                }),
                                row_direction: Some("top_to_bottom".to_string()),
                                col_direction: Some("left_to_right".to_string()),
                                row_labels: vec![],
                                col_labels: vec![],
                            }],
                            discussions: vec![DiscussionThread {
                                id: "disc-1".to_string(),
                                content: "Check @P1-A1 and @#1".to_string(),
                                mentions: vec![DiscussionMention {
                                    token: "@P1-A1".to_string(),
                                    kind: "grid".to_string(),
                                    page: Some(1),
                                    zone: Some("A1".to_string()),
                                    dimension_id: None,
                                    label: Some("P1-A1".to_string()),
                                }],
                                status: "open".to_string(),
                                created_at: "2026-11-28T00:50:00Z".to_string(),
                                updated_at: None,
                                resolved_at: None,
                                comments: vec![DiscussionComment {
                                    id: "cmt-1".to_string(),
                                    content: "Confirmed on @P1".to_string(),
                                    mentions: vec![],
                                    created_at: "2026-11-28T00:55:00Z".to_string(),
                                }],
                            }],
                            saved_views: vec![],
                        },
                        Annotset {
                            id: "rev-drw-1-2".to_string(),
                            name: "Disputed Copy".to_string(),
                            created_at: "2026-11-28T01:00:00Z".to_string(),
                            updated_at: None,
                            created_by: None,
                            updated_by: None,
                            locked: false,
                            locked_at: None,
                            review_results: HashMap::new(),
                            page_grids: vec![],
                            discussions: vec![],
                            saved_views: vec![],
                        },
                    ],
                    latest_annotset_id: Some("rev-drw-1-1".to_string()),
                    created_by: None,
                    created_at: None,
                    updated_by: None,
                    updated_at: None,
                },
                DrawingEntry {
                    id: "drw-2".to_string(),
                    version: "Rev A".to_string(),
                    filename: "metal_c_cover.pdf".to_string(),
                    archive_path: "drawings/drw-2.pdf".to_string(),
                    page_count: 4,
                    status: DrawingStatus::Official,
                    draft_workspace: None,
                    annotsets: vec![],
                    latest_annotset_id: None,
                    model3d: None,
                    created_by: None,
                    created_at: None,
                    updated_by: None,
                    updated_at: None,
                },
            ],
            dimensions: vec![
                Dimension {
                    id: "dim-1".to_string(),
                    drawing_id: Some("drw-1".to_string()),
                    annotset_id: Some("rev-drw-1-1".to_string()),
                    page: Some(1),
                    kind: "linear".to_string(),
                    balloon_number: 1,
                    dimension_type: "CTF".to_string(),
                    name: "103".to_string(),
                    quantity: 3,
                    nominal: "25.00".to_string(),
                    upper_tol: "+0.05".to_string(),
                    lower_tol: "-0.05".to_string(),
                    unit: "mm".to_string(),
                    notes: "Critical mating surface".to_string(),
                    requirement_input_mode: None,
                    gdt: None,
                    point: None,
                    linked_point_ids: vec![],
                    linked_point_sets: vec![],
                    linked_note_ids: vec![],
                    marker: Some(MarkerPosition {
                        drawing_id: "drw-1".to_string(),
                        page: 1,
                        x: 0.4125,
                        y: 0.3082,
                        width: 0.08,
                        height: 0.035,
                    }),
                },
                Dimension {
                    id: "dim-2".to_string(),
                    drawing_id: Some("drw-2".to_string()),
                    annotset_id: None,
                    page: None,
                    kind: "gdt".to_string(),
                    balloon_number: 1,
                    dimension_type: "CTQ".to_string(),
                    name: "101".to_string(),
                    quantity: 1,
                    nominal: String::new(),
                    upper_tol: String::new(),
                    lower_tol: String::new(),
                    unit: "mm".to_string(),
                    notes: "True position".to_string(),
                    requirement_input_mode: None,
                    gdt: Some(GdtSpec {
                        symbol: "position".to_string(),
                        diameter_zone: true,
                        tolerance: "0.05".to_string(),
                        material_condition: "MMC".to_string(),
                        datums: vec![
                            GdtDatumRef {
                                datum: "A".to_string(),
                                material_condition: String::new(),
                            },
                            GdtDatumRef {
                                datum: "B".to_string(),
                                material_condition: "MMC".to_string(),
                            },
                        ],
                    }),
                    point: None,
                    linked_point_ids: vec!["pt-1".to_string()],
                    linked_point_sets: vec![],
                    linked_note_ids: vec!["note-1".to_string()],
                    marker: None,
                },
            ],
            point_groups: vec![PointGroup {
                id: "grp-1".to_string(),
                drawing_id: "drw-1".to_string(),
                annotset_id: Some("rev-drw-1-1".to_string()),
                page: 1,
                name: "F1~F3".to_string(),
                point_ids: vec!["pt-1".to_string(), "pt-2".to_string(), "pt-3".to_string()],
                collapsed: true,
                calibration: Some(PointGroupCalibration {
                    x_zero: Some(0.2),
                    y_zero: Some(0.8),
                    anchor_x: Some(0.7),
                    anchor_y: Some(0.3),
                    anchor_val_x: "100".to_string(),
                    anchor_val_y: "50".to_string(),
                }),
            }],
            workspace_state: Some(ProjectWorkspaceState {
                active_module: Some("drawing".to_string()),
                selected_part_id: None,
                active_part_id: Some("part-root".to_string()),
                active_drawing_id: Some("drw-1".to_string()),
                active_annotset_id: Some("rev-drw-1-1".to_string()),
                drawing_sidebar_view: Some("dimensions".to_string()),
                drawing_annotset_mode: Some("annotation".to_string()),
                drawing_sort_mode: Some("alpha_desc".to_string()),
                expanded_drawing_ids: vec!["drw-1".to_string()],
                pdf_zoom: Some(1.75),
                pdf_scroll_left: Some(240.0),
                pdf_scroll_top: Some(1280.5),
                pdf_current_page: Some(3),
                dimension_sidebar_scroll_top: Some(420.0),
                project_canvas_zoom: Some(0.9),
                project_canvas_scroll_left: Some(80.0),
                project_canvas_scroll_top: Some(45.0),
                annotations_mode: Some("edit".to_string()),
                annotations_category: Some("linear".to_string()),
                annotations_scroll_top: Some(150.0),
                active_measurement_dataset_id: Some("meas-1".to_string()),
                measurement_kind_tab: Some("linear".to_string()),
                measurement_scroll_left: Some(240.0),
                measurement_scroll_top: Some(84.0),
                active_metrology_design_id: None,
                active_metrology_sub_module: None,
                active_metrology_dimension_id: None,
                active_simulation_analysis_id: None,
            }),
            assets: vec![],
            metrology_designs: vec![],
            tolerance_analyses: vec![],
            measurements: vec![MeasurementDataset {
                id: "meas-1".to_string(),
                part_id: "part-1".to_string(),
                drawing_id: "drw-1".to_string(),
                annotset_id: "rev-drw-1-1".to_string(),
                dataset_type: "fai".to_string(),
                name: "FAI-01".to_string(),
                created_at: "2026-12-01T00:00:00Z".to_string(),
                updated_at: Some("2026-12-01T00:10:00Z".to_string()),
                created_by: None,
                updated_by: None,
                attribute_columns: vec![
                    MeasurementAttributeColumn {
                        id: "attr-sn".to_string(),
                        name: "Sample ID".to_string(),
                    },
                    MeasurementAttributeColumn {
                        id: "attr-cav".to_string(),
                        name: "Cavity".to_string(),
                    },
                ],
                rows: vec![MeasurementSampleRow {
                    id: "row-1".to_string(),
                    attributes: HashMap::from([
                        ("attr-sn".to_string(), "SN-001".to_string()),
                        ("attr-cav".to_string(), "Cav-1".to_string()),
                    ]),
                    values: HashMap::from([("dim-1".to_string(), "25.02".to_string())]),
                }],
                requirement_column_modes: HashMap::from([(
                    "nd-1".to_string(),
                    "boolean".to_string(),
                )]),
                excluded_dimension_ids: vec![],
            }],
        };
        (project, map)
    }

    #[test]
    fn test_validate_pdf_bytes_accepts_valid_header_and_rejects_invalid() {
        assert!(validate_pdf_bytes(&sample_pdf("ok")).is_ok());
        assert!(validate_pdf_bytes(&[]).is_err());
        assert!(validate_pdf_bytes(b"not a pdf").is_err());
    }

    #[test]
    fn test_qone_round_trip_supports_zero_and_multiple_drawings_with_parts() {
        let dir = tempdir().unwrap();

        // Zero-drawing project (New Project before attaching PDFs)
        let empty_path = dir.path().join("empty.qone");
        let empty_project = ProjectData {
            schema_version: CURRENT_SCHEMA_VERSION,
            project_id: "proj-empty".to_string(),
            name: "Draft BOM".to_string(),
            created_at: "2026-11-25T07:00:00Z".to_string(),
            updated_at: "2026-11-25T07:00:00Z".to_string(),
            parts: vec![Part {
                id: "p-1".to_string(),
                parent_id: None,
                name: "Top Assembly".to_string(),
                part_number: String::new(),
                notes: String::new(),
                drawing_ids: vec![],
                latest_drawing_id: None,
                created_by: None,
                created_at: None,
                updated_by: None,
                updated_at: None,
            }],
            drawings: vec![],
            dimensions: vec![],
            point_groups: vec![],
            measurements: vec![],
            assets: vec![],
            metrology_designs: vec![],
            tolerance_analyses: vec![],
            workspace_state: None,
        };
        let empty_map = HashMap::new();
        write_qone_atomic(&empty_path, &empty_project, &empty_map).unwrap();
        let (loaded_empty, loaded_empty_map) = read_qone(&empty_path).unwrap();
        assert_eq!(loaded_empty, empty_project);
        assert!(loaded_empty_map.is_empty());

        // Multi-drawing project with nested parts
        let multi_path = dir.path().join("assembly.qone");
        let (project, map) = sample_multi_drawing_project();
        write_qone_atomic(&multi_path, &project, &map).unwrap();
        let (loaded_project, loaded_map) = read_qone(&multi_path).unwrap();
        assert_eq!(loaded_project, project);
        assert_eq!(loaded_map, map);
    }

    #[test]
    fn test_atomic_save_overwrites_existing_and_leaves_no_temp_files() {
        let dir = tempdir().unwrap();
        let file_path = dir.path().join("overwrite.qone");
        let (mut project, map) = sample_multi_drawing_project();

        write_qone_atomic(&file_path, &project, &map).unwrap();

        project.dimensions[0].nominal = "30.00".to_string();
        write_qone_atomic(&file_path, &project, &map).unwrap();

        let (loaded_project, loaded_map) = read_qone(&file_path).unwrap();
        assert_eq!(loaded_project, project);
        assert_eq!(loaded_map, map);

        let entries: Vec<String> = fs::read_dir(dir.path())
            .unwrap()
            .map(|e| e.unwrap().file_name().to_string_lossy().to_string())
            .collect();
        assert_eq!(entries, vec!["overwrite.qone".to_string()]);
    }

    #[test]
    fn test_read_qone_backward_compatible_with_milestone1_archive() {
        let dir = tempdir().unwrap();
        let legacy_path = dir.path().join("legacy_m1.qone");
        let legacy_json = r#"{
          "schemaVersion": 1,
          "projectId": "legacy-1",
          "name": "LegacyPart",
          "createdAt": "2026-11-25T07:00:00Z",
          "updatedAt": "2026-11-25T07:05:00Z",
          "drawings": [
            {
              "id": "drw-legacy",
              "filename": "legacy.pdf",
              "archivePath": "drawings/drw-legacy.pdf",
              "pageCount": 2
            }
          ],
          "dimensions": [
            {
              "id": "d-1",
              "balloonNumber": 1,
              "name": "101",
              "nominal": "10.00",
              "upperTol": "+0.05",
              "lowerTol": "-0.05",
              "unit": "mm",
              "notes": "",
              "marker": {
                "drawingId": "drw-legacy",
                "page": 1,
                "x": 0.5,
                "y": 0.5
              }
            }
          ]
        }"#;

        {
            let mut z = ZipWriter::new(File::create(&legacy_path).unwrap());
            z.start_file("project.json", SimpleFileOptions::default())
                .unwrap();
            z.write_all(legacy_json.as_bytes()).unwrap();
            z.start_file(
                "drawings/drw-legacy.pdf",
                SimpleFileOptions::default().compression_method(CompressionMethod::Stored),
            )
            .unwrap();
            z.write_all(&sample_pdf("LEGACY")).unwrap();
            z.finish().unwrap();
        }

        let (loaded, map) = read_qone(&legacy_path).unwrap();
        assert!(loaded.parts.is_empty());
        assert_eq!(loaded.drawings.len(), 1);
        assert_eq!(loaded.dimensions[0].drawing_id, None);
        assert_eq!(loaded.dimensions[0].quantity, 1);
        assert!(map.contains_key("drw-legacy"));
    }

    #[test]
    fn test_read_qone_rejects_corrupt_zip_missing_entries_bad_version_and_unsafe_path() {
        let dir = tempdir().unwrap();

        // (a) Corrupt ZIP
        let corrupt = dir.path().join("corrupt.qone");
        fs::write(&corrupt, b"not a zip").unwrap();
        assert!(read_qone(&corrupt).is_err());

        // (b) Missing project.json
        let no_json = dir.path().join("no_json.qone");
        {
            let mut z = ZipWriter::new(File::create(&no_json).unwrap());
            z.start_file(
                "drawings/drw-1.pdf",
                SimpleFileOptions::default().compression_method(CompressionMethod::Stored),
            )
            .unwrap();
            z.write_all(&sample_pdf("x")).unwrap();
            z.finish().unwrap();
        }
        assert!(read_qone(&no_json).is_err());

        // (c) Unsupported schemaVersion
        let bad_ver = dir.path().join("bad_ver.qone");
        let (mut p_bad_ver, _) = sample_multi_drawing_project();
        p_bad_ver.schema_version = 99;
        {
            let mut z = ZipWriter::new(File::create(&bad_ver).unwrap());
            z.start_file("project.json", SimpleFileOptions::default())
                .unwrap();
            z.write_all(serde_json::to_string(&p_bad_ver).unwrap().as_bytes())
                .unwrap();
            z.finish().unwrap();
        }
        assert!(read_qone(&bad_ver).is_err());

        // (d) Unsafe archivePath traversal
        let traversal = dir.path().join("traversal.qone");
        let (mut p_trav, _) = sample_multi_drawing_project();
        p_trav.drawings[0].archive_path = "../evil.pdf".to_string();
        {
            let mut z = ZipWriter::new(File::create(&traversal).unwrap());
            z.start_file("project.json", SimpleFileOptions::default())
                .unwrap();
            z.write_all(serde_json::to_string(&p_trav).unwrap().as_bytes())
                .unwrap();
            z.finish().unwrap();
        }
        assert!(read_qone(&traversal).is_err());
    }

    #[test]
    fn test_write_qone_rejects_missing_cached_drawing_bytes() {
        let dir = tempdir().unwrap();
        let out = dir.path().join("missing_bytes.qone");
        let (project, mut map) = sample_multi_drawing_project();
        map.remove("drw-2");
        assert!(write_qone_atomic(&out, &project, &map).is_err());
    }

    #[test]
    fn test_measurement_dataset_requirement_column_modes_serde() {
        let legacy_json = r#"{
            "id": "meas-legacy",
            "partId": "part-1",
            "drawingId": "drw-1",
            "annotationRevisionId": "rev-1",
            "type": "fai",
            "name": "FAI 1",
            "createdAt": "2026-12-01T00:00:00Z",
            "attributeColumns": [],
            "rows": []
        }"#;
        let parsed: MeasurementDataset = serde_json::from_str(legacy_json).unwrap();
        assert!(parsed.requirement_column_modes.is_empty());
        let reserialized = serde_json::to_string(&parsed).unwrap();
        assert!(!reserialized.contains("requirementColumnModes"));

        let mut with_modes = parsed;
        with_modes
            .requirement_column_modes
            .insert("nd-1".to_string(), "numeric".to_string());
        let json_with = serde_json::to_string(&with_modes).unwrap();
        assert!(json_with.contains("\"requirementColumnModes\":{\"nd-1\":\"numeric\"}"));
    }

    #[test]
    fn test_dimension_requirement_input_mode_serde() {
        let legacy_json = r#"{
            "id": "dim-req-1",
            "drawingId": "drw-1",
            "kind": "requirement",
            "balloonNumber": 1,
            "name": "101",
            "nominal": "",
            "upperTol": "",
            "lowerTol": "",
            "unit": "mm",
            "notes": "Torque",
            "marker": null
        }"#;
        let parsed: Dimension = serde_json::from_str(legacy_json).unwrap();
        assert_eq!(parsed.requirement_input_mode, None);
        let reserialized = serde_json::to_string(&parsed).unwrap();
        assert!(!reserialized.contains("requirementInputMode"));

        let mut with_mode = parsed;
        with_mode.requirement_input_mode = Some("boolean".to_string());
        let json_with = serde_json::to_string(&with_mode).unwrap();
        assert!(json_with.contains("\"requirementInputMode\":\"boolean\""));
        let roundtrip: Dimension = serde_json::from_str(&json_with).unwrap();
        assert_eq!(roundtrip.requirement_input_mode.as_deref(), Some("boolean"));
    }

    #[test]
    fn test_read_qone_migrates_legacy_non_dimensional_project() {
        let dir = tempdir().unwrap();
        let path = dir.path().join("legacy.qone");
        let legacy_project_json = r#"{
            "schemaVersion": 1,
            "projectId": "proj-legacy",
            "name": "Legacy",
            "createdAt": "2026-12-01T00:00:00Z",
            "updatedAt": "2026-12-01T00:00:00Z",
            "parts": [],
            "drawings": [],
            "dimensions": [
                {
                    "id": "dim-legacy-1",
                    "drawingId": "drw-1",
                    "kind": "non_dimensional",
                    "balloonNumber": 1,
                    "name": "101",
                    "nominal": "",
                    "upperTol": "",
                    "lowerTol": "",
                    "unit": "mm",
                    "notes": "Torque",
                    "nonDimInputMode": "boolean",
                    "marker": null
                }
            ],
            "pointGroups": [],
            "measurements": [
                {
                    "id": "meas-1",
                    "partId": "part-1",
                    "drawingId": "drw-1",
                    "annotationRevisionId": "rev-1",
                    "type": "fai",
                    "name": "FAI 1",
                    "createdAt": "2026-12-01T00:00:00Z",
                    "attributeColumns": [],
                    "rows": [],
                    "nonDimColumnModes": { "dim-legacy-1": "text" }
                }
            ],
            "workspaceState": {
                "annotationsCategory": "non_dimensional",
                "measurementKindTab": "non_dimensional"
            }
        }"#;
        {
            let file = File::create(&path).unwrap();
            let mut zip = ZipWriter::new(file);
            let options =
                SimpleFileOptions::default().compression_method(CompressionMethod::Deflated);
            zip.start_file("project.json", options).unwrap();
            zip.write_all(legacy_project_json.as_bytes()).unwrap();
            zip.finish().unwrap();
        }

        let (project, _) = read_qone(&path).unwrap();
        assert_eq!(project.dimensions[0].kind, "requirement");
        assert_eq!(
            project.dimensions[0].requirement_input_mode.as_deref(),
            Some("boolean")
        );
        assert_eq!(
            project.measurements[0]
                .requirement_column_modes
                .get("dim-legacy-1")
                .map(String::as_str),
            Some("text")
        );
        let ws = project.workspace_state.as_ref().unwrap();
        assert_eq!(ws.annotations_category.as_deref(), Some("requirement"));
        assert_eq!(ws.measurement_kind_tab.as_deref(), Some("requirement"));

        let reserialized = serde_json::to_string(&project).unwrap();
        assert!(reserialized.contains("\"requirement\""));
        assert!(reserialized.contains("\"requirementInputMode\""));
        assert!(reserialized.contains("\"requirementColumnModes\""));
        assert!(!reserialized.contains("non_dimensional"));
        assert!(!reserialized.contains("nonDimInputMode"));
        assert!(!reserialized.contains("nonDimColumnModes"));
    }

    #[test]
    fn test_measurement_dataset_excluded_dimension_ids_serde() {
        let legacy_json = r#"{
            "id": "meas-legacy",
            "partId": "part-1",
            "drawingId": "drw-1",
            "annotationRevisionId": "rev-1",
            "type": "fai",
            "name": "FAI 1",
            "createdAt": "2026-12-01T00:00:00Z",
            "attributeColumns": [],
            "rows": []
        }"#;
        let parsed: MeasurementDataset = serde_json::from_str(legacy_json).unwrap();
        assert!(parsed.excluded_dimension_ids.is_empty());
        let reserialized = serde_json::to_string(&parsed).unwrap();
        assert!(!reserialized.contains("excludedDimensionIds"));

        let mut with_excluded = parsed;
        with_excluded.excluded_dimension_ids = vec!["dim-1".to_string(), "dim-2".to_string()];
        let json_with = serde_json::to_string(&with_excluded).unwrap();
        assert!(json_with.contains("\"excludedDimensionIds\":[\"dim-1\",\"dim-2\"]"));
        let roundtrip: MeasurementDataset = serde_json::from_str(&json_with).unwrap();
        assert_eq!(
            roundtrip.excluded_dimension_ids,
            vec!["dim-1".to_string(), "dim-2".to_string()]
        );
    }

    #[test]
    fn test_read_qone_migrates_legacy_annotation_revision_keys() {
        let dir = tempdir().unwrap();
        let legacy_path = dir.path().join("legacy_annotset.qone");
        let legacy_json = r#"{
          "schemaVersion": 1,
          "projectId": "proj-legacy-rev",
          "name": "Legacy Review Project",
          "createdAt": "2026-11-28T00:00:00Z",
          "updatedAt": "2026-11-28T00:00:00Z",
          "drawings": [
            {
              "id": "drw-1",
              "filename": "part.pdf",
              "archivePath": "drawings/drw-1.pdf",
              "pageCount": 1,
              "annotationRevisions": [
                {
                  "id": "rev-1",
                  "name": "Review 1",
                  "createdAt": "2026-11-28T00:00:00Z",
                  "reviewResults": {
                    "dim-1": { "dimensionId": "dim-1", "status": "verified", "diffs": [] }
                  }
                }
              ],
              "latestAnnotationRevisionId": "rev-1"
            }
          ],
          "dimensions": [
            {
              "id": "dim-1",
              "drawingId": "drw-1",
              "annotationRevisionId": "rev-1",
              "balloonNumber": 1,
              "name": "101",
              "nominal": "10.00",
              "upperTol": "+0.05",
              "lowerTol": "-0.05",
              "unit": "mm",
              "notes": "",
              "marker": null
            }
          ],
          "pointGroups": [
            {
              "id": "pg-1",
              "drawingId": "drw-1",
              "annotationRevisionId": "rev-1",
              "page": 1,
              "name": "PG1",
              "pointIds": []
            }
          ],
          "measurements": [
            {
              "id": "m-1",
              "partId": "p-1",
              "drawingId": "drw-1",
              "annotationRevisionId": "rev-1",
              "type": "fai",
              "name": "FAI-1",
              "createdAt": "2026-11-28T00:00:00Z",
              "attributeColumns": [],
              "rows": []
            }
          ],
          "workspaceState": {
            "activeAnnotationRevisionId": "rev-1",
            "drawingReviewMode": "annotation"
          }
        }"#;

        {
            let mut z = ZipWriter::new(File::create(&legacy_path).unwrap());
            z.start_file("project.json", SimpleFileOptions::default())
                .unwrap();
            z.write_all(legacy_json.as_bytes()).unwrap();
            z.start_file(
                "drawings/drw-1.pdf",
                SimpleFileOptions::default().compression_method(CompressionMethod::Stored),
            )
            .unwrap();
            z.write_all(&sample_pdf("MIGRATE")).unwrap();
            z.finish().unwrap();
        }

        let (project, drawings_map, needs_migration) =
            read_qone_with_migration(&legacy_path).unwrap();
        assert!(needs_migration);
        assert_eq!(project.drawings[0].annotsets.len(), 1);
        assert_eq!(project.drawings[0].annotsets[0].name, "Review 1");
        assert!(project.drawings[0].annotsets[0]
            .review_results
            .contains_key("dim-1"));
        assert_eq!(
            project.drawings[0].latest_annotset_id.as_deref(),
            Some("rev-1")
        );
        assert_eq!(project.dimensions[0].annotset_id.as_deref(), Some("rev-1"));
        assert_eq!(project.point_groups[0].annotset_id.as_deref(), Some("rev-1"));
        assert_eq!(project.measurements[0].annotset_id, "rev-1");
        let ws = project.workspace_state.as_ref().unwrap();
        assert_eq!(ws.active_annotset_id.as_deref(), Some("rev-1"));
        assert_eq!(ws.drawing_annotset_mode.as_deref(), Some("annotation"));

        // Rewriting atomically eliminates legacy keys
        write_qone_atomic(&legacy_path, &project, &drawings_map).unwrap();
        let (reloaded, _, still_needs_migration) = read_qone_with_migration(&legacy_path).unwrap();
        assert!(!still_needs_migration);
        assert_eq!(reloaded, project);
    }

    #[test]
    fn test_qone_round_trip_persists_metrology_designs_and_binary_assets() {
        let dir = tempdir().unwrap();
        let qone_path = dir.path().join("metrology.qone");
        let (mut project, drawings_map) = sample_multi_drawing_project();

        let png_bytes = vec![0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A, 1, 2, 3, 4];
        project.assets.push(ProjectAssetEntry {
            id: "asset-1".to_string(),
            filename: "gage-setup.png".to_string(),
            mime_type: "image/png".to_string(),
            archive_path: "assets/asset-1.png".to_string(),
        });

        let mut entries = HashMap::new();
        entries.insert(
            "dim-1".to_string(),
            MetrologyDimensionEntry {
                dimension_id: "dim-1".to_string(),
                lab: MetrologyLabSpec {
                    equipment_name: "Zeiss Contura CMM".to_string(),
                    fixture_name: "Datum A-B Nest".to_string(),
                    output_type: Some("variable".to_string()),
                    constraint_state: Some("restrict".to_string()),
                    steps: vec![MetrologyStep {
                        id: "step-1".to_string(),
                        text: "Probe @P1 on Datum A plane".to_string(),
                        mentions: vec![
                            MetrologyStepMention {
                                group: "mtd".to_string(),
                                token: "P1".to_string(),
                                element_kind: Some("point".to_string()),
                                element_id: Some("pt-1".to_string()),
                                figure_id: Some("fig-1".to_string()),
                                annot_target_kind: None,
                                dimension_id: None,
                                point_group_id: None,
                            },
                            MetrologyStepMention {
                                group: "annot".to_string(),
                                token: "@G1".to_string(),
                                element_kind: None,
                                element_id: None,
                                figure_id: None,
                                annot_target_kind: Some("pointGroup".to_string()),
                                dimension_id: None,
                                point_group_id: Some("grp-1".to_string()),
                            },
                        ],
                    }],
                },
                gage: MetrologyGageSpec {
                    gage_name: "Pin Gage 25.00".to_string(),
                    fixture_name: None,
                    gage_type: "Pin Gage".to_string(),
                    inspection_frequency: Some("5 pcs / shift".to_string()),
                    output_type: Some("attribute".to_string()),
                    constraint_state: Some("free".to_string()),
                    steps: vec![MetrologyStep {
                        id: "gstep-1".to_string(),
                        text: "Check Go/No-Go fit".to_string(),
                        mentions: Vec::new(),
                    }],
                },
                lab_plans: Vec::new(),
                gage_plans: Vec::new(),
                lab_figures: vec![MetrologyFigure {
                    id: "fig-1".to_string(),
                    title: "Drawing View".to_string(),
                    source_kind: "pdf".to_string(),
                    drawing_id: Some("drw-1".to_string()),
                    page: Some(1),
                    asset_id: None,
                    view: MetrologyFigureView {
                        zoom_factor: 1.5,
                        pan_x: 12.0,
                        pan_y: -8.0,
                        pan_x_norm: None,
                        pan_y_norm: None,
                        content_aspect: None,
                        frame: None,
                    },
                    points: vec![MetrologyPoint {
                        id: "pt-1".to_string(),
                        name: "P1".to_string(),
                        x: 0.42,
                        y: 0.31,
                        ref_point_id: None,
                        ref_drawing_point_id: None,
                        coord_x: None,
                        coord_y: None,
                        coord_z: None,
                        notes: None,
                    }],
                    lines: vec![MetrologyAuxLine {
                        id: "ln-1".to_string(),
                        name: "L1".to_string(),
                        x1: 0.2,
                        y1: 0.3,
                        x2: 0.6,
                        y2: 0.3,
                        construction_kind: Some("fit_line".to_string()),
                        source_point_ids: vec!["pt-1".to_string()],
                        source_line_ids: vec![],
                        start_offset: None,
                        end_offset: None,
                    }],
                    circles: vec![MetrologyCircle {
                        id: "cir-1".to_string(),
                        name: "C1".to_string(),
                        cx: 0.42,
                        cy: 0.31,
                        rx: 0.08,
                        ry: 0.08,
                        source_point_ids: vec!["pt-1".to_string()],
                    }],
                    ellipses: vec![MetrologyEllipse {
                        id: "elp-1".to_string(),
                        name: "E1".to_string(),
                        cx: 0.5,
                        cy: 0.5,
                        rx: 0.12,
                        ry: 0.06,
                        rotation_deg: 25.0,
                        source_point_ids: vec![],
                    }],
                    planes: vec![],
                    locked: true,
                    needs_review: Some(false),
                }],
                gage_figures: vec![MetrologyFigure {
                    id: "fig-2".to_string(),
                    title: "Gage Photo".to_string(),
                    source_kind: "image".to_string(),
                    drawing_id: None,
                    page: None,
                    asset_id: Some("asset-1".to_string()),
                    view: MetrologyFigureView {
                        zoom_factor: 1.0,
                        pan_x: 0.0,
                        pan_y: 0.0,
                        pan_x_norm: None,
                        pan_y_norm: None,
                        content_aspect: None,
                        frame: None,
                    },
                    points: vec![],
                    lines: vec![],
                    circles: vec![],
                    ellipses: vec![],
                    planes: vec![],
                    locked: false,
                    needs_review: None,
                }],
                updated_at: Some("2026-12-07T06:00:00Z".to_string()),
            },
        );

        project.metrology_designs.push(MetrologyDesign {
            id: "mtd-1".to_string(),
            part_id: "part-1".to_string(),
            drawing_id: "drw-1".to_string(),
            annotset_id: "rev-drw-1-1".to_string(),
            name: "MTD-Rev1".to_string(),
            created_at: "2026-12-07T06:00:00Z".to_string(),
            updated_at: Some("2026-12-07T06:00:00Z".to_string()),
            created_by: None,
            updated_by: None,
            locked: Some(true),
            locked_at: Some("2026-12-07T06:05:00Z".to_string()),
            included_dimension_ids: Some(vec!["dim-1".to_string()]),
            entries,
            verify: Some(MetrologyVerifyData {
                grr: Some(MetrologyVerifyChannelGrr {
                    lab: Some(MetrologyGrrStudy {
                        settings: MetrologyGrrStudySettings {
                            parts: 10,
                            operators: 3,
                            trials: 3,
                            study_var_multiplier: 6.0,
                            pass_threshold_pct: 10.0,
                            marginal_threshold_pct: 30.0,
                        },
                        rows: vec![MetrologyVerifyRow {
                            id: "vrow-1".to_string(),
                            part: "P1".to_string(),
                            operator: "Op1".to_string(),
                            trial: "1".to_string(),
                            values: HashMap::from([(
                                "dim-1".to_string(),
                                MetrologyCellValue::Text("25.01".to_string()),
                            )]),
                        }],
                    }),
                    gage: None,
                }),
                arr: Some(MetrologyVerifyChannelArr {
                    lab: None,
                    gage: Some(MetrologyArrStudy {
                        settings: MetrologyArrStudySettings {
                            parts: 30,
                            operators: 3,
                            trials: 3,
                            pass_threshold_pct: 90.0,
                            kappa_threshold: 0.75,
                            max_miss_rate_pct: Some(2.0),
                            max_false_alarm_rate_pct: Some(5.0),
                        },
                        standards: HashMap::from([(
                            "P1".to_string(),
                            HashMap::from([("dim-1".to_string(), MetrologyCellValue::Bool(true))]),
                        )]),
                        rows: vec![MetrologyVerifyRow {
                            id: "arow-1".to_string(),
                            part: "P1".to_string(),
                            operator: "Op1".to_string(),
                            trial: "1".to_string(),
                            values: HashMap::from([(
                                "dim-1".to_string(),
                                MetrologyCellValue::Bool(false),
                            )]),
                        }],
                    }),
                }),
            }),
        });
        project.metrology_designs.push(MetrologyDesign {
            id: "mtd-empty".to_string(),
            part_id: "part-1".to_string(),
            drawing_id: "drw-1".to_string(),
            annotset_id: "rev-drw-1-1".to_string(),
            name: "MTD-Empty".to_string(),
            created_at: "2026-12-07T06:00:00Z".to_string(),
            updated_at: None,
            created_by: None,
            updated_by: None,
            locked: None,
            locked_at: None,
            included_dimension_ids: Some(Vec::new()),
            entries: HashMap::new(),
            verify: None,
        });

        let mut assets_map = HashMap::new();
        assets_map.insert("asset-1".to_string(), png_bytes.clone());

        write_qone_atomic_with_assets(&qone_path, &project, &drawings_map, &assets_map).unwrap();

        let (loaded, _loaded_drawings, loaded_assets, needs_migration) =
            read_qone_with_migration_and_assets(&qone_path).unwrap();
        assert!(!needs_migration);
        assert_eq!(loaded, project);
        assert_eq!(loaded_assets.get("asset-1"), Some(&png_bytes));
    }

    #[test]
    fn metrology_cell_value_supports_booleans_and_legacy_strings() {
        let json = r#"{
            "settings": {
                "parts": 2,
                "operators": 2,
                "trials": 2,
                "passThresholdPct": 90.0,
                "kappaThreshold": 0.75
            },
            "standards": {
                "P1": { "dim-1": true, "dim-2": "NG" }
            },
            "rows": [
                {
                    "id": "r1",
                    "part": "P1",
                    "operator": "Op1",
                    "trial": "1",
                    "values": { "dim-1": false, "dim-2": "OK" }
                }
            ]
        }"#;

        let parsed: MetrologyArrStudy = serde_json::from_str(json).unwrap();
        assert_eq!(
            parsed.standards["P1"]["dim-1"],
            MetrologyCellValue::Bool(true)
        );
        assert_eq!(
            parsed.standards["P1"]["dim-2"],
            MetrologyCellValue::Text("NG".to_string())
        );
        assert_eq!(
            parsed.rows[0].values["dim-1"],
            MetrologyCellValue::Bool(false)
        );
        assert_eq!(
            parsed.rows[0].values["dim-2"],
            MetrologyCellValue::Text("OK".to_string())
        );
        assert_eq!(parsed.settings.max_miss_rate_pct, None);
        assert_eq!(parsed.settings.max_false_alarm_rate_pct, None);

        let serialized = serde_json::to_string(&parsed).unwrap();
        assert!(serialized.contains("\"dim-1\":true"));
        assert!(serialized.contains("\"dim-1\":false"));
    }

    #[test]
    fn metrology_point_reference_fields_round_trip_and_back_compat() {
        let legacy_json = r#"{"id":"pt-1","name":"P1","x":0.25,"y":0.75}"#;
        let legacy: MetrologyPoint = serde_json::from_str(legacy_json).unwrap();
        assert_eq!(legacy.ref_point_id, None);
        assert_eq!(legacy.ref_drawing_point_id, None);
        let legacy_ser = serde_json::to_string(&legacy).unwrap();
        assert!(!legacy_ser.contains("refPointId"));
        assert!(!legacy_ser.contains("refDrawingPointId"));

        let ref_mtd = MetrologyPoint {
            id: "pt-2".to_string(),
            name: "P1".to_string(),
            x: 0.5,
            y: 0.5,
            ref_point_id: Some("pt-1".to_string()),
            ref_drawing_point_id: None,
            coord_x: None,
            coord_y: None,
            coord_z: None,
            notes: None,
        };
        let ref_mtd_json = serde_json::to_string(&ref_mtd).unwrap();
        assert!(ref_mtd_json.contains("\"refPointId\":\"pt-1\""));
        assert!(!ref_mtd_json.contains("refDrawingPointId"));
        assert_eq!(
            serde_json::from_str::<MetrologyPoint>(&ref_mtd_json).unwrap(),
            ref_mtd
        );

        let ref_drw = MetrologyPoint {
            id: "pt-3".to_string(),
            name: "Y1".to_string(),
            x: 0.1,
            y: 0.9,
            ref_point_id: None,
            ref_drawing_point_id: Some("dim-pt-1".to_string()),
            coord_x: None,
            coord_y: None,
            coord_z: None,
            notes: None,
        };
        let ref_drw_json = serde_json::to_string(&ref_drw).unwrap();
        assert!(ref_drw_json.contains("\"refDrawingPointId\":\"dim-pt-1\""));
        assert!(!ref_drw_json.contains("refPointId"));
        assert_eq!(
            serde_json::from_str::<MetrologyPoint>(&ref_drw_json).unwrap(),
            ref_drw
        );
    }

    #[test]
    fn save_preserves_encryption_when_active_password_is_set() {
        let dir = tempdir().unwrap();
        let path = dir.path().join("encrypted.qone");
        let (project, drawings_map) = sample_multi_drawing_project();
        let state = WindowProjectState::default();
        *state.drawings.lock().unwrap() = drawings_map;
        *state.active_password.lock().unwrap() = Some("secret-pw".to_string());

        save_project_inner(&path, project, &state).unwrap();
        assert!(matches!(
            inspect_qone_file(&path).unwrap(),
            qone_core::crypto::QoneContainerFormat::Encrypted(_)
        ));
        let opened = open_project_inner(&path, None, Some("secret-pw".to_string()), &state).unwrap();
        assert!(opened.is_encrypted);
    }

    #[test]
    fn open_project_auto_migration_preserves_encryption() {
        let dir = tempdir().unwrap();
        let path = dir.path().join("legacy-enc.qone");
        let (mut project, drawings_map) = sample_multi_drawing_project();
        project.dimensions.push(Dimension {
            id: "d-req".to_string(),
            drawing_id: Some("drw-1".to_string()),
            annotset_id: Some("rev-1".to_string()),
            page: Some(1),
            kind: "non_dimensional".to_string(),
            balloon_number: 1,
            dimension_type: String::new(),
            name: "Note".to_string(),
            quantity: 1,
            nominal: String::new(),
            upper_tol: String::new(),
            lower_tol: String::new(),
            unit: String::new(),
            notes: String::new(),
            requirement_input_mode: None,
            gdt: None,
            point: None,
            linked_point_ids: vec![],
            linked_point_sets: vec![],
            linked_note_ids: vec![],
            marker: None,
        });
        write_qone_atomic_with_password(
            &path,
            &project,
            &drawings_map,
            &HashMap::new(),
            Some("mig-pw"),
        )
        .unwrap();

        let state = WindowProjectState::default();
        let opened = open_project_inner(&path, None, Some("mig-pw".to_string()), &state).unwrap();
        assert!(opened.is_encrypted);
        assert_eq!(opened.project.dimensions.last().unwrap().kind, "requirement");
        assert!(matches!(
            inspect_qone_file(&path).unwrap(),
            qone_core::crypto::QoneContainerFormat::Encrypted(_)
        ));
    }

    #[test]
    fn set_project_password_validates_current_and_rekeys_file() {
        let dir = tempdir().unwrap();
        let path = dir.path().join("rekey.qone");
        let (project, drawings_map) = sample_multi_drawing_project();
        let state = WindowProjectState::default();
        *state.drawings.lock().unwrap() = drawings_map;
        save_project_inner(&path, project, &state).unwrap();

        let err_empty = set_project_password_inner(Some(&path), None, Some("   "), &state).unwrap_err();
        assert!(!err_empty.is_empty());

        let is_enc = set_project_password_inner(Some(&path), None, Some("pw-a"), &state).unwrap();
        assert!(is_enc);

        let wrong_cur =
            set_project_password_inner(Some(&path), Some("wrong"), Some("pw-b"), &state).unwrap_err();
        assert!(wrong_cur.contains("QONE_WRONG_PASSWORD"));

        let still_enc =
            set_project_password_inner(Some(&path), Some("pw-a"), Some("pw-b"), &state).unwrap();
        assert!(still_enc);

        let removed = set_project_password_inner(Some(&path), Some("pw-b"), None, &state).unwrap();
        assert!(!removed);
        assert_eq!(
            inspect_qone_file(&path).unwrap(),
            qone_core::crypto::QoneContainerFormat::PlainZip
        );
    }

    #[test]
    fn set_project_password_rejects_displaced_lock_holder() {
        let dir = tempdir().unwrap();
        let path = dir.path().join("displaced.qone");
        let (project, drawings_map) = sample_multi_drawing_project();
        let state = WindowProjectState::default();
        *state.drawings.lock().unwrap() = drawings_map;
        save_project_inner(&path, project, &state).unwrap();

        // Another instance force-unlocks the file, displacing `state.active_lock`
        let _other_lock = acquire_project_lock(&path, true).unwrap();

        let err = set_project_password_inner(Some(&path), None, Some("new-pw"), &state).unwrap_err();
        assert!(
            err.contains("QONE_LOCK_LOST"),
            "Expected QONE_LOCK_LOST, got: {err}"
        );
        assert_eq!(
            inspect_qone_file(&path).unwrap(),
            qone_core::crypto::QoneContainerFormat::PlainZip
        );
    }

    #[test]
    fn app_state_isolates_windows_and_resolves_project_path() {
        let dir = tempdir().unwrap();
        let path_a = dir.path().join("project-a.qone");
        let path_b = dir.path().join("project-b.qone");
        let (mut proj_a, map_a) = sample_multi_drawing_project();
        proj_a.project_id = "proj-a".to_string();
        let (mut proj_b, map_b) = sample_multi_drawing_project();
        proj_b.project_id = "proj-b".to_string();

        let app_state = AppState::default();
        let win_main = app_state.window_state("main");
        let win_second = app_state.window_state("project-1");

        *win_main.drawings.lock().unwrap() = map_a;
        *win_second.drawings.lock().unwrap() = map_b;
        *win_main.active_password.lock().unwrap() = Some("pw-a".to_string());

        save_project_inner(&path_a, proj_a, &win_main).unwrap();
        save_project_inner(&path_b, proj_b, &win_second).unwrap();

        assert_eq!(
            app_state.find_window_by_project_path(&path_a).as_deref(),
            Some("main")
        );
        assert_eq!(
            app_state.find_window_by_project_path(&path_b).as_deref(),
            Some("project-1")
        );
        assert!(app_state.window_has_project_path("main"));
        assert!(app_state.window_has_project_path("project-1"));
        assert!(win_second.active_password.lock().unwrap().is_none());

        app_state.remove_window("project-1");
        assert!(app_state.find_window_by_project_path(&path_b).is_none());
        assert_eq!(
            app_state.find_window_by_project_path(&path_a).as_deref(),
            Some("main")
        );

        app_state.release_all_locks();
        assert!(app_state.find_window_by_project_path(&path_a).is_none());
    }

    #[test]
    fn draft_lifecycle_create_clone_and_promote_enforces_guardrails() {
        let (mut proj, pdf_map) = sample_multi_drawing_project();
        let win_state = WindowProjectState::default();
        *win_state.drawings.lock().unwrap() = pdf_map;

        // 1. Create blank draft under part-2 (which has latest_drawing_id = None)
        let blank = create_blank_draft_drawing_inner(
            &mut proj,
            Some("part-2"),
            Some("Draft 1"),
            Some("concept.pdf"),
            Some("mcad_opensource"),
            Some("src/concept.py"),
            Some("alice"),
        )
        .unwrap();
        assert_eq!(blank.status, DrawingStatus::Draft);
        assert_eq!(blank.page_count, 0);
        assert!(proj.parts[1].drawing_ids.contains(&blank.id));
        assert_eq!(proj.parts[1].latest_drawing_id, None);

        // 2. Promote fails when page_count < 1 or archive_path is empty
        let err_empty = promote_draft_to_official_inner(&mut proj, &blank.id, Some("Rev B"), None)
            .unwrap_err();
        assert!(err_empty.contains("2D PDF"));

        // Even if archive_path is non-empty, page_count == 0 must be rejected
        proj.drawings
            .iter_mut()
            .find(|d| d.id == blank.id)
            .unwrap()
            .archive_path = format!("drawings/{}.pdf", blank.id);
        let err_zero_pages =
            promote_draft_to_official_inner(&mut proj, &blank.id, Some("Rev B"), None).unwrap_err();
        assert!(err_zero_pages.contains("page_count < 1"));

        // Set page_count = 2; empty version must be rejected, duplicate version rejected, valid version succeeds
        proj.drawings
            .iter_mut()
            .find(|d| d.id == blank.id)
            .unwrap()
            .page_count = 2;
        proj.drawings
            .iter_mut()
            .find(|d| d.id == blank.id)
            .unwrap()
            .version = String::new();
        let err_missing_ver =
            promote_draft_to_official_inner(&mut proj, &blank.id, Some("   "), None).unwrap_err();
        assert!(err_missing_ver.contains("valid version"));

        // Duplicate version in same part must be rejected (case-insensitive)
        let existing_part1_version = proj
            .parts
            .iter()
            .find(|p| p.id == "part-1")
            .and_then(|p| p.drawing_ids.first())
            .and_then(|did| proj.drawings.iter().find(|d| d.id == *did))
            .map(|d| d.version.clone())
            .unwrap();
        let dup_draft = create_blank_draft_drawing_inner(
            &mut proj,
            Some("part-1"),
            Some("Draft Dup"),
            Some("dup.pdf"),
            None,
            None,
            None,
        )
        .unwrap();
        proj.drawings
            .iter_mut()
            .find(|d| d.id == dup_draft.id)
            .unwrap()
            .archive_path = format!("drawings/{}.pdf", dup_draft.id);
        proj.drawings
            .iter_mut()
            .find(|d| d.id == dup_draft.id)
            .unwrap()
            .page_count = 1;
        let dup_input = format!(" {} ", existing_part1_version.to_lowercase());
        let err_dup =
            promote_draft_to_official_inner(&mut proj, &dup_draft.id, Some(&dup_input), None)
                .unwrap_err();
        assert!(err_dup.contains("already exists"));
        proj.drawings.retain(|d| d.id != dup_draft.id);
        for part in &mut proj.parts {
            part.drawing_ids.retain(|id| id != &dup_draft.id);
        }

        let promoted =
            promote_draft_to_official_inner(&mut proj, &blank.id, Some("Rev B"), Some("bob"))
                .unwrap();
        assert_eq!(promoted.status, DrawingStatus::Official);
        assert_eq!(promoted.version, "Rev B");
        assert_eq!(
            promoted.draft_workspace.as_ref().and_then(|w| w.read_only),
            Some(true)
        );
        assert_eq!(
            proj.parts[1].latest_drawing_id.as_deref(),
            Some(blank.id.as_str())
        );
        assert!(promoted.annotsets.is_empty());
        assert_eq!(promoted.latest_annotset_id, None);

        // 3. Promoting an already-Official drawing fails
        let err_official =
            promote_draft_to_official_inner(&mut proj, &blank.id, None, None).unwrap_err();
        assert!(err_official.contains("already Official"));

        // 4. Cloning an Official drawing creates a Draft copy without changing Part.latest_drawing_id,
        //    and remaps/copies model3d + draftWorkspace sources.
        let dir = tempdir().unwrap();
        let src_step = dir.path().join("src_drw2.step");
        let src_qmesh = dir.path().join("src_drw2.qmesh");
        std::fs::write(&src_step, b"ISO-10303-21;").unwrap();
        std::fs::write(&src_qmesh, b"QMESH1").unwrap();
        {
            let mut mguard = win_state.dirty_model_paths.lock().unwrap();
            mguard.insert("models/drw-2.step".to_string(), src_step);
            mguard.insert("models/drw-2.qmesh".to_string(), src_qmesh);
            let mut dguard = win_state.draft_sources.lock().unwrap();
            dguard.insert(
                "drafts/drw-2/src/part.py".to_string(),
                b"box = Box(1, 2, 3)".to_vec(),
            );
        }
        {
            let drw2 = proj.drawings.iter_mut().find(|d| d.id == "drw-2").unwrap();
            drw2.model3d = Some(Model3dAttachment {
                filename: "drw2.step".to_string(),
                archive_path: "models/drw-2.step".to_string(),
                format: "step".to_string(),
                file_size: 13,
                sha256: Some("sha-step".to_string()),
                qmesh_archive_path: Some("models/drw-2.qmesh".to_string()),
                saved_views: vec![],
            });
            drw2.draft_workspace = Some(DraftWorkspace {
                adapter_id: Some("mcad_opensource".to_string()),
                entry_path: Some("src/part.py".to_string()),
                sources: vec![DraftSourceFile {
                    path: "src/part.py".to_string(),
                    kind: "python".to_string(),
                    archive_path: "drafts/drw-2/src/part.py".to_string(),
                    sha256: None,
                    updated_at: "2026-12-28T00:00:00Z".to_string(),
                }],
                build_metadata: None,
                revisions: vec![],
                read_only: Some(true),
            });
        }

        let cloned = clone_drawing_to_draft_inner(
            &mut proj,
            Some(&win_state),
            "drw-2",
            Some("Rev A Draft"),
            Some("alice"),
        )
        .unwrap();
        assert_eq!(cloned.status, DrawingStatus::Draft);
        assert_eq!(cloned.page_count, 4);
        assert_eq!(cloned.archive_path, format!("drawings/{}.pdf", cloned.id));
        assert!(win_state.drawings.lock().unwrap().contains_key(&cloned.id));
        assert!(proj.parts[1].drawing_ids.contains(&cloned.id));
        assert_eq!(
            proj.parts[1].latest_drawing_id.as_deref(),
            Some(blank.id.as_str())
        );

        let cloned_model = cloned.model3d.as_ref().unwrap();
        assert_eq!(cloned_model.archive_path, format!("models/{}.step", cloned.id));
        assert_eq!(
            cloned_model.qmesh_archive_path.as_deref(),
            Some(format!("models/{}.qmesh", cloned.id).as_str())
        );
        {
            let mguard = win_state.dirty_model_paths.lock().unwrap();
            assert!(mguard.contains_key(&cloned_model.archive_path));
            assert!(mguard.contains_key(cloned_model.qmesh_archive_path.as_ref().unwrap()));
        }

        let cloned_ws = cloned.draft_workspace.as_ref().unwrap();
        assert_eq!(cloned_ws.read_only, None);
        assert_eq!(cloned_ws.sources.len(), 1);
        let expected_src_arch = format!("drafts/{}/src/part.py", cloned.id);
        assert_eq!(cloned_ws.sources[0].archive_path, expected_src_arch);
        assert_eq!(
            win_state.draft_sources.lock().unwrap().get(&expected_src_arch),
            Some(&b"box = Box(1, 2, 3)".to_vec())
        );

        // 5. Saving via save_project_inner persists drafts/* and clears draft_sources RAM cache
        win_state
            .drawings
            .lock()
            .unwrap()
            .insert(blank.id.clone(), b"%PDF-1.4\n%%EOF\n".to_vec());
        let saved_qone = dir.path().join("draft_roundtrip.qone");
        save_project_inner(&saved_qone, proj.clone(), &win_state).unwrap();
        assert!(win_state.draft_sources.lock().unwrap().is_empty());
        let saved_src_bytes =
            read_qone_entry(&saved_qone, None, &expected_src_arch).unwrap();
        assert_eq!(saved_src_bytes, b"box = Box(1, 2, 3)");

        // 6. Cloning from a saved drawing with empty dirty_model_paths / draft_sources
        //    falls back to open_archive without deadlocking.
        assert!(win_state.dirty_model_paths.lock().unwrap().is_empty());
        let cloned_from_saved = clone_drawing_to_draft_inner(
            &mut proj,
            Some(&win_state),
            &cloned.id,
            Some("Rev B Draft"),
            Some("alice"),
        )
        .unwrap();
        let saved_clone_model = cloned_from_saved.model3d.as_ref().unwrap();
        assert_eq!(
            saved_clone_model.archive_path,
            format!("models/{}.step", cloned_from_saved.id)
        );
        assert!(win_state
            .dirty_model_paths
            .lock()
            .unwrap()
            .contains_key(&saved_clone_model.archive_path));
        assert!(win_state
            .dirty_model_paths
            .lock()
            .unwrap()
            .contains_key(saved_clone_model.qmesh_archive_path.as_ref().unwrap()));
        assert_eq!(
            win_state
                .draft_sources
                .lock()
                .unwrap()
                .get(&format!("drafts/{}/src/part.py", cloned_from_saved.id)),
            Some(&b"box = Box(1, 2, 3)".to_vec())
        );
    }

    #[test]
    fn save_project_evicts_replaced_drawing_from_lru_cache() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("replace_cache.qone");
        let win_state = WindowProjectState::default();

        let (proj, _) = sample_multi_drawing_project();
        let drw_id = proj.drawings[0].id.clone();
        let old_bytes = sample_pdf("old-version");
        let new_bytes = sample_pdf("new-version");

        {
            let mut guard = win_state.drawings.lock().unwrap();
            for d in &proj.drawings {
                guard.insert(d.id.clone(), sample_pdf(&d.id));
            }
            guard.insert(drw_id.clone(), old_bytes.clone());
        }
        save_project_inner(&path, proj.clone(), &win_state).unwrap();

        // Populate LRU cache from open_archive
        let loaded_old = get_drawing_bytes_inner(&drw_id, &win_state).unwrap();
        assert_eq!(loaded_old, old_bytes);

        // Replace drawing bytes in dirty map and save
        win_state
            .drawings
            .lock()
            .unwrap()
            .insert(drw_id.clone(), new_bytes.clone());
        save_project_inner(&path, proj.clone(), &win_state).unwrap();

        // Must return new_bytes, NOT stale old_bytes from drawing_cache
        let loaded_new = get_drawing_bytes_inner(&drw_id, &win_state).unwrap();
        assert_eq!(loaded_new, new_bytes);
    }

    #[test]
    fn embed_dxf_sidecar_images_inlines_imagedef_png_as_999_comments() {
        let dir = tempfile::tempdir().unwrap();
        let img_path = dir.path().join("preview_1.png");
        let png_bytes = vec![0x89u8, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A, 1, 2, 3, 4];
        std::fs::write(&img_path, &png_bytes).unwrap();

        let dxf = b"0\nSECTION\n2\nOBJECTS\n0\nIMAGEDEF\n5\n10\n1\npreview_1.png\n0\nENDSEC\n0\nEOF\n";
        let dxf_path = dir.path().join("sheet.dxf");
        let embedded = embed_dxf_sidecar_images(dxf, &dxf_path);
        assert!(validate_dxf_bytes(&embedded).is_ok());

        let text = String::from_utf8(embedded).unwrap();
        let start_idx = text
            .find("999\nQONE_EMBEDDED_IMAGE_START:preview_1.png:image/png\n")
            .expect("must contain embedded image start comment");
        assert!(text.contains("999\nQONE_EMBEDDED_IMAGE_DATA:"));
        assert!(text.contains("999\nQONE_EMBEDDED_IMAGE_END\n"));
        let eof_idx = text.find("0\nEOF").expect("EOF must remain at end");
        assert!(start_idx < eof_idx);
    }
}

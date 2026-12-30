use crate::project::{
    read_qone_entry, validate_model_archive_path, AppState, Model3dAttachment, WindowProjectState,
};
use crate::windows::WindowRegistry;
use serde::Serialize;
use sha2::{Digest, Sha256};
use std::collections::HashMap;
use std::fs::{self, File};
use std::io::{Read, Write};
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex, OnceLock};
use tauri::ipc::Response;
use tauri::{Emitter, Manager};
use tokio::io::{AsyncBufReadExt, BufReader};
use tokio::process::Command;

const QMESH_CACHE_VERSION: u32 = 4;

fn qmesh_bytes_match_cache_version(bytes: &[u8], expected_version: u32) -> bool {
    if bytes.len() < 12 || &bytes[0..4] != b"QMSH" {
        return false;
    }
    let hdr_len = u32::from_le_bytes([bytes[8], bytes[9], bytes[10], bytes[11]]) as usize;
    if 12 + hdr_len > bytes.len() {
        return false;
    }
    let Ok(hdr) = serde_json::from_slice::<serde_json::Value>(&bytes[12..12 + hdr_len]) else {
        return false;
    };
    hdr.get("cacheVersion")
        .and_then(|v| v.as_u64())
        .is_some_and(|v| v >= u64::from(expected_version))
}

static QMESH_BUILD_LOCKS: OnceLock<Mutex<HashMap<String, Arc<tokio::sync::Mutex<()>>>>> =
    OnceLock::new();

fn qmesh_build_lock_for_key(key: &str) -> Arc<tokio::sync::Mutex<()>> {
    let map = QMESH_BUILD_LOCKS.get_or_init(|| Mutex::new(HashMap::new()));
    let mut guard = match map.lock() {
        Ok(g) => g,
        Err(poisoned) => poisoned.into_inner(),
    };
    guard
        .entry(key.to_string())
        .or_insert_with(|| Arc::new(tokio::sync::Mutex::new(())))
        .clone()
}

fn unique_qmesh_temp_path(qmesh_path: &Path) -> PathBuf {
    let stem = qmesh_path
        .file_stem()
        .and_then(|s| s.to_str())
        .unwrap_or("model");
    qmesh_path.with_file_name(format!("{stem}.{}.qmesh.tmp", uuid::Uuid::new_v4()))
}

static ACTIVE_GEOMETRY_TASKS: OnceLock<Mutex<HashMap<String, tokio::sync::watch::Sender<bool>>>> =
    OnceLock::new();

fn register_geometry_task(task_id: &str) -> tokio::sync::watch::Receiver<bool> {
    let (tx, rx) = tokio::sync::watch::channel(false);
    let map = ACTIVE_GEOMETRY_TASKS.get_or_init(|| Mutex::new(HashMap::new()));
    let mut guard = match map.lock() {
        Ok(g) => g,
        Err(poisoned) => poisoned.into_inner(),
    };
    guard.insert(task_id.to_string(), tx);
    rx
}

fn unregister_geometry_task(task_id: &str) {
    if let Some(map) = ACTIVE_GEOMETRY_TASKS.get() {
        let mut guard = match map.lock() {
            Ok(g) => g,
            Err(poisoned) => poisoned.into_inner(),
        };
        guard.remove(task_id);
    }
}

struct TaskRegistrationGuard(Option<String>);

impl Drop for TaskRegistrationGuard {
    fn drop(&mut self) {
        if let Some(id) = self.0.take() {
            unregister_geometry_task(&id);
        }
    }
}

#[tauri::command]
pub fn cancel_geometry_task(task_id: String) -> Result<(), String> {
    if let Some(map) = ACTIVE_GEOMETRY_TASKS.get() {
        let guard = match map.lock() {
            Ok(g) => g,
            Err(poisoned) => poisoned.into_inner(),
        };
        if let Some(tx) = guard.get(&task_id) {
            let _ = tx.send(true);
        }
    }
    Ok(())
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct GeometryParseProgress {
    pub drawing_id: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub task_id: Option<String>,
    pub stage: String,
    pub progress: f64,
    pub message: String,
}

fn emit_geometry_progress(
    app: &tauri::AppHandle,
    drawing_id: &str,
    task_id: Option<&str>,
    stage: &str,
    progress: f64,
    message: &str,
) {
    let _ = app.emit(
        "geometry:parse-progress",
        GeometryParseProgress {
            drawing_id: drawing_id.to_string(),
            task_id: task_id.map(str::to_string),
            stage: stage.to_string(),
            progress,
            message: message.to_string(),
        },
    );
}

pub fn app_geometry_cache_root(app: &tauri::AppHandle) -> Result<PathBuf, String> {
    let base = app
        .path()
        .app_cache_dir()
        .map_err(|e| format!("Failed to resolve app cache dir: {e}"))?;
    let dir = base.join("geometry-cache");
    fs::create_dir_all(&dir).map_err(|e| format!("Failed to create geometry cache dir: {e}"))?;
    Ok(dir)
}

fn staging_models_dir() -> Result<PathBuf, String> {
    let dir = std::env::temp_dir().join("qone-staged-models");
    fs::create_dir_all(&dir).map_err(|e| format!("Failed to create staged models dir: {e}"))?;
    Ok(dir)
}

fn normalize_ext(path: &Path) -> Result<String, String> {
    let ext = path
        .extension()
        .and_then(|e| e.to_str())
        .map(|s| s.trim().to_ascii_lowercase())
        .filter(|s| !s.is_empty())
        .ok_or_else(|| "Selected 3D file has no extension.".to_string())?;
    match ext.as_str() {
        "step" | "stp" | "iges" | "igs" | "brep" | "glb" | "gltf" | "obj" | "stl" | "3mf" => {
            Ok(ext)
        }
        other => Err(format!("Unsupported 3D model format '.{other}'.")),
    }
}

fn hash_and_copy_file(src: &Path, dst: &Path) -> Result<(u64, String), String> {
    let mut reader =
        File::open(src).map_err(|e| format!("Failed to open '{}': {e}", src.display()))?;
    let mut writer =
        File::create(dst).map_err(|e| format!("Failed to stage '{}': {e}", dst.display()))?;
    let mut hasher = Sha256::new();
    let mut buf = vec![0u8; 64 * 1024];
    let mut total: u64 = 0;
    loop {
        let n = reader
            .read(&mut buf)
            .map_err(|e| format!("Failed to read '{}': {e}", src.display()))?;
        if n == 0 {
            break;
        }
        hasher.update(&buf[..n]);
        writer
            .write_all(&buf[..n])
            .map_err(|e| format!("Failed to write staged model: {e}"))?;
        total += n as u64;
    }
    writer
        .flush()
        .map_err(|e| format!("Failed to flush staged model: {e}"))?;
    let digest = hasher.finalize();
    let hex = digest.iter().map(|b| format!("{b:02x}")).collect::<String>();
    Ok((total, hex))
}

fn resolve_cad_engine_bin(app: &tauri::AppHandle) -> Result<PathBuf, String> {
    if let Ok(env_path) = std::env::var("QONE_CAD_ENGINE_BIN") {
        let p = PathBuf::from(env_path.trim());
        if p.is_file() {
            return Ok(p);
        }
    }

    let exe_name = if cfg!(target_os = "windows") {
        "qone-cad-engine.exe"
    } else {
        "qone-cad-engine"
    };

    if let Ok(res_dir) = app.path().resource_dir() {
        let bundled = res_dir.join("cad-engine").join(exe_name);
        if bundled.is_file() {
            return Ok(bundled);
        }
    }

    // Development fallback relative to workspace / current executable
    let mut candidates = Vec::new();
    if let Ok(cwd) = std::env::current_dir() {
        candidates.push(cwd.join("sidecar/qone-cad-engine/build").join(exe_name));
        candidates.push(cwd.join("../sidecar/qone-cad-engine/build").join(exe_name));
    }
    if let Ok(exe) = std::env::current_exe() {
        if let Some(dir) = exe.parent() {
            candidates.push(dir.join(exe_name));
            candidates.push(dir.join("cad-engine").join(exe_name));
        }
    }
    for cand in candidates {
        if cand.is_file() {
            return Ok(cand);
        }
    }

    Err("qone-cad-engine sidecar binary not found. Set QONE_CAD_ENGINE_BIN or build sidecar/qone-cad-engine.".to_string())
}

fn is_cad_brep_ext(ext: &str) -> bool {
    matches!(
        ext.trim().to_ascii_lowercase().as_str(),
        "step" | "stp" | "iges" | "igs" | "brep"
    )
}

async fn run_cad_engine_to_qmesh(
    app: &tauri::AppHandle,
    drawing_id: &str,
    task_id: Option<&str>,
    model_path: &Path,
    qmesh_path: &Path,
    progress_min: f64,
    progress_max: f64,
    mut cancel_rx: Option<tokio::sync::watch::Receiver<bool>>,
) -> Result<(), String> {
    if cancel_rx.as_ref().is_some_and(|rx| *rx.borrow()) {
        return Err("Task cancelled".to_string());
    }

    let engine_bin = resolve_cad_engine_bin(app)?;
    let tmp_qmesh = unique_qmesh_temp_path(qmesh_path);
    let mut cmd = Command::new(&engine_bin);
    cmd.arg("--input")
        .arg(model_path)
        .arg("--output")
        .arg(&tmp_qmesh)
        .stdout(std::process::Stdio::piped())
        .stderr(std::process::Stdio::piped());

    #[cfg(target_os = "windows")]
    {
        const CREATE_NO_WINDOW: u32 = 0x08000000;
        cmd.creation_flags(CREATE_NO_WINDOW);
    }

    let mut child = cmd
        .spawn()
        .map_err(|e| format!("Failed to spawn qone-cad-engine: {e}"))?;

    if let Some(stdout) = child.stdout.take() {
        let mut lines = BufReader::new(stdout).lines();
        loop {
            if let Some(ref mut rx) = cancel_rx {
                tokio::select! {
                    _ = rx.changed() => {
                        if *rx.borrow() {
                            let _ = child.kill().await;
                            let _ = child.wait().await;
                            let _ = fs::remove_file(&tmp_qmesh);
                            return Err("Task cancelled".to_string());
                        }
                    }
                    res = lines.next_line() => {
                        match res {
                            Ok(Some(line)) => {
                                if let Ok(val) = serde_json::from_str::<serde_json::Value>(&line) {
                                    let raw_p = val["progress"].as_f64().unwrap_or(0.0).clamp(0.0, 1.0);
                                    let mapped = progress_min + raw_p * (progress_max - progress_min);
                                    emit_geometry_progress(
                                        app,
                                        drawing_id,
                                        task_id,
                                        val["stage"].as_str().unwrap_or("parsing"),
                                        mapped,
                                        val["message"].as_str().unwrap_or(""),
                                    );
                                }
                            }
                            Ok(None) | Err(_) => break,
                        }
                    }
                }
            } else {
                match lines.next_line().await {
                    Ok(Some(line)) => {
                        if let Ok(val) = serde_json::from_str::<serde_json::Value>(&line) {
                            let raw_p = val["progress"].as_f64().unwrap_or(0.0).clamp(0.0, 1.0);
                            let mapped = progress_min + raw_p * (progress_max - progress_min);
                            emit_geometry_progress(
                                app,
                                drawing_id,
                                task_id,
                                val["stage"].as_str().unwrap_or("parsing"),
                                mapped,
                                val["message"].as_str().unwrap_or(""),
                            );
                        }
                    }
                    Ok(None) | Err(_) => break,
                }
            }
        }
    }

    let output = child
        .wait_with_output()
        .await
        .map_err(|e| format!("Failed waiting for qone-cad-engine: {e}"))?;
    if cancel_rx.as_ref().is_some_and(|rx| *rx.borrow()) {
        let _ = fs::remove_file(&tmp_qmesh);
        return Err("Task cancelled".to_string());
    }
    if !output.status.success() {
        let stderr = String::from_utf8_lossy(&output.stderr);
        let _ = fs::remove_file(&tmp_qmesh);
        return Err(format!(
            "qone-cad-engine failed ({}): {}",
            output.status,
            stderr.trim()
        ));
    }

    if qmesh_path.is_file() {
        let _ = fs::remove_file(&tmp_qmesh);
    } else {
        fs::rename(&tmp_qmesh, qmesh_path)
            .map_err(|e| format!("Failed to finalize cached qmesh: {e}"))?;
    }
    Ok(())
}

fn resolve_model_disk_path(
    app: &tauri::AppHandle,
    win_state: &WindowProjectState,
    drawing_id: &str,
    archive_path: &str,
    sha256: Option<&str>,
) -> Result<PathBuf, String> {
    if let Ok(guard) = win_state.dirty_model_paths.lock() {
        if let Some(staged) = guard.get(archive_path).or_else(|| guard.get(drawing_id)) {
            if staged.is_file() {
                return Ok(staged.clone());
            }
        }
    }

    validate_model_archive_path(archive_path)?;
    let ext = Path::new(archive_path)
        .extension()
        .and_then(|e| e.to_str())
        .unwrap_or("bin");
    let cache_root = app_geometry_cache_root(app)?;
    let models_cache = cache_root.join("models");
    fs::create_dir_all(&models_cache)
        .map_err(|e| format!("Failed to create models cache dir: {e}"))?;

    let cache_key = sha256
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .unwrap_or(drawing_id);
    let cached_path = models_cache.join(format!("{cache_key}.{ext}"));
    if cached_path.is_file() {
        return Ok(cached_path);
    }

    let open_handle = win_state
        .open_archive
        .lock()
        .map_err(|_| "Internal state lock poisoned.".to_string())?
        .clone();

    if let Some(handle) = open_handle {
        let bytes = read_qone_entry(&handle.path, handle.password.as_deref(), archive_path)
            .map_err(|e| format!("Failed to extract 3D model from .qone: {e}"))?;
        fs::write(&cached_path, &bytes)
            .map_err(|e| format!("Failed to cache extracted 3D model: {e}"))?;
        return Ok(cached_path);
    }

    Err(format!(
        "3D model '{}' is not available locally yet.",
        archive_path
    ))
}

#[tauri::command]
pub async fn attach_drawing_model3d(
    app: tauri::AppHandle,
    drawing_id: String,
    file_path: String,
    task_id: Option<String>,
    window: tauri::WebviewWindow,
    state: tauri::State<'_, AppState>,
    registry: tauri::State<'_, WindowRegistry>,
) -> Result<Model3dAttachment, String> {
    let win_state = state.window_state(&registry.owner_label_for(window.label()));
    ingest_model3d_for_drawing(&app, &win_state, &drawing_id, &file_path, task_id.as_deref()).await
}

pub async fn ingest_model3d_for_drawing(
    app: &tauri::AppHandle,
    win_state: &WindowProjectState,
    drawing_id: &str,
    file_path: &str,
    task_id: Option<&str>,
) -> Result<Model3dAttachment, String> {
    let clean_task_id = task_id
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_string);
    let cancel_rx = clean_task_id.as_deref().map(register_geometry_task);
    let _task_guard = TaskRegistrationGuard(clean_task_id.clone());

    let app_clone = app.clone();
    let drw_id_clone = drawing_id.to_string();
    let file_path_owned = file_path.to_string();

    emit_geometry_progress(
        app,
        drawing_id,
        clean_task_id.as_deref(),
        "copying",
        0.05,
        "Staging & hashing 3D file...",
    );

    let (filename, ext, archive_path, file_size, sha256, staged_path, qmesh_target) =
        tauri::async_runtime::spawn_blocking(move || {
            let src = PathBuf::from(&file_path_owned);
            if !src.is_file() {
                return Err(format!("Selected file does not exist: {file_path_owned}"));
            }
            let ext = normalize_ext(&src)?;
            let filename = src
                .file_name()
                .and_then(|n| n.to_str())
                .ok_or_else(|| "Invalid 3D filename.".to_string())?
                .to_string();
            let stage_dir = staging_models_dir()?;
            let staged_path = stage_dir.join(format!(
                "{}_{}.{}",
                drw_id_clone,
                uuid::Uuid::new_v4(),
                ext
            ));
            let (file_size, sha256) = hash_and_copy_file(&src, &staged_path)?;
            let archive_path = format!("models/{drw_id_clone}.{ext}");

            let qmesh_target = if is_cad_brep_ext(&ext) {
                let cache_root = app_geometry_cache_root(&app_clone)?;
                let qmesh_dir = cache_root.join("qmesh");
                fs::create_dir_all(&qmesh_dir)
                    .map_err(|e| format!("Failed to create qmesh cache dir: {e}"))?;
                Some((
                    qmesh_dir.join(format!("{sha256}.v{QMESH_CACHE_VERSION}.qmesh")),
                    format!("models/{drw_id_clone}.qmesh"),
                ))
            } else {
                None
            };

            Ok::<_, String>((
                filename,
                ext,
                archive_path,
                file_size,
                sha256,
                staged_path,
                qmesh_target,
            ))
        })
        .await
        .map_err(|e| format!("Failed to attach 3D model: {e}"))??;

    if cancel_rx.as_ref().is_some_and(|rx| *rx.borrow()) {
        let _ = fs::remove_file(&staged_path);
        return Err("Task cancelled".to_string());
    }

    {
        if let Ok(mut guard) = win_state.dirty_model_paths.lock() {
            guard.insert(archive_path.clone(), staged_path.clone());
            guard.insert(drawing_id.to_string(), staged_path.clone());
        }
    }

    let qmesh_archive_path = if let Some((qmesh_disk_path, qmesh_entry_path)) = qmesh_target {
        let build_lock = qmesh_build_lock_for_key(&sha256);
        let _build_guard = build_lock.lock().await;
        if qmesh_disk_path.is_file() {
            emit_geometry_progress(
                app,
                drawing_id,
                clean_task_id.as_deref(),
                "tessellating",
                0.85,
                "Reusing cached 3D mesh...",
            );
        } else {
            emit_geometry_progress(
                app,
                drawing_id,
                clean_task_id.as_deref(),
                "tessellating",
                0.15,
                "Converting 3D CAD geometry...",
            );
            if let Err(err) = run_cad_engine_to_qmesh(
                app,
                drawing_id,
                clean_task_id.as_deref(),
                &staged_path,
                &qmesh_disk_path,
                0.15,
                0.85,
                cancel_rx,
            )
            .await
            {
                if let Ok(mut guard) = win_state.dirty_model_paths.lock() {
                    let prefix = format!("models/{drawing_id}.");
                    guard.retain(|k, _| k != drawing_id && !k.starts_with(&prefix));
                }
                let _ = fs::remove_file(&staged_path);
                return Err(err);
            }
        }
        if let Ok(mut guard) = win_state.dirty_model_paths.lock() {
            guard.insert(qmesh_entry_path.clone(), qmesh_disk_path);
        }
        Some(qmesh_entry_path)
    } else {
        None
    };

    emit_geometry_progress(
        app,
        drawing_id,
        clean_task_id.as_deref(),
        "ready",
        0.88,
        "3D cache ready",
    );

    Ok(Model3dAttachment {
        filename,
        archive_path,
        format: ext,
        file_size,
        sha256: Some(sha256),
        qmesh_archive_path,
        saved_views: Vec::new(),
    })
}

#[tauri::command]
pub fn remove_drawing_model3d(
    drawing_id: String,
    window: tauri::WebviewWindow,
    state: tauri::State<'_, AppState>,
    registry: tauri::State<'_, WindowRegistry>,
) -> Result<(), String> {
    let win_state = state.window_state(&registry.owner_label_for(window.label()));
    if let Ok(mut guard) = win_state.dirty_model_paths.lock() {
        let prefix = format!("models/{drawing_id}.");
        guard.retain(|k, _| k != &drawing_id && !k.starts_with(&prefix));
    }
    Ok(())
}

#[tauri::command]
pub async fn cache_drawing_model3d_blob(
    app: tauri::AppHandle,
    drawing_id: String,
    archive_path: String,
    sha256: Option<String>,
    bytes: Vec<u8>,
) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || {
        validate_model_archive_path(&archive_path)?;
        let ext = Path::new(&archive_path)
            .extension()
            .and_then(|e| e.to_str())
            .unwrap_or("bin");
        let cache_root = app_geometry_cache_root(&app)?;
        let models_cache = cache_root.join("models");
        fs::create_dir_all(&models_cache)
            .map_err(|e| format!("Failed to create models cache dir: {e}"))?;
        let cache_key = sha256
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .unwrap_or(&drawing_id);
        let cached_path = models_cache.join(format!("{cache_key}.{ext}"));
        fs::write(&cached_path, &bytes)
            .map_err(|e| format!("Failed to write model cache blob: {e}"))?;
        Ok(())
    })
    .await
    .map_err(|e| format!("Failed to cache model blob: {e}"))?
}

#[tauri::command]
pub async fn cache_drawing_model3d_qmesh_blob(
    app: tauri::AppHandle,
    drawing_id: String,
    qmesh_archive_path: String,
    sha256: Option<String>,
    bytes: Vec<u8>,
) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || {
        validate_model_archive_path(&qmesh_archive_path)?;
        let cache_root = app_geometry_cache_root(&app)?;
        let qmesh_dir = cache_root.join("qmesh");
        fs::create_dir_all(&qmesh_dir)
            .map_err(|e| format!("Failed to create qmesh cache dir: {e}"))?;
        let key = sha256
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .unwrap_or(&drawing_id);
        let qmesh_path = qmesh_dir.join(format!("{key}.v{QMESH_CACHE_VERSION}.qmesh"));
        let tmp_qmesh = unique_qmesh_temp_path(&qmesh_path);
        fs::write(&tmp_qmesh, &bytes)
            .map_err(|e| format!("Failed to write qmesh cache blob: {e}"))?;
        if qmesh_path.is_file() {
            let _ = fs::remove_file(&tmp_qmesh);
        } else {
            fs::rename(&tmp_qmesh, &qmesh_path)
                .map_err(|e| format!("Failed to finalize qmesh cache blob: {e}"))?;
        }
        Ok(())
    })
    .await
    .map_err(|e| format!("Failed to cache qmesh blob: {e}"))?
}

#[tauri::command]
pub async fn load_drawing_model3d_raw(
    app: tauri::AppHandle,
    drawing_id: String,
    archive_path: String,
    sha256: Option<String>,
    window: tauri::WebviewWindow,
    state: tauri::State<'_, AppState>,
    registry: tauri::State<'_, WindowRegistry>,
) -> Result<Response, String> {
    let win_state = state.window_state(&registry.owner_label_for(window.label()));
    let bytes = tauri::async_runtime::spawn_blocking(move || {
        let model_path = resolve_model_disk_path(
            &app,
            &win_state,
            &drawing_id,
            &archive_path,
            sha256.as_deref(),
        )?;
        fs::read(&model_path)
            .map_err(|e| format!("Failed to read 3D model '{}': {e}", model_path.display()))
    })
    .await
    .map_err(|e| format!("Failed to load 3D model: {e}"))??;

    Ok(Response::new(bytes))
}

#[tauri::command]
pub async fn load_drawing_model3d_qmesh(
    app: tauri::AppHandle,
    drawing_id: String,
    archive_path: String,
    sha256: Option<String>,
    qmesh_archive_path: Option<String>,
    window: tauri::WebviewWindow,
    state: tauri::State<'_, AppState>,
    registry: tauri::State<'_, WindowRegistry>,
) -> Result<Response, String> {
    let win_state = state.window_state(&registry.owner_label_for(window.label()));
    let app_clone = app.clone();
    let drw_id_clone = drawing_id.clone();
    let sha_clone = sha256.clone();
    let qmesh_entry = qmesh_archive_path
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_string)
        .unwrap_or_else(|| format!("models/{drawing_id}.qmesh"));

    let (qmesh_path, cache_key) = tauri::async_runtime::spawn_blocking(move || {
        let cache_root = app_geometry_cache_root(&app_clone)?;
        let qmesh_dir = cache_root.join("qmesh");
        fs::create_dir_all(&qmesh_dir)
            .map_err(|e| format!("Failed to create qmesh cache dir: {e}"))?;
        let key = sha_clone
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .unwrap_or(&drw_id_clone)
            .to_string();
        let qmesh_path = qmesh_dir.join(format!("{key}.v{QMESH_CACHE_VERSION}.qmesh"));
        Ok::<_, String>((qmesh_path, key))
    })
    .await
    .map_err(|e| format!("Failed to prepare qmesh cache: {e}"))??;

    let build_lock = qmesh_build_lock_for_key(&cache_key);
    let _build_guard = build_lock.lock().await;

    if !qmesh_path.is_file() {
        let extracted_from_archive = {
            let dirty_match = win_state
                .dirty_model_paths
                .lock()
                .ok()
                .and_then(|g| g.get(&qmesh_entry).cloned())
                .filter(|p| {
                    p.is_file()
                        && fs::read(p)
                            .ok()
                            .is_some_and(|bytes| qmesh_bytes_match_cache_version(&bytes, QMESH_CACHE_VERSION))
                });

            if let Some(dirty_path) = dirty_match {
                let tmp_qmesh = unique_qmesh_temp_path(&qmesh_path);
                fs::copy(&dirty_path, &tmp_qmesh)
                    .map_err(|e| format!("Failed to copy staged qmesh: {e}"))?;
                let _ = fs::rename(&tmp_qmesh, &qmesh_path);
                true
            } else {
                let open_handle = win_state
                    .open_archive
                    .lock()
                    .map_err(|_| "Internal state lock poisoned.".to_string())?
                    .clone();
                if let Some(handle) = open_handle {
                    if let Ok(bytes) =
                        read_qone_entry(&handle.path, handle.password.as_deref(), &qmesh_entry)
                    {
                        if qmesh_bytes_match_cache_version(&bytes, QMESH_CACHE_VERSION) {
                            let tmp_qmesh = unique_qmesh_temp_path(&qmesh_path);
                            fs::write(&tmp_qmesh, &bytes)
                                .map_err(|e| format!("Failed to write extracted qmesh: {e}"))?;
                            if qmesh_path.is_file() {
                                let _ = fs::remove_file(&tmp_qmesh);
                            } else {
                                fs::rename(&tmp_qmesh, &qmesh_path)
                                    .map_err(|e| format!("Failed to finalize extracted qmesh: {e}"))?;
                            }
                            true
                        } else {
                            false
                        }
                    } else {
                        false
                    }
                } else {
                    false
                }
            }
        };

        if !extracted_from_archive {
            let app_res = app.clone();
            let win_res = win_state.clone();
            let drw_res = drawing_id.clone();
            let arch_res = archive_path.clone();
            let sha_res = sha256.clone();
            let model_path = tauri::async_runtime::spawn_blocking(move || {
                resolve_model_disk_path(
                    &app_res,
                    &win_res,
                    &drw_res,
                    &arch_res,
                    sha_res.as_deref(),
                )
            })
            .await
            .map_err(|e| format!("Failed to resolve model path: {e}"))??;

            run_cad_engine_to_qmesh(
                &app,
                &drawing_id,
                None,
                &model_path,
                &qmesh_path,
                0.0,
                1.0,
                None,
            )
            .await?;
            if let Ok(mut guard) = win_state.dirty_model_paths.lock() {
                guard.insert(qmesh_entry, qmesh_path.clone());
            }
        }
    }

    let bytes = tokio::fs::read(&qmesh_path)
        .await
        .map_err(|e| format!("Failed to read cached qmesh: {e}"))?;
    Ok(Response::new(bytes))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn qmesh_build_lock_reuses_mutex_per_key_and_temp_paths_are_unique() {
        let a1 = qmesh_build_lock_for_key("sha-abc");
        let a2 = qmesh_build_lock_for_key("sha-abc");
        let b1 = qmesh_build_lock_for_key("sha-def");
        assert!(Arc::ptr_eq(&a1, &a2));
        assert!(!Arc::ptr_eq(&a1, &b1));

        let target = PathBuf::from("/tmp/cache/sha-abc.qmesh");
        let t1 = unique_qmesh_temp_path(&target);
        let t2 = unique_qmesh_temp_path(&target);
        assert_ne!(t1, t2);
        assert!(t1.to_string_lossy().ends_with(".qmesh.tmp"));
    }

    #[test]
    fn register_and_cancel_geometry_task_signals_watch_and_cleans_up() {
        let rx = register_geometry_task("task-cancel-test");
        assert!(!*rx.borrow());
        cancel_geometry_task("task-cancel-test".to_string()).unwrap();
        assert!(*rx.borrow());
        unregister_geometry_task("task-cancel-test");
        assert!(!ACTIVE_GEOMETRY_TASKS
            .get()
            .unwrap()
            .lock()
            .unwrap()
            .contains_key("task-cancel-test"));
    }

    fn make_qmesh_header_bytes(header_json: &str) -> Vec<u8> {
        let mut buf = Vec::with_capacity(12 + header_json.len());
        buf.extend_from_slice(b"QMSH");
        buf.extend_from_slice(&1u32.to_le_bytes());
        buf.extend_from_slice(&(header_json.len() as u32).to_le_bytes());
        buf.extend_from_slice(header_json.as_bytes());
        buf
    }

    #[test]
    fn qmesh_cache_version_check_rejects_legacy_and_corrupt_headers() {
        let legacy = make_qmesh_header_bytes(r#"{"nodes":[],"meshes":[]}"#);
        let v3 = make_qmesh_header_bytes(r#"{"cacheVersion":3,"nodes":[],"meshes":[]}"#);
        let v4 = make_qmesh_header_bytes(r#"{"cacheVersion":4,"nodes":[],"meshes":[]}"#);
        let v5 = make_qmesh_header_bytes(r#"{"cacheVersion":5,"nodes":[],"meshes":[]}"#);

        assert!(!qmesh_bytes_match_cache_version(&legacy, 4));
        assert!(!qmesh_bytes_match_cache_version(&v3, 4));
        assert!(qmesh_bytes_match_cache_version(&v4, 4));
        assert!(qmesh_bytes_match_cache_version(&v5, 4));

        assert!(!qmesh_bytes_match_cache_version(b"NOPE12345678", 4));
        let mut truncated = make_qmesh_header_bytes(r#"{"cacheVersion":4}"#);
        truncated.pop();
        assert!(!qmesh_bytes_match_cache_version(&truncated, 4));
    }
}

use crate::db::Db;
use crate::project_store::ProjectLocks;
use chrono::{DateTime, Utc};
use rusqlite::Connection;
use serde::{Deserialize, Serialize};
use std::fs::{self, File};
use std::io::{self, Read, Write};
use std::path::{Component, Path, PathBuf};
use tempfile::{tempdir_in, NamedTempFile};
use uuid::Uuid;
use zip::write::SimpleFileOptions;
use zip::{CompressionMethod, ZipArchive, ZipWriter};

const BACKUP_SUFFIX: &str = ".qone-backup.zip";
const MANIFEST_ENTRY: &str = "backup_manifest.json";

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BackupEntry {
    pub id: String,
    pub filename: String,
    pub size_bytes: u64,
    pub created_at: String,
    pub trigger: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct BackupManifest {
    version: u32,
    created_at: String,
    trigger: String,
}

pub fn backups_dir(data_dir: &Path) -> PathBuf {
    data_dir.join("backups")
}

pub fn validate_backup_id(id: &str) -> Result<&str, String> {
    if id.is_empty()
        || id.contains('/')
        || id.contains('\\')
        || id.contains("..")
        || !id.ends_with(BACKUP_SUFFIX)
    {
        return Err("Invalid backup ID.".to_string());
    }
    Ok(id)
}

fn add_dir_to_zip<W: Write + io::Seek>(
    zip: &mut ZipWriter<W>,
    base_dir: &Path,
    prefix: &str,
    options: SimpleFileOptions,
) -> Result<(), String> {
    if !base_dir.exists() {
        return Ok(());
    }
    let entries = fs::read_dir(base_dir).map_err(|e| e.to_string())?;
    for entry in entries.flatten() {
        let path = entry.path();
        let name = entry.file_name();
        let name_str = name.to_string_lossy();
        let rel = if prefix.is_empty() {
            name_str.to_string()
        } else {
            format!("{prefix}/{name_str}")
        };
        if path.is_dir() {
            add_dir_to_zip(zip, &path, &rel, options)?;
        } else if path.is_file() {
            zip.start_file(&rel, options).map_err(|e| e.to_string())?;
            let mut f = File::open(&path).map_err(|e| e.to_string())?;
            io::copy(&mut f, zip).map_err(|e| e.to_string())?;
        }
    }
    Ok(())
}

pub fn create_backup_inner(
    db: &Db,
    data_dir: &Path,
    trigger: &str,
    retain_auto_count: Option<u32>,
) -> Result<BackupEntry, String> {
    let dir = backups_dir(data_dir);
    fs::create_dir_all(&dir).map_err(|e| format!("Failed to create backups dir: {e}"))?;

    let now = Utc::now();
    let created_at = now.to_rfc3339();
    let stamp = now.format("%Y%m%d-%H%M%S").to_string();
    let short_id = Uuid::new_v4().simple().to_string();
    let short8 = &short_id[..8];
    let filename = format!("backup-{stamp}-{trigger}-{short8}{BACKUP_SUFFIX}");
    let dest_path = dir.join(&filename);

    let db_snap = NamedTempFile::new_in(&dir).map_err(|e| e.to_string())?;
    let db_snap_path = db_snap.path().to_path_buf();
    let _ = fs::remove_file(&db_snap_path);
    {
        let conn = db.conn.lock().map_err(|_| "DB lock poisoned".to_string())?;
        let escaped = db_snap_path.to_string_lossy().replace('\'', "''");
        conn.execute_batch(&format!("VACUUM INTO '{escaped}';"))
            .map_err(|e| format!("Failed to snapshot database: {e}"))?;
    }

    let tmp_zip = NamedTempFile::new_in(&dir).map_err(|e| e.to_string())?;
    {
        let mut zip = ZipWriter::new(tmp_zip.as_file());
        let opts = SimpleFileOptions::default().compression_method(CompressionMethod::Deflated);

        let manifest = BackupManifest {
            version: 1,
            created_at: created_at.clone(),
            trigger: trigger.to_string(),
        };
        let manifest_bytes = serde_json::to_vec_pretty(&manifest).map_err(|e| e.to_string())?;
        zip.start_file(MANIFEST_ENTRY, opts)
            .map_err(|e| e.to_string())?;
        zip.write_all(&manifest_bytes).map_err(|e| e.to_string())?;

        zip.start_file("server.db", opts).map_err(|e| e.to_string())?;
        let mut db_file = File::open(&db_snap_path).map_err(|e| e.to_string())?;
        io::copy(&mut db_file, &mut zip).map_err(|e| e.to_string())?;

        for fname in ["config.json", "server_identity.key"] {
            let p = data_dir.join(fname);
            if p.is_file() {
                zip.start_file(fname, opts).map_err(|e| e.to_string())?;
                let mut f = File::open(&p).map_err(|e| e.to_string())?;
                io::copy(&mut f, &mut zip).map_err(|e| e.to_string())?;
            }
        }

        add_dir_to_zip(&mut zip, &data_dir.join("projects"), "projects", opts)?;
        zip.finish().map_err(|e| e.to_string())?;
    }
    let _ = fs::remove_file(&db_snap_path);

    tmp_zip.as_file().sync_all().map_err(|e| e.to_string())?;
    tmp_zip.persist(&dest_path).map_err(|e| e.error.to_string())?;
    let size_bytes = fs::metadata(&dest_path).map(|m| m.len()).unwrap_or(0);

    if trigger == "auto" {
        if let Some(max_retain) = retain_auto_count {
            let keep = max_retain.max(1) as usize;
            let mut auto_entries: Vec<BackupEntry> = list_backups(data_dir)?
                .into_iter()
                .filter(|b| b.trigger == "auto")
                .collect();
            if auto_entries.len() > keep {
                for old in auto_entries.drain(keep..) {
                    let _ = fs::remove_file(dir.join(&old.filename));
                }
            }
        }
    }

    Ok(BackupEntry {
        id: filename.clone(),
        filename,
        size_bytes,
        created_at,
        trigger: trigger.to_string(),
    })
}

pub async fn create_backup(
    db: &Db,
    locks: &ProjectLocks,
    data_dir: &Path,
    trigger: &str,
    retain_auto_count: Option<u32>,
) -> Result<BackupEntry, String> {
    let _guard = locks.mode_read().await;
    create_backup_inner(db, data_dir, trigger, retain_auto_count)
}

fn parse_backup_entry(path: &Path) -> Option<BackupEntry> {
    let filename = path.file_name()?.to_str()?.to_string();
    if !filename.ends_with(BACKUP_SUFFIX) {
        return None;
    }
    let meta = fs::metadata(path).ok()?;
    let size_bytes = meta.len();

    let mut created_at = meta
        .modified()
        .ok()
        .map(|t| DateTime::<Utc>::from(t).to_rfc3339())
        .unwrap_or_else(|| Utc::now().to_rfc3339());
    let mut trigger = if filename.contains("-auto-") {
        "auto".to_string()
    } else if filename.contains("-pre-restore-") {
        "pre-restore".to_string()
    } else if filename.contains("-uploaded-") {
        "uploaded".to_string()
    } else {
        "manual".to_string()
    };

    if let Ok(file) = File::open(path) {
        if let Ok(mut archive) = ZipArchive::new(file) {
            if let Ok(mut mf) = archive.by_name(MANIFEST_ENTRY) {
                let mut buf = String::new();
                if mf.read_to_string(&mut buf).is_ok() {
                    if let Ok(parsed) = serde_json::from_str::<BackupManifest>(&buf) {
                        created_at = parsed.created_at;
                        trigger = parsed.trigger;
                    }
                }
            }
        }
    }

    Some(BackupEntry {
        id: filename.clone(),
        filename,
        size_bytes,
        created_at,
        trigger,
    })
}

pub fn list_backups(data_dir: &Path) -> Result<Vec<BackupEntry>, String> {
    let dir = backups_dir(data_dir);
    if !dir.exists() {
        return Ok(Vec::new());
    }
    let mut list = Vec::new();
    let entries = fs::read_dir(&dir).map_err(|e| e.to_string())?;
    for entry in entries.flatten() {
        let p = entry.path();
        if p.is_file() {
            if let Some(item) = parse_backup_entry(&p) {
                list.push(item);
            }
        }
    }
    list.sort_by(|a, b| b.created_at.cmp(&a.created_at));
    Ok(list)
}

pub fn validate_backup_archive(path: &Path) -> Result<(), String> {
    let file = File::open(path).map_err(|e| format!("Failed to open backup archive: {e}"))?;
    let mut archive =
        ZipArchive::new(file).map_err(|e| format!("Invalid backup zip archive: {e}"))?;
    let mut has_db = false;
    for i in 0..archive.len() {
        let entry = archive.by_index(i).map_err(|e| e.to_string())?;
        let entry_path = Path::new(entry.name());
        for comp in entry_path.components() {
            if matches!(comp, Component::ParentDir | Component::RootDir | Component::Prefix(_)) {
                return Err("Unsafe path inside backup archive.".to_string());
            }
        }
        if entry.name() == "server.db" {
            has_db = true;
        }
    }
    if !has_db {
        return Err("Backup archive is missing server.db.".to_string());
    }
    Ok(())
}

pub fn finalize_uploaded_backup(temp_path: &Path, data_dir: &Path) -> Result<BackupEntry, String> {
    validate_backup_archive(temp_path)?;
    let dir = backups_dir(data_dir);
    fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    let now = Utc::now();
    let stamp = now.format("%Y%m%d-%H%M%S").to_string();
    let short_id = Uuid::new_v4().simple().to_string();
    let filename = format!("backup-{stamp}-uploaded-{}{BACKUP_SUFFIX}", &short_id[..8]);
    let dest = dir.join(&filename);
    fs::rename(temp_path, &dest).or_else(|_| {
        fs::copy(temp_path, &dest)?;
        let _ = fs::remove_file(temp_path);
        Ok::<(), io::Error>(())
    }).map_err(|e| format!("Failed to store uploaded backup: {e}"))?;
    parse_backup_entry(&dest).ok_or_else(|| "Failed to read stored backup entry.".to_string())
}

pub async fn restore_backup(
    db: &Db,
    locks: &ProjectLocks,
    data_dir: &Path,
    backup_id: &str,
) -> Result<BackupEntry, String> {
    let clean_id = validate_backup_id(backup_id)?;
    let archive_path = backups_dir(data_dir).join(clean_id);
    if !archive_path.is_file() {
        return Err("Backup file not found.".to_string());
    }
    validate_backup_archive(&archive_path)?;

    let _guard = locks.mode_write().await;
    let pre_restore = create_backup_inner(db, data_dir, "pre-restore", None)?;

    let stage_dir = tempdir_in(data_dir).map_err(|e| e.to_string())?;
    let staged_db = stage_dir.path().join("server.db");
    let staged_projects = stage_dir.path().join("projects");
    fs::create_dir_all(&staged_projects).map_err(|e| e.to_string())?;

    {
        let file = File::open(&archive_path).map_err(|e| e.to_string())?;
        let mut archive = ZipArchive::new(file).map_err(|e| e.to_string())?;
        for i in 0..archive.len() {
            let mut entry = archive.by_index(i).map_err(|e| e.to_string())?;
            if entry.is_dir() {
                continue;
            }
            let name = entry.name().to_string();
            if name == "server.db" {
                let mut out = File::create(&staged_db).map_err(|e| e.to_string())?;
                io::copy(&mut entry, &mut out).map_err(|e| e.to_string())?;
            } else if name == "config.json" || name == "server_identity.key" {
                let dest = stage_dir.path().join(&name);
                let mut out = File::create(&dest).map_err(|e| e.to_string())?;
                io::copy(&mut entry, &mut out).map_err(|e| e.to_string())?;
            } else if let Some(rel) = name.strip_prefix("projects/") {
                let dest = staged_projects.join(rel);
                if let Some(parent) = dest.parent() {
                    fs::create_dir_all(parent).map_err(|e| e.to_string())?;
                }
                let mut out = File::create(&dest).map_err(|e| e.to_string())?;
                io::copy(&mut entry, &mut out).map_err(|e| e.to_string())?;
            }
        }
    }

    {
        let src = Connection::open(&staged_db)
            .map_err(|e| format!("Failed to open backup server.db: {e}"))?;
        let mut dst = db.conn.lock().map_err(|_| "DB lock poisoned".to_string())?;
        let backup = rusqlite::backup::Backup::new(&src, &mut dst)
            .map_err(|e| format!("Failed to initialize SQLite restore: {e}"))?;
        backup
            .step(-1)
            .map_err(|e| format!("Failed to restore SQLite database: {e}"))?;
    }
    db.migrate()?;

    let live_projects = data_dir.join("projects");
    let old_projects = stage_dir.path().join("projects_old");
    if live_projects.exists() {
        fs::rename(&live_projects, &old_projects).map_err(|e| e.to_string())?;
    }
    if let Err(e) = fs::rename(&staged_projects, &live_projects) {
        if old_projects.exists() {
            let _ = fs::rename(&old_projects, &live_projects);
        }
        return Err(format!("Failed to restore projects directory: {e}"));
    }

    for fname in ["config.json", "server_identity.key"] {
        let staged = stage_dir.path().join(fname);
        if staged.is_file() {
            fs::copy(&staged, data_dir.join(fname)).map_err(|e| e.to_string())?;
        }
    }

    Ok(pre_restore)
}

pub fn delete_backup(data_dir: &Path, backup_id: &str) -> Result<(), String> {
    let clean_id = validate_backup_id(backup_id)?;
    let path = backups_dir(data_dir).join(clean_id);
    if !path.is_file() {
        return Err("Backup file not found.".to_string());
    }
    fs::remove_file(path).map_err(|e| e.to_string())
}

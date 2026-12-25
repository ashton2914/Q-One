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

fn default_true() -> bool {
    true
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BackupEntry {
    pub id: String,
    pub filename: String,
    pub size_bytes: u64,
    pub created_at: String,
    pub trigger: String,
    #[serde(default = "default_true")]
    pub include_projects: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct BackupManifest {
    version: u32,
    created_at: String,
    trigger: String,
    #[serde(default = "default_true")]
    include_projects: bool,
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
    include_projects: bool,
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

    if !include_projects {
        let snap_conn = Connection::open(&db_snap_path)
            .map_err(|e| format!("Failed to open snapshot database for project pruning: {e}"))?;
        snap_conn
            .execute_batch(
                r#"
                PRAGMA foreign_keys = OFF;
                DELETE FROM resource_acls;
                DELETE FROM part_group_members;
                DELETE FROM part_group_settings;
                DELETE FROM part_acls;
                DELETE FROM part_drawing_admins;
                DELETE FROM project_group_members;
                DELETE FROM project_members;
                DELETE FROM project_units;
                DELETE FROM project_keys;
                DELETE FROM audit_logs;
                DELETE FROM projects;
                PRAGMA foreign_keys = ON;
                VACUUM;
                "#,
            )
            .map_err(|e| format!("Failed to strip project tables from backup snapshot: {e}"))?;
    }

    let tmp_zip = NamedTempFile::new_in(&dir).map_err(|e| e.to_string())?;
    {
        let mut zip = ZipWriter::new(tmp_zip.as_file());
        let opts = SimpleFileOptions::default().compression_method(CompressionMethod::Deflated);

        let manifest = BackupManifest {
            version: 1,
            created_at: created_at.clone(),
            trigger: trigger.to_string(),
            include_projects,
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

        if include_projects {
            add_dir_to_zip(&mut zip, &data_dir.join("projects"), "projects", opts)?;
        }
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
        include_projects,
    })
}

pub async fn create_backup(
    db: &Db,
    locks: &ProjectLocks,
    data_dir: &Path,
    trigger: &str,
    retain_auto_count: Option<u32>,
    include_projects: bool,
) -> Result<BackupEntry, String> {
    let _guard = locks.mode_read().await;
    create_backup_inner(db, data_dir, trigger, retain_auto_count, include_projects)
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

    let mut include_projects = true;

    if let Ok(file) = File::open(path) {
        if let Ok(mut archive) = ZipArchive::new(file) {
            if let Ok(mut mf) = archive.by_name(MANIFEST_ENTRY) {
                let mut buf = String::new();
                if mf.read_to_string(&mut buf).is_ok() {
                    if let Ok(parsed) = serde_json::from_str::<BackupManifest>(&buf) {
                        created_at = parsed.created_at;
                        trigger = parsed.trigger;
                        include_projects = parsed.include_projects;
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
        include_projects,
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
    let pre_restore = create_backup_inner(db, data_dir, "pre-restore", None, true)?;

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
            let dest = data_dir.join(fname);
            if fname == "config.json" {
                if let Ok(text) = fs::read_to_string(&staged) {
                    if let Ok(mut val) = serde_json::from_str::<serde_json::Value>(&text) {
                        if let Some(obj) = val.as_object_mut() {
                            obj.insert(
                                "dataDir".to_string(),
                                serde_json::Value::String(data_dir.to_string_lossy().into_owned()),
                            );
                            if let Ok(pretty) = serde_json::to_string_pretty(&val) {
                                fs::write(&dest, format!("{pretty}\n")).map_err(|e| e.to_string())?;
                                continue;
                            }
                        }
                    }
                }
            }
            fs::copy(&staged, dest).map_err(|e| e.to_string())?;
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

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn backup_can_include_or_exclude_project_files_and_permissions() {
        let dir = std::env::temp_dir().join(format!("qone_backup_opt_{}", Uuid::new_v4()));
        fs::create_dir_all(dir.join("projects/p1/blobs")).unwrap();
        fs::write(dir.join("projects/p1/blobs/sample.pdf"), b"%PDF-1.4").unwrap();
        fs::write(dir.join("config.json"), b"{}").unwrap();

        let db = Db::open(&dir).unwrap();
        {
            let conn = db.conn.lock().unwrap();
            conn.execute(
                "INSERT INTO users (id, username, password_hash, created_at) VALUES ('u1', 'alice', 'h', 't')",
                [],
            )
            .unwrap();
            conn.execute(
                "INSERT INTO teams (id, name, description, created_at) VALUES ('t1', 'Eng', '', 't')",
                [],
            )
            .unwrap();
            conn.execute(
                "INSERT INTO team_members (team_id, user_id, role_id) VALUES ('t1', 'u1', 'role_viewer')",
                [],
            )
            .unwrap();
            conn.execute(
                "INSERT INTO projects (id, name, created_at, updated_at, created_by) VALUES ('p1', 'Proj', 't', 't', 'alice')",
                [],
            )
            .unwrap();
            conn.execute(
                "INSERT INTO project_units (project_id, unit_key, version, updated_at, updated_by, payload_json) VALUES ('p1', 'part_tree', 1, 't', 'alice', X'5B5D')",
                [],
            )
            .unwrap();
            conn.execute(
                "INSERT INTO part_group_members (id, project_id, part_id, group_key, role_level, principal_type, principal_id, include_downstream) VALUES ('m1', 'p1', 'root', 'part', 'access', 'user', 'u1', 0)",
                [],
            )
            .unwrap();
            conn.execute(
                "INSERT INTO resource_acls (project_id, resource_kind, resource_id, user_id, role) VALUES ('p1', 'annotset', 'as1', 'u1', 'owner')",
                [],
            )
            .unwrap();
        }

        // Full backup includes projects/ and project tables
        let full = create_backup_inner(&db, &dir, "manual", None, true).unwrap();
        assert!(full.include_projects);
        {
            let f = File::open(backups_dir(&dir).join(&full.filename)).unwrap();
            let mut z = ZipArchive::new(f).unwrap();
            assert!(z.by_name("projects/p1/blobs/sample.pdf").is_ok());
        }

        // Config-only backup omits projects/ and strips project & project-permission tables while keeping users/teams
        let cfg_only = create_backup_inner(&db, &dir, "manual", None, false).unwrap();
        assert!(!cfg_only.include_projects);
        let listed = list_backups(&dir).unwrap();
        let listed_cfg = listed.iter().find(|b| b.id == cfg_only.id).unwrap();
        assert!(!listed_cfg.include_projects);

        let inspect_dir = dir.join("inspect_db");
        fs::create_dir_all(&inspect_dir).unwrap();
        let db_copy = inspect_dir.join("server.db");
        {
            let f = File::open(backups_dir(&dir).join(&cfg_only.filename)).unwrap();
            let mut z = ZipArchive::new(f).unwrap();
            assert!(z.by_name("projects/p1/blobs/sample.pdf").is_err());
            let mut db_entry = z.by_name("server.db").unwrap();
            let mut out = File::create(&db_copy).unwrap();
            io::copy(&mut db_entry, &mut out).unwrap();
        }
        let snap_conn = Connection::open(&db_copy).unwrap();
        let user_count: i64 = snap_conn.query_row("SELECT COUNT(*) FROM users", [], |r| r.get(0)).unwrap();
        let team_count: i64 = snap_conn.query_row("SELECT COUNT(*) FROM teams", [], |r| r.get(0)).unwrap();
        let proj_count: i64 = snap_conn.query_row("SELECT COUNT(*) FROM projects", [], |r| r.get(0)).unwrap();
        let pgm_count: i64 = snap_conn.query_row("SELECT COUNT(*) FROM part_group_members", [], |r| r.get(0)).unwrap();
        let racl_count: i64 = snap_conn.query_row("SELECT COUNT(*) FROM resource_acls", [], |r| r.get(0)).unwrap();
        assert_eq!(user_count, 1);
        assert_eq!(team_count, 1);
        assert_eq!(proj_count, 0);
        assert_eq!(pgm_count, 0);
        assert_eq!(racl_count, 0);

        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn restore_backup_normalizes_config_data_dir() {
        let src_dir = std::env::temp_dir().join(format!("qone_restore_src_{}", Uuid::new_v4()));
        let dst_dir = std::env::temp_dir().join(format!("qone_restore_dst_{}", Uuid::new_v4()));
        fs::create_dir_all(src_dir.join("projects")).unwrap();
        fs::create_dir_all(dst_dir.join("projects")).unwrap();
        fs::write(
            src_dir.join("config.json"),
            r#"{"host":"127.0.0.1","port":7480,"dataDir":"/data"}"#,
        )
        .unwrap();

        let src_db = Db::open(&src_dir).unwrap();
        let entry = create_backup_inner(&src_db, &src_dir, "manual", None, true).unwrap();
        let backup_bytes = fs::read(backups_dir(&src_dir).join(&entry.filename)).unwrap();
        let dst_backups_dir = backups_dir(&dst_dir);
        fs::create_dir_all(&dst_backups_dir).unwrap();
        let backup_id = "incoming.qone-backup.zip";
        fs::write(dst_backups_dir.join(backup_id), backup_bytes).unwrap();

        let dst_db = Db::open(&dst_dir).unwrap();
        let locks = ProjectLocks::default();
        let rt = tokio::runtime::Runtime::new().unwrap();
        rt.block_on(async {
            restore_backup(&dst_db, &locks, &dst_dir, backup_id)
                .await
                .unwrap();
        });

        let restored_cfg: serde_json::Value =
            serde_json::from_str(&fs::read_to_string(dst_dir.join("config.json")).unwrap())
                .unwrap();
        assert_eq!(
            restored_cfg.get("dataDir").and_then(|v| v.as_str()),
            Some(dst_dir.to_string_lossy().as_ref())
        );

        let _ = fs::remove_dir_all(&src_dir);
        let _ = fs::remove_dir_all(&dst_dir);
    }
}

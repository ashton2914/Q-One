use serde::{Deserialize, Serialize};
use std::fs::{self, File, OpenOptions, TryLockError};
use std::io::{ErrorKind, Read, Seek, SeekFrom, Write};
use std::path::{Path, PathBuf};
use std::sync::OnceLock;
use std::time::{SystemTime, UNIX_EPOCH};
use uuid::Uuid;

pub const LOCK_CONFLICT_PREFIX: &str = "QONE_LOCK_CONFLICT:";
pub const LOCK_LOST_PREFIX: &str = "QONE_LOCK_LOST:";

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct LockMetadata {
    pub lock_id: String,
    pub pid: u32,
    pub hostname: String,
    pub username: String,
    pub acquired_at: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub machine_id: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct LockConflictPayload {
    pub path: String,
    pub lock_path: String,
    pub holder: Option<LockMetadata>,
    pub same_host: bool,
    pub os_locked: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct LockLostPayload {
    pub path: String,
    pub lock_path: String,
    pub current_holder: Option<LockMetadata>,
}

pub struct ActiveProjectLock {
    project_path: PathBuf,
    lock_path: PathBuf,
    metadata: LockMetadata,
    file: Option<File>,
}

impl ActiveProjectLock {
    pub fn project_path(&self) -> &Path {
        &self.project_path
    }

    pub fn lock_path(&self) -> &Path {
        &self.lock_path
    }

    pub fn metadata(&self) -> &LockMetadata {
        &self.metadata
    }

    /// Verifies that the on-disk lockfile still exists and belongs to this lock instance.
    pub fn verify_ownership(&self) -> Result<(), String> {
        let on_disk = read_lock_metadata_from_path(&self.lock_path);
        match on_disk {
            Some(ref meta) if meta.lock_id == self.metadata.lock_id => Ok(()),
            other => Err(format_lock_lost(LockLostPayload {
                path: self.project_path.display().to_string(),
                lock_path: self.lock_path.display().to_string(),
                current_holder: other,
            })),
        }
    }

    /// Releases the OS lock and deletes the sidecar lockfile ONLY if it still belongs to us.
    pub fn release(&mut self) {
        let owns_disk_file = read_lock_metadata_from_path(&self.lock_path)
            .map(|meta| meta.lock_id == self.metadata.lock_id)
            .unwrap_or(false);

        if owns_disk_file {
            // On Unix, unlinking while holding the OS lock avoids a race where another
            // process creates a fresh lockfile between unlock and remove_file.
            let removed = fs::remove_file(&self.lock_path).is_ok();
            if let Some(file) = self.file.take() {
                let _ = unlock_file(&file);
                drop(file);
            }
            if !removed {
                // Retry after closing handle (defensive fallback on Windows filesystems
                // that disallow unlinking an open file handle).
                let still_ours = read_lock_metadata_from_path(&self.lock_path)
                    .map(|meta| meta.lock_id == self.metadata.lock_id)
                    .unwrap_or(false);
                if still_ours {
                    let _ = fs::remove_file(&self.lock_path);
                }
            }
        } else if let Some(file) = self.file.take() {
            let _ = unlock_file(&file);
            drop(file);
        }
    }
}

impl Drop for ActiveProjectLock {
    fn drop(&mut self) {
        self.release();
    }
}

pub fn format_lock_conflict(payload: LockConflictPayload) -> String {
    match serde_json::to_string(&payload) {
        Ok(json) => format!("{}{}", LOCK_CONFLICT_PREFIX, json),
        Err(_) => format!(
            "{}{{\"path\":\"{}\",\"lockPath\":\"{}\",\"holder\":null,\"sameHost\":{},\"osLocked\":{}}}",
            LOCK_CONFLICT_PREFIX, payload.path, payload.lock_path, payload.same_host, payload.os_locked
        ),
    }
}

pub fn format_lock_lost(payload: LockLostPayload) -> String {
    match serde_json::to_string(&payload) {
        Ok(json) => format!("{}{}", LOCK_LOST_PREFIX, json),
        Err(_) => format!(
            "{}{{\"path\":\"{}\",\"lockPath\":\"{}\",\"currentHolder\":null}}",
            LOCK_LOST_PREFIX, payload.path, payload.lock_path
        ),
    }
}

pub fn canonical_project_path(path: &Path) -> PathBuf {
    if let Ok(canon) = fs::canonicalize(path) {
        return canon;
    }
    let parent = path
        .parent()
        .filter(|p| !p.as_os_str().is_empty())
        .unwrap_or_else(|| Path::new("."));
    let canonical_parent = fs::canonicalize(parent).unwrap_or_else(|_| parent.to_path_buf());
    match path.file_name() {
        Some(name) => canonical_parent.join(name),
        None => canonical_parent,
    }
}

pub fn lock_file_path(project_path: &Path) -> Result<PathBuf, String> {
    let canonical = canonical_project_path(project_path);
    let file_name = canonical
        .file_name()
        .and_then(|n| n.to_str())
        .filter(|n| !n.is_empty())
        .ok_or_else(|| format!("Invalid project file path: '{}'", project_path.display()))?;
    let parent = canonical.parent().unwrap_or_else(|| Path::new("."));
    Ok(parent.join(format!(".{}.lock", file_name)))
}

pub fn current_hostname() -> &'static str {
    static HOSTNAME: OnceLock<String> = OnceLock::new();
    HOSTNAME
        .get_or_init(|| {
            if let Ok(name) = std::env::var("COMPUTERNAME").or_else(|_| std::env::var("HOSTNAME")) {
                let trimmed = name.trim();
                if !trimmed.is_empty() {
                    return trimmed.to_string();
                }
            }
            if let Ok(output) = std::process::Command::new("hostname").output() {
                if output.status.success() {
                    let text = String::from_utf8_lossy(&output.stdout);
                    let trimmed = text.trim();
                    if !trimmed.is_empty() {
                        return trimmed.to_string();
                    }
                }
            }
            "unknown-host".to_string()
        })
        .as_str()
}

pub fn current_username() -> String {
    std::env::var("USER")
        .or_else(|_| std::env::var("USERNAME"))
        .ok()
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| "unknown-user".to_string())
}

fn load_or_create_machine_id_at(path: &Path) -> Option<String> {
    if let Ok(raw) = fs::read_to_string(path) {
        let trimmed = raw.trim();
        if !trimmed.is_empty() {
            return Some(trimmed.to_string());
        }
    }
    if let Some(parent) = path.parent() {
        let _ = fs::create_dir_all(parent);
    }
    let generated = Uuid::new_v4().to_string();
    let _ = fs::write(path, format!("{generated}\n"));
    Some(generated)
}

pub fn current_machine_id() -> Option<&'static str> {
    static MACHINE_ID: OnceLock<Option<String>> = OnceLock::new();
    MACHINE_ID
        .get_or_init(|| {
            let settings_path = crate::settings::resolve_settings_path().ok()?;
            let id_path = settings_path.parent()?.join("machine_id");
            load_or_create_machine_id_at(&id_path)
        })
        .as_deref()
}

pub fn normalize_hostname(raw: &str) -> String {
    let lower = raw.trim().to_ascii_lowercase();
    lower.strip_suffix(".local").unwrap_or(&lower).to_string()
}

pub fn is_same_machine(
    existing: Option<&LockMetadata>,
    current_hostname: &str,
    current_machine_id: Option<&str>,
) -> bool {
    let Some(meta) = existing else {
        // Empty or truncated lockfile from an interrupted write belongs to no valid remote holder.
        return true;
    };
    if let (Some(existing_id), Some(local_id)) = (
        meta.machine_id.as_deref().map(str::trim).filter(|s| !s.is_empty()),
        current_machine_id.map(str::trim).filter(|s| !s.is_empty()),
    ) {
        return existing_id.eq_ignore_ascii_case(local_id);
    }
    normalize_hostname(&meta.hostname) == normalize_hostname(current_hostname)
}

#[cfg(unix)]
pub fn is_local_process_alive(pid: u32) -> Option<bool> {
    if pid == 0 {
        return Some(false);
    }
    let Ok(raw_pid) = i32::try_from(pid) else {
        return Some(false);
    };
    extern "C" {
        fn kill(pid: i32, sig: i32) -> i32;
    }
    // SAFETY: signal 0 performs only a kernel existence/permission check without delivering a signal.
    let rc = unsafe { kill(raw_pid, 0) };
    if rc == 0 {
        return Some(true);
    }
    match std::io::Error::last_os_error().raw_os_error() {
        Some(code) if code == 3 => Some(false), // ESRCH
        Some(code) if code == 1 => Some(true),  // EPERM (alive under another user)
        _ => None,
    }
}

#[cfg(windows)]
pub fn is_local_process_alive(pid: u32) -> Option<bool> {
    if pid == 0 {
        return Some(false);
    }
    use std::ffi::c_void;
    const PROCESS_QUERY_LIMITED_INFORMATION: u32 = 0x1000;
    const STILL_ACTIVE: u32 = 259;
    const ERROR_INVALID_PARAMETER: i32 = 87;

    #[link(name = "kernel32")]
    extern "system" {
        fn OpenProcess(dw_desired_access: u32, b_inherit_handle: i32, dw_process_id: u32) -> *mut c_void;
        fn GetExitCodeProcess(h_process: *mut c_void, lp_exit_code: *mut u32) -> i32;
        fn CloseHandle(h_object: *mut c_void) -> i32;
    }

    let handle = unsafe { OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, 0, pid) };
    if handle.is_null() {
        let err = std::io::Error::last_os_error().raw_os_error();
        return if err == Some(ERROR_INVALID_PARAMETER) {
            Some(false)
        } else {
            None
        };
    }
    let mut exit_code: u32 = 0;
    let ok = unsafe { GetExitCodeProcess(handle, &mut exit_code) };
    unsafe {
        CloseHandle(handle);
    }
    if ok != 0 {
        Some(exit_code == STILL_ACTIVE)
    } else {
        None
    }
}

#[cfg(not(any(unix, windows)))]
pub fn is_local_process_alive(_pid: u32) -> Option<bool> {
    None
}

pub fn format_unix_secs_rfc3339(secs: u64) -> String {
    let days = (secs / 86_400) as i64;
    let secs_of_day = secs % 86_400;
    let hour = secs_of_day / 3600;
    let minute = (secs_of_day % 3600) / 60;
    let second = secs_of_day % 60;

    // Howard Hinnant's civil-from-days algorithm (UTC proleptic Gregorian calendar).
    let z = days + 719_468;
    let era = if z >= 0 { z } else { z - 146_096 } / 146_097;
    let doe = (z - era * 146_097) as u64;
    let yoe = (doe - doe / 1460 + doe / 36_524 - doe / 146_096) / 365;
    let y = (yoe as i64) + era * 400;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let d = doy - (153 * mp + 2) / 5 + 1;
    let m = if mp < 10 { mp + 3 } else { mp - 9 };
    let year = if m <= 2 { y + 1 } else { y };

    format!(
        "{:04}-{:02}-{:02}T{:02}:{:02}:{:02}Z",
        year, m, d, hour, minute, second
    )
}

fn utc_now_rfc3339() -> String {
    let secs = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0);
    format_unix_secs_rfc3339(secs)
}

fn open_lock_file_create_new(lock_path: &Path) -> std::io::Result<File> {
    let mut opts = OpenOptions::new();
    opts.read(true).write(true).create_new(true);
    #[cfg(windows)]
    {
        use std::os::windows::fs::OpenOptionsExt;
        const FILE_ATTRIBUTE_HIDDEN: u32 = 0x0000_0002;
        const FILE_SHARE_READ: u32 = 0x0000_0001;
        const FILE_SHARE_WRITE: u32 = 0x0000_0002;
        const FILE_SHARE_DELETE: u32 = 0x0000_0004;
        opts.attributes(FILE_ATTRIBUTE_HIDDEN)
            .share_mode(FILE_SHARE_READ | FILE_SHARE_WRITE | FILE_SHARE_DELETE);
    }
    opts.open(lock_path)
}

fn open_lock_file_existing(lock_path: &Path) -> std::io::Result<File> {
    let mut opts = OpenOptions::new();
    opts.read(true).write(true);
    #[cfg(windows)]
    {
        use std::os::windows::fs::OpenOptionsExt;
        const FILE_SHARE_READ: u32 = 0x0000_0001;
        const FILE_SHARE_WRITE: u32 = 0x0000_0002;
        const FILE_SHARE_DELETE: u32 = 0x0000_0004;
        opts.share_mode(FILE_SHARE_READ | FILE_SHARE_WRITE | FILE_SHARE_DELETE);
    }
    opts.open(lock_path)
}

fn read_lock_metadata_from_path(lock_path: &Path) -> Option<LockMetadata> {
    let mut opts = OpenOptions::new();
    opts.read(true);
    #[cfg(windows)]
    {
        use std::os::windows::fs::OpenOptionsExt;
        const FILE_SHARE_READ: u32 = 0x0000_0001;
        const FILE_SHARE_WRITE: u32 = 0x0000_0002;
        const FILE_SHARE_DELETE: u32 = 0x0000_0004;
        opts.share_mode(FILE_SHARE_READ | FILE_SHARE_WRITE | FILE_SHARE_DELETE);
    }
    let mut file = opts.open(lock_path).ok()?;
    let mut text = String::new();
    file.read_to_string(&mut text).ok()?;
    serde_json::from_str::<LockMetadata>(text.trim()).ok()
}

#[cfg(not(windows))]
fn try_lock_file(file: &File) -> Result<(), TryLockError> {
    file.try_lock()
}

#[cfg(not(windows))]
fn unlock_file(file: &File) -> std::io::Result<()> {
    file.unlock()
}

#[cfg(windows)]
mod win_lock {
    use std::ffi::c_void;
    use std::fs::{File, TryLockError};
    use std::io;
    use std::os::windows::io::AsRawHandle;

    const LOCKFILE_FAIL_IMMEDIATELY: u32 = 0x0000_0001;
    const LOCKFILE_EXCLUSIVE_LOCK: u32 = 0x0000_0002;
    const ERROR_LOCK_VIOLATION: i32 = 33;
    const ERROR_IO_PENDING: i32 = 997;

    // On Windows, `File::try_lock()` locks bytes 0..u64::MAX with mandatory
    // enforcement, which blocks other handles from reading the JSON metadata at
    // byte 0 (`ERROR_LOCK_VIOLATION`). Locking a 1-byte sentinel range well past
    // EOF preserves kernel-enforced exclusivity (auto-released on crash/exit)
    // while keeping bytes 0..EOF readable by other handles and processes.
    const SENTINEL_OFFSET_LOW: u32 = 0x7FFF_FFFF;
    const SENTINEL_OFFSET_HIGH: u32 = 0;

    #[repr(C)]
    struct Overlapped {
        internal: usize,
        internal_high: usize,
        offset: u32,
        offset_high: u32,
        h_event: *mut c_void,
    }

    #[link(name = "kernel32")]
    extern "system" {
        fn LockFileEx(
            h_file: *mut c_void,
            dw_flags: u32,
            dw_reserved: u32,
            n_number_of_bytes_to_lock_low: u32,
            n_number_of_bytes_to_lock_high: u32,
            lp_overlapped: *mut Overlapped,
        ) -> i32;

        fn UnlockFileEx(
            h_file: *mut c_void,
            dw_reserved: u32,
            n_number_of_bytes_to_unlock_low: u32,
            n_number_of_bytes_to_unlock_high: u32,
            lp_overlapped: *mut Overlapped,
        ) -> i32;
    }

    fn sentinel_overlapped() -> Overlapped {
        Overlapped {
            internal: 0,
            internal_high: 0,
            offset: SENTINEL_OFFSET_LOW,
            offset_high: SENTINEL_OFFSET_HIGH,
            h_event: std::ptr::null_mut(),
        }
    }

    pub fn try_lock_file(file: &File) -> Result<(), TryLockError> {
        let mut overlapped = sentinel_overlapped();
        let ok = unsafe {
            LockFileEx(
                file.as_raw_handle(),
                LOCKFILE_EXCLUSIVE_LOCK | LOCKFILE_FAIL_IMMEDIATELY,
                0,
                1,
                0,
                &mut overlapped,
            )
        };
        if ok != 0 {
            return Ok(());
        }
        let err = io::Error::last_os_error();
        if matches!(err.raw_os_error(), Some(ERROR_LOCK_VIOLATION | ERROR_IO_PENDING)) {
            Err(TryLockError::WouldBlock)
        } else {
            Err(TryLockError::Error(err))
        }
    }

    pub fn unlock_file(file: &File) -> io::Result<()> {
        let mut overlapped = sentinel_overlapped();
        let ok = unsafe { UnlockFileEx(file.as_raw_handle(), 0, 1, 0, &mut overlapped) };
        if ok != 0 {
            Ok(())
        } else {
            Err(io::Error::last_os_error())
        }
    }
}

#[cfg(windows)]
use win_lock::{try_lock_file, unlock_file};

#[cfg_attr(not(windows), allow(dead_code))]
fn displaced_lock_file_path(lock_path: &Path) -> PathBuf {
    let parent = lock_path.parent().unwrap_or_else(|| Path::new("."));
    let base_name = lock_path
        .file_name()
        .and_then(|n| n.to_str())
        .filter(|n| !n.is_empty())
        .unwrap_or(".qone.lock");
    parent.join(format!("{}.displaced-{}", base_name, Uuid::new_v4()))
}

fn displace_existing_lock_file(lock_path: &Path) -> Result<(), String> {
    #[cfg(windows)]
    {
        // On Windows NTFS, `DeleteFile` on an open `FILE_SHARE_DELETE` handle marks
        // the path delete-pending and blocks `CREATE_NEW` at the same path until the
        // old handle closes. Renaming first vacates `lock_path` immediately, and
        // unlinking the renamed path schedules automatic cleanup on handle close.
        let displaced = displaced_lock_file_path(lock_path);
        match fs::rename(lock_path, &displaced) {
            Ok(()) => {
                let _ = fs::remove_file(&displaced);
                Ok(())
            }
            Err(err) if err.kind() == ErrorKind::NotFound => Ok(()),
            Err(err) => Err(format!(
                "Failed to displace existing lock file '{}': {}",
                lock_path.display(),
                err
            )),
        }
    }
    #[cfg(not(windows))]
    {
        match fs::remove_file(lock_path) {
            Ok(()) => Ok(()),
            Err(err) if err.kind() == ErrorKind::NotFound => Ok(()),
            Err(err) => Err(format!(
                "Failed to remove existing lock file '{}': {}",
                lock_path.display(),
                err
            )),
        }
    }
}

fn write_lock_metadata(file: &mut File, metadata: &LockMetadata) -> Result<(), String> {
    let json = serde_json::to_vec_pretty(metadata)
        .map_err(|e| format!("Failed to serialize lock metadata: {}", e))?;
    file.seek(SeekFrom::Start(0))
        .map_err(|e| format!("Failed to seek lock file: {}", e))?;
    file.set_len(0)
        .map_err(|e| format!("Failed to truncate lock file: {}", e))?;
    file.write_all(&json)
        .map_err(|e| format!("Failed to write lock file: {}", e))?;
    file.sync_all()
        .map_err(|e| format!("Failed to flush lock file: {}", e))?;
    Ok(())
}

pub fn acquire_project_lock(
    project_path: &Path,
    force_unlock: bool,
) -> Result<ActiveProjectLock, String> {
    acquire_project_lock_with_machine_identity(
        project_path,
        force_unlock,
        current_hostname(),
        &current_username(),
        std::process::id(),
        current_machine_id(),
    )
}

pub fn acquire_project_lock_with_identity(
    project_path: &Path,
    force_unlock: bool,
    hostname: &str,
    username: &str,
    pid: u32,
) -> Result<ActiveProjectLock, String> {
    acquire_project_lock_with_machine_identity(
        project_path,
        force_unlock,
        hostname,
        username,
        pid,
        None,
    )
}

fn recreate_lock_file(
    canonical_path: PathBuf,
    lock_path: PathBuf,
    metadata: LockMetadata,
    allow_unsupported_flock: bool,
) -> Result<ActiveProjectLock, String> {
    displace_existing_lock_file(&lock_path)?;
    let mut new_file = open_lock_file_create_new(&lock_path).map_err(|e| {
        format!(
            "Failed to recreate lock file '{}': {}",
            lock_path.display(),
            e
        )
    })?;
    match try_lock_file(&new_file) {
        Ok(()) => {}
        Err(TryLockError::Error(_)) if allow_unsupported_flock => {}
        Err(e) => {
            return Err(format!(
                "Failed to lock recreated lock file '{}': {:?}",
                lock_path.display(),
                e
            ));
        }
    }
    write_lock_metadata(&mut new_file, &metadata)?;
    Ok(ActiveProjectLock {
        project_path: canonical_path,
        lock_path,
        metadata,
        file: Some(new_file),
    })
}

pub fn acquire_project_lock_with_machine_identity(
    project_path: &Path,
    force_unlock: bool,
    hostname: &str,
    username: &str,
    pid: u32,
    machine_id: Option<&str>,
) -> Result<ActiveProjectLock, String> {
    let canonical_path = canonical_project_path(project_path);
    let lock_path = lock_file_path(&canonical_path)?;
    let metadata = LockMetadata {
        lock_id: Uuid::new_v4().to_string(),
        pid,
        hostname: hostname.to_string(),
        username: username.to_string(),
        acquired_at: utc_now_rfc3339(),
        machine_id: machine_id.map(|s| s.to_string()),
    };

    match open_lock_file_create_new(&lock_path) {
        Ok(mut file) => {
            if let Err(err) = try_lock_file(&file) {
                let os_locked = matches!(err, TryLockError::WouldBlock);
                let holder = read_lock_metadata_from_path(&lock_path);
                let same_host = is_same_machine(holder.as_ref(), hostname, machine_id);
                return Err(format_lock_conflict(LockConflictPayload {
                    path: canonical_path.display().to_string(),
                    lock_path: lock_path.display().to_string(),
                    holder,
                    same_host,
                    os_locked,
                }));
            }
            write_lock_metadata(&mut file, &metadata)?;
            Ok(ActiveProjectLock {
                project_path: canonical_path,
                lock_path,
                metadata,
                file: Some(file),
            })
        }
        Err(err) if err.kind() == ErrorKind::AlreadyExists => {
            let existing = read_lock_metadata_from_path(&lock_path);
            let same_host = is_same_machine(existing.as_ref(), hostname, machine_id);
            let stale_dead_local_pid = same_host
                && existing
                    .as_ref()
                    .is_some_and(|m| is_local_process_alive(m.pid) == Some(false));

            let mut file = match open_lock_file_existing(&lock_path) {
                Ok(f) => f,
                Err(_) if force_unlock || stale_dead_local_pid => {
                    return recreate_lock_file(canonical_path, lock_path, metadata, false);
                }
                Err(_) => {
                    return Err(format_lock_conflict(LockConflictPayload {
                        path: canonical_path.display().to_string(),
                        lock_path: lock_path.display().to_string(),
                        holder: existing,
                        same_host,
                        os_locked: true,
                    }));
                }
            };

            match try_lock_file(&file) {
                Ok(()) => {
                    // OS lock is NOT held by any local process.
                    // If the lockfile came from another machine (SMB/cloud sync) and the user
                    // did not explicitly force-unlock, treat it as an active remote conflict.
                    if !force_unlock && !same_host {
                        let _ = unlock_file(&file);
                        return Err(format_lock_conflict(LockConflictPayload {
                            path: canonical_path.display().to_string(),
                            lock_path: lock_path.display().to_string(),
                            holder: existing,
                            same_host: false,
                            os_locked: false,
                        }));
                    }

                    // Either same-machine stale lock (previous local process crashed) or explicit
                    // force-unlock on a remote/stale lockfile: reclaim cleanly in place, or
                    // displace & recreate if the stale file cannot be overwritten in place.
                    if write_lock_metadata(&mut file, &metadata).is_err() {
                        drop(file);
                        return recreate_lock_file(canonical_path, lock_path, metadata, false);
                    }
                    Ok(ActiveProjectLock {
                        project_path: canonical_path,
                        lock_path,
                        metadata,
                        file: Some(file),
                    })
                }
                Err(TryLockError::WouldBlock) => {
                    if !force_unlock {
                        return Err(format_lock_conflict(LockConflictPayload {
                            path: canonical_path.display().to_string(),
                            lock_path: lock_path.display().to_string(),
                            holder: existing,
                            same_host,
                            os_locked: true,
                        }));
                    }

                    // Force unlock against an active OS lock: vacate the old lockfile path
                    // and create a fresh inode with our new lockId so the displaced holder
                    // detects lock loss on its next save and cannot delete our new lockfile.
                    drop(file);
                    recreate_lock_file(canonical_path, lock_path, metadata, false)
                }
                Err(TryLockError::Error(_)) => {
                    if force_unlock || stale_dead_local_pid {
                        drop(file);
                        return recreate_lock_file(canonical_path, lock_path, metadata, true);
                    }
                    Err(format_lock_conflict(LockConflictPayload {
                        path: canonical_path.display().to_string(),
                        lock_path: lock_path.display().to_string(),
                        holder: existing,
                        same_host,
                        os_locked: false,
                    }))
                }
            }
        }
        Err(err) => Err(format!(
            "Failed to create project lock file '{}': {}",
            lock_path.display(),
            err
        )),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use tempfile::tempdir;

    #[test]
    fn format_unix_secs_rfc3339_formats_epoch_and_known_dates() {
        assert_eq!(format_unix_secs_rfc3339(0), "1970-01-01T00:00:00Z");
        // 2026-12-01T06:30:15Z
        assert_eq!(format_unix_secs_rfc3339(1_796_106_615), "2026-12-01T06:30:15Z");
    }

    #[test]
    fn lock_file_path_uses_hidden_sidecar_name() {
        let dir = tempdir().expect("tempdir");
        let project = dir.path().join("Housing_RevB.qone");
        let lock = lock_file_path(&project).expect("lock path");
        assert_eq!(
            lock.file_name().and_then(|s| s.to_str()),
            Some(".Housing_RevB.qone.lock")
        );
    }

    #[test]
    fn acquire_and_drop_creates_and_cleans_up_lockfile() {
        let dir = tempdir().expect("tempdir");
        let project = dir.path().join("demo.qone");

        let lock_path = {
            let lock = acquire_project_lock_with_identity(&project, false, "host-a", "alice", 101)
                .expect("acquire");
            assert!(lock.lock_path().exists());
            let disk = read_lock_metadata_from_path(lock.lock_path()).expect("metadata");
            assert_eq!(disk.hostname, "host-a");
            assert_eq!(disk.username, "alice");
            assert_eq!(disk.pid, 101);
            assert_eq!(disk.lock_id, lock.metadata().lock_id);
            lock.lock_path().to_path_buf()
        };

        assert!(
            !lock_path.exists(),
            "lockfile should be deleted when ActiveProjectLock is dropped"
        );
    }

    #[test]
    fn second_acquire_while_os_locked_returns_structured_conflict() {
        let dir = tempdir().expect("tempdir");
        let project = dir.path().join("shared.qone");

        let _first = acquire_project_lock_with_identity(&project, false, "host-a", "alice", 2001)
            .expect("first acquire");

        let err = acquire_project_lock_with_identity(&project, false, "host-a", "bob", 2002)
            .err()
            .expect("second acquire should conflict");
        assert!(err.starts_with(LOCK_CONFLICT_PREFIX));
        let payload: LockConflictPayload =
            serde_json::from_str(&err[LOCK_CONFLICT_PREFIX.len()..]).expect("valid conflict json");
        assert!(payload.os_locked);
        assert!(payload.same_host);
        let holder = payload.holder.expect("holder metadata");
        assert_eq!(holder.username, "alice");
        assert_eq!(holder.hostname, "host-a");
        assert_eq!(holder.pid, 2001);
    }

    #[test]
    fn same_host_stale_lockfile_without_os_lock_is_auto_reclaimed() {
        let dir = tempdir().expect("tempdir");
        let project = dir.path().join("crashed.qone");
        let lock_path = lock_file_path(&project).expect("lock path");

        // Simulate a stale lockfile left behind after a same-host crash (no OS lock held).
        let stale = LockMetadata {
            lock_id: "stale-lock-id".to_string(),
            pid: 99999,
            hostname: "host-a".to_string(),
            username: "alice".to_string(),
            acquired_at: "2026-12-01T00:00:00Z".to_string(),
            machine_id: None,
        };
        fs::write(&lock_path, serde_json::to_vec(&stale).unwrap()).expect("write stale lock");

        let lock = acquire_project_lock_with_identity(&project, false, "host-a", "alice", 3001)
            .expect("same-host stale lock should auto-reclaim");
        assert_eq!(lock.metadata().pid, 3001);
        assert_ne!(lock.metadata().lock_id, "stale-lock-id");
    }

    #[test]
    fn cross_host_lockfile_blocks_until_force_unlocked() {
        let dir = tempdir().expect("tempdir");
        let project = dir.path().join("onedrive.qone");
        let lock_path = lock_file_path(&project).expect("lock path");

        // Simulate a lockfile synced from another machine via OneDrive/SMB (no local OS lock).
        let remote = LockMetadata {
            lock_id: "remote-lock-id".to_string(),
            pid: 4444,
            hostname: "WIN-WORKSTATION".to_string(),
            username: "colleague".to_string(),
            acquired_at: "2026-12-01T05:00:00Z".to_string(),
            machine_id: None,
        };
        fs::write(&lock_path, serde_json::to_vec(&remote).unwrap()).expect("write remote lock");

        // Normal open must fail with cross-host conflict.
        let err = acquire_project_lock_with_identity(&project, false, "MAC-LAPTOP", "ashton", 5555)
            .err()
            .expect("cross-host lock should block");
        assert!(err.starts_with(LOCK_CONFLICT_PREFIX));
        let payload: LockConflictPayload =
            serde_json::from_str(&err[LOCK_CONFLICT_PREFIX.len()..]).expect("conflict json");
        assert!(!payload.same_host);
        assert!(!payload.os_locked);
        assert_eq!(payload.holder.unwrap().hostname, "WIN-WORKSTATION");

        // Explicit force_unlock succeeds and replaces metadata.
        let lock = acquire_project_lock_with_identity(&project, true, "MAC-LAPTOP", "ashton", 5555)
            .expect("force unlock should succeed");
        assert_eq!(lock.metadata().hostname, "MAC-LAPTOP");
        assert_eq!(lock.metadata().username, "ashton");
    }

    #[test]
    fn force_unlock_causes_displaced_holder_to_detect_lock_lost_and_preserve_new_lockfile() {
        let dir = tempdir().expect("tempdir");
        let project = dir.path().join("takeover.qone");

        let first = acquire_project_lock_with_identity(&project, false, "host-a", "alice", 1001)
            .expect("first acquire");
        assert!(first.verify_ownership().is_ok());

        let second = acquire_project_lock_with_identity(&project, true, "host-b", "bob", 2002)
            .expect("force unlock takeover");
        assert!(second.verify_ownership().is_ok());

        // First holder must detect lock loss before saving.
        let lost_err = first
            .verify_ownership()
            .err()
            .expect("first holder must detect lock lost");
        assert!(lost_err.starts_with(LOCK_LOST_PREFIX));
        let lost_payload: LockLostPayload =
            serde_json::from_str(&lost_err[LOCK_LOST_PREFIX.len()..]).expect("lock lost json");
        assert_eq!(lost_payload.current_holder.unwrap().username, "bob");

        // Dropping the displaced first holder MUST NOT delete the second holder's lockfile!
        let lock_path = second.lock_path().to_path_buf();
        drop(first);
        assert!(
            lock_path.exists(),
            "dropping displaced lock must not delete new holder's lockfile"
        );
        let disk = read_lock_metadata_from_path(&lock_path).expect("second metadata intact");
        assert_eq!(disk.lock_id, second.metadata().lock_id);
    }

    #[test]
    fn displaced_lock_file_path_uses_unique_sibling_name() {
        let dir = tempdir().expect("tempdir");
        let lock = dir.path().join(".demo.qone.lock");
        let first = displaced_lock_file_path(&lock);
        let second = displaced_lock_file_path(&lock);
        assert_eq!(first.parent(), lock.parent());
        assert_eq!(second.parent(), lock.parent());
        assert_ne!(first, second);
        let name = first.file_name().and_then(|n| n.to_str()).unwrap();
        assert!(name.starts_with(".demo.qone.lock.displaced-"));
    }

    #[test]
    fn same_machine_id_auto_reclaims_stale_lock_even_when_hostname_changes() {
        let dir = tempdir().expect("tempdir");
        let project = dir.path().join("vpn-drift.qone");
        let lock_path = lock_file_path(&project).expect("lock path");

        let stale = LockMetadata {
            lock_id: "stale-vpn-lock".to_string(),
            pid: 999_999,
            hostname: "MacBook-Office.local".to_string(),
            username: "ashton".to_string(),
            acquired_at: "2026-12-16T07:00:00Z".to_string(),
            machine_id: Some("machine-uuid-123".to_string()),
        };
        fs::write(&lock_path, serde_json::to_vec(&stale).unwrap()).expect("write stale");

        let lock = acquire_project_lock_with_machine_identity(
            &project,
            false,
            "192.168.1.42",
            "ashton",
            3002,
            Some("machine-uuid-123"),
        )
        .expect("same machine_id should auto-reclaim even if hostname changed");
        assert_eq!(lock.metadata().pid, 3002);
        assert_eq!(lock.metadata().machine_id.as_deref(), Some("machine-uuid-123"));
    }

    #[test]
    fn different_machine_id_blocks_as_remote_conflict_until_force_unlocked() {
        let dir = tempdir().expect("tempdir");
        let project = dir.path().join("shared-nas.qone");
        let lock_path = lock_file_path(&project).expect("lock path");

        let remote = LockMetadata {
            lock_id: "other-machine-lock".to_string(),
            pid: 1234,
            hostname: "MacBook-Pro.local".to_string(),
            username: "colleague".to_string(),
            acquired_at: "2026-12-16T07:00:00Z".to_string(),
            machine_id: Some("machine-uuid-other".to_string()),
        };
        fs::write(&lock_path, serde_json::to_vec(&remote).unwrap()).expect("write remote");

        let err = acquire_project_lock_with_machine_identity(
            &project,
            false,
            "MacBook-Pro.local",
            "ashton",
            3003,
            Some("machine-uuid-mine"),
        )
        .err()
        .expect("different machine_id must block");
        let payload: LockConflictPayload =
            serde_json::from_str(&err[LOCK_CONFLICT_PREFIX.len()..]).expect("conflict json");
        assert!(!payload.same_host);

        let lock = acquire_project_lock_with_machine_identity(
            &project,
            true,
            "MacBook-Pro.local",
            "ashton",
            3003,
            Some("machine-uuid-mine"),
        )
        .expect("force unlock should reclaim");
        assert_eq!(lock.metadata().machine_id.as_deref(), Some("machine-uuid-mine"));
    }

    #[test]
    fn legacy_lockfile_matches_hostname_ignoring_local_suffix() {
        let dir = tempdir().expect("tempdir");
        let project = dir.path().join("mdns.qone");
        let lock_path = lock_file_path(&project).expect("lock path");

        let legacy = LockMetadata {
            lock_id: "legacy-id".to_string(),
            pid: 999_999,
            hostname: "Ashton-Mac.local".to_string(),
            username: "ashton".to_string(),
            acquired_at: "2026-12-16T07:00:00Z".to_string(),
            machine_id: None,
        };
        fs::write(&lock_path, serde_json::to_vec(&legacy).unwrap()).expect("write legacy");

        let lock = acquire_project_lock_with_machine_identity(
            &project,
            false,
            "ashton-mac",
            "ashton",
            3004,
            Some("machine-uuid-mine"),
        )
        .expect("normalized hostname should auto-reclaim legacy lockfile");
        assert_eq!(lock.metadata().pid, 3004);
    }

    #[test]
    fn corrupt_empty_stale_lockfile_is_auto_reclaimed() {
        let dir = tempdir().expect("tempdir");
        let project = dir.path().join("corrupt.qone");
        let lock_path = lock_file_path(&project).expect("lock path");

        fs::write(&lock_path, b"").expect("write empty corrupt lockfile");

        let lock = acquire_project_lock_with_machine_identity(
            &project,
            false,
            "host-a",
            "ashton",
            3005,
            Some("machine-uuid-mine"),
        )
        .expect("corrupt/empty stale lockfile should auto-reclaim");
        assert_eq!(lock.metadata().pid, 3005);
    }

    #[test]
    fn local_process_liveness_detects_current_and_nonexistent_pid() {
        assert_eq!(is_local_process_alive(0), Some(false));
        assert_eq!(is_local_process_alive(std::process::id()), Some(true));
        // PID 4_000_000 is outside normal Unix/Windows active PID space.
        assert_eq!(is_local_process_alive(4_000_000), Some(false));
    }
}

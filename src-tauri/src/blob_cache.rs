use std::collections::{HashMap, VecDeque};
use std::fs;
use std::io::Write;
use std::path::{Path, PathBuf};
use std::time::SystemTime;
use tempfile::NamedTempFile;

pub const DEFAULT_DRAWING_RAM_CACHE_BYTES: usize = 256 * 1024 * 1024;
pub const DEFAULT_ASSET_RAM_CACHE_BYTES: usize = 64 * 1024 * 1024;
pub const DEFAULT_DISK_CACHE_BYTES: u64 = 2 * 1024 * 1024 * 1024;

/// Byte-bounded in-memory LRU cache for lazily fetched drawing PDFs and image assets.
pub struct BoundedByteLru {
    max_bytes: usize,
    total_bytes: usize,
    entries: HashMap<String, Vec<u8>>,
    order: VecDeque<String>,
}

impl BoundedByteLru {
    pub fn new(max_bytes: usize) -> Self {
        Self {
            max_bytes,
            total_bytes: 0,
            entries: HashMap::new(),
            order: VecDeque::new(),
        }
    }

    pub fn total_bytes(&self) -> usize {
        self.total_bytes
    }

    pub fn len(&self) -> usize {
        self.entries.len()
    }

    pub fn get(&mut self, key: &str) -> Option<Vec<u8>> {
        let val = self.entries.get(key)?.clone();
        self.touch(key);
        Some(val)
    }

    pub fn insert(&mut self, key: String, bytes: Vec<u8>) {
        if let Some(prev) = self.entries.remove(&key) {
            self.total_bytes = self.total_bytes.saturating_sub(prev.len());
            self.order.retain(|k| k != &key);
        }
        if self.max_bytes == 0 || bytes.len() > self.max_bytes {
            return;
        }
        while self.total_bytes + bytes.len() > self.max_bytes {
            let Some(oldest) = self.order.pop_front() else {
                break;
            };
            if let Some(removed) = self.entries.remove(&oldest) {
                self.total_bytes = self.total_bytes.saturating_sub(removed.len());
            }
        }
        self.total_bytes += bytes.len();
        self.entries.insert(key.clone(), bytes);
        self.order.push_back(key);
    }

    pub fn remove(&mut self, key: &str) {
        if let Some(prev) = self.entries.remove(key) {
            self.total_bytes = self.total_bytes.saturating_sub(prev.len());
            self.order.retain(|k| k != key);
        }
    }

    pub fn clear(&mut self) {
        self.entries.clear();
        self.order.clear();
        self.total_bytes = 0;
    }

    fn touch(&mut self, key: &str) {
        if let Some(pos) = self.order.iter().position(|k| k == key) {
            self.order.remove(pos);
            self.order.push_back(key.to_string());
        }
    }
}

/// Deterministic 128-bit FNV-1a hex digest for cache filenames (zero external crate deps).
fn cache_key_hex(key: &str) -> String {
    let mut h1: u64 = 0xcbf29ce484222325;
    let mut h2: u64 = 0xaf63bd4c8601b7df;
    for &b in key.as_bytes() {
        h1 ^= b as u64;
        h1 = h1.wrapping_mul(0x100000001b3);
        h2 ^= (b as u64).wrapping_add(0x9e);
        h2 = h2.wrapping_mul(0x100000001b3);
    }
    format!("{h1:016x}{h2:016x}")
}

/// Persistent content-addressed disk LRU cache so remote PDFs/images are not re-downloaded
/// across app restarts on slow networks.
pub struct DiskBlobCache {
    dir: PathBuf,
    max_bytes: u64,
}

impl Default for DiskBlobCache {
    fn default() -> Self {
        Self::new(Self::default_dir(), DEFAULT_DISK_CACHE_BYTES)
    }
}

impl DiskBlobCache {
    pub fn new(dir: PathBuf, max_bytes: u64) -> Self {
        Self { dir, max_bytes }
    }

    pub fn default_dir() -> PathBuf {
        if let Some(override_dir) = std::env::var_os("QONE_BLOB_CACHE_DIR") {
            if !override_dir.is_empty() {
                return PathBuf::from(override_dir);
            }
        }
        #[cfg(target_os = "windows")]
        if let Some(local) = std::env::var_os("LOCALAPPDATA") {
            return PathBuf::from(local).join("Q-One").join("blob-cache");
        }
        if let Some(home) = std::env::var_os("HOME") {
            return PathBuf::from(home)
                .join(".cache")
                .join("qone")
                .join("blob-cache");
        }
        std::env::temp_dir().join("qone-blob-cache")
    }

    fn path_for_key(&self, cache_key: &str) -> PathBuf {
        self.dir.join(format!("{}.bin", cache_key_hex(cache_key)))
    }

    pub fn get(&self, cache_key: &str) -> Option<Vec<u8>> {
        let path = self.path_for_key(cache_key);
        let bytes = fs::read(&path).ok()?;
        // Best-effort touch mtime for LRU ordering
        if let Ok(file) = fs::OpenOptions::new().write(true).open(&path) {
            let _ = file.set_modified(SystemTime::now());
        }
        Some(bytes)
    }

    pub fn put(&self, cache_key: &str, bytes: &[u8]) -> Result<(), String> {
        if bytes.is_empty() || self.max_bytes == 0 || (bytes.len() as u64) > self.max_bytes {
            return Ok(());
        }
        fs::create_dir_all(&self.dir)
            .map_err(|e| format!("Failed to create blob cache dir: {e}"))?;
        let target = self.path_for_key(cache_key);
        let mut tmp = NamedTempFile::new_in(&self.dir)
            .map_err(|e| format!("Failed to create temp cache file: {e}"))?;
        tmp.write_all(bytes)
            .map_err(|e| format!("Failed to write temp cache file: {e}"))?;
        tmp.persist(&target)
            .map_err(|e| format!("Failed to persist cache file: {}", e.error))?;
        let _ = Self::evict_if_needed(&self.dir, self.max_bytes);
        Ok(())
    }

    fn evict_if_needed(dir: &Path, max_bytes: u64) -> io_result::Result<()> {
        let mut items: Vec<(PathBuf, u64, SystemTime)> = Vec::new();
        let mut total: u64 = 0;
        for entry in fs::read_dir(dir)? {
            let entry = entry?;
            let path = entry.path();
            if path.extension().and_then(|e| e.to_str()) != Some("bin") {
                continue;
            }
            if let Ok(meta) = entry.metadata() {
                let len = meta.len();
                let mtime = meta.modified().unwrap_or(SystemTime::UNIX_EPOCH);
                total = total.saturating_add(len);
                items.push((path, len, mtime));
            }
        }
        if total <= max_bytes {
            return Ok(());
        }
        items.sort_by_key(|(_, _, mtime)| *mtime);
        for (path, len, _) in items {
            if total <= max_bytes {
                break;
            }
            if fs::remove_file(&path).is_ok() {
                total = total.saturating_sub(len);
            }
        }
        Ok(())
    }
}

use std::io as io_result;

#[tauri::command]
pub fn get_cached_blob(
    cache_key: String,
    state: tauri::State<'_, crate::project::AppState>,
) -> Result<tauri::ipc::Response, String> {
    if cache_key.trim().is_empty() {
        return Ok(tauri::ipc::Response::new(Vec::<u8>::new()));
    }
    let bytes = state.disk_cache.get(&cache_key).unwrap_or_default();
    Ok(tauri::ipc::Response::new(bytes))
}

#[tauri::command]
pub fn put_cached_blob(
    request: tauri::ipc::Request<'_>,
    state: tauri::State<'_, crate::project::AppState>,
) -> Result<(), String> {
    let cache_key = request
        .headers()
        .get("x-cache-key")
        .and_then(|v| v.to_str().ok())
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .ok_or_else(|| "Missing x-cache-key header".to_string())?;
    let bytes = match request.body() {
        tauri::ipc::InvokeBody::Raw(buf) => buf.as_slice(),
        tauri::ipc::InvokeBody::Json(_) => {
            return Err("put_cached_blob requires raw binary body".to_string());
        }
    };
    state.disk_cache.put(cache_key, bytes)
}

#[cfg(test)]
mod tests {
    use super::*;
    use tempfile::tempdir;

    #[test]
    fn bounded_byte_lru_evicts_oldest_entries() {
        let mut lru = BoundedByteLru::new(10);
        lru.insert("a".to_string(), vec![1; 4]);
        lru.insert("b".to_string(), vec![2; 4]);
        assert_eq!(lru.total_bytes(), 8);

        // Touch "a" so "b" becomes least recently used
        assert_eq!(lru.get("a").unwrap().len(), 4);
        lru.insert("c".to_string(), vec![3; 5]);
        assert!(lru.get("b").is_none(), "b should be evicted");
        assert!(lru.get("a").is_some(), "a should remain");
        assert!(lru.get("c").is_some(), "c should remain");
        assert_eq!(lru.total_bytes(), 9);
    }

    #[test]
    fn disk_blob_cache_roundtrip_and_eviction() {
        let dir = tempdir().unwrap();
        let cache = DiskBlobCache::new(dir.path().to_path_buf(), 12);
        cache.put("k1", &[1, 2, 3, 4, 5, 6]).unwrap();
        std::thread::sleep(std::time::Duration::from_millis(15));
        cache.put("k2", &[7, 8, 9, 10, 11, 12]).unwrap();
        assert_eq!(cache.get("k1").unwrap(), vec![1, 2, 3, 4, 5, 6]);

        std::thread::sleep(std::time::Duration::from_millis(15));
        // Inserting k3 (6 bytes) should evict k2 (oldest mtime after k1 was read)
        cache.put("k3", &[13, 14, 15, 16, 17, 18]).unwrap();
        assert!(cache.get("k3").is_some());
    }
}

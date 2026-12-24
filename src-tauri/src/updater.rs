use serde::{Deserialize, Serialize};
use std::cmp::Ordering;
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};
use tauri::{AppHandle, Emitter, Manager, State};
use tauri_plugin_updater::{Update, UpdaterExt};

use crate::project;
use crate::releases::{self, GithubReleaseAsset, GithubReleaseItem};

pub const UPDATE_STATE_EVENT: &str = "qone://update-state";
const PROGRESS_EMIT_INTERVAL: Duration = Duration::from_millis(150);
const PROGRESS_EMIT_BYTES: u64 = 65_536;

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub enum UpdateStatus {
    Idle,
    Checking,
    Available,
    Downloading,
    Ready,
    Installing,
    UpToDate,
    Error,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct UpdateStateSnapshot {
    pub status: UpdateStatus,
    pub current_version: String,
    pub latest_tag: Option<String>,
    pub latest_version: Option<String>,
    pub is_prerelease: bool,
    pub release_notes: String,
    pub release_url: Option<String>,
    pub published_at: Option<String>,
    pub assets: Vec<GithubReleaseAsset>,
    pub downloaded_bytes: u64,
    pub total_bytes: Option<u64>,
    pub can_auto_install: bool,
    pub error: Option<String>,
}

impl UpdateStateSnapshot {
    pub fn idle(current_version: &str) -> Self {
        Self {
            status: UpdateStatus::Idle,
            current_version: current_version.to_string(),
            latest_tag: None,
            latest_version: None,
            is_prerelease: false,
            release_notes: String::new(),
            release_url: None,
            published_at: None,
            assets: Vec::new(),
            downloaded_bytes: 0,
            total_bytes: None,
            can_auto_install: false,
            error: None,
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum PreReleaseChannel {
    Alpha,
    Beta,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ParsedReleaseVersion {
    pub raw: String,
    pub version: String,
    pub major: u64,
    pub minor: u64,
    pub patch: u64,
    pub pre_channel: Option<PreReleaseChannel>,
    pub pre_number: Option<u64>,
    pub is_prerelease: bool,
}

pub fn parse_release_tag(tag: &str) -> Option<ParsedReleaseVersion> {
    let trimmed = tag.trim();
    let rest = trimmed.strip_prefix('v')?;
    let (core, pre_part) = match rest.split_once('-') {
        Some((core, pre)) => (core, Some(pre)),
        None => (rest, None),
    };

    let mut core_parts = core.split('.');
    let major: u64 = core_parts.next()?.parse().ok()?;
    let minor: u64 = core_parts.next()?.parse().ok()?;
    let patch: u64 = core_parts.next()?.parse().ok()?;
    if core_parts.next().is_some() {
        return None;
    }

    match pre_part {
        None => Some(ParsedReleaseVersion {
            raw: trimmed.to_string(),
            version: format!("{major}.{minor}.{patch}"),
            major,
            minor,
            patch,
            pre_channel: None,
            pre_number: None,
            is_prerelease: false,
        }),
        Some(pre) => {
            let (chan_str, num_str) = pre.split_once('.')?;
            let channel = match chan_str {
                "alpha" => PreReleaseChannel::Alpha,
                "beta" => PreReleaseChannel::Beta,
                _ => return None,
            };
            let pre_num: u64 = num_str.parse().ok()?;
            Some(ParsedReleaseVersion {
                raw: trimmed.to_string(),
                version: format!("{major}.{minor}.{patch}-{chan_str}.{pre_num}"),
                major,
                minor,
                patch,
                pre_channel: Some(channel),
                pre_number: Some(pre_num),
                is_prerelease: true,
            })
        }
    }
}

pub fn parse_version_string(version: &str) -> Option<ParsedReleaseVersion> {
    let trimmed = version.trim();
    if trimmed.is_empty() {
        return None;
    }
    if trimmed.starts_with('v') {
        parse_release_tag(trimmed)
    } else {
        parse_release_tag(&format!("v{trimmed}"))
    }
}

fn channel_rank(channel: Option<PreReleaseChannel>) -> u8 {
    match channel {
        None => 2,
        Some(PreReleaseChannel::Beta) => 1,
        Some(PreReleaseChannel::Alpha) => 0,
    }
}

pub fn compare_release_versions(a: &ParsedReleaseVersion, b: &ParsedReleaseVersion) -> Ordering {
    a.major
        .cmp(&b.major)
        .then_with(|| a.minor.cmp(&b.minor))
        .then_with(|| a.patch.cmp(&b.patch))
        .then_with(|| channel_rank(a.pre_channel).cmp(&channel_rank(b.pre_channel)))
        .then_with(|| a.pre_number.unwrap_or(0).cmp(&b.pre_number.unwrap_or(0)))
}

#[derive(Debug, Clone)]
pub struct SelectedRelease {
    pub item: GithubReleaseItem,
    pub parsed: ParsedReleaseVersion,
    pub is_prerelease: bool,
    pub has_update: bool,
}

pub fn select_latest_github_release(
    releases: &[GithubReleaseItem],
    current_version: &str,
    include_pre_releases: bool,
) -> Option<SelectedRelease> {
    let current_parsed = parse_version_string(current_version);
    let mut best: Option<(GithubReleaseItem, ParsedReleaseVersion)> = None;

    for item in releases {
        if item.draft {
            continue;
        }
        let Some(parsed) = parse_release_tag(&item.tag_name) else {
            continue;
        };
        let is_pre = item.prerelease || parsed.is_prerelease;
        if !include_pre_releases && is_pre {
            continue;
        }
        let is_newer = match &best {
            None => true,
            Some((_, best_parsed)) => {
                compare_release_versions(&parsed, best_parsed) == Ordering::Greater
            }
        };
        if is_newer {
            best = Some((item.clone(), parsed));
        }
    }

    let (item, parsed) = best?;
    let is_prerelease = item.prerelease || parsed.is_prerelease;
    let has_update = match &current_parsed {
        Some(curr) => compare_release_versions(&parsed, curr) == Ordering::Greater,
        None => true,
    };

    Some(SelectedRelease {
        item,
        parsed,
        is_prerelease,
        has_update,
    })
}

pub fn find_updater_manifest_url(release: &GithubReleaseItem) -> Option<String> {
    release
        .assets
        .iter()
        .find(|asset| asset.name == "latest.json")
        .map(|asset| asset.browser_download_url.clone())
}

struct PendingUpdate {
    tag: String,
    update: Update,
    bytes: Vec<u8>,
}

struct UpdaterInner {
    snapshot: UpdateStateSnapshot,
    pending: Option<PendingUpdate>,
    in_flight: bool,
}

pub struct UpdaterState {
    inner: Arc<Mutex<UpdaterInner>>,
}

impl Default for UpdaterState {
    fn default() -> Self {
        Self::new()
    }
}

impl UpdaterState {
    pub fn new() -> Self {
        Self {
            inner: Arc::new(Mutex::new(UpdaterInner {
                snapshot: UpdateStateSnapshot::idle(env!("CARGO_PKG_VERSION")),
                pending: None,
                in_flight: false,
            })),
        }
    }

    pub fn snapshot(&self) -> UpdateStateSnapshot {
        self.inner
            .lock()
            .map(|guard| guard.snapshot.clone())
            .unwrap_or_else(|_| UpdateStateSnapshot::idle(env!("CARGO_PKG_VERSION")))
    }
}

fn emit_snapshot(app: &AppHandle, snapshot: &UpdateStateSnapshot) {
    let _ = app.emit(UPDATE_STATE_EVENT, snapshot);
}

fn apply_release_metadata(snapshot: &mut UpdateStateSnapshot, selected: &SelectedRelease) {
    snapshot.latest_tag = Some(selected.item.tag_name.clone());
    snapshot.latest_version = Some(selected.parsed.version.clone());
    snapshot.is_prerelease = selected.is_prerelease;
    snapshot.release_notes = selected.item.body.as_deref().unwrap_or("").trim().to_string();
    snapshot.release_url = Some(selected.item.html_url.clone());
    snapshot.published_at = selected.item.published_at.clone();
    snapshot.assets = selected.item.assets.clone();
}

struct ProgressTracker {
    downloaded: u64,
    last_emit: Instant,
    last_emitted_bytes: u64,
}

async fn resolve_tauri_update(app: &AppHandle, manifest_url: &str) -> Result<Option<Update>, String> {
    let parsed_url = url::Url::parse(manifest_url)
        .map_err(|e| format!("Invalid updater manifest URL: {e}"))?;
    let builder = app
        .updater_builder()
        .endpoints(vec![parsed_url])
        .map_err(|e| format!("Failed to configure updater endpoint: {e}"))?;
    let updater = builder
        .build()
        .map_err(|e| format!("Failed to build updater: {e}"))?;
    updater
        .check()
        .await
        .map_err(|e| format!("Updater manifest check failed: {e}"))
}

async fn download_tauri_update(
    app: &AppHandle,
    state: &UpdaterState,
    update: Update,
    tag: String,
    silent: bool,
) -> UpdateStateSnapshot {
    {
        if let Ok(mut guard) = state.inner.lock() {
            guard.snapshot.status = UpdateStatus::Downloading;
            guard.snapshot.downloaded_bytes = 0;
            guard.snapshot.total_bytes = None;
            guard.snapshot.can_auto_install = true;
            guard.snapshot.error = None;
            emit_snapshot(app, &guard.snapshot);
        }
    }

    let tracker = Arc::new(Mutex::new(ProgressTracker {
        downloaded: 0,
        last_emit: Instant::now(),
        last_emitted_bytes: 0,
    }));
    let inner_ref = Arc::clone(&state.inner);
    let app_handle = app.clone();

    let download_result = update
        .download(
            move |chunk_len, content_len| {
                let mut should_emit = false;
                let mut total_downloaded = 0u64;
                if let Ok(mut t) = tracker.lock() {
                    t.downloaded = t.downloaded.saturating_add(chunk_len as u64);
                    total_downloaded = t.downloaded;
                    if t.last_emit.elapsed() >= PROGRESS_EMIT_INTERVAL
                        || total_downloaded.saturating_sub(t.last_emitted_bytes)
                            >= PROGRESS_EMIT_BYTES
                    {
                        t.last_emit = Instant::now();
                        t.last_emitted_bytes = total_downloaded;
                        should_emit = true;
                    }
                }
                if should_emit {
                    if let Ok(mut guard) = inner_ref.lock() {
                        guard.snapshot.downloaded_bytes = total_downloaded;
                        guard.snapshot.total_bytes = content_len;
                        emit_snapshot(&app_handle, &guard.snapshot);
                    }
                }
            },
            || {},
        )
        .await;

    let mut guard = match state.inner.lock() {
        Ok(g) => g,
        Err(_) => return UpdateStateSnapshot::idle(env!("CARGO_PKG_VERSION")),
    };

    match download_result {
        Ok(bytes) => {
            let len = bytes.len() as u64;
            guard.snapshot.status = UpdateStatus::Ready;
            guard.snapshot.downloaded_bytes = len;
            if guard.snapshot.total_bytes.is_none() {
                guard.snapshot.total_bytes = Some(len);
            }
            guard.snapshot.can_auto_install = true;
            guard.snapshot.error = None;
            guard.pending = Some(PendingUpdate { tag, update, bytes });
        }
        Err(err) => {
            guard.snapshot.status = UpdateStatus::Available;
            guard.snapshot.downloaded_bytes = 0;
            guard.snapshot.error = if silent {
                None
            } else {
                Some(format!("Failed to download update: {err}"))
            };
        }
    }

    emit_snapshot(app, &guard.snapshot);
    guard.snapshot.clone()
}

pub async fn check_and_optionally_download(
    app: &AppHandle,
    state: &UpdaterState,
    include_pre_releases: bool,
    auto_download: bool,
    silent: bool,
) -> Result<UpdateStateSnapshot, String> {
    {
        let mut guard = state
            .inner
            .lock()
            .map_err(|_| "Updater state lock poisoned".to_string())?;

        if guard.in_flight || guard.snapshot.status == UpdateStatus::Installing {
            return Ok(guard.snapshot.clone());
        }
        if silent
            && matches!(
                guard.snapshot.status,
                UpdateStatus::Ready | UpdateStatus::Downloading
            )
        {
            return Ok(guard.snapshot.clone());
        }

        guard.in_flight = true;
        if !silent {
            guard.snapshot.status = UpdateStatus::Checking;
            guard.snapshot.error = None;
            emit_snapshot(app, &guard.snapshot);
        }
    }

    let result = run_check_inner(app, state, include_pre_releases, auto_download, silent).await;

    if let Ok(mut guard) = state.inner.lock() {
        guard.in_flight = false;
    }

    result
}

async fn run_test_manifest_check(
    app: &AppHandle,
    state: &UpdaterState,
    manifest_url: &str,
    auto_download: bool,
    silent: bool,
) -> Result<UpdateStateSnapshot, String> {
    let current_version = env!("CARGO_PKG_VERSION");
    eprintln!("[updater-test] checking {manifest_url} from v{current_version}");
    match resolve_tauri_update(app, manifest_url).await {
        Ok(Some(update)) => {
            eprintln!("[updater-test] found update v{}", update.version);
            let tag = format!("v{}", update.version);
            {
                let mut guard = state
                    .inner
                    .lock()
                    .map_err(|_| "Updater state lock poisoned".to_string())?;
                if guard.snapshot.status == UpdateStatus::Ready
                    && guard.pending.as_ref().is_some_and(|p| p.tag == tag)
                {
                    emit_snapshot(app, &guard.snapshot);
                    return Ok(guard.snapshot.clone());
                }
                guard.pending = None;
                guard.snapshot.latest_tag = Some(tag.clone());
                guard.snapshot.latest_version = Some(update.version.clone());
                guard.snapshot.is_prerelease = update.version.contains('-');
                guard.snapshot.release_notes =
                    update.body.clone().unwrap_or_default().trim().to_string();
                guard.snapshot.release_url = None;
                guard.snapshot.published_at = None;
                guard.snapshot.assets = Vec::new();
                guard.snapshot.downloaded_bytes = 0;
                guard.snapshot.total_bytes = None;
                guard.snapshot.can_auto_install = true;
                guard.snapshot.error = None;
            }
            if auto_download {
                return Ok(download_tauri_update(app, state, update, tag, silent).await);
            }
            let mut guard = state
                .inner
                .lock()
                .map_err(|_| "Updater state lock poisoned".to_string())?;
            guard.snapshot.status = UpdateStatus::Available;
            emit_snapshot(app, &guard.snapshot);
            Ok(guard.snapshot.clone())
        }
        Ok(None) => {
            eprintln!("[updater-test] up to date (Ok(None))");
            let mut guard = state
                .inner
                .lock()
                .map_err(|_| "Updater state lock poisoned".to_string())?;
            guard.pending = None;
            guard.snapshot = UpdateStateSnapshot::idle(current_version);
            if !silent {
                guard.snapshot.status = UpdateStatus::UpToDate;
            }
            emit_snapshot(app, &guard.snapshot);
            Ok(guard.snapshot.clone())
        }
        Err(err) => {
            eprintln!("[updater-test] check error: {err}");
            let mut guard = state
                .inner
                .lock()
                .map_err(|_| "Updater state lock poisoned".to_string())?;
            if silent {
                guard.snapshot.status = UpdateStatus::Idle;
                guard.snapshot.error = None;
                emit_snapshot(app, &guard.snapshot);
                Ok(guard.snapshot.clone())
            } else {
                guard.snapshot.status = UpdateStatus::Error;
                guard.snapshot.error = Some(err.clone());
                emit_snapshot(app, &guard.snapshot);
                Err(err)
            }
        }
    }
}

async fn run_check_inner(
    app: &AppHandle,
    state: &UpdaterState,
    include_pre_releases: bool,
    auto_download: bool,
    silent: bool,
) -> Result<UpdateStateSnapshot, String> {
    if let Some(test_manifest_url) = std::env::var("QONE_UPDATER_TEST_MANIFEST_URL")
        .ok()
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
    {
        return run_test_manifest_check(app, state, &test_manifest_url, auto_download, silent)
            .await;
    }

    let releases_list = match releases::fetch_github_releases(include_pre_releases).await {
        Ok(list) => list,
        Err(err) => {
            eprintln!("[updater-test] check error: {err}");
            let mut guard = state
                .inner
                .lock()
                .map_err(|_| "Updater state lock poisoned".to_string())?;
            if silent {
                guard.snapshot.status = UpdateStatus::Idle;
                guard.snapshot.error = None;
                emit_snapshot(app, &guard.snapshot);
                return Ok(guard.snapshot.clone());
            } else {
                guard.snapshot.status = UpdateStatus::Error;
                guard.snapshot.error = Some(err.clone());
                emit_snapshot(app, &guard.snapshot);
                return Err(err);
            }
        }
    };

    let current_version = env!("CARGO_PKG_VERSION");
    let selected = select_latest_github_release(&releases_list, current_version, include_pre_releases);

    let Some(selected) = selected else {
        let mut guard = state
            .inner
            .lock()
            .map_err(|_| "Updater state lock poisoned".to_string())?;
        guard.pending = None;
        guard.snapshot = UpdateStateSnapshot::idle(current_version);
        if !silent {
            guard.snapshot.status = UpdateStatus::UpToDate;
        }
        emit_snapshot(app, &guard.snapshot);
        return Ok(guard.snapshot.clone());
    };

    if !selected.has_update {
        let mut guard = state
            .inner
            .lock()
            .map_err(|_| "Updater state lock poisoned".to_string())?;
        guard.pending = None;
        guard.snapshot = UpdateStateSnapshot::idle(current_version);
        apply_release_metadata(&mut guard.snapshot, &selected);
        guard.snapshot.status = if silent {
            UpdateStatus::Idle
        } else {
            UpdateStatus::UpToDate
        };
        emit_snapshot(app, &guard.snapshot);
        return Ok(guard.snapshot.clone());
    }

    // If we already downloaded this exact tag, reuse the Ready state.
    {
        let mut guard = state
            .inner
            .lock()
            .map_err(|_| "Updater state lock poisoned".to_string())?;
        if guard.snapshot.status == UpdateStatus::Ready
            && guard.pending.as_ref().is_some_and(|p| p.tag == selected.item.tag_name)
        {
            apply_release_metadata(&mut guard.snapshot, &selected);
            emit_snapshot(app, &guard.snapshot);
            return Ok(guard.snapshot.clone());
        }

        guard.pending = None;
        guard.snapshot.downloaded_bytes = 0;
        guard.snapshot.total_bytes = None;
        guard.snapshot.can_auto_install = false;
        guard.snapshot.error = None;
        apply_release_metadata(&mut guard.snapshot, &selected);
    }

    let manifest_url = find_updater_manifest_url(&selected.item);
    let resolved_update = match manifest_url {
        Some(url) => resolve_tauri_update(app, &url).await.ok().flatten(),
        None => None,
    };

    if let Some(update) = resolved_update {
        if auto_download {
            return Ok(download_tauri_update(
                app,
                state,
                update,
                selected.item.tag_name.clone(),
                silent,
            )
            .await);
        }

        let mut guard = state
            .inner
            .lock()
            .map_err(|_| "Updater state lock poisoned".to_string())?;
        guard.snapshot.status = UpdateStatus::Available;
        guard.snapshot.can_auto_install = true;
        emit_snapshot(app, &guard.snapshot);
        return Ok(guard.snapshot.clone());
    }

    // Fallback: release exists, but no compatible updater manifest/artifact for this build.
    let mut guard = state
        .inner
        .lock()
        .map_err(|_| "Updater state lock poisoned".to_string())?;
    guard.snapshot.status = UpdateStatus::Available;
    guard.snapshot.can_auto_install = false;
    emit_snapshot(app, &guard.snapshot);
    Ok(guard.snapshot.clone())
}

pub async fn run_startup_check(
    app: AppHandle,
    include_pre_releases: bool,
    auto_download_updates: bool,
) {
    let state = app.state::<UpdaterState>();
    let _ = check_and_optionally_download(
        &app,
        &state,
        include_pre_releases,
        auto_download_updates,
        true,
    )
    .await;
}

#[tauri::command]
pub fn get_update_state(state: State<UpdaterState>) -> UpdateStateSnapshot {
    state.snapshot()
}

#[tauri::command]
pub async fn check_for_updates(
    app: AppHandle,
    state: State<'_, UpdaterState>,
    include_pre_releases: bool,
    auto_download: bool,
    silent: bool,
) -> Result<UpdateStateSnapshot, String> {
    check_and_optionally_download(&app, &state, include_pre_releases, auto_download, silent).await
}

#[tauri::command]
pub async fn download_available_update(
    app: AppHandle,
    state: State<'_, UpdaterState>,
    include_pre_releases: bool,
) -> Result<UpdateStateSnapshot, String> {
    check_and_optionally_download(&app, &state, include_pre_releases, true, false).await
}

#[tauri::command]
pub fn install_downloaded_update(
    app: AppHandle,
    state: State<UpdaterState>,
) -> Result<(), String> {
    let pending = {
        let mut guard = state
            .inner
            .lock()
            .map_err(|_| "Updater state lock poisoned".to_string())?;
        let Some(pending) = guard.pending.take() else {
            return Err("No downloaded update is ready to install.".to_string());
        };
        guard.snapshot.status = UpdateStatus::Installing;
        guard.snapshot.error = None;
        emit_snapshot(&app, &guard.snapshot);
        pending
    };

    if let Err(err) = pending.update.install(&pending.bytes) {
        if let Ok(mut guard) = state.inner.lock() {
            guard.pending = Some(pending);
            guard.snapshot.status = UpdateStatus::Ready;
            guard.snapshot.error = Some(format!("Failed to install update: {err}"));
            emit_snapshot(&app, &guard.snapshot);
        }
        return Err(format!("Failed to install update: {err}"));
    }

    app.state::<project::AppState>().release_all_locks();
    app.restart();
}

#[cfg(test)]
mod tests {
    use super::*;

    fn make_release(tag: &str, prerelease: bool, draft: bool, assets: Vec<&str>) -> GithubReleaseItem {
        GithubReleaseItem {
            tag_name: tag.to_string(),
            name: Some(format!("Q-One {tag}")),
            body: Some("Notes".to_string()),
            html_url: format!("https://github.com/ashton2914/Q-One/releases/tag/{tag}"),
            draft,
            prerelease,
            published_at: Some("2026-12-20T00:00:00Z".to_string()),
            assets: assets
                .into_iter()
                .map(|name| GithubReleaseAsset {
                    name: name.to_string(),
                    browser_download_url: format!(
                        "https://github.com/ashton2914/Q-One/releases/download/{tag}/{name}"
                    ),
                    size: 1024,
                })
                .collect(),
        }
    }

    #[test]
    fn parses_stable_and_prerelease_tags() {
        let stable = parse_release_tag("v1.2.3").unwrap();
        assert!(!stable.is_prerelease);
        assert_eq!(stable.version, "1.2.3");

        let beta = parse_release_tag("v0.2.0-beta.7").unwrap();
        assert!(beta.is_prerelease);
        assert_eq!(beta.pre_channel, Some(PreReleaseChannel::Beta));
        assert_eq!(beta.pre_number, Some(7));

        assert!(parse_release_tag("v1.2").is_none());
        assert!(parse_release_tag("v1.2.3-rc.1").is_none());
    }

    #[test]
    fn compares_versions_with_channel_precedence() {
        let alpha = parse_release_tag("v0.2.0-alpha.3").unwrap();
        let beta = parse_release_tag("v0.2.0-beta.1").unwrap();
        let stable = parse_release_tag("v0.2.0").unwrap();
        assert_eq!(compare_release_versions(&alpha, &beta), Ordering::Less);
        assert_eq!(compare_release_versions(&beta, &stable), Ordering::Less);
    }

    #[test]
    fn selects_latest_release_by_channel_and_finds_manifest() {
        let releases = vec![
            make_release("v0.2.0-beta.8", true, false, vec!["latest.json", "Q-One.dmg"]),
            make_release("v0.1.5", false, true, vec!["latest.json"]),
            make_release("v0.1.0", false, false, vec!["Q-One.dmg"]),
        ];

        let stable = select_latest_github_release(&releases, "0.1.0", false).unwrap();
        assert_eq!(stable.item.tag_name, "v0.1.0");
        assert!(!stable.has_update);
        assert!(find_updater_manifest_url(&stable.item).is_none());

        let pre = select_latest_github_release(&releases, "0.1.0", true).unwrap();
        assert_eq!(pre.item.tag_name, "v0.2.0-beta.8");
        assert!(pre.has_update);
        assert_eq!(
            find_updater_manifest_url(&pre.item).as_deref(),
            Some("https://github.com/ashton2914/Q-One/releases/download/v0.2.0-beta.8/latest.json")
        );
    }
}

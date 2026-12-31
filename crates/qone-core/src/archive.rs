use crate::crypto::{
    encrypt_qone_stream, expected_encrypted_len, inspect_qone_bytes, validate_qone_enc_header,
    EncryptedSeekableReader, QoneContainerFormat, QoneCryptoError,
};
use crate::model::{DrawingStatus, ProjectData, CURRENT_SCHEMA_VERSION};
use std::collections::HashMap;
use std::fmt;
use std::fs::File;
use std::io::{self, Read, Seek, SeekFrom, Write};
use std::path::Path;
use tempfile::NamedTempFile;
use zip::write::SimpleFileOptions;
use zip::{CompressionMethod, ZipArchive, ZipWriter};

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum QoneOpenError {
    PasswordRequired,
    WrongPassword,
    Other(String),
}

impl fmt::Display for QoneOpenError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::PasswordRequired => write!(f, "This project file is encrypted. A password is required."),
            Self::WrongPassword => write!(f, "Incorrect project password."),
            Self::Other(msg) => write!(f, "{msg}"),
        }
    }
}

impl std::error::Error for QoneOpenError {}

impl From<QoneCryptoError> for QoneOpenError {
    fn from(err: QoneCryptoError) -> Self {
        match err {
            QoneCryptoError::WrongPassword => Self::WrongPassword,
            other => Self::Other(other.to_string()),
        }
    }
}

pub fn inspect_qone_file(path: &Path) -> Result<QoneContainerFormat, String> {
    let mut file = File::open(path)
        .map_err(|e| format!("Failed to open project file '{}': {}", path.display(), e))?;
    let mut header_buf = [0u8; crate::crypto::QONE_ENC_HEADER_LEN];
    let n = file
        .read(&mut header_buf)
        .map_err(|e| format!("Failed to read project header '{}': {}", path.display(), e))?;
    Ok(inspect_qone_bytes(&header_buf[..n]))
}

pub fn validate_pdf_bytes(bytes: &[u8]) -> Result<(), String> {
    if bytes.len() < 5 || !bytes.starts_with(b"%PDF-") {
        return Err(
            "Selected file is not a valid PDF document (missing %PDF- header).".to_string(),
        );
    }
    Ok(())
}

pub fn validate_dxf_bytes(bytes: &[u8]) -> Result<(), String> {
    if bytes.is_empty() {
        return Err("Selected DXF file is empty.".to_string());
    }
    if bytes.starts_with(b"AutoCAD Binary DXF") {
        return Err("Binary DXF is not supported. Please export as ASCII DXF.".to_string());
    }
    let prefix_len = bytes.len().min(4096);
    let upper = String::from_utf8_lossy(&bytes[..prefix_len]).to_ascii_uppercase();
    let has_known_section = upper.contains("HEADER")
        || upper.contains("CLASSES")
        || upper.contains("TABLES")
        || upper.contains("BLOCKS")
        || upper.contains("ENTITIES")
        || upper.contains("OBJECTS")
        || upper.contains("EOF");
    if !upper.contains("SECTION") || !has_known_section {
        return Err(
            "Selected file is not a valid ASCII DXF drawing (missing SECTION/ENTITIES/EOF)."
                .to_string(),
        );
    }
    Ok(())
}

pub fn validate_2d_drawing_bytes(bytes: &[u8], filename_or_path: &str) -> Result<(), String> {
    let lower = filename_or_path.trim().to_ascii_lowercase();
    if lower.ends_with(".dxf") {
        validate_dxf_bytes(bytes)
    } else if lower.ends_with(".pdf") {
        validate_pdf_bytes(bytes)
    } else if bytes.starts_with(b"%PDF-") {
        validate_pdf_bytes(bytes)
    } else {
        validate_dxf_bytes(bytes)
    }
}

pub fn validate_archive_path(archive_path: &str) -> Result<(), String> {
    if !archive_path.starts_with("drawings/")
        || archive_path.contains("..")
        || archive_path.contains('\\')
        || archive_path.len() <= "drawings/".len()
    {
        return Err(format!("Invalid drawing archive path: '{}'", archive_path));
    }
    Ok(())
}

pub fn validate_asset_archive_path(archive_path: &str) -> Result<(), String> {
    if !archive_path.starts_with("assets/")
        || archive_path.contains("..")
        || archive_path.contains('\\')
        || archive_path.len() <= "assets/".len()
    {
        return Err(format!("Invalid asset archive path: '{}'", archive_path));
    }
    Ok(())
}

pub fn validate_model_archive_path(archive_path: &str) -> Result<(), String> {
    if !archive_path.starts_with("models/")
        || archive_path.contains("..")
        || archive_path.contains('\\')
        || archive_path.len() <= "models/".len()
    {
        return Err(format!("Invalid model archive path: '{}'", archive_path));
    }
    Ok(())
}

pub fn validate_draft_archive_path(archive_path: &str) -> Result<(), String> {
    if !archive_path.starts_with("drafts/")
        || archive_path.contains("..")
        || archive_path.contains('\\')
        || archive_path.ends_with('/')
    {
        return Err(format!("Invalid draft archive path: '{}'", archive_path));
    }
    let rest = &archive_path["drafts/".len()..];
    if rest.is_empty() || rest.split('/').any(|seg| seg.is_empty()) {
        return Err(format!("Invalid draft archive path: '{}'", archive_path));
    }
    Ok(())
}

pub fn asset_extension_for_mime(mime_type: &str, filename: &str) -> Result<&'static str, String> {
    match mime_type.trim().to_ascii_lowercase().as_str() {
        "image/png" => Ok("png"),
        "image/jpeg" | "image/jpg" => Ok("jpg"),
        "image/webp" => Ok("webp"),
        "image/gif" => Ok("gif"),
        _ => {
            let lower = filename.trim().to_ascii_lowercase();
            if lower.ends_with(".png") {
                Ok("png")
            } else if lower.ends_with(".jpg") || lower.ends_with(".jpeg") {
                Ok("jpg")
            } else if lower.ends_with(".webp") {
                Ok("webp")
            } else if lower.ends_with(".gif") {
                Ok("gif")
            } else {
                Err(format!("Unsupported image asset MIME type: '{}'", mime_type))
            }
        }
    }
}

pub fn write_qone_atomic(
    path: &Path,
    project: &ProjectData,
    drawings_map: &HashMap<String, Vec<u8>>,
) -> Result<(), String> {
    let empty_assets = HashMap::new();
    write_qone_atomic_with_assets(path, project, drawings_map, &empty_assets)
}

pub fn write_qone_atomic_with_assets(
    path: &Path,
    project: &ProjectData,
    drawings_map: &HashMap<String, Vec<u8>>,
    assets_map: &HashMap<String, Vec<u8>>,
) -> Result<(), String> {
    write_qone_atomic_with_password(path, project, drawings_map, assets_map, None)
}

fn write_zip_to_writer<W: Write + Seek>(
    writer: W,
    project: &ProjectData,
    drawings_map: &HashMap<String, Vec<u8>>,
    assets_map: &HashMap<String, Vec<u8>>,
    draft_sources_map: &HashMap<String, Vec<u8>>,
) -> Result<(), String> {
    let mut zip_writer = ZipWriter::new(writer);

    let json_bytes = serde_json::to_vec_pretty(project)
        .map_err(|e| format!("Failed to serialize project metadata: {}", e))?;
    zip_writer
        .start_file(
            "project.json",
            SimpleFileOptions::default().compression_method(CompressionMethod::Deflated),
        )
        .map_err(|e| format!("Failed to start project.json entry: {}", e))?;
    zip_writer
        .write_all(&json_bytes)
        .map_err(|e| format!("Failed to write project.json: {}", e))?;

    for drawing in &project.drawings {
        if drawing.archive_path.trim().is_empty() {
            continue;
        }
        let bytes = &drawings_map[&drawing.id];
        zip_writer
            .start_file(
                &drawing.archive_path,
                SimpleFileOptions::default().compression_method(CompressionMethod::Stored),
            )
            .map_err(|e| format!("Failed to start drawing PDF entry: {}", e))?;
        zip_writer
            .write_all(bytes)
            .map_err(|e| format!("Failed to write drawing PDF bytes: {}", e))?;
    }

    for asset in &project.assets {
        let bytes = &assets_map[&asset.id];
        zip_writer
            .start_file(
                &asset.archive_path,
                SimpleFileOptions::default().compression_method(CompressionMethod::Stored),
            )
            .map_err(|e| format!("Failed to start asset entry: {}", e))?;
        zip_writer
            .write_all(bytes)
            .map_err(|e| format!("Failed to write asset bytes: {}", e))?;
    }

    for drawing in &project.drawings {
        if let Some(ws) = &drawing.draft_workspace {
            for src in &ws.sources {
                if let Some(bytes) = draft_sources_map.get(&src.archive_path) {
                    zip_writer
                        .start_file(
                            &src.archive_path,
                            SimpleFileOptions::default()
                                .compression_method(CompressionMethod::Deflated),
                        )
                        .map_err(|e| format!("Failed to start draft source entry: {}", e))?;
                    zip_writer
                        .write_all(bytes)
                        .map_err(|e| format!("Failed to write draft source bytes: {}", e))?;
                }
            }
        }
    }

    zip_writer
        .finish()
        .map_err(|e| format!("Failed to finalize .qone archive: {}", e))?;
    Ok(())
}

pub fn write_qone_atomic_with_password(
    path: &Path,
    project: &ProjectData,
    drawings_map: &HashMap<String, Vec<u8>>,
    assets_map: &HashMap<String, Vec<u8>>,
    password: Option<&str>,
) -> Result<(), String> {
    write_qone_atomic_with_password_and_drafts(
        path,
        project,
        drawings_map,
        assets_map,
        &HashMap::new(),
        password,
    )
}

pub fn write_qone_atomic_with_password_and_drafts(
    path: &Path,
    project: &ProjectData,
    drawings_map: &HashMap<String, Vec<u8>>,
    assets_map: &HashMap<String, Vec<u8>>,
    draft_sources_map: &HashMap<String, Vec<u8>>,
    password: Option<&str>,
) -> Result<(), String> {
    if project.schema_version != CURRENT_SCHEMA_VERSION {
        return Err(format!(
            "Unsupported project schema version: {}",
            project.schema_version
        ));
    }

    for drawing in &project.drawings {
        if let Some(ws) = &drawing.draft_workspace {
            for src in &ws.sources {
                validate_draft_archive_path(&src.archive_path)?;
                if !draft_sources_map.is_empty() && !draft_sources_map.contains_key(&src.archive_path) {
                    return Err(format!(
                        "Missing cached draft source '{}' ({}).",
                        src.archive_path, drawing.id
                    ));
                }
            }
        }
        if drawing.status == DrawingStatus::Draft && drawing.archive_path.trim().is_empty() {
            continue;
        }
        validate_archive_path(&drawing.archive_path)?;
        let bytes = drawings_map.get(&drawing.id).ok_or_else(|| {
            format!(
                "Missing cached 2D drawing bytes for drawing '{}' ({}).",
                drawing.filename, drawing.id
            )
        })?;
        validate_2d_drawing_bytes(bytes, &drawing.archive_path)?;
    }

    for asset in &project.assets {
        validate_asset_archive_path(&asset.archive_path)?;
        let bytes = assets_map.get(&asset.id).ok_or_else(|| {
            format!(
                "Missing cached image bytes for asset '{}' ({}).",
                asset.filename, asset.id
            )
        })?;
        if bytes.is_empty() {
            return Err(format!(
                "Asset '{}' ({}) is empty.",
                asset.filename, asset.id
            ));
        }
    }

    let parent = path
        .parent()
        .filter(|p| !p.as_os_str().is_empty())
        .unwrap_or_else(|| Path::new("."));

    let mut temp_file = NamedTempFile::new_in(parent)
        .map_err(|e| format!("Failed to create temporary project file: {}", e))?;

    if let Some(pw) = password {
        if pw.trim().is_empty() {
            return Err(QoneCryptoError::EmptyPassword.to_string());
        }
        let mut zip_temp = NamedTempFile::new_in(parent)
            .map_err(|e| format!("Failed to create temporary ZIP buffer: {}", e))?;
        write_zip_to_writer(
            zip_temp.as_file_mut(),
            project,
            drawings_map,
            assets_map,
            draft_sources_map,
        )?;
        zip_temp
            .as_file_mut()
            .flush()
            .map_err(|e| format!("Failed to flush temporary ZIP buffer: {}", e))?;
        let plaintext_len = zip_temp
            .as_file()
            .metadata()
            .map_err(|e| format!("Failed to stat temporary ZIP buffer: {}", e))?
            .len();
        zip_temp
            .as_file_mut()
            .seek(SeekFrom::Start(0))
            .map_err(|e| format!("Failed to rewind temporary ZIP buffer: {}", e))?;
        encrypt_qone_stream(
            zip_temp.as_file_mut(),
            plaintext_len,
            temp_file.as_file_mut(),
            pw,
        )
        .map_err(|e| e.to_string())?;
    } else {
        write_zip_to_writer(
            temp_file.as_file_mut(),
            project,
            drawings_map,
            assets_map,
            draft_sources_map,
        )?;
    }

    temp_file
        .as_file()
        .sync_all()
        .map_err(|e| format!("Failed to flush project file to disk: {}", e))?;

    temp_file.persist(path).map_err(|e| {
        format!(
            "Failed to save project file '{}': {}",
            path.display(),
            e.error
        )
    })?;

    Ok(())
}

const LEGACY_ANNOTSET_JSON_KEYS: [&str; 5] = [
    "annotationRevisions",
    "latestAnnotationRevisionId",
    "annotationRevisionId",
    "activeAnnotationRevisionId",
    "drawingReviewMode",
];

fn json_value_has_legacy_annotset_keys(val: &serde_json::Value) -> bool {
    match val {
        serde_json::Value::Object(map) => {
            for key in LEGACY_ANNOTSET_JSON_KEYS {
                if map.contains_key(key) {
                    return true;
                }
            }
            map.values().any(json_value_has_legacy_annotset_keys)
        }
        serde_json::Value::Array(arr) => arr.iter().any(json_value_has_legacy_annotset_keys),
        _ => false,
    }
}

pub fn migrate_legacy_project_data(project: &mut ProjectData) -> bool {
    let mut migrated = false;
    for dim in &mut project.dimensions {
        if dim.kind == "non_dimensional" {
            dim.kind = "requirement".to_string();
            migrated = true;
        }
    }
    if let Some(ws) = project.workspace_state.as_mut() {
        if ws.annotations_category.as_deref() == Some("non_dimensional") {
            ws.annotations_category = Some("requirement".to_string());
            migrated = true;
        }
        if ws.measurement_kind_tab.as_deref() == Some("non_dimensional") {
            ws.measurement_kind_tab = Some("requirement".to_string());
            migrated = true;
        }
    }
    migrated
}

pub fn read_qone_with_migration(
    path: &Path,
) -> Result<(ProjectData, HashMap<String, Vec<u8>>, bool), String> {
    let (project, drawings_map, _assets_map, needs_migration) =
        read_qone_with_migration_and_assets(path)?;
    Ok((project, drawings_map, needs_migration))
}

fn read_zip_archive<R: Read + Seek>(
    reader: R,
) -> Result<
    (
        ProjectData,
        HashMap<String, Vec<u8>>,
        HashMap<String, Vec<u8>>,
        bool,
    ),
    String,
> {
    let mut archive = ZipArchive::new(reader)
        .map_err(|e| format!("Project file is not a valid .qone archive: {}", e))?;

    let (mut project, mut needs_migration): (ProjectData, bool) = {
        let mut json_entry = archive
            .by_name("project.json")
            .map_err(|_| "Archive is missing project.json.".to_string())?;
        let mut json_text = String::new();
        json_entry
            .read_to_string(&mut json_text)
            .map_err(|e| format!("Failed to read project.json: {}", e))?;
        let raw_value: serde_json::Value = serde_json::from_str(&json_text)
            .map_err(|e| format!("Invalid project.json format: {}", e))?;
        let needs_migration = json_value_has_legacy_annotset_keys(&raw_value);
        let project: ProjectData = serde_json::from_value(raw_value)
            .map_err(|e| format!("Invalid project.json format: {}", e))?;
        (project, needs_migration)
    };

    if project.schema_version != CURRENT_SCHEMA_VERSION {
        return Err(format!(
            "Unsupported .qone schema version {} (expected {}).",
            project.schema_version, CURRENT_SCHEMA_VERSION
        ));
    }

    if migrate_legacy_project_data(&mut project) {
        needs_migration = true;
    }

    let mut drawings_map = HashMap::with_capacity(project.drawings.len());
    for drawing in &project.drawings {
        if drawing.status == DrawingStatus::Draft && drawing.archive_path.trim().is_empty() {
            continue;
        }
        validate_archive_path(&drawing.archive_path)?;
        let mut pdf_bytes = Vec::new();
        {
            let mut pdf_entry = archive.by_name(&drawing.archive_path).map_err(|_| {
                format!("Archive is missing drawing '{}'.", drawing.archive_path)
            })?;
            pdf_entry
                .read_to_end(&mut pdf_bytes)
                .map_err(|e| format!("Failed to read drawing PDF: {}", e))?;
        }
        validate_2d_drawing_bytes(&pdf_bytes, &drawing.archive_path)?;
        drawings_map.insert(drawing.id.clone(), pdf_bytes);
    }

    let mut assets_map = HashMap::with_capacity(project.assets.len());
    for asset in &project.assets {
        validate_asset_archive_path(&asset.archive_path)?;
        let mut bytes = Vec::new();
        {
            let mut asset_entry = archive.by_name(&asset.archive_path).map_err(|_| {
                format!("Archive is missing asset '{}'.", asset.archive_path)
            })?;
            asset_entry
                .read_to_end(&mut bytes)
                .map_err(|e| format!("Failed to read asset '{}': {}", asset.archive_path, e))?;
        }
        assets_map.insert(asset.id.clone(), bytes);
    }

    for drawing in &project.drawings {
        if let Some(ws) = &drawing.draft_workspace {
            for src in &ws.sources {
                validate_draft_archive_path(&src.archive_path)?;
                let mut draft_entry = archive.by_name(&src.archive_path).map_err(|_| {
                    format!("Archive is missing draft source '{}'.", src.archive_path)
                })?;
                let mut buf = Vec::new();
                draft_entry.read_to_end(&mut buf).map_err(|e| {
                    format!("Failed to read draft source '{}': {}", src.archive_path, e)
                })?;
            }
        }
    }

    Ok((project, drawings_map, assets_map, needs_migration))
}

pub fn read_qone_with_migration_and_assets(
    path: &Path,
) -> Result<
    (
        ProjectData,
        HashMap<String, Vec<u8>>,
        HashMap<String, Vec<u8>>,
        bool,
    ),
    String,
> {
    read_qone_with_password(path, None).map_err(|e| e.to_string())
}

fn open_and_run_zip<T, F>(
    path: &Path,
    password: Option<&str>,
    f: F,
) -> Result<T, QoneOpenError>
where
    F: FnOnce(&mut ZipArchive<Box<dyn ReadSeek>>) -> Result<T, String>,
{
    match inspect_qone_file(path).map_err(QoneOpenError::Other)? {
        QoneContainerFormat::PlainZip => {
            let file = File::open(path).map_err(|e| {
                QoneOpenError::Other(format!(
                    "Failed to open project file '{}': {}",
                    path.display(),
                    e
                ))
            })?;
            let boxed: Box<dyn ReadSeek> = Box::new(file);
            let mut archive = ZipArchive::new(boxed).map_err(|e| {
                QoneOpenError::Other(format!("Project file is not a valid .qone archive: {}", e))
            })?;
            f(&mut archive).map_err(QoneOpenError::Other)
        }
        QoneContainerFormat::Encrypted(header) => {
            validate_qone_enc_header(&header).map_err(QoneOpenError::from)?;
            let file = File::open(path).map_err(|e| {
                QoneOpenError::Other(format!(
                    "Failed to open project file '{}': {}",
                    path.display(),
                    e
                ))
            })?;
            let file_len = file
                .metadata()
                .map_err(|e| {
                    QoneOpenError::Other(format!(
                        "Failed to inspect project file '{}': {}",
                        path.display(),
                        e
                    ))
                })?
                .len();
            if expected_encrypted_len(&header) != Some(file_len) {
                return Err(QoneOpenError::from(QoneCryptoError::InvalidFormat));
            }
            let pw = password.ok_or(QoneOpenError::PasswordRequired)?;
            let enc_reader =
                EncryptedSeekableReader::open(file, file_len, pw).map_err(QoneOpenError::from)?;
            let boxed: Box<dyn ReadSeek> = Box::new(enc_reader);
            let mut archive = ZipArchive::new(boxed).map_err(|e| {
                QoneOpenError::Other(format!("Project file is not a valid .qone archive: {}", e))
            })?;
            f(&mut archive).map_err(QoneOpenError::Other)
        }
        QoneContainerFormat::Invalid => Err(QoneOpenError::Other(
            "Project file is not a valid .qone archive.".to_string(),
        )),
    }
}

trait ReadSeek: Read + Seek {}
impl<T: Read + Seek> ReadSeek for T {}

/// Parses only `project.json` and verifies central-directory presence of drawings/assets
/// without reading any PDF or image payload bytes into memory.
pub fn read_qone_metadata_only(
    path: &Path,
    password: Option<&str>,
) -> Result<(ProjectData, bool), QoneOpenError> {
    open_and_run_zip(path, password, |archive| {
        let (mut project, mut needs_migration): (ProjectData, bool) = {
            let mut json_entry = archive
                .by_name("project.json")
                .map_err(|_| "Archive is missing project.json.".to_string())?;
            let mut json_text = String::new();
            json_entry
                .read_to_string(&mut json_text)
                .map_err(|e| format!("Failed to read project.json: {}", e))?;
            let raw_value: serde_json::Value = serde_json::from_str(&json_text)
                .map_err(|e| format!("Invalid project.json format: {}", e))?;
            let needs_migration = json_value_has_legacy_annotset_keys(&raw_value);
            let project: ProjectData = serde_json::from_value(raw_value)
                .map_err(|e| format!("Invalid project.json format: {}", e))?;
            (project, needs_migration)
        };

        if project.schema_version != CURRENT_SCHEMA_VERSION {
            return Err(format!(
                "Unsupported .qone schema version {} (expected {}).",
                project.schema_version, CURRENT_SCHEMA_VERSION
            ));
        }

        if migrate_legacy_project_data(&mut project) {
            needs_migration = true;
        }

        for drawing in &project.drawings {
            if let Some(ws) = &drawing.draft_workspace {
                for src in &ws.sources {
                    validate_draft_archive_path(&src.archive_path)?;
                    if archive.index_for_name(&src.archive_path).is_none() {
                        return Err(format!(
                            "Archive is missing draft source '{}'.",
                            src.archive_path
                        ));
                    }
                }
            }
            if !(drawing.status == DrawingStatus::Draft && drawing.archive_path.trim().is_empty()) {
                validate_archive_path(&drawing.archive_path)?;
                if archive.index_for_name(&drawing.archive_path).is_none() {
                    return Err(format!(
                        "Archive is missing drawing '{}'.",
                        drawing.archive_path
                    ));
                }
            }
            if let Some(model) = &drawing.model3d {
                validate_model_archive_path(&model.archive_path)?;
                if archive.index_for_name(&model.archive_path).is_none() {
                    return Err(format!(
                        "Archive is missing 3D model '{}'.",
                        model.archive_path
                    ));
                }
            }
        }

        for asset in &project.assets {
            validate_asset_archive_path(&asset.archive_path)?;
            if archive.index_for_name(&asset.archive_path).is_none() {
                return Err(format!("Archive is missing asset '{}'.", asset.archive_path));
            }
        }

        Ok((project, needs_migration))
    })
}

/// Reads a single entry (e.g. one drawing PDF or image asset) on demand from a plain or encrypted `.qone`.
pub fn read_qone_entry(
    path: &Path,
    password: Option<&str>,
    entry_name: &str,
) -> Result<Vec<u8>, QoneOpenError> {
    open_and_run_zip(path, password, |archive| {
        let mut entry = archive
            .by_name(entry_name)
            .map_err(|_| format!("Archive is missing '{}'.", entry_name))?;
        let mut buf = Vec::with_capacity(entry.size().min(64 * 1024 * 1024) as usize);
        entry
            .read_to_end(&mut buf)
            .map_err(|e| format!("Failed to read '{}': {}", entry_name, e))?;
        Ok(buf)
    })
}

fn write_streaming_zip_to_writer<W: Write + Seek>(
    writer: W,
    source_archive: Option<&mut ZipArchive<Box<dyn ReadSeek>>>,
    project: &ProjectData,
    dirty_drawings: &HashMap<String, Vec<u8>>,
    dirty_assets: &HashMap<String, Vec<u8>>,
    dirty_model_paths: &HashMap<String, std::path::PathBuf>,
    dirty_draft_sources: &HashMap<String, Vec<u8>>,
) -> Result<(), String> {
    let mut src_opt = source_archive;
    let mut zip_writer = ZipWriter::new(writer);

    let json_bytes = serde_json::to_vec_pretty(project)
        .map_err(|e| format!("Failed to serialize project metadata: {}", e))?;
    zip_writer
        .start_file(
            "project.json",
            SimpleFileOptions::default()
                .compression_method(CompressionMethod::Deflated)
                .large_file(true),
        )
        .map_err(|e| format!("Failed to start project.json entry: {}", e))?;
    zip_writer
        .write_all(&json_bytes)
        .map_err(|e| format!("Failed to write project.json: {}", e))?;

    let stored_opts = SimpleFileOptions::default()
        .compression_method(CompressionMethod::Stored)
        .large_file(true);

    for drawing in &project.drawings {
        if drawing.archive_path.trim().is_empty() {
            continue;
        }
        zip_writer
            .start_file(&drawing.archive_path, stored_opts)
            .map_err(|e| format!("Failed to start drawing PDF entry: {}", e))?;
        if let Some(bytes) = dirty_drawings.get(&drawing.id) {
            zip_writer
                .write_all(bytes)
                .map_err(|e| format!("Failed to write drawing PDF bytes: {}", e))?;
        } else if let Some(src) = src_opt.as_deref_mut() {
            let mut src_entry = src.by_name(&drawing.archive_path).map_err(|_| {
                format!(
                    "Source archive is missing drawing '{}' ({}).",
                    drawing.filename, drawing.id
                )
            })?;
            io::copy(&mut src_entry, &mut zip_writer)
                .map_err(|e| format!("Failed to stream drawing PDF bytes: {}", e))?;
        } else {
            return Err(format!(
                "Missing cached PDF bytes for drawing '{}' ({}).",
                drawing.filename, drawing.id
            ));
        }
    }

    for asset in &project.assets {
        zip_writer
            .start_file(&asset.archive_path, stored_opts)
            .map_err(|e| format!("Failed to start asset entry: {}", e))?;
        if let Some(bytes) = dirty_assets.get(&asset.id) {
            zip_writer
                .write_all(bytes)
                .map_err(|e| format!("Failed to write asset bytes: {}", e))?;
        } else if let Some(src) = src_opt.as_deref_mut() {
            let mut src_entry = src.by_name(&asset.archive_path).map_err(|_| {
                format!(
                    "Source archive is missing asset '{}' ({}).",
                    asset.filename, asset.id
                )
            })?;
            io::copy(&mut src_entry, &mut zip_writer)
                .map_err(|e| format!("Failed to stream asset bytes: {}", e))?;
        } else {
            return Err(format!(
                "Missing cached image bytes for asset '{}' ({}).",
                asset.filename, asset.id
            ));
        }
    }

    for drawing in &project.drawings {
        if let Some(model) = &drawing.model3d {
            validate_model_archive_path(&model.archive_path)?;
            zip_writer
                .start_file(&model.archive_path, stored_opts)
                .map_err(|e| format!("Failed to start 3D model entry: {}", e))?;
            if let Some(model_path) = dirty_model_paths
                .get(&model.archive_path)
                .or_else(|| dirty_model_paths.get(&drawing.id))
            {
                let mut f = File::open(model_path).map_err(|e| {
                    format!(
                        "Failed to open cached 3D model '{}': {}",
                        model_path.display(),
                        e
                    )
                })?;
                io::copy(&mut f, &mut zip_writer)
                    .map_err(|e| format!("Failed to stream 3D model bytes: {}", e))?;
            } else if let Some(src) = src_opt.as_deref_mut() {
                let mut src_entry = src.by_name(&model.archive_path).map_err(|_| {
                    format!(
                        "Source archive is missing 3D model '{}' ({}).",
                        model.filename, drawing.id
                    )
                })?;
                io::copy(&mut src_entry, &mut zip_writer)
                    .map_err(|e| format!("Failed to stream 3D model bytes: {}", e))?;
            } else {
                return Err(format!(
                    "Missing cached 3D model '{}' ({}).",
                    model.filename, drawing.id
                ));
            }

            if let Some(qmesh_path) = &model.qmesh_archive_path {
                validate_model_archive_path(qmesh_path)?;
                if let Some(qmesh_disk_path) = dirty_model_paths.get(qmesh_path) {
                    if qmesh_disk_path.is_file() {
                        zip_writer
                            .start_file(qmesh_path, stored_opts)
                            .map_err(|e| format!("Failed to start qmesh entry: {}", e))?;
                        let mut f = File::open(qmesh_disk_path).map_err(|e| {
                            format!(
                                "Failed to open cached qmesh '{}': {}",
                                qmesh_disk_path.display(),
                                e
                            )
                        })?;
                        io::copy(&mut f, &mut zip_writer)
                            .map_err(|e| format!("Failed to stream qmesh bytes: {}", e))?;
                    }
                } else if let Some(src) = src_opt.as_deref_mut() {
                    if let Ok(mut src_entry) = src.by_name(qmesh_path) {
                        zip_writer
                            .start_file(qmesh_path, stored_opts)
                            .map_err(|e| format!("Failed to start qmesh entry: {}", e))?;
                        io::copy(&mut src_entry, &mut zip_writer)
                            .map_err(|e| format!("Failed to stream qmesh bytes: {}", e))?;
                    }
                }
            }
        }
    }

    let deflated_opts = SimpleFileOptions::default()
        .compression_method(CompressionMethod::Deflated)
        .large_file(true);

    for drawing in &project.drawings {
        if let Some(ws) = &drawing.draft_workspace {
            for src in &ws.sources {
                validate_draft_archive_path(&src.archive_path)?;
                zip_writer
                    .start_file(&src.archive_path, deflated_opts)
                    .map_err(|e| format!("Failed to start draft source entry: {}", e))?;
                if let Some(bytes) = dirty_draft_sources.get(&src.archive_path) {
                    zip_writer
                        .write_all(bytes)
                        .map_err(|e| format!("Failed to write draft source bytes: {}", e))?;
                } else if let Some(src_arch) = src_opt.as_deref_mut() {
                    let mut src_entry = src_arch.by_name(&src.archive_path).map_err(|_| {
                        format!(
                            "Source archive is missing draft source '{}' ({}).",
                            src.archive_path, drawing.id
                        )
                    })?;
                    io::copy(&mut src_entry, &mut zip_writer)
                        .map_err(|e| format!("Failed to stream draft source bytes: {}", e))?;
                } else {
                    return Err(format!(
                        "Missing cached draft source '{}' ({}).",
                        src.archive_path, drawing.id
                    ));
                }
            }
        }
    }

    zip_writer
        .finish()
        .map_err(|e| format!("Failed to finalize .qone archive: {}", e))?;
    Ok(())
}

/// Atomically writes a `.qone` archive while streaming unchanged PDF/asset entries directly from
/// `source_archive` (using ZIP64 `large_file(true)` + `Stored` compression), keeping RAM `O(single_entry)`.
pub fn write_qone_atomic_streaming(
    target_path: &Path,
    source_archive: Option<(&Path, Option<&str>)>,
    project: &ProjectData,
    dirty_drawings: &HashMap<String, Vec<u8>>,
    dirty_assets: &HashMap<String, Vec<u8>>,
    target_password: Option<&str>,
) -> Result<(), String> {
    let empty_models = HashMap::new();
    write_qone_atomic_streaming_with_models(
        target_path,
        source_archive,
        project,
        dirty_drawings,
        dirty_assets,
        &empty_models,
        target_password,
    )
}

/// Atomically writes a `.qone` archive while streaming unchanged PDF/asset/3D-model entries
/// directly from `source_archive` or on-disk model files (using ZIP64 `large_file(true)` + `Stored`).
pub fn write_qone_atomic_streaming_with_models(
    target_path: &Path,
    source_archive: Option<(&Path, Option<&str>)>,
    project: &ProjectData,
    dirty_drawings: &HashMap<String, Vec<u8>>,
    dirty_assets: &HashMap<String, Vec<u8>>,
    dirty_model_paths: &HashMap<String, std::path::PathBuf>,
    target_password: Option<&str>,
) -> Result<(), String> {
    let empty_draft_sources = HashMap::new();
    write_qone_atomic_streaming_with_models_and_drafts(
        target_path,
        source_archive,
        project,
        dirty_drawings,
        dirty_assets,
        dirty_model_paths,
        &empty_draft_sources,
        target_password,
    )
}

/// Atomically writes a `.qone` archive while streaming unchanged PDF/asset/3D-model/draft-source
/// entries directly from `source_archive` or dirty in-memory/on-disk caches.
#[allow(clippy::too_many_arguments)]
pub fn write_qone_atomic_streaming_with_models_and_drafts(
    target_path: &Path,
    source_archive: Option<(&Path, Option<&str>)>,
    project: &ProjectData,
    dirty_drawings: &HashMap<String, Vec<u8>>,
    dirty_assets: &HashMap<String, Vec<u8>>,
    dirty_model_paths: &HashMap<String, std::path::PathBuf>,
    dirty_draft_sources: &HashMap<String, Vec<u8>>,
    target_password: Option<&str>,
) -> Result<(), String> {
    if project.schema_version != CURRENT_SCHEMA_VERSION {
        return Err(format!(
            "Unsupported project schema version: {}",
            project.schema_version
        ));
    }

    for drawing in &project.drawings {
        if let Some(ws) = &drawing.draft_workspace {
            for src in &ws.sources {
                validate_draft_archive_path(&src.archive_path)?;
            }
        }
        if let Some(model) = &drawing.model3d {
            validate_model_archive_path(&model.archive_path)?;
        }
        if drawing.status == DrawingStatus::Draft && drawing.archive_path.trim().is_empty() {
            continue;
        }
        validate_archive_path(&drawing.archive_path)?;
        if let Some(bytes) = dirty_drawings.get(&drawing.id) {
            validate_2d_drawing_bytes(bytes, &drawing.archive_path)?;
        }
    }

    for asset in &project.assets {
        validate_asset_archive_path(&asset.archive_path)?;
        if let Some(bytes) = dirty_assets.get(&asset.id) {
            if bytes.is_empty() {
                return Err(format!(
                    "Asset '{}' ({}) is empty.",
                    asset.filename, asset.id
                ));
            }
        }
    }

    let parent = target_path
        .parent()
        .filter(|p| !p.as_os_str().is_empty())
        .unwrap_or_else(|| Path::new("."));

    let mut temp_file = NamedTempFile::new_in(parent)
        .map_err(|e| format!("Failed to create temporary project file: {}", e))?;

    let mut write_with_src = |src_zip: Option<&mut ZipArchive<Box<dyn ReadSeek>>>| -> Result<(), String> {
        if let Some(pw) = target_password {
            if pw.trim().is_empty() {
                return Err(QoneCryptoError::EmptyPassword.to_string());
            }
            let mut zip_temp = NamedTempFile::new_in(parent)
                .map_err(|e| format!("Failed to create temporary ZIP buffer: {}", e))?;
            write_streaming_zip_to_writer(
                zip_temp.as_file_mut(),
                src_zip,
                project,
                dirty_drawings,
                dirty_assets,
                dirty_model_paths,
                dirty_draft_sources,
            )?;
            zip_temp
                .as_file_mut()
                .flush()
                .map_err(|e| format!("Failed to flush temporary ZIP buffer: {}", e))?;
            let plaintext_len = zip_temp
                .as_file()
                .metadata()
                .map_err(|e| format!("Failed to stat temporary ZIP buffer: {}", e))?
                .len();
            zip_temp
                .as_file_mut()
                .seek(SeekFrom::Start(0))
                .map_err(|e| format!("Failed to rewind temporary ZIP buffer: {}", e))?;
            encrypt_qone_stream(
                zip_temp.as_file_mut(),
                plaintext_len,
                temp_file.as_file_mut(),
                pw,
            )
            .map_err(|e| e.to_string())?;
        } else {
            write_streaming_zip_to_writer(
                temp_file.as_file_mut(),
                src_zip,
                project,
                dirty_drawings,
                dirty_assets,
                dirty_model_paths,
                dirty_draft_sources,
            )?;
        }
        Ok(())
    };

    if let Some((src_path, src_pw)) = source_archive {
        open_and_run_zip(src_path, src_pw, |src_zip| write_with_src(Some(src_zip)))
            .map_err(|e| e.to_string())?;
    } else {
        write_with_src(None)?;
    }

    temp_file
        .as_file()
        .sync_all()
        .map_err(|e| format!("Failed to flush project file to disk: {}", e))?;

    temp_file.persist(target_path).map_err(|e| {
        format!(
            "Failed to save project file '{}': {}",
            target_path.display(),
            e.error
        )
    })?;

    Ok(())
}

pub fn read_qone_with_password(
    path: &Path,
    password: Option<&str>,
) -> Result<
    (
        ProjectData,
        HashMap<String, Vec<u8>>,
        HashMap<String, Vec<u8>>,
        bool,
    ),
    QoneOpenError,
> {
    match inspect_qone_file(path).map_err(QoneOpenError::Other)? {
        QoneContainerFormat::PlainZip => {
            let file = File::open(path).map_err(|e| {
                QoneOpenError::Other(format!(
                    "Failed to open project file '{}': {}",
                    path.display(),
                    e
                ))
            })?;
            read_zip_archive(file).map_err(QoneOpenError::Other)
        }
        QoneContainerFormat::Encrypted(header) => {
            validate_qone_enc_header(&header).map_err(QoneOpenError::from)?;
            let file = File::open(path).map_err(|e| {
                QoneOpenError::Other(format!(
                    "Failed to open project file '{}': {}",
                    path.display(),
                    e
                ))
            })?;
            let file_len = file
                .metadata()
                .map_err(|e| {
                    QoneOpenError::Other(format!(
                        "Failed to inspect project file '{}': {}",
                        path.display(),
                        e
                    ))
                })?
                .len();
            if expected_encrypted_len(&header) != Some(file_len) {
                return Err(QoneOpenError::from(QoneCryptoError::InvalidFormat));
            }
            let pw = password.ok_or(QoneOpenError::PasswordRequired)?;
            let enc_reader =
                EncryptedSeekableReader::open(file, file_len, pw).map_err(QoneOpenError::from)?;
            read_zip_archive(enc_reader).map_err(QoneOpenError::Other)
        }
        QoneContainerFormat::Invalid => Err(QoneOpenError::Other(
            "Project file is not a valid .qone archive.".to_string(),
        )),
    }
}

pub fn rekey_qone_file(
    path: &Path,
    old_password: Option<&str>,
    new_password: Option<&str>,
) -> Result<(), QoneOpenError> {
    if let Some(new_pw) = new_password {
        if new_pw.trim().is_empty() {
            return Err(QoneOpenError::from(QoneCryptoError::EmptyPassword));
        }
    }

    let parent = path
        .parent()
        .filter(|p| !p.as_os_str().is_empty())
        .unwrap_or_else(|| Path::new("."));
    let mut temp_file = NamedTempFile::new_in(parent).map_err(|e| {
        QoneOpenError::Other(format!("Failed to create temporary project file: {}", e))
    })?;

    match inspect_qone_file(path).map_err(QoneOpenError::Other)? {
        QoneContainerFormat::PlainZip => {
            let mut file = File::open(path).map_err(|e| {
                QoneOpenError::Other(format!(
                    "Failed to open project file '{}': {}",
                    path.display(),
                    e
                ))
            })?;
            let plaintext_len = file
                .metadata()
                .map_err(|e| {
                    QoneOpenError::Other(format!(
                        "Failed to inspect project file '{}': {}",
                        path.display(),
                        e
                    ))
                })?
                .len();
            if let Some(new_pw) = new_password {
                encrypt_qone_stream(&mut file, plaintext_len, temp_file.as_file_mut(), new_pw)
                    .map_err(QoneOpenError::from)?;
            } else {
                io::copy(&mut file, temp_file.as_file_mut()).map_err(|e| {
                    QoneOpenError::Other(format!("Failed to copy project file: {}", e))
                })?;
            }
        }
        QoneContainerFormat::Encrypted(header) => {
            validate_qone_enc_header(&header).map_err(QoneOpenError::from)?;
            let file = File::open(path).map_err(|e| {
                QoneOpenError::Other(format!(
                    "Failed to open project file '{}': {}",
                    path.display(),
                    e
                ))
            })?;
            let file_len = file
                .metadata()
                .map_err(|e| {
                    QoneOpenError::Other(format!(
                        "Failed to inspect project file '{}': {}",
                        path.display(),
                        e
                    ))
                })?
                .len();
            if expected_encrypted_len(&header) != Some(file_len) {
                return Err(QoneOpenError::from(QoneCryptoError::InvalidFormat));
            }
            let old_pw = old_password.ok_or(QoneOpenError::PasswordRequired)?;
            let mut enc_reader = EncryptedSeekableReader::open(file, file_len, old_pw)
                .map_err(QoneOpenError::from)?;
            let plaintext_len = enc_reader.plaintext_len();
            if let Some(new_pw) = new_password {
                encrypt_qone_stream(
                    &mut enc_reader,
                    plaintext_len,
                    temp_file.as_file_mut(),
                    new_pw,
                )
                .map_err(QoneOpenError::from)?;
            } else {
                io::copy(&mut enc_reader, temp_file.as_file_mut()).map_err(|e| {
                    QoneOpenError::Other(format!("Failed to decrypt project file: {}", e))
                })?;
            }
        }
        QoneContainerFormat::Invalid => {
            return Err(QoneOpenError::Other(
                "Project file is not a valid .qone archive.".to_string(),
            ));
        }
    }

    temp_file
        .as_file()
        .sync_all()
        .map_err(|e| QoneOpenError::Other(format!("Failed to flush project file: {}", e)))?;
    temp_file.persist(path).map_err(|e| {
        QoneOpenError::Other(format!(
            "Failed to save project file '{}': {}",
            path.display(),
            e.error
        ))
    })?;
    Ok(())
}

pub fn read_qone(path: &Path) -> Result<(ProjectData, HashMap<String, Vec<u8>>), String> {
    let (project, drawings_map, _) = read_qone_with_migration(path)?;
    Ok((project, drawings_map))
}

fn read_project_json_from_zip<R: Read + Seek>(
    archive: &mut ZipArchive<R>,
) -> Result<ProjectData, String> {
    let mut json_entry = archive
        .by_name("project.json")
        .map_err(|_| "Archive is missing project.json.".to_string())?;
    let mut json_text = String::new();
    json_entry
        .read_to_string(&mut json_text)
        .map_err(|e| format!("Failed to read project.json: {}", e))?;
    let raw_value: serde_json::Value =
        serde_json::from_str(&json_text).map_err(|e| format!("Invalid project.json format: {}", e))?;
    let mut project: ProjectData =
        serde_json::from_value(raw_value).map_err(|e| format!("Invalid project.json format: {}", e))?;
    if project.schema_version != CURRENT_SCHEMA_VERSION {
        return Err(format!(
            "Unsupported .qone schema version {} (expected {}).",
            project.schema_version, CURRENT_SCHEMA_VERSION
        ));
    }
    migrate_legacy_project_data(&mut project);
    Ok(project)
}

fn stream_extract_zip_to_blobs<R: Read + Seek, F>(
    reader: R,
    mut write_blob: F,
) -> Result<ProjectData, String>
where
    F: FnMut(&str, &mut dyn Read) -> Result<(), String>,
{
    let mut archive = ZipArchive::new(reader)
        .map_err(|e| format!("Project file is not a valid .qone archive: {}", e))?;
    let project = read_project_json_from_zip(&mut archive)?;

    for drawing in &project.drawings {
        if drawing.status == DrawingStatus::Draft && drawing.archive_path.trim().is_empty() {
            continue;
        }
        validate_archive_path(&drawing.archive_path)?;
        let mut entry = archive.by_name(&drawing.archive_path).map_err(|_| {
            format!("Archive is missing drawing '{}'.", drawing.archive_path)
        })?;
        let mut header = Vec::with_capacity(4096);
        let mut chunk = [0u8; 1024];
        while header.len() < 4096 {
            let max_read = (4096 - header.len()).min(chunk.len());
            let n = entry
                .read(&mut chunk[..max_read])
                .map_err(|e| format!("Failed to read drawing '{}': {}", drawing.archive_path, e))?;
            if n == 0 {
                break;
            }
            header.extend_from_slice(&chunk[..n]);
        }
        if header.is_empty() {
            return Err(format!(
                "Drawing '{}' is empty or truncated.",
                drawing.archive_path
            ));
        }
        validate_2d_drawing_bytes(&header, &drawing.archive_path)?;
        let mut chained = io::Cursor::new(header).chain(entry);
        write_blob(&drawing.archive_path, &mut chained)?;
    }

    for asset in &project.assets {
        validate_asset_archive_path(&asset.archive_path)?;
        let mut entry = archive.by_name(&asset.archive_path).map_err(|_| {
            format!("Archive is missing asset '{}'.", asset.archive_path)
        })?;
        write_blob(&asset.archive_path, &mut entry)?;
    }

    for drawing in &project.drawings {
        if let Some(model) = &drawing.model3d {
            validate_model_archive_path(&model.archive_path)?;
            {
                let mut entry = archive.by_name(&model.archive_path).map_err(|_| {
                    format!("Archive is missing 3D model '{}'.", model.archive_path)
                })?;
                write_blob(&model.archive_path, &mut entry)?;
            }

            if let Some(qmesh_path) = &model.qmesh_archive_path {
                validate_model_archive_path(qmesh_path)?;
                if let Ok(mut qmesh_entry) = archive.by_name(qmesh_path) {
                    write_blob(qmesh_path, &mut qmesh_entry)?;
                }
            }
        }
        if let Some(ws) = &drawing.draft_workspace {
            for src in &ws.sources {
                validate_draft_archive_path(&src.archive_path)?;
                let mut entry = archive.by_name(&src.archive_path).map_err(|_| {
                    format!("Archive is missing draft source '{}'.", src.archive_path)
                })?;
                write_blob(&src.archive_path, &mut entry)?;
            }
        }
    }

    Ok(project)
}

/// Streams `drawings/*` and `assets/*` entries out of a `.qone` file (plain or `QONEENC1`) in `O(64 KiB)` RAM.
pub fn stream_extract_qone_to_blobs<F>(
    path: &Path,
    password: Option<&str>,
    write_blob: F,
) -> Result<ProjectData, QoneOpenError>
where
    F: FnMut(&str, &mut dyn Read) -> Result<(), String>,
{
    match inspect_qone_file(path).map_err(QoneOpenError::Other)? {
        QoneContainerFormat::PlainZip => {
            let file = File::open(path).map_err(|e| {
                QoneOpenError::Other(format!(
                    "Failed to open project file '{}': {}",
                    path.display(),
                    e
                ))
            })?;
            stream_extract_zip_to_blobs(file, write_blob).map_err(QoneOpenError::Other)
        }
        QoneContainerFormat::Encrypted(header) => {
            validate_qone_enc_header(&header).map_err(QoneOpenError::from)?;
            let file = File::open(path).map_err(|e| {
                QoneOpenError::Other(format!(
                    "Failed to open project file '{}': {}",
                    path.display(),
                    e
                ))
            })?;
            let file_len = file
                .metadata()
                .map_err(|e| {
                    QoneOpenError::Other(format!(
                        "Failed to inspect project file '{}': {}",
                        path.display(),
                        e
                    ))
                })?
                .len();
            if expected_encrypted_len(&header) != Some(file_len) {
                return Err(QoneOpenError::from(QoneCryptoError::InvalidFormat));
            }
            let pw = password.ok_or(QoneOpenError::PasswordRequired)?;
            let enc_reader =
                EncryptedSeekableReader::open(file, file_len, pw).map_err(QoneOpenError::from)?;
            stream_extract_zip_to_blobs(enc_reader, write_blob).map_err(QoneOpenError::Other)
        }
        QoneContainerFormat::Invalid => Err(QoneOpenError::Other(
            "Project file is not a valid .qone archive.".to_string(),
        )),
    }
}

fn write_zip_streaming_blobs<W: Write + Seek, F>(
    writer: W,
    project: &ProjectData,
    mut open_blob: F,
) -> Result<(), String>
where
    F: FnMut(&str) -> Result<Box<dyn Read>, String>,
{
    let mut zip_writer = ZipWriter::new(writer);
    let json_bytes = serde_json::to_vec_pretty(project)
        .map_err(|e| format!("Failed to serialize project metadata: {}", e))?;
    zip_writer
        .start_file(
            "project.json",
            SimpleFileOptions::default().compression_method(CompressionMethod::Deflated),
        )
        .map_err(|e| format!("Failed to start project.json entry: {}", e))?;
    zip_writer
        .write_all(&json_bytes)
        .map_err(|e| format!("Failed to write project.json: {}", e))?;

    for drawing in &project.drawings {
        if drawing.status == DrawingStatus::Draft && drawing.archive_path.trim().is_empty() {
            continue;
        }
        validate_archive_path(&drawing.archive_path)?;
        let mut reader = open_blob(&drawing.archive_path)?;
        zip_writer
            .start_file(
                &drawing.archive_path,
                SimpleFileOptions::default().compression_method(CompressionMethod::Stored),
            )
            .map_err(|e| format!("Failed to start drawing PDF entry: {}", e))?;
        io::copy(&mut reader, &mut zip_writer)
            .map_err(|e| format!("Failed to stream drawing PDF bytes: {}", e))?;
    }

    for asset in &project.assets {
        validate_asset_archive_path(&asset.archive_path)?;
        let mut reader = open_blob(&asset.archive_path)?;
        zip_writer
            .start_file(
                &asset.archive_path,
                SimpleFileOptions::default().compression_method(CompressionMethod::Stored),
            )
            .map_err(|e| format!("Failed to start asset entry: {}", e))?;
        io::copy(&mut reader, &mut zip_writer)
            .map_err(|e| format!("Failed to stream asset bytes: {}", e))?;
    }

    for drawing in &project.drawings {
        if let Some(model) = &drawing.model3d {
            validate_model_archive_path(&model.archive_path)?;
            let mut reader = open_blob(&model.archive_path)?;
            zip_writer
                .start_file(
                    &model.archive_path,
                    SimpleFileOptions::default()
                        .compression_method(CompressionMethod::Stored)
                        .large_file(true),
                )
                .map_err(|e| format!("Failed to start 3D model entry: {}", e))?;
            io::copy(&mut reader, &mut zip_writer)
                .map_err(|e| format!("Failed to stream 3D model bytes: {}", e))?;

            if let Some(qmesh_path) = &model.qmesh_archive_path {
                validate_model_archive_path(qmesh_path)?;
                if let Ok(mut qmesh_reader) = open_blob(qmesh_path) {
                    zip_writer
                        .start_file(
                            qmesh_path,
                            SimpleFileOptions::default()
                                .compression_method(CompressionMethod::Stored)
                                .large_file(true),
                        )
                        .map_err(|e| format!("Failed to start qmesh entry: {}", e))?;
                    io::copy(&mut qmesh_reader, &mut zip_writer)
                        .map_err(|e| format!("Failed to stream qmesh bytes: {}", e))?;
                }
            }
        }
        if let Some(ws) = &drawing.draft_workspace {
            for src in &ws.sources {
                validate_draft_archive_path(&src.archive_path)?;
                let mut reader = open_blob(&src.archive_path)?;
                zip_writer
                    .start_file(
                        &src.archive_path,
                        SimpleFileOptions::default()
                            .compression_method(CompressionMethod::Deflated)
                            .large_file(true),
                    )
                    .map_err(|e| format!("Failed to start draft source entry: {}", e))?;
                io::copy(&mut reader, &mut zip_writer)
                    .map_err(|e| format!("Failed to stream draft source bytes: {}", e))?;
            }
        }
    }

    zip_writer
        .finish()
        .map_err(|e| format!("Failed to finalize .qone archive: {}", e))?;
    Ok(())
}

/// Streams `project.json` + blob readers into a plain or `QONEENC1` `.qone` file in `O(64 KiB)` RAM.
pub fn stream_assemble_qone_from_blobs<F>(
    dest_path: &Path,
    project: &ProjectData,
    password: Option<&str>,
    open_blob: F,
) -> Result<(), String>
where
    F: FnMut(&str) -> Result<Box<dyn Read>, String>,
{
    if project.schema_version != CURRENT_SCHEMA_VERSION {
        return Err(format!(
            "Unsupported project schema version: {}",
            project.schema_version
        ));
    }
    let parent = dest_path
        .parent()
        .filter(|p| !p.as_os_str().is_empty())
        .unwrap_or_else(|| Path::new("."));
    let mut temp_file = NamedTempFile::new_in(parent)
        .map_err(|e| format!("Failed to create temporary project file: {}", e))?;

    if let Some(pw) = password {
        if pw.trim().is_empty() {
            return Err(QoneCryptoError::EmptyPassword.to_string());
        }
        let mut zip_temp = NamedTempFile::new_in(parent)
            .map_err(|e| format!("Failed to create temporary ZIP buffer: {}", e))?;
        write_zip_streaming_blobs(zip_temp.as_file_mut(), project, open_blob)?;
        zip_temp
            .as_file_mut()
            .flush()
            .map_err(|e| format!("Failed to flush temporary ZIP buffer: {}", e))?;
        let plaintext_len = zip_temp
            .as_file()
            .metadata()
            .map_err(|e| format!("Failed to stat temporary ZIP buffer: {}", e))?
            .len();
        zip_temp
            .as_file_mut()
            .seek(SeekFrom::Start(0))
            .map_err(|e| format!("Failed to rewind temporary ZIP buffer: {}", e))?;
        encrypt_qone_stream(
            zip_temp.as_file_mut(),
            plaintext_len,
            temp_file.as_file_mut(),
            pw,
        )
        .map_err(|e| e.to_string())?;
    } else {
        write_zip_streaming_blobs(temp_file.as_file_mut(), project, open_blob)?;
    }

    temp_file
        .as_file()
        .sync_all()
        .map_err(|e| format!("Failed to flush project file to disk: {}", e))?;
    temp_file.persist(dest_path).map_err(|e| {
        format!(
            "Failed to save project file '{}': {}",
            dest_path.display(),
            e.error
        )
    })?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use tempfile::tempdir;

    fn sample_project() -> (ProjectData, HashMap<String, Vec<u8>>, HashMap<String, Vec<u8>>) {
        let project = ProjectData {
            schema_version: CURRENT_SCHEMA_VERSION,
            project_id: "proj-enc".to_string(),
            name: "Encrypted Test".to_string(),
            created_at: "2026-12-14T00:00:00Z".to_string(),
            updated_at: "2026-12-14T00:00:00Z".to_string(),
            parts: vec![],
            drawings: vec![],
            dimensions: vec![],
            point_groups: vec![],
            measurements: vec![],
            assets: vec![],
            metrology_designs: vec![],
            tolerance_analyses: vec![],
            workspace_state: None,
        };
        (project, HashMap::new(), HashMap::new())
    }

    #[test]
    fn archive_read_without_password_returns_password_required_and_rekey_preserves_contents() {
        let dir = tempdir().unwrap();
        let path = dir.path().join("sample.qone");
        let (project, drawings, assets) = sample_project();

        write_qone_atomic_with_password(&path, &project, &drawings, &assets, Some("pw1")).unwrap();
        assert!(matches!(
            inspect_qone_file(&path).unwrap(),
            QoneContainerFormat::Encrypted(_)
        ));
        assert_eq!(
            read_qone_with_password(&path, None).unwrap_err(),
            QoneOpenError::PasswordRequired
        );
        assert_eq!(
            read_qone_with_password(&path, Some("wrong")).unwrap_err(),
            QoneOpenError::WrongPassword
        );

        let (loaded, _, _, _) = read_qone_with_password(&path, Some("pw1")).unwrap();
        assert_eq!(loaded.name, "Encrypted Test");

        rekey_qone_file(&path, Some("pw1"), Some("pw2")).unwrap();
        assert_eq!(
            read_qone_with_password(&path, Some("pw1")).unwrap_err(),
            QoneOpenError::WrongPassword
        );
        let (loaded2, _, _, _) = read_qone_with_password(&path, Some("pw2")).unwrap();
        assert_eq!(loaded2.project_id, "proj-enc");

        rekey_qone_file(&path, Some("pw2"), None).unwrap();
        assert_eq!(inspect_qone_file(&path).unwrap(), QoneContainerFormat::PlainZip);
        let (loaded3, _, _, _) = read_qone_with_password(&path, None).unwrap();
        assert_eq!(loaded3.project_id, "proj-enc");
    }

    #[test]
    fn archive_read_rejects_truncated_or_unsupported_encrypted_header_before_prompting_password() {
        let dir = tempdir().unwrap();
        let path = dir.path().join("bad-enc.qone");
        let (project, drawings, assets) = sample_project();
        write_qone_atomic_with_password(&path, &project, &drawings, &assets, Some("pw1")).unwrap();
        let full = std::fs::read(&path).unwrap();

        // Header-only (66 bytes) must fail with Other, not PasswordRequired
        std::fs::write(&path, &full[..crate::crypto::QONE_ENC_HEADER_LEN]).unwrap();
        assert!(matches!(
            read_qone_with_password(&path, None),
            Err(QoneOpenError::Other(_))
        ));

        // Unsupported version 0x99 must fail with Other, not PasswordRequired
        let mut bad_ver = full;
        bad_ver[8] = 0x99;
        std::fs::write(&path, &bad_ver).unwrap();
        assert!(matches!(
            read_qone_with_password(&path, None),
            Err(QoneOpenError::Other(_))
        ));
    }

    #[test]
    fn multi_chunk_encrypted_qone_roundtrip_and_streaming_rekey() {
        let dir = tempdir().unwrap();
        let path = dir.path().join("large-multi-chunk.qone");
        let (mut project, mut drawings, assets) = sample_project();
        let mut large_pdf = b"%PDF-1.7\n".to_vec();
        large_pdf.resize(150_000, b'A'); // > 2 x 64 KiB chunks
        project.drawings.push(crate::model::DrawingEntry {
            id: "drw-big".to_string(),
            version: "A".to_string(),
            filename: "big.pdf".to_string(),
            archive_path: "drawings/drw-big.pdf".to_string(),
            page_count: 1,
            status: DrawingStatus::Official,
            draft_workspace: None,
            annotsets: vec![],
            latest_annotset_id: None,
            model3d: None,
            created_by: None,
            created_at: None,
            updated_by: None,
            updated_at: None,
        });
        drawings.insert("drw-big".to_string(), large_pdf.clone());

        write_qone_atomic_with_password(&path, &project, &drawings, &assets, Some("pw1")).unwrap();
        let (loaded, loaded_drawings, _, _) =
            read_qone_with_password(&path, Some("pw1")).unwrap();
        assert_eq!(loaded.drawings.len(), 1);
        assert_eq!(loaded_drawings["drw-big"], large_pdf);

        rekey_qone_file(&path, Some("pw1"), Some("pw2")).unwrap();
        let (_, loaded_drawings2, _, _) = read_qone_with_password(&path, Some("pw2")).unwrap();
        assert_eq!(loaded_drawings2["drw-big"], large_pdf);
    }

    #[test]
    fn stream_extract_and_assemble_multi_chunk_roundtrip() {
        let dir = tempdir().unwrap();
        let src_path = dir.path().join("src.qone");
        let dst_path = dir.path().join("dst.qone");
        let blobs_dir = dir.path().join("blobs");
        std::fs::create_dir_all(&blobs_dir).unwrap();

        let (mut project, mut drawings, mut assets) = sample_project();
        let mut large_pdf = b"%PDF-1.7\n".to_vec();
        large_pdf.resize(150_000, b'B');
        project.drawings.push(crate::model::DrawingEntry {
            id: "drw-s".to_string(),
            version: "1".to_string(),
            filename: "stream.pdf".to_string(),
            archive_path: "drawings/drw-s.pdf".to_string(),
            page_count: 1,
            status: DrawingStatus::Official,
            draft_workspace: None,
            annotsets: vec![],
            latest_annotset_id: None,
            model3d: None,
            created_by: None,
            created_at: None,
            updated_by: None,
            updated_at: None,
        });
        project.assets.push(crate::model::ProjectAssetEntry {
            id: "ast-s".to_string(),
            filename: "fig.png".to_string(),
            mime_type: "image/png".to_string(),
            archive_path: "assets/ast-s.png".to_string(),
        });
        drawings.insert("drw-s".to_string(), large_pdf.clone());
        assets.insert("ast-s".to_string(), vec![1, 2, 3, 4, 5]);

        write_qone_atomic_with_password(&src_path, &project, &drawings, &assets, Some("pw-src"))
            .unwrap();

        let extracted_project =
            stream_extract_qone_to_blobs(&src_path, Some("pw-src"), |archive_path, reader| {
                let target = blobs_dir.join(archive_path.replace('/', "_"));
                let mut f = File::create(target).map_err(|e| e.to_string())?;
                io::copy(reader, &mut f).map_err(|e| e.to_string())?;
                Ok(())
            })
            .unwrap();

        stream_assemble_qone_from_blobs(&dst_path, &extracted_project, Some("pw-dst"), |archive_path| {
            let target = blobs_dir.join(archive_path.replace('/', "_"));
            let f = File::open(target).map_err(|e| e.to_string())?;
            Ok(Box::new(f))
        })
        .unwrap();

        let (loaded, loaded_drw, loaded_ast, _) =
            read_qone_with_password(&dst_path, Some("pw-dst")).unwrap();
        assert_eq!(loaded.project_id, "proj-enc");
        assert_eq!(loaded_drw["drw-s"], large_pdf);
        assert_eq!(loaded_ast["ast-s"], vec![1, 2, 3, 4, 5]);
    }

    #[test]
    fn lazy_metadata_only_and_streaming_save_roundtrip() {
        let dir = tempdir().unwrap();
        let path = dir.path().join("lazy.qone");

        let (mut project, mut drawings, mut assets) = sample_project();
        let mut pdf1 = b"%PDF-1.7\n".to_vec();
        pdf1.resize(140_000, b'1');
        let mut pdf2 = b"%PDF-1.7\n".to_vec();
        pdf2.resize(64_000, b'2');

        project.drawings.push(crate::model::DrawingEntry {
            id: "drw-1".to_string(),
            version: "1".to_string(),
            filename: "one.pdf".to_string(),
            archive_path: "drawings/drw-1.pdf".to_string(),
            page_count: 1,
            status: DrawingStatus::Official,
            draft_workspace: None,
            annotsets: vec![],
            latest_annotset_id: None,
            model3d: None,
            created_by: None,
            created_at: None,
            updated_by: None,
            updated_at: None,
        });
        project.assets.push(crate::model::ProjectAssetEntry {
            id: "ast-1".to_string(),
            filename: "a.png".to_string(),
            mime_type: "image/png".to_string(),
            archive_path: "assets/ast-1.png".to_string(),
        });
        drawings.insert("drw-1".to_string(), pdf1.clone());
        assets.insert("ast-1".to_string(), vec![9, 8, 7, 6]);

        write_qone_atomic_with_password(&path, &project, &drawings, &assets, Some("pw-lazy"))
            .unwrap();

        let (meta_proj, needs_mig) = read_qone_metadata_only(&path, Some("pw-lazy")).unwrap();
        assert!(!needs_mig);
        assert_eq!(meta_proj.drawings.len(), 1);
        assert_eq!(
            read_qone_entry(&path, Some("pw-lazy"), "drawings/drw-1.pdf").unwrap(),
            pdf1
        );
        assert_eq!(
            read_qone_entry(&path, Some("pw-lazy"), "assets/ast-1.png").unwrap(),
            vec![9, 8, 7, 6]
        );

        // Add drw-2 as dirty without loading drw-1 or ast-1 into dirty maps, then stream-save in place
        let mut next_proj = meta_proj;
        next_proj.drawings.push(crate::model::DrawingEntry {
            id: "drw-2".to_string(),
            version: "1".to_string(),
            filename: "two.pdf".to_string(),
            archive_path: "drawings/drw-2.pdf".to_string(),
            page_count: 1,
            status: DrawingStatus::Official,
            draft_workspace: None,
            annotsets: vec![],
            latest_annotset_id: None,
            model3d: None,
            created_by: None,
            created_at: None,
            updated_by: None,
            updated_at: None,
        });
        let mut dirty_drawings = HashMap::new();
        dirty_drawings.insert("drw-2".to_string(), pdf2.clone());
        let dirty_assets = HashMap::new();

        write_qone_atomic_streaming(
            &path,
            Some((&path, Some("pw-lazy"))),
            &next_proj,
            &dirty_drawings,
            &dirty_assets,
            Some("pw-lazy"),
        )
        .unwrap();

        assert_eq!(
            read_qone_entry(&path, Some("pw-lazy"), "drawings/drw-1.pdf").unwrap(),
            pdf1
        );
        assert_eq!(
            read_qone_entry(&path, Some("pw-lazy"), "drawings/drw-2.pdf").unwrap(),
            pdf2
        );
        assert_eq!(
            read_qone_entry(&path, Some("pw-lazy"), "assets/ast-1.png").unwrap(),
            vec![9, 8, 7, 6]
        );
    }

    #[test]
    fn archive_round_trip_with_model3d_and_saved_views() {
        let dir = tempdir().unwrap();
        let path = dir.path().join("model3d.qone");
        let step_path = dir.path().join("bracket.step");
        let step_bytes = b"ISO-10303-21;\nHEADER;\nENDSEC;\nDATA;\nENDSEC;\nEND-ISO-10303-21;\n";
        std::fs::write(&step_path, step_bytes).unwrap();
        let qmesh_bytes = b"QMESH1-MOCK-BINARY";
        let qmesh_disk_path = dir.path().join("bracket.qmesh");
        std::fs::write(&qmesh_disk_path, qmesh_bytes).unwrap();

        let (mut project, mut drawings, _) = sample_project();
        let mut pdf1 = b"%PDF-1.7\n".to_vec();
        pdf1.resize(1024, b'P');
        drawings.insert("drw-m1".to_string(), pdf1.clone());

        let mut transforms = HashMap::new();
        transforms.insert(
            "node-2".to_string(),
            crate::model::Model3dPartTransform {
                position: [10.0, 0.0, -5.0],
                quaternion: [0.0, 0.0, 0.0, 1.0],
            },
        );

        project.drawings.push(crate::model::DrawingEntry {
            id: "drw-m1".to_string(),
            version: "A".to_string(),
            filename: "bracket.pdf".to_string(),
            archive_path: "drawings/drw-m1.pdf".to_string(),
            page_count: 1,
            status: DrawingStatus::Official,
            draft_workspace: None,
            annotsets: vec![crate::model::Annotset {
                id: "rev-av-1".to_string(),
                name: "Annotset AV".to_string(),
                created_at: "2026-12-29T00:00:00Z".to_string(),
                updated_at: None,
                created_by: None,
                updated_by: None,
                locked: false,
                locked_at: None,
                review_results: HashMap::new(),
                page_grids: vec![],
                discussions: vec![],
                saved_views: vec![crate::model::Model3dSavedView {
                    id: "aview-1".to_string(),
                    name: "Inspection Iso".to_string(),
                    created_at: "2026-12-29T00:00:00Z".to_string(),
                    camera: crate::model::Model3dCameraState {
                        position: [10.0, 20.0, 30.0],
                        target: [0.0, 0.0, 0.0],
                        up: [0.0, 1.0, 0.0],
                        fov: Some(40.0),
                        zoom: Some(1.25),
                        projection: Some("perspective".to_string()),
                    },
                    hidden_node_ids: vec!["node-2".to_string()],
                    explode_factor: 0.25,
                    part_transforms: HashMap::new(),
                    section_plane: None,
                }],
            }],
            latest_annotset_id: None,
            model3d: Some(crate::model::Model3dAttachment {
                filename: "bracket.step".to_string(),
                archive_path: "models/drw-m1.step".to_string(),
                format: "step".to_string(),
                file_size: step_bytes.len() as u64,
                sha256: Some("abc123".to_string()),
                qmesh_archive_path: Some("models/drw-m1.qmesh".to_string()),
                saved_views: vec![crate::model::Model3dSavedView {
                    id: "view-1".to_string(),
                    name: "Exploded Front".to_string(),
                    created_at: "2026-12-28T00:00:00Z".to_string(),
                    camera: crate::model::Model3dCameraState {
                        position: [0.0, 0.0, 100.0],
                        target: [0.0, 0.0, 0.0],
                        up: [0.0, 1.0, 0.0],
                        fov: Some(45.0),
                        zoom: Some(1.0),
                        projection: Some("orthographic".to_string()),
                    },
                    hidden_node_ids: vec!["node-3".to_string()],
                    explode_factor: 0.65,
                    part_transforms: transforms,
                    section_plane: Some(crate::model::Model3dSectionPlane {
                        enabled: true,
                        axis: "x".to_string(),
                        normal: [1.0, 0.0, 0.0],
                        offset: 2.5,
                        flipped: false,
                    }),
                }],
            }),
            created_by: None,
            created_at: None,
            updated_by: None,
            updated_at: None,
        });

        let mut dirty_models = HashMap::new();
        dirty_models.insert("drw-m1".to_string(), step_path);
        dirty_models.insert("models/drw-m1.qmesh".to_string(), qmesh_disk_path);

        write_qone_atomic_streaming_with_models(
            &path,
            None,
            &project,
            &drawings,
            &HashMap::new(),
            &dirty_models,
            None,
        )
        .unwrap();

        let (meta_proj, _) = read_qone_metadata_only(&path, None).unwrap();
        let m = meta_proj.drawings[0].model3d.as_ref().unwrap();
        assert_eq!(m.archive_path, "models/drw-m1.step");
        assert_eq!(m.qmesh_archive_path.as_deref(), Some("models/drw-m1.qmesh"));
        assert_eq!(m.saved_views.len(), 1);
        assert_eq!(m.saved_views[0].explode_factor, 0.65);
        let av_views = &meta_proj.drawings[0].annotsets[0].saved_views;
        assert_eq!(av_views.len(), 1);
        assert_eq!(av_views[0].id, "aview-1");
        assert_eq!(av_views[0].name, "Inspection Iso");
        assert_eq!(av_views[0].explode_factor, 0.25);
        assert_eq!(
            read_qone_entry(&path, None, "models/drw-m1.step").unwrap(),
            step_bytes
        );
        assert_eq!(
            read_qone_entry(&path, None, "models/drw-m1.qmesh").unwrap(),
            qmesh_bytes
        );

        // Empty drawing version (no 2D PDF, no 3D model) round-trips cleanly
        let empty_path = dir.path().join("empty_version.qone");
        let (mut empty_proj, _, _) = sample_project();
        empty_proj.drawings.push(crate::model::DrawingEntry {
            id: "drw-empty".to_string(),
            version: "D".to_string(),
            filename: String::new(),
            archive_path: String::new(),
            page_count: 0,
            status: DrawingStatus::Draft,
            draft_workspace: None,
            annotsets: vec![],
            latest_annotset_id: None,
            model3d: None,
            created_by: None,
            created_at: None,
            updated_by: None,
            updated_at: None,
        });
        write_qone_atomic_streaming_with_models(
            &empty_path,
            None,
            &empty_proj,
            &HashMap::new(),
            &HashMap::new(),
            &HashMap::new(),
            None,
        )
        .unwrap();
        let (empty_meta, _) = read_qone_metadata_only(&empty_path, None).unwrap();
        assert_eq!(empty_meta.drawings[0].id, "drw-empty");
        assert_eq!(empty_meta.drawings[0].archive_path, "");
    }

    #[test]
    fn validate_draft_archive_path_accepts_nested_paths_and_rejects_traversal() {
        assert!(validate_draft_archive_path("drafts/drw-1/src/part.py").is_ok());
        assert!(validate_draft_archive_path("drafts/drw-1/2d/bracket.dxf").is_ok());

        for bad in [
            "",
            "drafts/",
            "/drafts/drw-1/part.py",
            "drawings/drw-1.pdf",
            "drafts/../secret.py",
            "drafts/drw-1/../../secret.py",
            "drafts/drw-1\\part.py",
            "drafts//part.py",
            "drafts/drw-1/",
        ] {
            assert!(
                validate_draft_archive_path(bad).is_err(),
                "expected '{}' to be rejected",
                bad
            );
        }
    }

    #[test]
    fn blank_draft_drawing_round_trips_and_official_rejects_empty_archive_path() {
        let dir = tempdir().unwrap();
        let draft_path = dir.path().join("blank_draft.qone");
        let (mut draft_proj, _, _) = sample_project();
        draft_proj.drawings.push(crate::model::DrawingEntry {
            id: "drw-draft".to_string(),
            version: "Draft 1".to_string(),
            filename: String::new(),
            archive_path: String::new(),
            page_count: 0,
            status: crate::model::DrawingStatus::Draft,
            draft_workspace: Some(crate::model::DraftWorkspace {
                adapter_id: Some("mcad_opensource".to_string()),
                entry_path: Some("src/part.py".to_string()),
                sources: vec![],
                build_metadata: None,
                revisions: vec![],
                read_only: None,
            }),
            annotsets: vec![],
            latest_annotset_id: None,
            model3d: None,
            created_by: None,
            created_at: None,
            updated_by: None,
            updated_at: None,
        });
        write_qone_atomic_streaming_with_models(
            &draft_path,
            None,
            &draft_proj,
            &HashMap::new(),
            &HashMap::new(),
            &HashMap::new(),
            None,
        )
        .unwrap();
        let (loaded, _) = read_qone_metadata_only(&draft_path, None).unwrap();
        assert_eq!(loaded.drawings[0].status, crate::model::DrawingStatus::Draft);
        assert_eq!(loaded.drawings[0].archive_path, "");

        let official_path = dir.path().join("invalid_official.qone");
        let (mut official_proj, _, _) = sample_project();
        official_proj.drawings.push(crate::model::DrawingEntry {
            id: "drw-official-empty".to_string(),
            version: "A".to_string(),
            filename: String::new(),
            archive_path: String::new(),
            page_count: 0,
            status: crate::model::DrawingStatus::Official,
            draft_workspace: None,
            annotsets: vec![],
            latest_annotset_id: None,
            model3d: None,
            created_by: None,
            created_at: None,
            updated_by: None,
            updated_at: None,
        });
        let err = write_qone_atomic_streaming_with_models(
            &official_path,
            None,
            &official_proj,
            &HashMap::new(),
            &HashMap::new(),
            &HashMap::new(),
            None,
        )
        .unwrap_err();
        assert!(
            err.contains("Invalid drawing archive path"),
            "unexpected error: {}",
            err
        );
    }

    #[test]
    fn draft_sources_round_trip_through_streaming_and_blob_archives() {
        let dir = tempdir().unwrap();
        let path_v1 = dir.path().join("draft_sources_v1.qone");
        let path_v2 = dir.path().join("draft_sources_v2.qone");
        let path_blobs = dir.path().join("draft_sources_blobs.qone");

        let (mut proj, drawings, _) = sample_project();
        proj.drawings.push(crate::model::DrawingEntry {
            id: "drw-draft-src".to_string(),
            version: "Draft 1".to_string(),
            filename: String::new(),
            archive_path: String::new(),
            page_count: 0,
            status: crate::model::DrawingStatus::Draft,
            draft_workspace: Some(crate::model::DraftWorkspace {
                adapter_id: Some("mcad_opensource".to_string()),
                entry_path: Some("src/part.py".to_string()),
                sources: vec![crate::model::DraftSourceFile {
                    path: "src/part.py".to_string(),
                    kind: "python".to_string(),
                    archive_path: "drafts/drw-draft-src/src/part.py".to_string(),
                    sha256: None,
                    updated_at: "2026-12-28T00:00:00Z".to_string(),
                }],
                build_metadata: None,
                revisions: vec![],
                read_only: None,
            }),
            annotsets: vec![],
            latest_annotset_id: None,
            model3d: None,
            created_by: None,
            created_at: None,
            updated_by: None,
            updated_at: None,
        });

        let py_bytes = b"from build123d import *\nbox = Box(10, 20, 5)\n".to_vec();
        let mut dirty_drafts = HashMap::new();
        dirty_drafts.insert("drafts/drw-draft-src/src/part.py".to_string(), py_bytes.clone());

        // Initial save with dirty draft source bytes
        write_qone_atomic_streaming_with_models_and_drafts(
            &path_v1,
            None,
            &proj,
            &drawings,
            &HashMap::new(),
            &HashMap::new(),
            &dirty_drafts,
            None,
        )
        .unwrap();

        // Subsequent save with empty dirty_drafts copies unchanged drafts/* from source_archive
        write_qone_atomic_streaming_with_models_and_drafts(
            &path_v2,
            Some((&path_v1, None)),
            &proj,
            &HashMap::new(),
            &HashMap::new(),
            &HashMap::new(),
            &HashMap::new(),
            None,
        )
        .unwrap();

        let (loaded_meta, _) = read_qone_metadata_only(&path_v2, None).unwrap();
        assert_eq!(loaded_meta.drawings.len(), 1);
        let extracted_py =
            read_qone_entry(&path_v2, None, "drafts/drw-draft-src/src/part.py").unwrap();
        assert_eq!(extracted_py, py_bytes);

        // Full read_qone_with_password also validates drafts/*
        let (full_proj, _, _, _) = read_qone_with_password(&path_v2, None).unwrap();
        assert_eq!(full_proj.drawings.len(), 1);

        // Stream extract & reassemble preserves drafts/*
        let mut blob_store: HashMap<String, Vec<u8>> = HashMap::new();
        let extracted_proj = stream_extract_qone_to_blobs(&path_v2, None, |arch_path, reader| {
            let mut buf = Vec::new();
            std::io::Read::read_to_end(reader, &mut buf).map_err(|e| e.to_string())?;
            blob_store.insert(arch_path.to_string(), buf);
            Ok(())
        })
        .unwrap();
        assert_eq!(
            blob_store.get("drafts/drw-draft-src/src/part.py"),
            Some(&py_bytes)
        );
        stream_assemble_qone_from_blobs(&path_blobs, &extracted_proj, None, |arch_path| {
            let bytes = blob_store
                .get(arch_path)
                .ok_or_else(|| format!("missing blob {arch_path}"))?
                .clone();
            Ok(Box::new(std::io::Cursor::new(bytes)))
        })
        .unwrap();
        let reassembled_py =
            read_qone_entry(&path_blobs, None, "drafts/drw-draft-src/src/part.py").unwrap();
        assert_eq!(reassembled_py, py_bytes);
    }

    #[test]
    fn validate_dxf_and_2d_drawing_bytes_accepts_ascii_dxf_and_rejects_binary_or_corrupt() {
        let valid_dxf = b"0\nSECTION\n2\nENTITIES\n0\nLINE\n10\n0\n20\n0\n11\n10\n21\n0\n0\nENDSEC\n0\nEOF\n";
        assert!(validate_dxf_bytes(valid_dxf).is_ok());
        assert!(validate_2d_drawing_bytes(valid_dxf, "part.dxf").is_ok());
        assert!(validate_2d_drawing_bytes(valid_dxf, "unknown_ext").is_ok());

        assert!(validate_dxf_bytes(b"").is_err());
        assert!(validate_dxf_bytes(b"AutoCAD Binary DXF\r\n").is_err());
        assert!(validate_dxf_bytes(b"not a dxf file").is_err());

        let valid_pdf = b"%PDF-1.4\n%%EOF\n";
        assert!(validate_2d_drawing_bytes(valid_pdf, "part.pdf").is_ok());
        assert!(validate_2d_drawing_bytes(b"bad", "part.pdf").is_err());
    }

    #[test]
    fn qone_round_trip_supports_native_dxf_drawings() {
        let dir = tempfile::tempdir().unwrap();
        let path_v1 = dir.path().join("dxf_v1.qone");
        let path_v2 = dir.path().join("dxf_v2.qone");

        let (mut proj, mut drawings, _) = sample_project();
        let dxf_bytes = b"0\nSECTION\n2\nHEADER\n9\n$INSUNITS\n70\n4\n0\nENDSEC\n0\nSECTION\n2\nENTITIES\n0\nLINE\n10\n0\n20\n0\n11\n100\n21\n0\n0\nENDSEC\n0\nEOF\n".to_vec();
        proj.drawings.push(crate::model::DrawingEntry {
            id: "drw-dxf-1".to_string(),
            version: "Rev A".to_string(),
            filename: "assembly.dxf".to_string(),
            archive_path: "drawings/drw-dxf-1.dxf".to_string(),
            page_count: 1,
            status: crate::model::DrawingStatus::Official,
            draft_workspace: None,
            annotsets: vec![],
            latest_annotset_id: None,
            model3d: None,
            created_by: None,
            created_at: None,
            updated_by: None,
            updated_at: None,
        });
        drawings.insert("drw-dxf-1".to_string(), dxf_bytes.clone());

        write_qone_atomic(&path_v1, &proj, &drawings).unwrap();

        let (loaded, loaded_drawings, _, _) = read_qone_with_password(&path_v1, None).unwrap();
        assert_eq!(loaded.drawings.len(), proj.drawings.len());
        assert_eq!(loaded_drawings.get("drw-dxf-1"), Some(&dxf_bytes));

        let mut blob_store: HashMap<String, Vec<u8>> = HashMap::new();
        let extracted = stream_extract_qone_to_blobs(&path_v1, None, |arch_path, reader| {
            let mut buf = Vec::new();
            std::io::Read::read_to_end(reader, &mut buf).map_err(|e| e.to_string())?;
            blob_store.insert(arch_path.to_string(), buf);
            Ok(())
        })
        .unwrap();
        assert_eq!(extracted.drawings.len(), proj.drawings.len());
        assert_eq!(blob_store.get("drawings/drw-dxf-1.dxf"), Some(&dxf_bytes));

        let mut dirty = HashMap::new();
        dirty.insert("drw-dxf-1".to_string(), dxf_bytes.clone());
        write_qone_atomic_streaming_with_models_and_drafts(
            &path_v2,
            Some((&path_v1, None)),
            &proj,
            &dirty,
            &HashMap::new(),
            &HashMap::new(),
            &HashMap::new(),
            None,
        )
        .unwrap();
        let read_back = read_qone_entry(&path_v2, None, "drawings/drw-dxf-1.dxf").unwrap();
        assert_eq!(read_back, dxf_bytes);
    }
}

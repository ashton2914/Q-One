use crate::model::{ProjectData, CURRENT_SCHEMA_VERSION};
use std::collections::HashMap;
use std::fs::File;
use std::io::{Read, Write};
use std::path::Path;
use tempfile::NamedTempFile;
use zip::write::SimpleFileOptions;
use zip::{CompressionMethod, ZipArchive, ZipWriter};

pub fn validate_pdf_bytes(bytes: &[u8]) -> Result<(), String> {
    if bytes.len() < 5 || !bytes.starts_with(b"%PDF-") {
        return Err(
            "Selected file is not a valid PDF document (missing %PDF- header).".to_string(),
        );
    }
    Ok(())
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
    if project.schema_version != CURRENT_SCHEMA_VERSION {
        return Err(format!(
            "Unsupported project schema version: {}",
            project.schema_version
        ));
    }

    for drawing in &project.drawings {
        validate_archive_path(&drawing.archive_path)?;
        let bytes = drawings_map.get(&drawing.id).ok_or_else(|| {
            format!(
                "Missing cached PDF bytes for drawing '{}' ({}).",
                drawing.filename, drawing.id
            )
        })?;
        validate_pdf_bytes(bytes)?;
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

    {
        let mut zip_writer = ZipWriter::new(temp_file.as_file_mut());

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

        zip_writer
            .finish()
            .map_err(|e| format!("Failed to finalize .qone archive: {}", e))?;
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
    let file = File::open(path)
        .map_err(|e| format!("Failed to open project file '{}': {}", path.display(), e))?;
    let mut archive = ZipArchive::new(file)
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
        validate_pdf_bytes(&pdf_bytes)?;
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

    Ok((project, drawings_map, assets_map, needs_migration))
}

pub fn read_qone(path: &Path) -> Result<(ProjectData, HashMap<String, Vec<u8>>), String> {
    let (project, drawings_map, _) = read_qone_with_migration(path)?;
    Ok((project, drawings_map))
}

use std::fs;
use std::path::PathBuf;

fn prepare_cad_engine_resource_dir() {
    let manifest_dir = std::env::var("CARGO_MANIFEST_DIR").unwrap_or_else(|_| ".".to_string());
    let dir = PathBuf::from(manifest_dir).join("resources/cad-engine");
    let placeholder = dir.join(".dev-placeholder");

    if std::env::var("PROFILE").as_deref() == Ok("release") {
        // Release builds must bundle the real cad-engine binary from scripts/bundle-cad-engine.mjs.
        let _ = fs::remove_file(&placeholder);
        return;
    }

    let has_any_file = fs::read_dir(&dir)
        .ok()
        .map(|mut entries| {
            entries.any(|entry| {
                entry
                    .ok()
                    .map(|e| e.path().is_file())
                    .unwrap_or(false)
            })
        })
        .unwrap_or(false);

    if !has_any_file {
        let _ = fs::create_dir_all(&dir);
        let _ = fs::write(
            &placeholder,
            "Development placeholder for Tauri bundle.resources glob.\n",
        );
    }
}

fn main() {
    prepare_cad_engine_resource_dir();
    tauri_build::build();
}

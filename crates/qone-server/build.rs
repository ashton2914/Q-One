fn main() {
    let dist = std::path::Path::new("../../webui/dist");
    if !dist.exists() {
        let _ = std::fs::create_dir_all(dist);
    }
    println!("cargo:rerun-if-changed=../../webui/dist");
}

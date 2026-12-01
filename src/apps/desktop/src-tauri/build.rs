fn main() {
    let manifest = "resources/postpane-build.txt";
    println!("cargo:rerun-if-changed={manifest}");
    if let Ok(text) = std::fs::read_to_string(manifest) {
        let field = |key: &str| text.lines().find_map(|line| line.strip_prefix(key));
        let fields = ["commit=", "dirty=", "inputs_dirty=", "inputs_sha256="].map(field);
        if let [Some(commit), Some(dirty), Some(inputs_dirty), Some(fingerprint)] = fields {
            println!(
                "cargo:rustc-env=POSTPANE_BUILD_ID=postpane-build-v1:{commit}:{dirty}:{inputs_dirty}:{fingerprint}"
            );
        }
    }
    tauri_build::build()
}

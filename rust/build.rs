use std::path::Path;

fn main() {
    println!("cargo::rerun-if-changed=dist");
    println!("cargo::rustc-check-cfg=cfg(has_ui)");
    if Path::new("dist/index.html").is_file() {
        println!("cargo::rustc-cfg=has_ui");
    } else {
        println!("cargo::warning=API only. Run `npm run build` and rebuild to embed the UI.");
    }
}

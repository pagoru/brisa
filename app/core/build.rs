use std::process::Command;

fn git(args: &[&str]) -> String {
    let output = Command::new("git").args(args).output();
    output
        .ok()
        .filter(|o| o.status.success())
        .map(|o| String::from_utf8_lossy(&o.stdout).trim().to_owned())
        .unwrap_or_default()
}

fn main() {
    // Which commit this build is, for Settings > Updates. Empty outside a git checkout.
    println!(
        "cargo:rustc-env=BRISA_COMMIT={}",
        git(&["rev-parse", "HEAD"])
    );
    println!(
        "cargo:rustc-env=BRISA_DATE={}",
        git(&["log", "-1", "--format=%cI"])
    );
    println!(
        "cargo:rustc-env=BRISA_BRANCH={}",
        git(&["branch", "--show-current"])
    );
    // Where updates come from, for an app installed without a script (the .dmg).
    println!(
        "cargo:rustc-env=BRISA_ORIGIN={}",
        git(&["remote", "get-url", "origin"])
    );
    let head = git(&["rev-parse", "--git-path", "logs/HEAD"]);
    if std::path::Path::new(&head).exists() {
        println!("cargo:rerun-if-changed={head}");
    }
    tauri_build::build()
}

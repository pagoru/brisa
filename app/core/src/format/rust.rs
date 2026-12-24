//! rustfmt. rust-analyzer would only run it too, and says nothing about a syntax error.

use crate::languages;
use std::{fs, path::Path};

pub const MISSING: &str =
    "Rust is formatted by rustfmt, which was not found. Install it with: rustup component add rustfmt";

pub fn run(root: &Path, path: &Path, text: &str) -> Result<Option<String>, String> {
    let Some(program) = languages::find("rustfmt") else {
        return Ok(None);
    };
    let mut command = languages::command(&program, root);
    command
        // Formatting must not download a toolchain the project asks for.
        .env("RUSTUP_AUTO_INSTALL", "0")
        // From here it finds rustfmt.toml, and rustup the project's toolchain.
        .current_dir(super::folder_of(path))
        .args(["--emit", "stdout", "--color", "never"]);
    if let Some(edition) = edition(path) {
        command.args(["--edition", &edition]);
    }
    super::through(command, "rustfmt", text).map(Some)
}

/// The edition of the package a file is in, as `cargo fmt` passes it. `None` outside packages.
fn edition(path: &Path) -> Option<String> {
    let mut inherits = false;
    for dir in path.ancestors().skip(1) {
        let Ok(text) = fs::read_to_string(dir.join("Cargo.toml")) else {
            continue;
        };
        let manifest: toml::Value = toml::from_str(&text).ok()?;
        let of = |value: Option<&toml::Value>| value?.get("edition").cloned();
        if !inherits && let Some(package) = manifest.get("package") {
            match of(Some(package)) {
                Some(toml::Value::String(edition)) => return Some(edition),
                // `edition.workspace = true`: a manifest further up has it, or this one.
                Some(_) => inherits = true,
                None => return Some("2015".into()),
            }
        }
        let shared = manifest.get("workspace").and_then(|it| it.get("package"));
        if inherits && let Some(toml::Value::String(edition)) = of(shared) {
            return Some(edition);
        }
    }
    None
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn takes_the_edition_of_the_package_or_its_workspace() {
        let dir = std::env::temp_dir().join(format!("brisa edition {}", std::process::id()));
        let write = |name: &str, text: &str| {
            fs::create_dir_all(dir.join(name).parent().unwrap()).unwrap();
            fs::write(dir.join(name), text).unwrap();
        };
        write("Cargo.toml", "[workspace.package]\nedition = \"2024\"");
        write("own/Cargo.toml", "[package]\nedition = \"2018\"");
        write("shared/Cargo.toml", "[package]\nedition.workspace = true");
        write("old/Cargo.toml", "[package]\nname = \"old\"");
        let of = |name: &str| edition(&dir.join(name));
        assert_eq!(of("own/src/a.rs").as_deref(), Some("2018"));
        assert_eq!(of("shared/src/a.rs").as_deref(), Some("2024"));
        assert_eq!(of("old/a.rs").as_deref(), Some("2015"));
        fs::remove_dir_all(dir).unwrap();
    }
}

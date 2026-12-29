//! Ruff, or Black where the project chose it.

use super::Answer;
use crate::languages;
use std::{fs, path::Path};

const MISSING: &str =
    "Python is formatted by Ruff, which was not found. Install it with: uv tool install ruff, or pip install ruff";

/// The project's `pyproject.toml` files, from the file's folder up, that have a `[tool.<name>]` table.
fn configures(root: &Path, file: &Path, name: &str) -> bool {
    super::folders(root, file)
        .filter_map(|dir| fs::read_to_string(dir.join("pyproject.toml")).ok())
        .filter_map(|text| toml::from_str::<toml::Value>(&text).ok())
        .any(|config| config.get("tool").is_some_and(|tool| tool.get(name).is_some()))
}

fn ruff_chosen(root: &Path, file: &Path) -> bool {
    super::has(root, file, &["ruff.toml", ".ruff.toml"]) || configures(root, file, "ruff")
}

/// Whether the project says how to format, so that saving does it.
pub fn chosen(root: &Path, file: &Path) -> bool {
    ruff_chosen(root, file) || configures(root, file, "black")
}

/// `asked` also allows the programs of the project's `.venv`: saving never runs what a project brings.
pub fn run(root: &Path, file: &Path, text: &str, asked: bool) -> Result<Answer, String> {
    let black = !ruff_chosen(root, file) && configures(root, file, "black");
    let name = if black { "black" } else { "ruff" };
    let own = asked
        .then(|| languages::venv(root))
        .flatten()
        .map(|dir| dir.join(format!("{name}{}", std::env::consts::EXE_SUFFIX)))
        .filter(|program| program.is_file());
    let Some(program) = own.or_else(|| languages::find(name)) else {
        return Ok(super::missing(if black {
            "This project formats Python with Black, which was not found. Install it with: pip install black"
        } else {
            MISSING
        }));
    };
    let mut command = languages::command(&program, root);
    // From here the formatter finds the config of this file.
    command.current_dir(super::folder_of(file));
    if !black {
        command.arg("format");
    }
    command.arg("--stdin-filename").arg(file).arg("-");
    super::through(command, name, text).map(|text| Answer::Text { text })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn saving_formats_only_where_the_project_chose() {
        let dir = std::env::temp_dir().join(format!("brisa python {}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(dir.join("a")).unwrap();
        let file = dir.join("a/main.py");
        fs::write(dir.join("pyproject.toml"), "[project]\nname = \"x\"\n").unwrap();
        assert!(!chosen(&dir, &file));
        fs::write(dir.join("pyproject.toml"), "[tool.black]\n").unwrap();
        assert!(chosen(&dir, &file) && !ruff_chosen(&dir, &file));
        fs::write(dir.join("a/ruff.toml"), "").unwrap();
        assert!(ruff_chosen(&dir, &file));
        fs::remove_dir_all(dir).unwrap();
    }
}

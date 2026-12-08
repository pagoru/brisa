//! Formats text with the project's pinned Prettier. Prettier itself reads `.prettierrc*`,
//! `.editorconfig`, `.prettierignore` and `.gitignore`: an ignored file comes back unchanged.
//! The `prettier` options of `brisa.json` only fill in what no config file sets.

use crate::toolchain::{self, Tool};
use std::{
    io::Write,
    path::{Path, PathBuf},
    process::Stdio,
};

/// Options of `brisa.json` passed on, with the kind of value each takes.
const OPTIONS: [(&str, &str); 11] = [
    ("printWidth", "number"),
    ("tabWidth", "number"),
    ("useTabs", "bool"),
    ("semi", "bool"),
    ("singleQuote", "bool"),
    ("quoteProps", "text"),
    ("trailingComma", "text"),
    ("bracketSpacing", "bool"),
    ("arrowParens", "text"),
    ("proseWrap", "text"),
    ("endOfLine", "text"),
];

fn kebab(name: &str) -> String {
    let mut out = String::new();
    for c in name.chars() {
        if c.is_ascii_uppercase() {
            out.push('-');
        }
        out.push(c.to_ascii_lowercase());
    }
    out
}

/// Command line options for the `prettier` object of a `brisa.json` text.
pub fn flags(text: &str) -> Vec<String> {
    let Ok(json) = serde_json::from_str::<serde_json::Value>(&toolchain::jsonc::strip(text)) else {
        return Vec::new();
    };
    let mut args = Vec::new();
    for (name, kind) in OPTIONS {
        let value = &json["prettier"][name];
        let text = match (kind, value) {
            ("number", serde_json::Value::Number(n)) if n.as_u64().is_some() => n.to_string(),
            ("bool", serde_json::Value::Bool(b)) => b.to_string(),
            ("text", serde_json::Value::String(s)) if s.chars().all(|c| c.is_ascii_alphabetic()) => {
                s.clone()
            }
            _ => continue,
        };
        // `=` keeps a value from being read as a separate argument.
        args.push(format!("--{}={text}", kebab(name)));
    }
    args
}

fn program(folder: &Path) -> PathBuf {
    let name = if cfg!(windows) { "prettier.cmd" } else { "prettier" };
    folder.join("bin").join(name)
}

/// `content` formatted as the file at `path` of the project `root`.
#[tauri::command]
pub async fn prettier_format(root: String, path: String, content: String) -> Result<String, String> {
    crate::git::run::blocking(move || {
        let root = Path::new(&root);
        let (_, folder) = toolchain::installed(root, Tool::Prettier)?.ok_or_else(|| {
            "Pin Prettier in brisa.json (toolchain > prettier) to format files".to_owned()
        })?;
        let config = std::fs::read_to_string(root.join(toolchain::FILE)).unwrap_or_default();
        let mut command = crate::spawn::command(program(&folder));
        command
            .current_dir(root)
            .args(["--config-precedence", "prefer-file", "--stdin-filepath", path.as_str()])
            .args(flags(&config))
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::piped());
        toolchain::apply(&mut command, root);
        let mut child = command.spawn().map_err(|e| format!("Could not run Prettier: {e}"))?;
        let mut stdin = child.stdin.take().ok_or("Could not run Prettier")?;
        // Written apart, so a large file cannot fill the pipes while nothing reads.
        let writer = std::thread::spawn(move || stdin.write_all(content.as_bytes()));
        let out = child.wait_with_output().map_err(|e| e.to_string())?;
        let _ = writer.join();
        if out.status.success() {
            String::from_utf8(out.stdout).map_err(|e| e.to_string())
        } else {
            Err(String::from_utf8_lossy(&out.stderr).trim().to_owned())
        }
    })
    .await
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn passes_known_options_only() {
        let text = r#"{ // c
          "prettier": { "printWidth": 100, "singleQuote": true, "trailingComma": "all",
            "semi": "no", "endOfLine": "lf; rm", "plugins": ["x"], },
        }"#;
        assert_eq!(
            flags(text),
            ["--print-width=100", "--single-quote=true", "--trailing-comma=all"]
        );
    }
}

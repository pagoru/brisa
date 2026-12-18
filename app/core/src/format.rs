//! Formats text with the project's pinned Prettier.

use crate::toolchain::{self, Tool};
use std::{io::Write, path::Path, process::Stdio};

/// `prettier` options of `brisa.json` passed on, with the kind of value each takes.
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

/// Command line options for the `prettier` object of a `brisa.json` text. Config files win over
/// them (`--config-precedence prefer-file`), so they only fill in what no file sets.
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
            ("text", serde_json::Value::String(s))
                if s.chars().all(|c| c.is_ascii_alphabetic()) =>
            {
                s.clone()
            }
            _ => continue,
        };
        let mut flag = String::from("--");
        for c in name.chars() {
            if c.is_ascii_uppercase() {
                flag.push('-');
            }
            flag.push(c.to_ascii_lowercase());
        }
        args.push(format!("{flag}={text}"));
    }
    args
}

/// Limits Prettier to a part of the text, as UTF-16 offsets like the editor's. Prettier widens it to
/// whole statements.
fn range_flags(range: Option<(usize, usize)>) -> Vec<String> {
    range.map_or_else(Vec::new, |(from, to)| {
        vec![format!("--range-start={from}"), format!("--range-end={to}")]
    })
}

/// The formatted text, or the text with only `range` formatted. `None` when nothing can format it: Prettier is not pinned in `brisa.json`,
/// or it has no parser for the file. Any other failure is an error that says why.
#[tauri::command]
pub async fn format_text(
    root: String,
    path: String,
    text: String,
    range: Option<(usize, usize)>,
) -> Result<Option<String>, String> {
    tauri::async_runtime::spawn_blocking(move || run(&root, &path, &text, range))
        .await
        .map_err(|e| e.to_string())?
}

fn run(
    root: &str,
    path: &str,
    text: &str,
    range: Option<(usize, usize)>,
) -> Result<Option<String>, String> {
    let root = Path::new(root);
    let Some((version, folder)) = toolchain::installed(root, Tool::Prettier)? else {
        return Ok(None);
    };
    let program = folder.join("bin").join(format!(
        "prettier{}",
        if cfg!(windows) { ".cmd" } else { "" }
    ));
    let mut command = crate::spawn::command(&program);
    // The pinned Deno or Node runs the package, not whatever is on the PATH.
    toolchain::apply(&mut command, root);
    let config = std::fs::read_to_string(root.join(toolchain::FILE)).unwrap_or_default();
    let mut child = command
        .args([
            "--config-precedence",
            "prefer-file",
            "--stdin-filepath",
            path,
        ])
        .args(flags(&config))
        .args(range_flags(range))
        .current_dir(root)
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .map_err(|e| format!("Could not start Prettier {version}: {e}"))?;
    let mut stdin = child.stdin.take().ok_or("No input for Prettier")?;
    let input = text.to_owned();
    // Written on its own thread: a large file fills the pipe before Prettier reads it all.
    let writer = std::thread::spawn(move || {
        let _ = stdin.write_all(input.as_bytes());
    });
    let output = child.wait_with_output().map_err(|e| e.to_string())?;
    let _ = writer.join();
    if output.status.success() {
        return String::from_utf8(output.stdout)
            .map(Some)
            .map_err(|_| "Prettier returned text that is not UTF-8".into());
    }
    let why = String::from_utf8_lossy(&output.stderr);
    if why.contains("No parser could be inferred") {
        return Ok(None);
    }
    let why = why.trim();
    Err(if why.is_empty() {
        format!("Prettier {version} failed")
    } else {
        format!("Prettier {version}: {why}")
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn passes_the_range_only_when_there_is_one() {
        assert!(range_flags(None).is_empty());
        assert_eq!(
            range_flags(Some((3, 9))),
            ["--range-start=3", "--range-end=9"]
        );
    }

    #[test]
    fn passes_known_options_only() {
        let text = r#"{ // c
          "prettier": { "printWidth": 100, "singleQuote": true, "trailingComma": "all",
            "semi": "no", "endOfLine": "lf; rm", "plugins": ["x"], },
        }"#;
        assert_eq!(
            flags(text),
            [
                "--print-width=100",
                "--single-quote=true",
                "--trailing-comma=all"
            ]
        );
    }
}

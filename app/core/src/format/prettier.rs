//! Prettier: the version a project pins, or else Brisa's own for Markdown, JSON and YAML.

use crate::{
    languages,
    toolchain::{self, Pin, Tool, install},
};
use std::path::{Path, PathBuf};

/// The version for projects that pin none.
const VERSION: &str = "3.10.3";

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

/// Where Prettier knows ranges. It leaves one of any other file as it was, without saying so.
pub fn knows_ranges(extension: &str) -> bool {
    let code = "js jsx cjs cjsx mjs mjsx ts tsx cts ctsx mts mtsx";
    code.split(' ').any(|it| it == extension)
        || ["json", "jsonc", "json5", "graphql", "gql", "vue"].contains(&extension)
}

fn own() -> Pin {
    Pin {
        tool: Tool::Prettier,
        version: VERSION.into(),
    }
}

/// The Prettier the project pins.
pub fn pinned(root: &Path) -> Result<Option<(String, PathBuf)>, String> {
    toolchain::installed(root, Tool::Prettier)
}

/// Brisa's own Prettier, once it was downloaded.
pub fn unpinned() -> Option<(String, PathBuf)> {
    let pin = own();
    install::installed(&pin).then(|| (VERSION.into(), toolchain::folder(&pin)))
}

/// Downloads Brisa's own Prettier, checked against its published checksum.
pub fn download() -> Result<(), String> {
    install::install(&own())
}

/// The Node or Deno that runs Prettier where the project pins neither.
pub fn runner(root: &Path) -> Option<PathBuf> {
    let pinned = toolchain::environment(root).runner;
    pinned.or_else(|| languages::find("node").or_else(|| languages::find("deno")))
}

/// The formatted text, or the text with only `range` formatted. `None` when this Prettier has no parser for the file.
pub fn run(
    (version, folder): (String, PathBuf),
    runner: Option<PathBuf>,
    root: &Path,
    path: &str,
    text: &str,
    range: Option<(usize, usize)>,
) -> Result<Option<String>, String> {
    let program = folder.join("bin").join(format!(
        "prettier{}",
        if cfg!(windows) { ".cmd" } else { "" }
    ));
    let mut command = match &runner {
        // Finds Node also when it is not on the PATH.
        Some(runner) => {
            let mut command = languages::command(&program, root);
            command.env("BRISA_JS", runner);
            command
        }
        // The pinned Deno or Node runs the package, not whatever is on the PATH.
        None => {
            let mut command = crate::spawn::command(&program);
            toolchain::apply(&mut command, root);
            command
        }
    };
    let config = std::fs::read_to_string(root.join(toolchain::FILE)).unwrap_or_default();
    command
        .args([
            "--config-precedence",
            "prefer-file",
            "--stdin-filepath",
            path,
        ])
        .args(flags(&config))
        .args(range_flags(range))
        .current_dir(super::folder_of(root));
    let name = format!("Prettier {version}");
    match super::through(command, &name, text) {
        Err(why) if why.contains("No parser could be inferred") => Ok(None),
        done => done.map(Some),
    }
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

    #[test]
    fn knows_which_files_have_ranges() {
        assert!(["tsx", "mjs", "json", "vue"].into_iter().all(knows_ranges));
        assert!(!["yml", "md", "html", "css", "rs"].into_iter().any(knows_ranges));
    }
}

//! Which formatter each file gets, and running it. See docs/formatting.md.

mod prettier;
mod python;
mod rust;

use crate::print_width;
use std::{
    fs,
    io::Write,
    path::Path,
    process::{Command, Stdio},
};
use tauri::ipc::Channel;

#[derive(serde::Serialize, Debug, PartialEq)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum Answer {
    Text { text: String },
    /// The language server of the file formats it, which the client talks to.
    Server,
    /// Brisa's own Prettier has to be downloaded first.
    Download,
    /// Nothing formats the file, and why.
    Missing { why: String },
}

/// Which plugins are on (Settings > Plugins): Prettier, and the one of the language of the file.
#[derive(serde::Deserialize, Clone, Copy)]
pub struct On {
    prettier: bool,
    language: bool,
}

fn missing(why: impl Into<String>) -> Answer {
    Answer::Missing { why: why.into() }
}

/// Formats a text, or only `range` of it. `asked` is false on save, where a file is formatted only if the project
/// chose how, and never by a program that would run the project's own code because of a file it brings.
#[tauri::command]
pub async fn format_text(
    root: String,
    path: String,
    text: String,
    range: Option<(usize, usize)>,
    asked: bool,
    on: On,
) -> Result<Answer, String> {
    tauri::async_runtime::spawn_blocking(move || {
        format(Path::new(&root), &path, &text, range, asked, on)
    })
    .await
    .map_err(|e| e.to_string())?
}

/// Downloads Brisa's own Prettier.
#[tauri::command]
pub async fn format_download(progress: Channel<String>) -> Result<(), String> {
    crate::git::run::blocking(move || {
        let _ = progress.send("Downloading Prettier…".into());
        prettier::download()
    })
    .await
}

#[derive(Clone, Copy, PartialEq, Debug)]
enum Kind {
    /// Prettier, only the one the project pins.
    Pinned,
    /// Prettier, also Brisa's own.
    Prettier,
    Rust,
    Php,
    Lua,
    Python,
    Unknown,
}

fn kind(extension: &str) -> Kind {
    match extension {
        "md" | "markdown" | "json" | "jsonc" | "json5" | "yaml" | "yml" => Kind::Prettier,
        "html" | "htm" | "css" | "scss" | "less" | "js" | "jsx" | "mjs" | "cjs" | "ts" | "tsx"
        | "mts" | "cts" | "vue" | "graphql" | "gql" | "mdx" | "hbs" | "handlebars" => Kind::Pinned,
        "rs" => Kind::Rust,
        // As in app/client/php/files.ts.
        "php" | "phtml" | "inc" | "module" | "install" | "theme" | "profile" | "engine" => {
            Kind::Php
        }
        "lua" => Kind::Lua,
        "py" | "pyi" => Kind::Python,
        _ => Kind::Unknown,
    }
}

fn format(
    root: &Path,
    path: &str,
    text: &str,
    range: Option<(usize, usize)>,
    asked: bool,
    on: On,
) -> Result<Answer, String> {
    let file = Path::new(path);
    let extension = file
        .extension()
        .map(|it| it.to_string_lossy().to_lowercase())
        .unwrap_or_default();
    let kind = kind(&extension);
    let native = matches!(kind, Kind::Pinned | Kind::Prettier);
    if native && !on.prettier {
        return Ok(missing(off("Prettier")));
    }
    let ranged = range.is_none() || prettier::knows_ranges(&extension);
    if native && !ranged {
        return Ok(missing(cannot_select("Prettier")));
    }
    // A pinned Prettier comes first for any file: its plugins may know more languages.
    let pinned = match prettier::pinned(root) {
        _ if !on.prettier => None,
        Err(why) if native => return Err(why),
        found => found.ok().flatten(),
    };
    let has_pin = pinned.is_some();
    if let Some(found) = pinned
        && ranged
        && let Some(text) = prettier::run(found, None, root, path, text, range)?
    {
        return Ok(Answer::Text { text });
    }
    match kind {
        Kind::Rust if !on.language => Ok(missing(off("Rust"))),
        Kind::Php if !on.language => Ok(missing(off("PHP"))),
        Kind::Lua if !on.language => Ok(missing(off("Lua"))),
        Kind::Python if !on.language => Ok(missing(off("Python"))),
        Kind::Python if range.is_some() => Ok(missing(cannot_select("The Python formatter"))),
        Kind::Python if asked || python::chosen(root, file) => Ok(python::run(root, file, text, asked)?),
        Kind::Rust if range.is_some() => Ok(missing(cannot_select("rustfmt"))),
        Kind::Rust if asked || has(root, file, &["rustfmt.toml", ".rustfmt.toml"]) => {
            Ok(rust::run(root, file, text)?
                .map_or_else(|| missing(rust::MISSING), |text| Answer::Text { text }))
        }
        Kind::Php if asked => Ok(php(root, file)),
        Kind::Lua if asked || lua_style(root, file) => Ok(Answer::Server),
        Kind::Prettier if !has_pin && (asked || print_width::plain_config(root, file)) => {
            let Some(runner) = prettier::runner(root) else {
                return Ok(missing(
                    "This file is formatted by Prettier, which needs Node or Deno. Settings > Languages > TypeScript installs them.",
                ));
            };
            let Some(found) = prettier::unpinned() else {
                return Ok(Answer::Download);
            };
            let text = prettier::run(found, Some(runner), root, path, text, range)?;
            Ok(text.map_or_else(|| unknown(&extension), |text| Answer::Text { text }))
        }
        Kind::Pinned if !has_pin => Ok(missing(
            "This file is formatted by Prettier, which is not pinned for this project (Settings > This project > Project).",
        )),
        Kind::Unknown | Kind::Pinned | Kind::Prettier => Ok(unknown(&extension)),
        Kind::Rust | Kind::Php | Kind::Lua | Kind::Python => {
            Ok(missing("The project does not say how to format it."))
        }
    }
}

fn unknown(extension: &str) -> Answer {
    missing(if extension.is_empty() {
        "Brisa has no formatter for this file.".into()
    } else {
        format!("Brisa has no formatter for .{extension} files.")
    })
}

fn off(plugin: &str) -> String {
    format!("This file is formatted by {plugin}, which is turned off in Settings > Plugins.")
}

fn cannot_select(tool: &str) -> String {
    format!(
        "{tool} cannot format only a selection in this file type. Clear the selection to format the file."
    )
}

/// The language server, unless the project has a formatter of its own, whose style would be another.
fn php(root: &Path, file: &Path) -> Answer {
    let own = [
        ("Laravel Pint", "pint.json"),
        ("PHP-CS-Fixer", ".php-cs-fixer.php"),
        ("PHP-CS-Fixer", ".php-cs-fixer.dist.php"),
    ];
    match own.iter().find(|(_, config)| has(root, file, &[config])) {
        Some((tool, config)) => missing(format!(
            "This project formats PHP with {tool} ({config}), which Brisa cannot run yet. Run it from a terminal."
        )),
        None => Answer::Server,
    }
}

/// The folders from the file's up to the project's.
fn folders<'a>(root: &'a Path, file: &'a Path) -> impl Iterator<Item = &'a Path> {
    file.ancestors()
        .skip(1)
        .take_while(move |dir| dir.starts_with(root))
}

fn has(root: &Path, file: &Path, names: &[&str]) -> bool {
    folders(root, file).any(|dir| names.iter().any(|name| dir.join(name).is_file()))
}

/// Whether an `.editorconfig` has a section about Lua, where lua-language-server reads its style.
fn lua_style(root: &Path, file: &Path) -> bool {
    folders(root, file)
        .filter_map(|dir| fs::read_to_string(dir.join(".editorconfig")).ok())
        .any(|text| {
            text.lines()
                .map(str::trim)
                .any(|line| line.starts_with('[') && line.contains("lua"))
        })
}

/// The closest folder of `path` that is there: a file inside a zip has none of its own.
fn folder_of(path: &Path) -> &Path {
    path.ancestors()
        .find(|dir| dir.is_dir())
        .unwrap_or(Path::new("."))
}

/// What a formatter writes when it reads `text`, or why it failed.
fn through(mut command: Command, name: &str, text: &str) -> Result<String, String> {
    let mut child = command
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .map_err(|e| format!("Could not start {name}: {e}"))?;
    let mut stdin = child
        .stdin
        .take()
        .ok_or_else(|| format!("No input for {name}"))?;
    let input = text.to_owned();
    // Written on its own thread: a large file fills the pipe before the formatter reads it all.
    let writer = std::thread::spawn(move || {
        let _ = stdin.write_all(input.as_bytes());
    });
    let output = child.wait_with_output().map_err(|e| e.to_string())?;
    let _ = writer.join();
    if !output.status.success() {
        let why = String::from_utf8_lossy(&output.stderr);
        let why = why.trim();
        return Err(if why.is_empty() {
            format!("{name} failed")
        } else {
            format!("{name}: {why}")
        });
    }
    let after = String::from_utf8(output.stdout)
        .map_err(|_| format!("{name} returned text that is not UTF-8"))?;
    // A formatter that says nothing must not empty the file.
    if after.trim().is_empty() && !text.trim().is_empty() {
        return Err(format!("{name} returned no text"));
    }
    Ok(after)
}

#[cfg(test)]
mod tests;

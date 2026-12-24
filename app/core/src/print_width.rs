//! Where Prettier wraps the lines of a file: the `printWidth` its config files give, found with Prettier's own
//! rules. Read from the files, so it works without Prettier and never runs a project's code.

use crate::toolchain::{self, jsonc};
use globset::GlobBuilder;
use serde_json::{Value, json};
use std::{
    collections::HashMap,
    fs,
    path::{Path, PathBuf},
    rc::Rc,
};

const DEFAULT: u32 = 80;

/// In the order Prettier looks for them in a folder. The first one found is the only one used.
const FILES: [&str; 20] = [
    "package.json",
    "package.yaml",
    ".prettierrc",
    ".prettierrc.json",
    ".prettierrc.yaml",
    ".prettierrc.yml",
    ".prettierrc.json5",
    ".prettierrc.js",
    ".prettierrc.ts",
    ".prettierrc.mjs",
    ".prettierrc.mts",
    ".prettierrc.cjs",
    ".prettierrc.cts",
    "prettier.config.js",
    "prettier.config.ts",
    "prettier.config.mjs",
    "prettier.config.mts",
    "prettier.config.cjs",
    "prettier.config.cts",
    ".prettierrc.toml",
];

/// The width for each of `paths`. `None`: lines have no limit.
#[tauri::command]
pub async fn print_widths(root: String, paths: Vec<String>) -> Result<Vec<Option<u32>>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let mut configs = Configs::new();
        paths
            .iter()
            .map(|path| width(Path::new(&root), Path::new(path), &mut configs))
            .collect()
    })
    .await
    .map_err(|e| e.to_string())
}

/// What each folder looked at has, so files of one project read its configs once.
type Configs = HashMap<PathBuf, Option<Rc<Value>>>;

fn width(root: &Path, path: &Path, configs: &mut Configs) -> Option<u32> {
    let found = path.ancestors().skip(1).find_map(|dir| {
        configs
            .entry(dir.to_owned())
            .or_insert_with(|| config_in(dir).map(Rc::new))
            .clone()
            .map(|config| (dir, config))
    });
    let settings = editorconfig(path);
    if let Some((dir, config)) = &found
        && let Some(width) = config_width(config, path.strip_prefix(dir).unwrap_or(path))
    {
        return Some(width);
    }
    match settings.get("max_line_length").map(String::as_str) {
        Some("off") => return None,
        Some(text) => return Some(text.parse().unwrap_or(DEFAULT)),
        None => {}
    }
    // Like `--config-precedence prefer-file`: any config file switches off the options of brisa.json.
    if found.is_some() || !settings.is_empty() {
        return Some(DEFAULT);
    }
    let own = fs::read_to_string(root.join(toolchain::FILE)).unwrap_or_default();
    let own: Value = serde_json::from_str(&jsonc::strip(&own)).unwrap_or_default();
    Some(number(&own["prettier"]["printWidth"]).unwrap_or(DEFAULT))
}

fn number(value: &Value) -> Option<u32> {
    value.as_u64().and_then(|n| n.try_into().ok())
}

/// The width a config sets for a file, given relative to the config's folder. The last override that matches wins.
fn config_width(config: &Value, file: &Path) -> Option<u32> {
    let overrides = config["overrides"].as_array();
    overrides
        .into_iter()
        .flatten()
        .rev()
        .filter(|it| {
            let excluded = texts(&it["excludeFiles"]);
            texts(&it["files"]).iter().any(|pattern| {
                // Prettier matches what is excluded in the same way as the pattern it is excluded from.
                let by_name = !pattern.contains('/');
                matches(pattern, file, by_name)
                    && !excluded.iter().any(|it| matches(it, file, by_name))
            })
        })
        .find_map(|it| number(&it["options"]["printWidth"]))
        .or_else(|| number(&config["printWidth"]))
}

/// A text, or a list of them.
fn texts(value: &Value) -> Vec<&str> {
    match value {
        Value::Array(all) => all.iter().filter_map(Value::as_str).collect(),
        one => one.as_str().into_iter().collect(),
    }
}

/// `by_name` looks at the name of the file only, whatever its folder.
fn matches(pattern: &str, file: &Path, by_name: bool) -> bool {
    let pattern = pattern.strip_prefix("./").unwrap_or(pattern);
    let file = match file.file_name() {
        Some(name) if by_name => Path::new(name),
        _ => file,
    };
    GlobBuilder::new(pattern)
        .literal_separator(true)
        .build()
        .is_ok_and(|glob| glob.compile_matcher().is_match(file))
}

/// The Prettier config of a folder. One that cannot be parsed still counts, and sets nothing.
fn config_in(dir: &Path) -> Option<Value> {
    Some(match written_in(dir)?.1 {
        Value::String(package) => shared(dir, &package).unwrap_or_default(),
        config => config,
    })
}

/// The file that has the Prettier config of a folder, and what it says.
fn written_in(dir: &Path) -> Option<(PathBuf, Value)> {
    FILES.iter().find_map(|name| {
        let file = dir.join(name);
        let config = load(&file)?;
        let config = if name.starts_with("package.") {
            config.get("prettier").filter(|it| !it.is_null())?.clone()
        } else {
            config
        };
        Some((file, config))
    })
}

/// Whether the project has options for Prettier that run no code: not a script, a shared package or plugins.
pub fn plain_config(root: &Path, path: &Path) -> bool {
    let Some((file, config)) = path.ancestors().skip(1).find_map(written_in) else {
        let own = fs::read_to_string(root.join(toolchain::FILE)).unwrap_or_default();
        let own: Value = serde_json::from_str(&jsonc::strip(&own)).unwrap_or_default();
        return own["prettier"].is_object();
    };
    let code = ["js", "ts", "mjs", "mts", "cjs", "cts"];
    let script = file
        .extension()
        .is_some_and(|it| code.iter().any(|code| it == *code));
    // Whatever could not be read here may still say `plugins` to Prettier.
    !script && config.is_object() && !names_plugins(&config)
}

/// Whether `plugins` is anywhere in a config, also in its overrides.
fn names_plugins(config: &Value) -> bool {
    match config {
        Value::Object(all) => all
            .iter()
            .any(|(key, value)| key == "plugins" || names_plugins(value)),
        Value::Array(all) => all.iter().any(names_plugins),
        _ => false,
    }
}

/// A config that another file or an installed package holds.
fn shared(dir: &Path, name: &str) -> Option<Value> {
    if name.starts_with('.') {
        return load(&dir.join(name));
    }
    dir.ancestors().find_map(|dir| {
        let place = dir.join("node_modules").join(name);
        if place.is_file() {
            return load(&place);
        }
        let package = load(&place.join("package.json"))?;
        let entry = [
            &package["exports"],
            &package["exports"]["."],
            &package["main"],
        ]
        .into_iter()
        .find_map(Value::as_str)
        .unwrap_or("index.js");
        load(&place.join(entry))
    })
}

/// `None` when there is no such file.
fn load(file: &Path) -> Option<Value> {
    let text = fs::read_to_string(file).ok()?;
    let kind = file.extension().and_then(|it| it.to_str()).unwrap_or("");
    Some(match kind {
        "js" | "ts" | "mjs" | "mts" | "cjs" | "cts" => script(&text),
        "toml" => toml::from_str(&text).unwrap_or_default(),
        "json" | "json5" => {
            let text = jsonc::strip(&text);
            // YAML takes the bare names and single quotes of JSON5.
            serde_json::from_str(&text).unwrap_or_else(|_| yaml(&text))
        }
        _ => yaml(&text),
    })
}

fn yaml(text: &str) -> Value {
    serde_saphyr::from_str(text).unwrap_or_default()
}

/// A config written as code is not run: only a plain number at the top of its object is seen.
fn script(text: &str) -> Value {
    let text = jsonc::strip(text);
    let key = regex::Regex::new(r#"\bprintWidth["']?\s*:\s*(\d+)"#).expect("a valid pattern");
    key.captures_iter(&text)
        .find(|found| {
            let before = &text[..found.get(0).map_or(0, |it| it.start())];
            before.matches('{').count() == before.matches('}').count() + 1
        })
        .and_then(|found| found[1].parse::<u32>().ok())
        .map_or(Value::Null, |width| json!({ "printWidth": width }))
}

/// What the `.editorconfig` files up to the repository say about a file. The closest file and the last section win.
fn editorconfig(path: &Path) -> HashMap<String, String> {
    let mut files = Vec::new();
    for dir in path.ancestors().skip(1) {
        if let Ok(text) = fs::read_to_string(dir.join(".editorconfig")) {
            let top = text
                .lines()
                .map(str::trim)
                .take_while(|line| !line.starts_with('['))
                .filter_map(pair)
                .any(|(key, value)| key == "root" && value == "true");
            files.push((dir, text));
            if top {
                break;
            }
        }
        if dir.join(".git").is_dir() || dir.join(".hg").is_dir() {
            break;
        }
    }
    let mut settings = HashMap::new();
    for (dir, text) in files.iter().rev() {
        let file = path.strip_prefix(dir).unwrap_or(path);
        let mut on = false;
        for line in text.lines().map(str::trim) {
            if let Some(name) = line.strip_prefix('[').and_then(|it| it.strip_suffix(']')) {
                // `[/name]` is about the folder of the `.editorconfig` only.
                let pattern = name.strip_prefix('/').unwrap_or(name);
                on = matches(pattern, file, !name.contains('/'));
            } else if on && let Some((key, value)) = pair(line) {
                settings.insert(key, value);
            }
        }
    }
    settings.retain(|_, value| value != "unset");
    settings
}

/// `key = value`, in lowercase. Not a comment.
fn pair(line: &str) -> Option<(String, String)> {
    if line.starts_with(['#', ';']) {
        return None;
    }
    let (key, value) = line.split_once('=')?;
    let value = value.split([';', '#']).next().unwrap_or(value);
    Some((key.trim().to_lowercase(), value.trim().to_lowercase()))
}

#[cfg(test)]
#[path = "print_width_tests.rs"]
mod tests;

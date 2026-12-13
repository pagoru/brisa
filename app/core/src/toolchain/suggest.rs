//! Versions to offer for the pins of a project: what is installed globally, what the nearest
//! `package.json` (or `.nvmrc`) asks for, and what Brisa already downloaded.

use super::{Tool, cache, exact};
use serde_json::Value;
use std::{
    ffi::OsString,
    fs,
    path::{Path, PathBuf},
};

#[derive(serde::Serialize, PartialEq, Debug)]
pub struct Suggestion {
    tool: &'static str,
    version: String,
    /// `global`, `package.json`, `.nvmrc` or `downloaded`.
    source: &'static str,
}

/// `^5.4.0`, `~22.1.0`, `v22.11.0` or `>=18.0.0` as its exact version. Anything else is `None`.
pub fn base_version(text: &str) -> Option<String> {
    let first = text.trim().split_whitespace().next()?;
    let version = first.trim_start_matches(|c| "^~=><v".contains(c));
    exact(version).then(|| version.to_owned())
}

/// The first exact version in the output of `--version`: `deno 2.9.6 (...)`, `v22.11.0`, `Version 5.9.3`.
fn in_output(text: &str) -> Option<String> {
    text.split(|c: char| c.is_whitespace() || c == '(')
        .find_map(|word| {
            base_version(word).filter(|_| !word.starts_with(['^', '~', '>', '<', '=']))
        })
}

fn global(tool: Tool) -> Option<String> {
    let name = match tool {
        Tool::Deno => "deno",
        Tool::Node => "node",
        Tool::Typescript => "tsc",
        Tool::Prettier => "prettier",
    };
    let mut command = crate::spawn::command(name);
    let current = crate::spawn::var("PATH").unwrap_or_default();
    // A window started from the dock has a short `PATH`.
    let home = std::env::var_os("HOME").map(PathBuf::from);
    let mut dirs: Vec<PathBuf> = std::env::split_paths(&current).collect();
    for extra in ["/opt/homebrew/bin", "/usr/local/bin"] {
        dirs.push(extra.into());
    }
    if let Some(home) = home {
        dirs.push(home.join(".deno/bin"));
        dirs.push(home.join(".volta/bin"));
    }
    let path: OsString = std::env::join_paths(dirs).ok()?;
    command.env("PATH", path);
    let out = command
        .arg("--version")
        .stdin(std::process::Stdio::null())
        .output()
        .ok()?;
    out.status.success().then_some(())?;
    in_output(&String::from_utf8_lossy(&out.stdout))
}

fn downloaded(tool: Tool) -> Vec<String> {
    let Ok(entries) = fs::read_dir(cache().join(tool.key())) else {
        return Vec::new();
    };
    let mut found: Vec<(Vec<u64>, String)> = entries
        .flatten()
        .filter_map(|e| e.file_name().into_string().ok())
        .filter(|v| exact(v) && !v.contains('-'))
        .map(|v| (v.split('.').filter_map(|n| n.parse().ok()).collect(), v))
        .collect();
    found.sort_by(|a, b| b.0.cmp(&a.0));
    found.into_iter().map(|(_, v)| v).collect()
}

/// The version of a package installed in the closest `node_modules` at or above `dir`.
fn installed(dir: &Path, package: &str) -> Option<String> {
    dir.ancestors().find_map(|d| {
        let text =
            fs::read_to_string(d.join("node_modules").join(package).join("package.json")).ok()?;
        let json: Value = serde_json::from_str(&text).ok()?;
        base_version(json["version"].as_str()?)
    })
}

fn read(path: &Path) -> Option<Value> {
    serde_json::from_str(&fs::read_to_string(path).ok()?).ok()
}

/// What the nearest `package.json` that mentions `tool` says, with the file's name.
fn from_package(cwd: &Path, tool: Tool) -> Option<(String, &'static str)> {
    for dir in cwd.ancestors() {
        let json = read(&dir.join("package.json"));
        let found = json.as_ref().and_then(|json| match tool {
            Tool::Deno => None,
            Tool::Node => json["volta"]["node"]
                .as_str()
                .or_else(|| json["engines"]["node"].as_str())
                .and_then(base_version),
            Tool::Typescript | Tool::Prettier => {
                let package = tool.key();
                ["devDependencies", "dependencies", "peerDependencies"]
                    .iter()
                    .find_map(|section| json[section][package].as_str())
                    .and_then(|range| installed(dir, package).or_else(|| base_version(range)))
            }
        });
        if let Some(version) = found {
            return Some((version, "package.json"));
        }
        if tool == Tool::Node {
            for file in [".nvmrc", ".node-version"] {
                if let Some(v) = fs::read_to_string(dir.join(file))
                    .ok()
                    .and_then(|t| base_version(&t))
                {
                    return Some((v, ".nvmrc"));
                }
            }
        }
        if dir.join(".git").exists() {
            break;
        }
    }
    None
}

pub fn suggestions(cwd: &Path) -> Vec<Suggestion> {
    let mut all = Vec::new();
    for tool in Tool::ALL {
        let mut add = |version: String, source| {
            if !all
                .iter()
                .any(|s: &Suggestion| s.tool == tool.key() && s.version == version)
            {
                all.push(Suggestion {
                    tool: tool.key(),
                    version,
                    source,
                });
            }
        };
        if let Some((version, source)) = from_package(cwd, tool) {
            add(version, source);
        }
        if let Some(version) = global(tool) {
            add(version, "global");
        }
        for version in downloaded(tool) {
            add(version, "downloaded");
        }
    }
    all
}

#[tauri::command]
pub async fn toolchain_suggest(cwd: String) -> Vec<Suggestion> {
    crate::git::run::blocking(move || Ok::<_, String>(suggestions(Path::new(&cwd))))
        .await
        .unwrap_or_default()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn resolves_ranges_and_output() {
        assert_eq!(base_version("^5.4.0").as_deref(), Some("5.4.0"));
        assert_eq!(base_version("v22.11.0\n").as_deref(), Some("22.11.0"));
        assert_eq!(base_version(">=18.0.0 <21").as_deref(), Some("18.0.0"));
        assert_eq!(base_version("^5"), None);
        assert_eq!(base_version("lts/*"), None);
        assert_eq!(
            in_output("deno 2.9.6 (stable, release, x86_64)\nv8 13.0\n").as_deref(),
            Some("2.9.6")
        );
        assert_eq!(in_output("Version 5.9.3").as_deref(), Some("5.9.3"));
    }

    #[test]
    fn nearest_package_json_wins() {
        let root = std::env::temp_dir().join(format!("brisa suggest {}", std::process::id()));
        let _ = fs::remove_dir_all(&root);
        let sub = root.join("web");
        fs::create_dir_all(root.join(".git")).unwrap();
        fs::create_dir_all(&sub).unwrap();
        fs::write(
            root.join("package.json"),
            r#"{"devDependencies":{"prettier":"^3.0.0","typescript":"~5.4.0"}}"#,
        )
        .unwrap();
        fs::write(
            sub.join("package.json"),
            r#"{"devDependencies":{"typescript":"^5.9.3"},"engines":{"node":">=20.1.0"}}"#,
        )
        .unwrap();
        fs::write(sub.join(".nvmrc"), "v22.0.0").unwrap();
        assert_eq!(
            from_package(&sub, Tool::Typescript),
            Some(("5.9.3".into(), "package.json"))
        );
        assert_eq!(
            from_package(&sub, Tool::Prettier),
            Some(("3.0.0".into(), "package.json"))
        );
        assert_eq!(
            from_package(&sub, Tool::Node),
            Some(("20.1.0".into(), "package.json"))
        );
        fs::remove_dir_all(&root).unwrap();
    }
}

//! The versions a project pins in `brisa.json`, and the environment that makes them the ones used.
//! Anything started for a project goes through [`environment`] or [`apply`].

pub mod install;
pub mod jsonc;
pub mod shell;
pub mod suggest;
#[cfg(test)]
mod tests;

use std::{
    ffi::OsString,
    fs,
    path::{Path, PathBuf},
    process::Command,
};
use tauri::ipc::Channel;

pub const FILE: &str = "brisa.json";

#[derive(Clone, Copy, PartialEq, Debug)]
pub enum Tool {
    Deno,
    Node,
    Typescript,
    Prettier,
}

impl Tool {
    pub const ALL: [Tool; 4] = [Tool::Deno, Tool::Node, Tool::Typescript, Tool::Prettier];

    /// Its name in `brisa.json` and in the cache.
    pub fn key(self) -> &'static str {
        match self {
            Tool::Deno => "deno",
            Tool::Node => "node",
            Tool::Typescript => "typescript",
            Tool::Prettier => "prettier",
        }
    }

    fn label(self) -> &'static str {
        match self {
            Tool::Deno => "Deno",
            Tool::Node => "Node",
            Tool::Typescript => "TypeScript",
            Tool::Prettier => "Prettier",
        }
    }

    /// The commands it puts on the `PATH`.
    fn commands(self) -> &'static [&'static str] {
        match self {
            Tool::Deno => &["deno"],
            Tool::Node => &["node", "npm", "npx", "corepack"],
            Tool::Typescript => &["tsc", "tsserver"],
            Tool::Prettier => &["prettier"],
        }
    }
}

#[derive(PartialEq, Debug)]
pub struct Pin {
    pub tool: Tool,
    pub version: String,
}

/// Where Brisa keeps programs it installs for languages (not pinned): `~/.cache/brisa/tools`.
pub fn tools() -> PathBuf {
    cache().with_file_name("tools")
}

/// Where downloads are kept: `~/.cache/brisa/toolchains`.
pub fn cache() -> PathBuf {
    let base = if cfg!(windows) {
        std::env::var_os("LOCALAPPDATA").map(|dir| PathBuf::from(dir).join("BrisaCommand"))
    } else {
        std::env::var_os("HOME").map(|home| PathBuf::from(home).join(".cache/brisa"))
    };
    base.unwrap_or_else(|| std::env::temp_dir().join("brisa"))
        .join("toolchains")
}

/// Where a version is, once it was downloaded.
pub fn folder(pin: &Pin) -> PathBuf {
    cache().join(pin.tool.key()).join(&pin.version)
}

/// The folder to put on the `PATH`.
fn bin(pin: &Pin) -> PathBuf {
    // Node's Windows archive has its programs at the top.
    if cfg!(windows) && pin.tool == Tool::Node {
        folder(pin)
    } else {
        folder(pin).join("bin")
    }
}

/// An exact version such as `2.9.6` or `23.0.0-rc.1`. It also names a folder, so nothing else passes.
pub fn exact(version: &str) -> bool {
    let (numbers, tag) = version.split_once('-').unwrap_or((version, "0"));
    let digits = |s: &str| !s.is_empty() && s.bytes().all(|b| b.is_ascii_digit());
    numbers.split('.').count() == 3
        && numbers.split('.').all(digits)
        && !tag.is_empty()
        && tag.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'.')
}

/// The pins that apply in `cwd`: those of every `brisa.json` up to the repository root, where the
/// closest file wins for each tool.
pub fn pins(cwd: &Path) -> Result<Vec<Pin>, String> {
    let mut found: Vec<Pin> = Vec::new();
    for dir in cwd.ancestors() {
        let file = dir.join(FILE);
        match fs::read_to_string(&file) {
            Ok(text) => {
                for pin in parse(&text).map_err(|e| format!("{}: {e}", file.display()))? {
                    if !found.iter().any(|p| p.tool == pin.tool) {
                        found.push(pin);
                    }
                }
            }
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => {}
            Err(e) => return Err(format!("{}: {e}", file.display())),
        }
        if dir.join(".git").exists() {
            break;
        }
    }
    found.sort_by_key(|p| p.tool as u8);
    Ok(found)
}

fn parse(text: &str) -> Result<Vec<Pin>, String> {
    if text.trim().is_empty() {
        return Ok(Vec::new());
    }
    let json: serde_json::Value =
        serde_json::from_str(&jsonc::strip(text)).map_err(|e| e.to_string())?;
    let toolchain = &json["toolchain"];
    let mut pins = Vec::new();
    for tool in Tool::ALL {
        let value = &toolchain[tool.key()];
        if value.is_null() {
            continue;
        }
        let version = value
            .as_str()
            .ok_or_else(|| format!("\"{}\" must be a version in quotes", tool.key()))?;
        pins.push(Pin {
            tool,
            version: version.strip_prefix('v').unwrap_or(version).to_owned(),
        });
    }
    Ok(pins)
}

/// A `PATH` folder whose commands only say why the pinned version cannot be used, so that the
/// global one is never used in its place.
fn blocked(tool: Tool, why: &str) -> PathBuf {
    let slug: String = why
        .bytes()
        .fold(0xcbf29ce484222325_u64, |hash, b| {
            (hash ^ u64::from(b)).wrapping_mul(0x100000001b3)
        })
        .to_string();
    let dir = cache().join(".blocked").join(slug);
    let _ = fs::create_dir_all(&dir);
    let plain: String = why
        .chars()
        .filter(|c| !"'\"%\r\n&|<>^".contains(*c))
        .collect();
    for name in tool.commands() {
        if cfg!(windows) {
            let text = format!("@echo Brisa: {plain} 1>&2\r\n@exit /b 1\r\n");
            let _ = fs::write(dir.join(format!("{name}.cmd")), text);
        } else {
            let text = format!("#!/bin/sh\necho 'Brisa: {plain}' >&2\nexit 1\n");
            let _ = install::script(&dir.join(name), &text);
        }
    }
    dir
}

#[derive(Default)]
pub struct Environment {
    /// Folders that go in front of the `PATH`. Empty when the project pins nothing.
    pub paths: Vec<PathBuf>,
    /// The pinned runtime that runs `tsc` and `prettier`.
    pub runner: Option<PathBuf>,
}

impl Environment {
    /// The variables to set on a process.
    pub fn variables(&self) -> Vec<(&'static str, OsString)> {
        if self.paths.is_empty() {
            return Vec::new();
        }
        let current = crate::spawn::var("PATH").unwrap_or_default();
        let all = self
            .paths
            .iter()
            .cloned()
            .chain(std::env::split_paths(&current));
        let mut variables = vec![("PATH", std::env::join_paths(all).unwrap_or(current.clone()))];
        if let Some(runner) = &self.runner {
            variables.push(("BRISA_JS", runner.clone().into()));
        }
        variables
    }
}

/// The environment for anything started in `cwd`. It never downloads: see [`prepare`].
pub fn environment(cwd: &Path) -> Environment {
    let pins = match pins(cwd) {
        Ok(pins) => pins,
        // Which versions are pinned is unknown, so no runtime may run.
        Err(why) => {
            let paths = [Tool::Deno, Tool::Node].map(|tool| blocked(tool, &why));
            return Environment {
                paths: paths.into(),
                runner: None,
            };
        }
    };
    let mut environment = Environment::default();
    for pin in &pins {
        if install::installed(pin) {
            environment.paths.push(bin(pin));
            // Node comes after Deno, so it wins as the runner.
            let runner = match pin.tool {
                Tool::Deno => Some("deno"),
                Tool::Node => Some("node"),
                _ => None,
            };
            if let Some(name) = runner {
                let name = format!("{name}{}", std::env::consts::EXE_SUFFIX);
                environment.runner = Some(bin(pin).join(name));
            }
        } else {
            let why = format!(
                "{} {} is pinned in {FILE} but is not installed. Open a new terminal to try again.",
                pin.tool.label(),
                pin.version
            );
            environment.paths.push(blocked(pin.tool, &why));
        }
    }
    environment
}

/// Makes a process started for the project in `cwd` use its pinned versions.
pub fn apply(command: &mut Command, cwd: &Path) {
    command.envs(environment(cwd).variables());
}

/// The folder of an installed pin, or `None` when the tool is not pinned in `cwd`.
/// For TypeScript and Prettier the npm package is in its `package` folder.
pub fn installed(cwd: &Path, tool: Tool) -> Result<Option<(String, PathBuf)>, String> {
    let Some(pin) = pins(cwd)?.into_iter().find(|p| p.tool == tool) else {
        return Ok(None);
    };
    if !install::installed(&pin) {
        return Err(format!(
            "{} {} is pinned in {FILE} but is not installed",
            tool.label(),
            pin.version
        ));
    }
    let folder = folder(&pin);
    Ok(Some((pin.version, folder)))
}

#[derive(serde::Serialize)]
pub struct Status {
    name: &'static str,
    version: String,
    /// Why it cannot be used.
    error: Option<String>,
}

/// Downloads what is pinned in `cwd` and missing, telling `progress` what it is doing.
#[tauri::command]
pub async fn toolchain_prepare(
    cwd: String,
    progress: Channel<String>,
) -> Result<Vec<Status>, String> {
    crate::git::run::blocking(move || {
        let status = |pin: Pin| {
            let error = if install::installed(&pin) {
                None
            } else {
                let what = format!("{} {}", pin.tool.label(), pin.version);
                let _ = progress.send(format!("Downloading {what}…"));
                install::install(&pin)
                    .err()
                    .map(|e| format!("Could not install {what}: {e}"))
            };
            Status {
                name: pin.tool.label(),
                version: pin.version,
                error,
            }
        };
        Ok(pins(Path::new(&cwd))?.into_iter().map(status).collect())
    })
    .await
}

/// The pins as one line, to notice that `brisa.json` changed.
#[tauri::command(async)]
pub fn toolchain_pins(cwd: String) -> String {
    match pins(Path::new(&cwd)) {
        Ok(pins) => pins
            .iter()
            .map(|p| format!("{}@{}", p.tool.key(), p.version))
            .collect::<Vec<_>>()
            .join(" "),
        Err(e) => e,
    }
}

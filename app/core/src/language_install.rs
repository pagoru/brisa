//! One-click installs for Settings > Languages. Programs are downloaded into Brisa's own cache
//! (`~/.cache/brisa`), never through a system package manager. See docs/language-install.md.

use crate::toolchain::{
    self, Pin, Tool,
    install::{self, fetch, run},
};
use std::{
    fs,
    path::{Path, PathBuf},
    sync::Mutex,
};
use tauri::ipc::Channel;

type Result<T> = std::result::Result<T, String>;

/// One install at a time, so two clicks never write the same folder.
static BUSY: Mutex<()> = Mutex::new(());

/// The programs Brisa can download. Anything else (rustup, PHP) needs a system installer.
pub const INSTALLABLE: &[&str] = &["deno", "node", "rust-analyzer", "intelephense", "lua-language-server", "pyright-langserver"];

/// The language servers among them, each in a folder of its name in `toolchain::tools()`.
pub const SERVERS: &[&str] = &["intelephense", "lua-language-server", "pyright-langserver", "rust-analyzer"];

/// Holds off installs while downloads are deleted, or says that one is running.
pub fn idle() -> Result<std::sync::MutexGuard<'static, ()>> {
    match BUSY.try_lock() {
        Ok(guard) => Ok(guard),
        Err(std::sync::TryLockError::Poisoned(e)) => Ok(e.into_inner()),
        Err(_) => Err("An install is running. Try again when it finishes.".into()),
    }
}

fn err(e: impl std::fmt::Display) -> String {
    e.to_string()
}

/// Folders of programs installed here, searched after the `PATH` and the usual folders.
pub fn own_folders() -> Vec<PathBuf> {
    let tools = toolchain::tools();
    let mut all = vec![
        tools.join("rust-analyzer/bin"),
        tools.join("intelephense/node_modules/.bin"),
        tools.join("lua-language-server/bin"),
        tools.join("pyright-langserver/node_modules/.bin"),
    ];
    for tool in ["deno", "node"] {
        let mut versions: Vec<_> = fs::read_dir(toolchain::cache().join(tool))
            .into_iter()
            .flatten()
            .filter_map(|e| Some(e.ok()?.path()))
            .collect();
        let number = |dir: &PathBuf| {
            let name = dir.file_name().unwrap_or_default().to_string_lossy();
            name.split(['.', '-'])
                .map(|part| part.parse::<u32>().unwrap_or(0))
                .collect::<Vec<_>>()
        };
        versions.sort_by_key(|dir| std::cmp::Reverse(number(dir)));
        all.extend(versions.into_iter().flat_map(|dir| [dir.join("bin"), dir]));
    }
    all
}

fn latest_deno() -> Result<String> {
    let text = String::from_utf8_lossy(&fetch("https://dl.deno.land/release-latest.txt")?).into_owned();
    Ok(text.trim().trim_start_matches('v').to_owned())
}

fn latest_node() -> Result<String> {
    let list = fetch("https://nodejs.org/dist/index.json")?;
    let list: serde_json::Value = serde_json::from_slice(&list).map_err(err)?;
    // The newest release with long-term support.
    list.as_array()
        .into_iter()
        .flatten()
        .find(|v| v["lts"].is_string())
        .and_then(|v| v["version"].as_str())
        .map(|v| v.trim_start_matches('v').to_owned())
        .ok_or_else(|| "Could not find the current Node release".into())
}

/// Deno or Node from their official releases, checked against the published checksums.
fn runtime(tool: Tool, progress: &Channel<String>) -> Result<String> {
    let version = match tool {
        Tool::Deno => latest_deno()?,
        _ => latest_node()?,
    };
    let pin = Pin { tool, version };
    let _ = progress.send(format!("Downloading {} {}…", tool.key(), pin.version));
    install::install(&pin)?;
    Ok(format!("{} {}", tool.key(), pin.version))
}

fn executable(file: &Path) -> Result<()> {
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        fs::set_permissions(file, fs::Permissions::from_mode(0o755)).map_err(err)?;
    }
    let _ = file;
    Ok(())
}

/// Runs a command that may take a while, such as `npm install`, and says why it failed.
fn long(command: &mut std::process::Command) -> Result<()> {
    let output = command.stdin(std::process::Stdio::null()).output().map_err(err)?;
    if output.status.success() {
        return Ok(());
    }
    let why = String::from_utf8_lossy(&output.stderr);
    Err(why.lines().find(|l| !l.trim().is_empty()).unwrap_or("It failed without saying why.").trim().to_owned())
}

/// Puts `staging` in place of `target`.
fn replace(staging: &Path, target: &Path) -> Result<()> {
    let _ = fs::remove_dir_all(target);
    fs::create_dir_all(target.parent().ok_or("No cache folder")?).map_err(err)?;
    fs::rename(staging, target).map_err(err)
}

/// rust-analyzer's own release builds. The project publishes no checksums, so only HTTPS vouches for them.
fn rust_analyzer(progress: &Channel<String>) -> Result<String> {
    let arch = std::env::consts::ARCH;
    let (system, kind) = match std::env::consts::OS {
        "macos" => ("apple-darwin", "gz"),
        "windows" => ("pc-windows-msvc", "zip"),
        _ => ("unknown-linux-gnu", "gz"),
    };
    let file = format!("rust-analyzer-{arch}-{system}.{kind}");
    let _ = progress.send("Downloading rust-analyzer…".into());
    let data = fetch(&format!(
        "https://github.com/rust-lang/rust-analyzer/releases/latest/download/{file}"
    ))?;
    let staging = toolchain::tools().join(format!(".rust-analyzer-{}", std::process::id()));
    let _ = fs::remove_dir_all(&staging);
    let bin = staging.join("bin");
    fs::create_dir_all(&bin).map_err(err)?;
    let archive = staging.join(&file);
    fs::write(&archive, data).map_err(err)?;
    let name = format!("rust-analyzer{}", std::env::consts::EXE_SUFFIX);
    let done = if kind == "zip" {
        install::extract(&archive, &bin, false)
    } else {
        // `gzip -d` replaces the archive with the program.
        run("gzip", &["-d".as_ref(), archive.as_os_str()]).and_then(|_| {
            fs::rename(staging.join("rust-analyzer-".to_owned() + arch + "-" + system), bin.join(&name)).map_err(err)
        })
    };
    let done = done.and_then(|_| executable(&bin.join(&name)));
    let done = done.and_then(|_| replace(&staging, &toolchain::tools().join("rust-analyzer")));
    let _ = fs::remove_dir_all(&staging);
    done.map(|_| "rust-analyzer".into())
}

/// LuaLS's own release build. It keeps its files next to the program, so the whole folder is kept.
/// The release publishes no checksums, so only HTTPS vouches for it.
fn lua_language_server(progress: &Channel<String>) -> Result<String> {
    let arch = match std::env::consts::ARCH {
        "aarch64" => "arm64",
        _ => "x64",
    };
    let system = match std::env::consts::OS {
        "macos" => "darwin",
        "windows" => "win32",
        _ => "linux",
    };
    let wanted = format!("-{system}-{arch}.");
    let _ = progress.send("Looking for lua-language-server…".into());
    let release = fetch("https://api.github.com/repos/LuaLS/lua-language-server/releases/latest")?;
    let release: serde_json::Value = serde_json::from_slice(&release).map_err(err)?;
    let (name, url) = release["assets"]
        .as_array()
        .into_iter()
        .flatten()
        .filter_map(|a| Some((a["name"].as_str()?, a["browser_download_url"].as_str()?)))
        .find(|(name, _)| name.contains(&wanted) && (name.ends_with(".tar.gz") || name.ends_with(".zip")))
        .ok_or("No lua-language-server build for this computer")?;
    let _ = progress.send(format!("Downloading {name}…"));
    let data = fetch(url)?;
    let staging = toolchain::tools().join(format!(".lua-language-server-{}", std::process::id()));
    let _ = fs::remove_dir_all(&staging);
    let unpacked = staging.join("files");
    fs::create_dir_all(&staging).map_err(err)?;
    let archive = staging.join(name);
    fs::write(&archive, data).map_err(err)?;
    let program = format!("lua-language-server{}", std::env::consts::EXE_SUFFIX);
    let done = install::extract(&archive, &unpacked, false)
        .and_then(|_| executable(&unpacked.join("bin").join(&program)))
        .and_then(|_| replace(&unpacked, &toolchain::tools().join("lua-language-server")));
    let _ = fs::remove_dir_all(&staging);
    done.map(|_| "lua-language-server".into())
}

/// A package from npm, with its dependencies, running on Node. Installs Node first when there is none.
/// It goes into the folder `name` of `toolchain::tools()`.
fn npm_package(package: &str, name: &str, progress: &Channel<String>) -> Result<String> {
    let npm = match crate::languages::find("npm") {
        Some(npm) => npm,
        None => {
            runtime(Tool::Node, progress)?;
            crate::languages::find("npm").ok_or("Node was installed but has no npm")?
        }
    };
    let _ = progress.send(format!("Installing {package}…"));
    let staging = toolchain::tools().join(format!(".{name}-{}", std::process::id()));
    let _ = fs::remove_dir_all(&staging);
    fs::create_dir_all(&staging).map_err(err)?;
    let mut command = crate::spawn::command(&npm);
    // `npm` is a script that starts `node`: it has to find it next to itself.
    if let (Some(dir), Some(path)) = (npm.parent(), crate::spawn::var("PATH")) {
        let all = std::iter::once(dir.to_owned()).chain(std::env::split_paths(&path));
        if let Ok(path) = std::env::join_paths(all) {
            command.env("PATH", path);
        }
    }
    let done = long(
        command
            .args(["install", "--no-audit", "--no-fund", "--loglevel=error", "--prefix"])
            .arg(&staging)
            .arg(package),
    )
    .and_then(|_| replace(&staging, &toolchain::tools().join(name)));
    let _ = fs::remove_dir_all(&staging);
    done.map(|_| package.into())
}

/// Installs `program` unless it is already found. Says what was done.
pub fn install_program(program: &str, progress: &Channel<String>) -> Result<String> {
    if !INSTALLABLE.contains(&program) {
        return Err(format!(
            "Brisa cannot install {program}: it needs a system installer. Use the command shown for it."
        ));
    }
    let _guard = BUSY.lock().unwrap_or_else(|e| e.into_inner());
    if crate::languages::find(program).is_some() {
        return Ok(format!("{program} is already installed"));
    }
    match program {
        "deno" => runtime(Tool::Deno, progress),
        "node" => runtime(Tool::Node, progress),
        "rust-analyzer" => rust_analyzer(progress),
        "lua-language-server" => lua_language_server(progress),
        "pyright-langserver" => npm_package("pyright", program, progress),
        _ => npm_package("intelephense", "intelephense", progress),
    }
}

/// Downloads one program into Brisa's cache, telling `progress` what it is doing.
#[tauri::command]
pub async fn language_install(program: String, progress: Channel<String>) -> Result<String> {
    crate::git::run::blocking(move || install_program(&program, &progress)).await
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_downloadable_programs_install() {
        assert!(INSTALLABLE.contains(&"deno"));
        assert!(!INSTALLABLE.contains(&"cargo"));
        assert!(!INSTALLABLE.contains(&"php"));
    }

    #[test]
    fn own_folders_live_in_the_cache() {
        assert!(own_folders().iter().all(|dir| dir.starts_with(toolchain::cache().parent().unwrap())));
    }
}

//! Downloads official releases once into the cache, checking each against its published checksum.

use super::{Pin, Tool, bin, cache, exact, folder};
use base64::{Engine as _, engine::general_purpose::STANDARD};
use sha2::{Digest, Sha256, Sha512};
use std::{
    fs,
    path::Path,
    process::{Command, Stdio},
    sync::Mutex,
};

/// One download at a time, so two terminals never fetch the same thing.
static DOWNLOADING: Mutex<()> = Mutex::new(());

pub fn installed(pin: &Pin) -> bool {
    // The folder gets its name only once it is complete.
    exact(&pin.version) && folder(pin).is_dir()
}

pub fn install(pin: &Pin) -> Result<(), String> {
    if !exact(&pin.version) {
        return Err(format!(
            "\"{}\" is not an exact version such as 1.2.3",
            pin.version
        ));
    }
    let _guard = DOWNLOADING.lock().unwrap_or_else(|e| e.into_inner());
    if installed(pin) {
        return Ok(());
    }
    let name = format!(".{}-{}-{}", pin.tool.key(), pin.version, std::process::id());
    let staging = cache().join(name);
    let _ = fs::remove_dir_all(&staging);
    fs::create_dir_all(&staging).map_err(err)?;
    let done = fill(pin, &staging).and_then(|_| {
        let target = folder(pin);
        fs::create_dir_all(target.parent().ok_or("No cache folder")?).map_err(err)?;
        // Another window may have finished first.
        fs::rename(&staging, &target)
            .or_else(|e| if target.is_dir() { Ok(()) } else { Err(err(e)) })
    });
    let _ = fs::remove_dir_all(&staging);
    done
}

fn err(e: impl std::fmt::Display) -> String {
    e.to_string()
}

fn run(program: &str, args: &[&std::ffi::OsStr]) -> Result<Vec<u8>, String> {
    let output = Command::new(program)
        .args(args)
        .stdin(Stdio::null())
        .output()
        .map_err(|e| format!("{program}: {e}"))?;
    if output.status.success() {
        return Ok(output.stdout);
    }
    Err(String::from_utf8_lossy(&output.stderr).trim().to_owned())
}

fn fetch(url: &str) -> Result<Vec<u8>, String> {
    let flags = "-fsSL --proto =https --retry 2 --connect-timeout 20 --max-time 600";
    let args: Vec<_> = flags.split(' ').chain([url]).map(AsRef::as_ref).collect();
    run("curl", &args)
}

fn extract(archive: &Path, into: &Path, strip: bool) -> Result<(), String> {
    fs::create_dir_all(into).map_err(err)?;
    let zip = archive.extension().is_some_and(|e| e == "zip");
    // GNU tar does not read zip files; the tar of macOS and Windows does.
    if zip && cfg!(target_os = "linux") {
        let args = [
            "-q".as_ref(),
            archive.as_os_str(),
            "-d".as_ref(),
            into.as_os_str(),
        ];
        return run("unzip", &args).map(|_| ());
    }
    let mut args = vec![
        "-xf".as_ref(),
        archive.as_os_str(),
        "-C".as_ref(),
        into.as_os_str(),
    ];
    if strip {
        args.push("--strip-components=1".as_ref());
    }
    run("tar", &args).map(|_| ())
}

/// The first SHA-256 in a checksum file, for the line naming `file` when there are several.
pub fn checksum(text: &str, file: &str) -> Option<String> {
    let hex = |word: &&str| word.len() == 64 && word.bytes().all(|b| b.is_ascii_hexdigit());
    let named = text
        .lines()
        .find(|line| line.split_whitespace().any(|word| word == file));
    named
        .unwrap_or(text)
        .split_whitespace()
        .find(hex)
        .map(str::to_ascii_lowercase)
}

fn verified(url: &str, sums: &str, file: &str) -> Result<Vec<u8>, String> {
    let sums = String::from_utf8_lossy(&fetch(sums)?).into_owned();
    let expected = checksum(&sums, file).ok_or("No checksum published")?;
    let data = fetch(url)?;
    let actual: String = Sha256::digest(&data)
        .iter()
        .map(|b| format!("{b:02x}"))
        .collect();
    if actual != expected {
        return Err("The download does not match its checksum".into());
    }
    Ok(data)
}

fn deno(version: &str, into: &Path) -> Result<(), String> {
    let system = match std::env::consts::OS {
        "macos" => "apple-darwin",
        "windows" => "pc-windows-msvc",
        _ => "unknown-linux-gnu",
    };
    let file = format!("deno-{}-{system}.zip", std::env::consts::ARCH);
    let url = format!("https://dl.deno.land/release/v{version}/{file}");
    let data = verified(&url, &format!("{url}.sha256sum"), &file)?;
    let archive = into.join(&file);
    fs::write(&archive, data).map_err(err)?;
    extract(&archive, &into.join("bin"), false)?;
    fs::remove_file(archive).map_err(err)
}

fn node(version: &str, into: &Path) -> Result<(), String> {
    let (system, kind) = match std::env::consts::OS {
        "macos" => ("darwin", "tar.gz"),
        "windows" => ("win", "zip"),
        _ => ("linux", "tar.gz"),
    };
    let arch = if std::env::consts::ARCH == "aarch64" {
        "arm64"
    } else {
        "x64"
    };
    let file = format!("node-v{version}-{system}-{arch}.{kind}");
    let base = format!("https://nodejs.org/dist/v{version}");
    let data = verified(
        &format!("{base}/{file}"),
        &format!("{base}/SHASUMS256.txt"),
        &file,
    )?;
    let archive = into.join(&file);
    fs::write(&archive, data).map_err(err)?;
    extract(&archive, into, true)?;
    fs::remove_file(archive).map_err(err)
}

/// A package without dependencies from the npm registry, with a command that runs it.
fn npm(pin: &Pin, into: &Path) -> Result<(), String> {
    let (name, version) = (pin.tool.key(), &pin.version);
    let info = fetch(&format!("https://registry.npmjs.org/{name}/{version}"))?;
    let info: serde_json::Value = serde_json::from_slice(&info).map_err(err)?;
    let integrity = info["dist"]["integrity"]
        .as_str()
        .and_then(|i| i.strip_prefix("sha512-"))
        .ok_or("No checksum published")?;
    let data = fetch(&format!(
        "https://registry.npmjs.org/{name}/-/{name}-{version}.tgz"
    ))?;
    if STANDARD.encode(Sha512::digest(&data)) != integrity {
        return Err("The download does not match its checksum".into());
    }
    let archive = into.join("package.tgz");
    fs::write(&archive, data).map_err(err)?;
    extract(&archive, &into.join("package"), true)?;
    fs::remove_file(archive).map_err(err)?;
    shims(pin, into, &info["bin"])
}

/// `tsc` and `prettier`: scripts that run the package with the project's runtime (`BRISA_JS`).
fn shims(pin: &Pin, into: &Path, bins: &serde_json::Value) -> Result<(), String> {
    fs::create_dir_all(into.join("bin")).map_err(err)?;
    // The scripts name the folder the package will have after the rename.
    let package = folder(pin).join("package");
    for command in pin.tool.commands() {
        let entry = bins[*command]
            .as_str()
            .or_else(|| bins.as_str())
            .ok_or_else(|| format!("The package has no {command} command"))?;
        let file = package.join(entry.trim_start_matches("./"));
        let file = file.to_string_lossy();
        if cfg!(windows) {
            let text = format!("@node \"{file}\" %*\r\n");
            let target = into.join("bin").join(format!("{command}.cmd"));
            fs::write(target, text).map_err(err)?;
        } else {
            let file = file.replace('\'', "'\\''");
            let text = format!(
                "#!/bin/sh\ncase \"${{BRISA_JS##*/}}\" in deno) exec \"$BRISA_JS\" run -A '{file}' \"$@\" ;; esac\n\
                 exec \"${{BRISA_JS:-node}}\" '{file}' \"$@\"\n"
            );
            script(&into.join("bin").join(command), &text)?;
        }
    }
    Ok(())
}

pub fn script(path: &Path, text: &str) -> Result<(), String> {
    fs::write(path, text).map_err(err)?;
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        fs::set_permissions(path, fs::Permissions::from_mode(0o755)).map_err(err)?;
    }
    Ok(())
}

fn fill(pin: &Pin, into: &Path) -> Result<(), String> {
    match pin.tool {
        Tool::Deno => deno(&pin.version, into),
        Tool::Node => node(&pin.version, into),
        Tool::Typescript | Tool::Prettier => npm(pin, into),
    }?;
    // A release that lacks its program must not be kept.
    let first = pin.tool.commands()[0];
    let staged = into.join(bin(pin).strip_prefix(folder(pin)).map_err(err)?);
    let found = ["", ".exe", ".cmd"]
        .iter()
        .any(|ext| staged.join(format!("{first}{ext}")).is_file());
    found
        .then_some(())
        .ok_or_else(|| format!("The download has no {first} command"))
}

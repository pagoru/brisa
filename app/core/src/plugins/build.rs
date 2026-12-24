//! Builds the Rust half of the user's own plugins with their cargo. An installed plugin comes built.

use super::{Result, err, id, mine, write_all};
use serde::Serialize;
use serde_json::Value;
use std::{collections::BTreeMap, fs, path::Path, process::Stdio};
use tauri::AppHandle;
use tokio::{process::Command, sync::Mutex};

const TARGET: &str = "wasm32-wasip1";
/// The crate that plugins are written with, which comes with Brisa: `brisa-api = "1"` finds it here.
const CRATE: [(&str, &str); 8] = [
    ("Cargo.toml", include_str!("../../../brisa-api/Cargo.toml")),
    ("src/lib.rs", include_str!("../../../brisa-api/src/lib.rs")),
    ("src/api.rs", include_str!("../../../brisa-api/src/api.rs")),
    ("src/basics.rs", include_str!("../../../brisa-api/src/basics.rs")),
    ("src/host.rs", include_str!("../../../brisa-api/src/host.rs")),
    ("src/ui.rs", include_str!("../../../brisa-api/src/ui.rs")),
    ("macros/Cargo.toml", include_str!("../../../brisa-api/macros/Cargo.toml")),
    ("macros/src/lib.rs", include_str!("../../../brisa-api/macros/src/lib.rs")),
];
const CONFIG: &str = r#"# Written by Brisa, for the plugins in this folder.
[build]
target = "wasm32-wasip1"
target-dir = "target"

[patch.crates-io]
brisa-api = { path = ".cargo/brisa-api" }

[profile.release]
opt-level = 2
incremental = true
panic = "abort"
strip = "debuginfo"
"#;

#[derive(Serialize)]
#[serde(rename_all = "lowercase")]
pub enum Built {
    /// With what cargo warns about.
    Ready(String),
    /// What rustc says is wrong.
    Wrong(String),
    /// Rust is there, but it cannot build for plugins yet.
    Target,
    /// There is no cargo.
    Cargo,
}

fn prepare(folder: &Path) -> Result<()> {
    let files = CRATE.iter().map(|(path, text)| (format!(".cargo/brisa-api/{path}"), (*text).to_owned()));
    let files: BTreeMap<_, _> = files.chain([(".cargo/config.toml".into(), CONFIG.into())]).collect();
    write_all(folder, &files, false)
}

fn command(program: &str, folder: &Path) -> Command {
    let mut command = crate::spawn::command(program);
    command.current_dir(folder);
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        // No console window.
        command.creation_flags(0x0800_0000);
    }
    let mut command = Command::from(command);
    command.stdin(Stdio::null()).kill_on_drop(true);
    command
}

/// What cargo says, a message in each line: the texts of rustc, and the file that came out.
fn read(out: &str) -> (Vec<String>, Vec<String>, Option<String>) {
    let (mut errors, mut warnings, mut file) = (vec![], vec![], None);
    for it in out.lines().filter_map(|line| serde_json::from_str::<Value>(line).ok()) {
        let text = |value: &Value| value.as_str().unwrap_or_default().trim_end().to_owned();
        match it["reason"].as_str() {
            Some("compiler-message") => match it["message"]["level"].as_str() {
                Some("error") => errors.push(text(&it["message"]["rendered"])),
                // “2 warnings emitted” has no place in the code.
                Some("warning") if it["message"]["spans"].as_array().is_some_and(|spans| !spans.is_empty()) => warnings.push(text(&it["message"]["rendered"])),
                _ => {}
            },
            Some("compiler-artifact") => {
                let files = it["filenames"].as_array().into_iter().flatten().filter_map(Value::as_str);
                file = files.filter(|name| name.ends_with(".wasm")).last().map(str::to_owned).or(file);
            }
            _ => {}
        }
    }
    (errors, warnings, file)
}

#[tauri::command]
pub async fn plugin_core_build(plugin: String, app: AppHandle) -> Result<Built> {
    /// Cargo would wait by itself, but only once it started.
    static ONE: Mutex<()> = Mutex::const_new(());
    let _one = ONE.lock().await;
    let folder = mine()?;
    let code = folder.join(id(&plugin)?).join("core");
    let to = super::wasm::built(&app, &plugin, true)?;
    fs::create_dir_all(to.parent().unwrap()).map_err(err)?;
    if !code.join("Cargo.toml").is_file() {
        let ready = folder.join(&plugin).join("core.wasm");
        fs::copy(&ready, &to).map_err(|_| format!("There is no {plugin}/core/Cargo.toml"))?;
        return Ok(Built::Ready(String::new()));
    }
    prepare(&folder)?;
    let output = command("cargo", &code).args(["build", "--release", "--target", TARGET, "--message-format=json"]).output().await;
    let output = match output {
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(Built::Cargo),
        output => output.map_err(err)?,
    };
    let (errors, warnings, file) = read(&String::from_utf8_lossy(&output.stdout));
    let said = String::from_utf8_lossy(&output.stderr);
    if !output.status.success() {
        let all = errors.join("\n\n");
        if all.contains("target may not be installed") || said.contains("target may not be installed") {
            return Ok(Built::Target);
        }
        return Ok(Built::Wrong(if all.is_empty() { said.trim().to_owned() } else { all }));
    }
    let file = file.ok_or("Its Cargo.toml needs [lib] with crate-type = [\"cdylib\"]")?;
    fs::copy(&file, &to).map_err(|e| format!("{file}: {e}"))?;
    Ok(Built::Ready(warnings.join("\n\n")))
}

/// Adds what Rust needs to build plugins, with the user's rustup.
#[tauri::command]
pub async fn plugin_core_prepare() -> Result<()> {
    let output = command("rustup", &mine()?).args(["target", "add", TARGET]).output().await;
    let output = output.map_err(|_| format!("There is no rustup. Add the target {TARGET} to your Rust"))?;
    if output.status.success() { Ok(()) } else { Err(String::from_utf8_lossy(&output.stderr).trim().to_owned()) }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_what_cargo_says() {
        let out = r#"{"reason":"compiler-message","message":{"level":"warning","rendered":"unused\n","spans":[{}]}}
{"reason":"compiler-message","message":{"level":"warning","rendered":"1 warning emitted","spans":[]}}
{"reason":"compiler-artifact","filenames":["/t/libx.rlib"]}
{"reason":"compiler-artifact","filenames":["/t/x.wasm"]}
{"reason":"build-finished","success":true}"#;
        assert_eq!(read(out), (vec![], vec!["unused".into()], Some("/t/x.wasm".into())));
    }
}

//! Running a GitHub workflow on this computer, with `act` and Docker.

use std::{fs, path::Path};

const SCRIPT: &str = include_str!("run_workflow.sh");

fn quote(text: &str) -> String {
    if cfg!(windows) {
        format!("'{}'", text.replace('\'', "''"))
    } else {
        format!("'{}'", text.replace('\'', r"'\''"))
    }
}

/// The line to type into a terminal at the project's root, for the workflow at `path` inside it.
#[tauri::command]
pub fn workflow_command(path: String) -> Result<String, String> {
    // Control characters would be typed into the shell as keystrokes.
    if path.chars().any(char::is_control) {
        return Err("The file name has characters a terminal cannot take".into());
    }
    // PowerShell has no `sh`: act runs by itself there, without a pass or fail mark.
    if cfg!(windows) {
        return Ok(format!("act -W {}", quote(&path)));
    }
    command(&crate::toolchain::cache().join(".shell"), &path)
}

fn command(dir: &Path, path: &str) -> Result<String, String> {
    let script = dir.join("run-workflow.sh");
    fs::create_dir_all(dir)
        .and_then(|_| fs::write(&script, SCRIPT))
        .map_err(|e| e.to_string())?;
    let script = quote(&script.to_string_lossy());
    Ok(format!("sh {script} {}", quote(path)))
}

#[cfg(all(test, unix))]
mod tests {
    use super::*;
    use std::{
        os::unix::fs::PermissionsExt,
        process::Command,
        sync::atomic::{AtomicUsize, Ordering},
    };

    /// Runs the typed line with stand-ins for `act` and `docker` as the only commands.
    fn run(tools: &[(&str, &str)]) -> String {
        static RUNS: AtomicUsize = AtomicUsize::new(0);
        let run = RUNS.fetch_add(1, Ordering::Relaxed);
        let dir = std::env::temp_dir().join(format!("brisa-workflow-{}-{run}", std::process::id()));
        let bin = dir.join("it's bin");
        fs::create_dir_all(&bin).unwrap();
        for (name, body) in tools {
            let file = bin.join(name);
            fs::write(&file, format!("#!/bin/sh\n{body}\n")).unwrap();
            fs::set_permissions(&file, fs::Permissions::from_mode(0o755)).unwrap();
        }
        let line = command(&bin, ".github/workflows/o'clock.yml").unwrap();
        let out = Command::new("/bin/sh")
            .args(["-c", &line.replacen("sh ", "/bin/sh ", 1)])
            .env("PATH", &bin)
            .output()
            .unwrap();
        fs::remove_dir_all(dir).unwrap();
        String::from_utf8(out.stdout).unwrap()
    }

    #[test]
    fn says_what_is_missing() {
        assert!(run(&[]).contains("act is not installed"));
        assert!(run(&[("act", "exit 0")]).contains("Docker is not installed"));
        let stopped = run(&[("act", "exit 0"), ("docker", "exit 1")]);
        assert!(stopped.contains("Docker is not running"));
        assert!(stopped.ends_with("\x1b]7770;fail\x07"));
    }

    #[test]
    fn marks_how_act_ended() {
        let passed = run(&[("act", "echo \"$2\""), ("docker", "exit 0")]);
        assert!(passed.contains(".github/workflows/o'clock.yml"));
        assert!(passed.ends_with("\x1b]7770;pass\x07"));
        let failed = run(&[("act", "exit 2"), ("docker", "exit 0")]);
        assert!(failed.ends_with("\x1b]7770;fail\x07"));
    }
}

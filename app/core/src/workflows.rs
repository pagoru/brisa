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
/// With `jobs`, only those jobs run.
#[tauri::command(async)]
pub fn workflow_command(path: String, jobs: Option<Vec<String>>) -> Result<String, String> {
    let jobs = jobs.unwrap_or_default();
    // Control characters would be typed into the shell as keystrokes.
    if path
        .chars()
        .chain(jobs.iter().flat_map(|j| j.chars()))
        .any(char::is_control)
    {
        return Err("The file name has characters a terminal cannot take".into());
    }
    // PowerShell has no `sh`: act runs by itself there, without a pass or fail mark.
    if cfg!(windows) {
        let only: String = jobs.iter().map(|j| format!(" -j {}", quote(j))).collect();
        return Ok(format!("act -W {}{only}", quote(&path)));
    }
    command(&crate::toolchain::cache().join(".shell"), &path, &jobs)
}

fn command(dir: &Path, path: &str, jobs: &[String]) -> Result<String, String> {
    let script = dir.join("run-workflow.sh");
    fs::create_dir_all(dir)
        .and_then(|_| fs::write(&script, SCRIPT))
        .map_err(|e| e.to_string())?;
    let script = quote(&script.to_string_lossy());
    let only: String = jobs.iter().map(|j| format!(" -j {}", quote(j))).collect();
    Ok(format!("sh {script} {}{only}", quote(path)))
}

#[cfg(all(test, unix))]
mod tests {
    use super::*;
    use std::{
        io::Write,
        os::unix::fs::PermissionsExt,
        process::{Command, Stdio},
        sync::atomic::{AtomicUsize, Ordering},
    };

    /// Runs the typed line with stand-ins as the only commands, answering its question with `input`.
    fn run_on(os: &str, input: &str, tools: &[(&str, &str)]) -> String {
        static RUNS: AtomicUsize = AtomicUsize::new(0);
        let run = RUNS.fetch_add(1, Ordering::Relaxed);
        let dir = std::env::temp_dir().join(format!("brisa-workflow-{}-{run}", std::process::id()));
        let bin = dir.join("it's bin");
        fs::create_dir_all(&bin).unwrap();
        let uname = format!("echo {os}");
        for (name, body) in tools.iter().chain(&[("uname", uname.as_str())]) {
            let file = bin.join(name);
            fs::write(&file, format!("#!/bin/sh\n{body}\n")).unwrap();
            fs::set_permissions(&file, fs::Permissions::from_mode(0o755)).unwrap();
        }
        let line = command(&bin, ".github/workflows/o'clock.yml", &[]).unwrap();
        let mut child = Command::new("/bin/sh")
            .args(["-c", &line.replacen("sh ", "/bin/sh ", 1)])
            .env("PATH", &bin)
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .spawn()
            .unwrap();
        // The script may end without reading, which closes the pipe first.
        let _ = child.stdin.take().unwrap().write_all(input.as_bytes());
        let out = child.wait_with_output().unwrap();
        fs::remove_dir_all(dir).unwrap();
        String::from_utf8(out.stdout).unwrap()
    }

    fn run(tools: &[(&str, &str)]) -> String {
        run_on("Linux", "", tools)
    }

    #[test]
    fn says_what_is_missing() {
        let missing = run(&[]);
        assert!(missing.contains("sudo bash -s -- -b /usr/local/bin"));
        assert!(missing.contains("Nothing was installed"));
        assert!(run(&[("act", "exit 0")]).contains("Docker is not installed"));
        let stopped = run(&[("act", "exit 0"), ("docker", "exit 1")]);
        assert!(stopped.contains("systemctl enable --now docker"));
        assert!(stopped.ends_with("\x1b]7770;fail\x07"));
        let denied = "echo 'permission denied on the socket' >&2; exit 1";
        assert!(run(&[("act", "exit 0"), ("docker", denied)]).contains("usermod -aG docker"));
    }

    #[test]
    fn installs_act_only_after_a_yes() {
        let brew = ("brew", "echo \"ran brew $*\"");
        assert!(!run_on("Darwin", "\n", &[brew]).contains("ran brew"));
        let agreed = run_on("Darwin", "y\n", &[brew]);
        assert!(agreed.contains("ran brew install act"));
        assert!(agreed.contains("act is still not installed"));
    }

    #[test]
    fn marks_how_act_ended() {
        let passed = run(&[("act", "echo \"$2\""), ("docker", "exit 0")]);
        assert!(passed.contains(".github/workflows/o'clock.yml"));
        assert!(passed.ends_with("\x1b]7770;pass\x07"));
        let failed = run(&[("act", "exit 2"), ("docker", "exit 0")]);
        assert!(failed.ends_with("\x1b]7770;fail\x07"));
    }

    #[test]
    fn limits_a_run_to_some_jobs() {
        let dir = std::env::temp_dir().join(format!("brisa-workflow-jobs-{}", std::process::id()));
        let line = command(&dir, "a.yml", &["build".into(), "it's".into()]).unwrap();
        assert!(line.ends_with("'a.yml' -j 'build' -j 'it'\\''s'"));
        fs::remove_dir_all(dir).unwrap();
    }
}

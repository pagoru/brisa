//! Running git. Reads take no optional locks; writes never wait for a terminal or an editor.

use std::{
    io::Write as _,
    path::Path,
    process::{Command, Stdio},
};

/// Goes before a command that runs by itself, such as the automatic fetch: hooks are for what the user does.
pub const NO_HOOKS: [&str; 2] = ["-c", "core.hooksPath=/dev/null"];

/// For every read. Checking signatures would run another program, and its output would be in the way.
const READ: [&str; 3] = ["--no-optional-locks", "-c", "log.showSignature=false"];

/// A git command in the project, once the project may run git. See [`super::trust`].
fn command(root: &str) -> Result<Command, String> {
    super::trust::check(root)?;
    Ok(unchecked(root))
}

/// Without that check. Only for what makes it.
pub fn unchecked(root: &str) -> Command {
    let mut command = crate::spawn::command("git");
    command
        .args(["-C", root])
        // Git finds the changed files itself, also where the project's own settings name a program for it.
        .args(["-c", "core.fsmonitor=false"])
        // Nothing here can answer a prompt, so fail instead of hanging.
        .env("GIT_TERMINAL_PROMPT", "0")
        .env("GIT_EDITOR", "true")
        .stdin(Stdio::null());
    command
}

/// The output of a read-only command, or `None` when git fails.
pub fn git(root: &str, args: &[&str]) -> Option<String> {
    read(root, args).ok()
}

pub fn read(root: &str, args: &[&str]) -> Result<String, String> {
    // No optional locks: refreshing the index would wake the file watcher, which asks again.
    finish(
        command(root)?
            .args(READ)
            .args(args)
            .output()
            .map_err(|e| e.to_string())?,
    )
}

/// The raw output of a read-only command that may also exit with `accept`.
pub fn bytes(root: &str, args: &[&str], accept: i32) -> Result<Vec<u8>, String> {
    let output = command(root)?
        .args(READ)
        .args(args)
        .output()
        .map_err(|e| e.to_string())?;
    if output.status.success() || output.status.code() == Some(accept) {
        return Ok(output.stdout);
    }
    Err(String::from_utf8_lossy(&output.stderr).trim().to_owned())
}

/// The raw output of a read-only command that is told what to read on its standard input.
pub fn bytes_with(root: &str, args: &[&str], input: Vec<u8>) -> Result<Vec<u8>, String> {
    let mut child = command(root)?
        .args(args)
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .map_err(|e| e.to_string())?;
    // Apart, since git answers while it is still being asked, and both pipes can fill up.
    let stdin = child.stdin.take();
    let asking = std::thread::spawn(move || stdin.map(|mut stdin| stdin.write_all(&input)));
    let output = child.wait_with_output().map_err(|e| e.to_string())?;
    let _ = asking.join();
    if output.status.success() {
        return Ok(output.stdout);
    }
    Err(String::from_utf8_lossy(&output.stderr).trim().to_owned())
}

/// A command that changes the repository, with everything it said.
pub fn full(root: &str, args: &[&str], envs: &[(&str, &str)]) -> Result<String, String> {
    let mut command = command(root)?;
    // Hooks run with the project's pinned versions.
    crate::toolchain::apply(&mut command, Path::new(root));
    let output = command
        .args(args)
        .envs(envs.iter().copied())
        .output()
        .map_err(|e| e.to_string())?;
    let said = format!(
        "{}\n{}",
        String::from_utf8_lossy(&output.stderr).trim(),
        String::from_utf8_lossy(&output.stdout).trim()
    );
    let said = said.trim().to_owned();
    if output.status.success() {
        Ok(said)
    } else {
        Err(said)
    }
}

/// A command that changes the repository, with `input` on its standard input.
pub fn change(root: &str, args: &[&str], input: Option<&str>) -> Result<String, String> {
    change_in(root, args, input.map(str::as_bytes), None)
}

/// Like [`change`], on another index file when one is given.
pub fn change_in(
    root: &str,
    args: &[&str],
    input: Option<&[u8]>,
    index: Option<&Path>,
) -> Result<String, String> {
    let mut command = command(root)?;
    command.args(args);
    crate::toolchain::apply(&mut command, Path::new(root));
    if let Some(index) = index {
        command.env("GIT_INDEX_FILE", index);
    }
    if input.is_some() {
        command.stdin(Stdio::piped());
    }
    let mut child = command
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .map_err(|e| e.to_string())?;
    if let (Some(input), Some(mut stdin)) = (input, child.stdin.take()) {
        // A command that fails early closes the pipe; its own message says why.
        let _ = stdin.write_all(input);
    }
    finish(child.wait_with_output().map_err(|e| e.to_string())?)
}

fn finish(output: std::process::Output) -> Result<String, String> {
    let stdout = String::from_utf8_lossy(&output.stdout).into_owned();
    if output.status.success() {
        return Ok(stdout);
    }
    // Hooks and some commands explain themselves on standard output.
    let stderr = String::from_utf8_lossy(&output.stderr);
    Err(format!("{}\n{}", stderr.trim(), stdout.trim())
        .trim()
        .to_owned())
}

/// Runs blocking work (network, hooks) off the async threads.
pub async fn blocking<T: Send + 'static>(
    work: impl FnOnce() -> Result<T, String> + Send + 'static,
) -> Result<T, String> {
    tauri::async_runtime::spawn_blocking(work)
        .await
        .map_err(|e| e.to_string())?
}

pub async fn write(root: String, args: Vec<String>) -> Result<(), String> {
    blocking(move || {
        let args: Vec<&str> = args.iter().map(String::as_str).collect();
        change(&root, &args, None).map(|_| ())
    })
    .await
}

/// A branch or commit name from the UI. Never empty, never read as an option.
pub fn name(value: String) -> Result<String, String> {
    if value.is_empty() || value.starts_with('-') {
        return Err(format!("Invalid name: \"{value}\""));
    }
    Ok(value)
}

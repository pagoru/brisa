//! Running git. Reads take no optional locks; writes never wait for a terminal or an editor.

use std::{
    io::Write as _,
    process::{Command, Stdio},
};

fn command(root: &str) -> Command {
    let mut command = Command::new("git");
    command
        .args(["-C", root])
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
        command(root)
            .arg("--no-optional-locks")
            .args(args)
            .output()
            .map_err(|e| e.to_string())?,
    )
}

/// A command that changes the repository, with `input` on its standard input.
pub fn change(root: &str, args: &[&str], input: Option<&str>) -> Result<String, String> {
    let mut command = command(root);
    command.args(args);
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
        let _ = stdin.write_all(input.as_bytes());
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

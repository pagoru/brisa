//! Formats text with the project's pinned Prettier.

use crate::toolchain::{self, Tool};
use std::{io::Write, path::Path, process::Stdio};

/// The formatted text. `None` when nothing can format it: Prettier is not pinned in `brisa.json`,
/// or it has no parser for the file. Any other failure is an error that says why.
#[tauri::command]
pub async fn format_text(
    root: String,
    path: String,
    text: String,
) -> Result<Option<String>, String> {
    tauri::async_runtime::spawn_blocking(move || run(&root, &path, &text))
        .await
        .map_err(|e| e.to_string())?
}

fn run(root: &str, path: &str, text: &str) -> Result<Option<String>, String> {
    let root = Path::new(root);
    let Some((version, folder)) = toolchain::installed(root, Tool::Prettier)? else {
        return Ok(None);
    };
    let program = folder.join("bin").join(format!(
        "prettier{}",
        if cfg!(windows) { ".cmd" } else { "" }
    ));
    let mut command = crate::spawn::command(&program);
    // The pinned Deno or Node runs the package, not whatever is on the PATH.
    toolchain::apply(&mut command, root);
    let mut child = command
        .args(["--stdin-filepath", path])
        .current_dir(root)
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .map_err(|e| format!("Could not start Prettier {version}: {e}"))?;
    let mut stdin = child.stdin.take().ok_or("No input for Prettier")?;
    let input = text.to_owned();
    // Written on its own thread: a large file fills the pipe before Prettier reads it all.
    let writer = std::thread::spawn(move || {
        let _ = stdin.write_all(input.as_bytes());
    });
    let output = child.wait_with_output().map_err(|e| e.to_string())?;
    let _ = writer.join();
    if output.status.success() {
        return String::from_utf8(output.stdout)
            .map(Some)
            .map_err(|_| "Prettier returned text that is not UTF-8".into());
    }
    let why = String::from_utf8_lossy(&output.stderr);
    if why.contains("No parser could be inferred") {
        return Ok(None);
    }
    let why = why.trim();
    Err(if why.is_empty() {
        format!("Prettier {version} failed")
    } else {
        format!("Prettier {version}: {why}")
    })
}

//! Signing in to GitHub through the `gh` command: status, browser login and logout.
//! Brisa stores no tokens; `gh` keeps them in the system keychain.
use std::{
    io::{BufRead, BufReader, Write},
    process::{Child, Stdio},
    sync::Mutex,
    time::Duration,
};
use tauri::{AppHandle, Emitter, State};

type Result<T> = std::result::Result<T, String>;

const CANDIDATES: [&str; 3] = ["gh", "/opt/homebrew/bin/gh", "/usr/local/bin/gh"];

/// The login being waited for, so a second one or Cancel can stop it.
#[derive(Default)]
pub struct Login(Mutex<Option<Child>>);

#[derive(serde::Serialize)]
pub struct Status {
    installed: bool,
    version: String,
    login: Option<String>,
}

/// The first `gh` that runs, with its version.
fn find() -> Option<(&'static str, String)> {
    CANDIDATES.into_iter().find_map(|program| {
        let out = crate::spawn::command(program).arg("--version").output().ok()?;
        let text = String::from_utf8_lossy(&out.stdout);
        let version = text.split_whitespace().nth(2).unwrap_or_default().to_owned();
        Some((program, version))
    })
}

/// The `gh` that runs, if any.
pub fn program() -> Option<&'static str> {
    static FOUND: std::sync::OnceLock<&str> = std::sync::OnceLock::new();
    if let Some(found) = FOUND.get() {
        return Some(found);
    }
    find().map(|(program, _)| *FOUND.get_or_init(|| program))
}

#[tauri::command]
pub async fn github_status() -> Status {
    tokio::task::spawn_blocking(|| match find() {
        None => Status { installed: false, version: String::new(), login: None },
        Some((_, version)) => Status {
            installed: true,
            version,
            login: crate::sync_github::gh(&["api", "user", "--jq", ".login"]).ok().filter(|l| !l.is_empty()),
        },
    })
    .await
    .unwrap_or(Status { installed: false, version: String::new(), login: None })
}

/// The one-time code in gh's output, such as `A1B2-C3D4`.
pub fn code_in(line: &str) -> Option<String> {
    line.split_whitespace()
        .map(|w| w.trim_matches(|c: char| !c.is_ascii_alphanumeric() && c != '-'))
        .find(|w| {
            w.len() == 9
                && w.as_bytes()[4] == b'-'
                && w.chars().enumerate().all(|(i, c)| i == 4 || c.is_ascii_uppercase() || c.is_ascii_digit())
        })
        .map(str::to_owned)
}

fn stop(login: &Login) {
    if let Some(mut child) = login.0.lock().unwrap().take() {
        let _ = child.kill();
        let _ = child.wait();
    }
}

/// Starts `gh auth login --web`, which opens the browser. Returns the one-time code to type there;
/// the `github-login` event says how it ended (`""` for success, else the message).
#[tauri::command]
pub async fn github_login(app: AppHandle, login: State<'_, Login>) -> Result<String> {
    stop(&login);
    let (program, _) = find().ok_or("The GitHub CLI (gh) is not installed")?;
    let mut child = crate::spawn::command(program)
        .args(["auth", "login", "--web", "--hostname", "github.com", "--git-protocol", "https", "--skip-ssh-key"])
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .map_err(|e| e.to_string())?;
    // "Press Enter to open github.com in your browser"
    if let Some(mut stdin) = child.stdin.take() {
        let _ = stdin.write_all(b"\n");
    }
    let stderr = child.stderr.take().ok_or("No output from gh")?;
    login.0.lock().unwrap().replace(child);
    let (tx, rx) = std::sync::mpsc::channel();
    let done = app.clone();
    std::thread::spawn(move || {
        let mut tail = String::new();
        let mut sent = false;
        for line in BufReader::new(stderr).lines().map_while(std::result::Result::ok) {
            if !sent && let Some(code) = code_in(&line) {
                sent = true;
                let _ = tx.send(code);
            }
            tail = line;
        }
        // The stream ends when gh exits. Say how it went.
        let ok = crate::sync_github::gh(&["api", "user", "--jq", ".login"]).is_ok();
        let _ = done.emit("github-login", if ok { String::new() } else { tail });
    });
    rx.recv_timeout(Duration::from_secs(20)).map_err(|_| {
        stop(&login);
        "gh did not show a code. Run `gh auth login` in a terminal.".to_owned()
    })
}

#[tauri::command]
pub async fn github_login_cancel(login: State<'_, Login>) -> Result<()> {
    stop(&login);
    Ok(())
}

#[tauri::command]
pub async fn github_logout() -> Result<()> {
    tokio::task::spawn_blocking(|| {
        crate::sync_github::gh(&["auth", "logout", "--hostname", "github.com"]).map(|_| ())
    })
    .await
    .map_err(|e| e.to_string())?
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn finds_the_code() {
        assert_eq!(code_in("! First copy your one-time code: A1B2-C3D4").as_deref(), Some("A1B2-C3D4"));
        assert_eq!(code_in("Press Enter to open github.com in your browser..."), None);
        assert_eq!(code_in("a1b2-c3d4"), None);
    }
}

//! The optional GitHub conveniences of settings sync, through the user's `gh` login.

use std::process::Stdio;

const NAME: &str = "brisa-settings";

type Result<T> = std::result::Result<T, String>;

/// Apps started from the Dock do not get the shell's PATH, so Homebrew's folders are tried too.
pub fn gh(args: &[&str]) -> Result<String> {
    gh_in(None, args)
}

/// Like `gh`, run inside `dir`, so that it finds the repository of that folder.
pub fn gh_in(dir: Option<&str>, args: &[&str]) -> Result<String> {
    for program in ["gh", "/opt/homebrew/bin/gh", "/usr/local/bin/gh"] {
        let mut command = crate::spawn::command(program);
        if let Some(dir) = dir {
            command.current_dir(dir);
        }
        let output = command
            .args(args)
            .env("GH_PROMPT_DISABLED", "1")
            .stdin(Stdio::null())
            .output();
        let output = match output {
            Ok(output) => output,
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => continue,
            Err(e) => return Err(format!("gh: {e}")),
        };
        if output.status.success() {
            return Ok(String::from_utf8_lossy(&output.stdout).trim().to_owned());
        }
        return Err(String::from_utf8_lossy(&output.stderr).trim().to_owned());
    }
    Err("The GitHub CLI (gh) is not installed. Create a private repository on GitHub and paste its address.".into())
}

fn view(repository: &str, field: &str) -> Result<String> {
    let query = format!(".{field}");
    gh(&["repo", "view", repository, "--json", field, "-q", &query])
}

/// `PUBLIC`, `PRIVATE` or `INTERNAL`; `None` when it cannot be checked.
#[tauri::command]
pub async fn sync_visibility(address: String) -> Option<String> {
    if address.starts_with('-') || !address.contains("github.com") {
        return None;
    }
    view(&address, "visibility").ok()
}

#[derive(serde::Serialize)]
pub struct Made {
    address: String,
    visibility: String,
}

/// Creates the user's private `brisa-settings`, or finds the one made on another computer.
#[tauri::command]
pub async fn sync_create_repository() -> Result<Made> {
    let created = gh(&["repo", "create", NAME, "--private"]);
    let visibility = match (view(NAME, "visibility"), created) {
        (Ok(visibility), _) => visibility,
        (Err(_), Err(e)) | (Err(e), Ok(_)) => return Err(e),
    };
    let address = clone_address(NAME)?;
    Ok(Made {
        address,
        visibility,
    })
}

/// The address to clone `repository` with: SSH when `gh` is set to use it, else HTTPS.
pub fn clone_address(repository: &str) -> Result<String> {
    let ssh = gh(&["config", "get", "git_protocol"]).is_ok_and(|protocol| protocol == "ssh");
    if ssh {
        view(repository, "sshUrl")
    } else {
        Ok(format!("{}.git", view(repository, "url")?))
    }
}

/// Creates `name` under the signed-in account, or finds it when it exists already, and returns
/// its address. Nothing is pushed.
#[tauri::command]
pub async fn github_create_repo(name: String, private: bool) -> Result<String> {
    if name.is_empty() || name.starts_with('-') || name.contains('/') {
        return Err(format!("\"{name}\" cannot be a repository name"));
    }
    crate::git::run::blocking(move || {
        let visibility = if private { "--private" } else { "--public" };
        gh(&["repo", "create", &name, visibility])?;
        clone_address(&name)
    })
    .await
}

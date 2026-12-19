//! Making projects: cloning a repository and listing the user's GitHub repositories. See
//! docs/new-project.md. Sign-in is the user's own (`gh`, credential helper, SSH key).

use crate::{git::run::blocking, sync::check_address, sync_github::gh};
use std::{fs, path::Path, process::Stdio};

type Result<T> = std::result::Result<T, String>;

#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Repo {
    name_with_owner: String,
    owner: String,
    description: String,
    is_private: bool,
    url: String,
    pushed_at: String,
}

/// Every repository the signed-in `gh` account can access (own, collaborator and organization
/// ones), most recently pushed first.
#[tauri::command]
pub async fn github_repos() -> Result<Vec<Repo>> {
    blocking(|| {
        let pick = ".[] | {nameWithOwner: .full_name, owner: .owner.login, description, isPrivate: .private, url: .html_url, pushedAt: .pushed_at}";
        let text = gh(&[
            "api",
            "--paginate",
            "user/repos?affiliation=owner,collaborator,organization_member&sort=pushed&per_page=100",
            "--jq",
            pick,
        ])?;
        let mut found: Vec<serde_json::Value> = text
            .lines()
            .filter(|line| !line.trim().is_empty())
            .map(|line| serde_json::from_str(line).map_err(|e| e.to_string()))
            .collect::<Result<_>>()?;
        let text = |v: &serde_json::Value, key: &str| v[key].as_str().unwrap_or_default().to_owned();
        found.sort_by_key(|v| std::cmp::Reverse(text(v, "pushedAt")));
        Ok(found
            .iter()
            .map(|v| Repo {
                name_with_owner: text(v, "nameWithOwner"),
                owner: text(v, "owner"),
                description: text(v, "description"),
                is_private: v["isPrivate"].as_bool().unwrap_or(false),
                url: text(v, "url"),
                pushed_at: text(v, "pushedAt"),
            })
            .collect())
    })
    .await
}

/// `owner/name` becomes a GitHub address; anything else must be a valid HTTPS or SSH address.
pub fn address_of(input: &str) -> Result<String> {
    let input = input.trim();
    let word = |s: &str| {
        !s.is_empty()
            && s.chars()
                .all(|c| c.is_ascii_alphanumeric() || "._-".contains(c))
    };
    if let Some((owner, name)) = input.split_once('/')
        && word(owner)
        && word(name)
    {
        return Ok(format!("https://github.com/{owner}/{name}.git"));
    }
    check_address(input)?;
    Ok(input.to_owned())
}

fn check_name(name: &str) -> Result<()> {
    if name.is_empty() || name.starts_with('.') || name.contains(['/', '\\', '\0']) {
        return Err(format!("\"{name}\" cannot be a folder name"));
    }
    Ok(())
}

/// Clones into `parent/name`, which must not exist or must be empty. Returns the folder.
#[tauri::command]
pub async fn project_clone(address: String, parent: String, name: String) -> Result<String> {
    check_name(&name)?;
    let address = address_of(&address)?;
    blocking(move || {
        let target = Path::new(&parent).join(&name);
        if target.is_file() || fs::read_dir(&target).is_ok_and(|mut d| d.next().is_some()) {
            return Err(format!(
                "{} already exists and is not empty",
                target.display()
            ));
        }
        let output = crate::spawn::command("git")
            .args(["clone", "--quiet", "--", &address])
            .arg(&target)
            .env("GIT_TERMINAL_PROMPT", "0")
            .env("GCM_INTERACTIVE", "never")
            .env("GIT_ALLOW_PROTOCOL", "https:ssh:file")
            .stdin(Stdio::null())
            .output()
            .map_err(|e| format!("git: {e}"))?;
        if !output.status.success() {
            return Err(String::from_utf8_lossy(&output.stderr).trim().to_owned());
        }
        Ok(target.to_string_lossy().into_owned())
    })
    .await
}

/// Creates `parent/name` (new or empty) with a starter template, and `git init` unless told not to. Returns the folder.
#[tauri::command]
pub async fn project_create(parent: String, name: String, template: String, git_init: bool) -> Result<String> {
    check_name(&name)?;
    blocking(move || {
        let target = Path::new(&parent).join(&name);
        if target.is_file() || fs::read_dir(&target).is_ok_and(|mut d| d.next().is_some()) {
            return Err(format!("{} already exists and is not empty", target.display()));
        }
        fs::create_dir_all(&target).map_err(|e| e.to_string())?;
        crate::templates::write(&target, &template)?;
        let root = target.to_string_lossy().into_owned();
        if git_init {
            crate::git::run::change(&root, &["init", "--quiet"], None)?;
        }
        Ok(root)
    })
    .await
}

/// `git init` in a folder that is not a repository yet.
#[tauri::command]
pub async fn project_git_init(root: String) -> Result<()> {
    crate::git::run::write(root, vec!["init".into(), "--quiet".into()]).await
}

/// Adds `origin` to the project, running `git init` first when it is not a repository yet.
#[tauri::command]
pub async fn git_add_origin(root: String, address: String) -> Result<()> {
    let address = address_of(&address)?;
    blocking(move || {
        use crate::git::run::{change, git};
        if git(&root, &["rev-parse", "--git-dir"]).is_none() {
            change(&root, &["init", "--quiet"], None)?;
        }
        if git(&root, &["config", "--get", "remote.origin.url"]).is_some() {
            return Err("This project already has an origin".into());
        }
        change(&root, &["remote", "add", "origin", &address], None).map(|_| ())
    })
    .await
}

/// The `origin` address of each folder, in order; `None` where there is none.
#[tauri::command]
pub async fn project_origins(paths: Vec<String>) -> Vec<Option<String>> {
    let work = move || {
        paths
            .iter()
            .map(|path| {
                crate::git::run::git(path, &["config", "--get", "remote.origin.url"])
                    .map(|url| url.trim().to_owned())
                    .filter(|url| !url.is_empty())
            })
            .collect()
    };
    tauri::async_runtime::spawn_blocking(work)
        .await
        .unwrap_or_default()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn short_names_become_github_addresses() {
        assert_eq!(
            address_of("pagoru/brisa").unwrap(),
            "https://github.com/pagoru/brisa.git"
        );
        assert_eq!(
            address_of("https://github.com/a/b").unwrap(),
            "https://github.com/a/b"
        );
        assert!(address_of("--upload-pack=x").is_err());
        assert!(address_of("a/b c").is_err());
    }

    #[test]
    fn folder_names_stay_inside_the_parent() {
        assert!(check_name("brisa").is_ok());
        assert!(check_name("..").is_err());
        assert!(check_name("a/b").is_err());
    }
}

//! What the chat asks GitHub, through the user's `gh`. A trait, so that tests can stand in for it.

use crate::sync_github::gh;
use serde_json::Value;

type Result<T> = std::result::Result<T, String>;

/// Says that a repository carries chats, also to somebody who was invited and cannot look inside yet.
pub const ABOUT: &str = "Encrypted chats of Brisa";
pub const NAME: &str = "brisa-chat";

#[derive(Clone, Debug, PartialEq)]
pub struct Invitation {
    pub id: u64,
    pub repo: String,
    pub by: String,
}

pub struct Info {
    pub name: String,
    pub private: bool,
    /// Whether this account can invite people to it.
    pub admin: bool,
}

pub trait Hub: Send + Sync {
    fn login(&self) -> Result<String>;
    fn info(&self, repo: &str) -> Result<Info>;
    /// The user's private `brisa-chat`, made when there is none.
    fn create(&self) -> Result<String>;
    fn describe(&self, repo: &str) -> Result<()>;
    fn invite(&self, repo: &str, login: &str) -> Result<()>;
    /// Takes back the invitation and the access.
    fn remove(&self, repo: &str, login: &str) -> Result<()>;
    /// Repositories with chats that this account was invited to.
    fn invitations(&self) -> Result<Vec<Invitation>>;
    fn answer(&self, id: u64, accept: bool) -> Result<()>;
    /// Repositories with chats that this account can already read.
    fn repos(&self) -> Result<Vec<String>>;
    /// The accounts that pushed this commit to the branch, or with `None` who changed the branch last.
    fn pushers(&self, repo: &str, branch: &str, commit: Option<&str>) -> Result<Vec<String>>;
    fn url(&self, repo: &str) -> String;
    fn auth(&self) -> Vec<String>;
}

pub struct Github;

/// `owner/name`, and nothing that would make another address of it.
pub fn is_repo(name: &str) -> bool {
    let part = |p: &str| !p.is_empty() && !p.starts_with(['.', '-']) && p.chars().all(|c| c.is_ascii_alphanumeric() || "-_.".contains(c));
    name.split_once('/').is_some_and(|(owner, name)| part(owner) && part(name))
}

pub fn is_login(login: &str) -> bool {
    !login.is_empty() && login.len() <= 39 && !login.starts_with('-') && login.chars().all(|c| c.is_ascii_alphanumeric() || "-_".contains(c))
}

fn api(args: &[&str]) -> Result<Value> {
    let text = gh(&[&["api"], args].concat())?;
    if text.is_empty() { Ok(Value::Null) } else { serde_json::from_str(&text).map_err(|e| e.to_string()) }
}

fn list(value: Value) -> Vec<Value> {
    if let Value::Array(all) = value { all } else { Vec::new() }
}

fn text(value: &Value) -> String {
    value.as_str().unwrap_or_default().to_owned()
}

fn has_chats(repo: &Value) -> bool {
    repo["private"].as_bool() == Some(true) && (repo["description"].as_str() == Some(ABOUT) || repo["name"].as_str() == Some(NAME))
}

fn missing(problem: &str) -> bool {
    problem.contains("HTTP 404")
}

impl Hub for Github {
    fn login(&self) -> Result<String> {
        Ok(text(&api(&["user"])?["login"]))
    }

    fn info(&self, repo: &str) -> Result<Info> {
        let it = api(&[&format!("repos/{repo}")])?;
        Ok(Info {
            name: text(&it["full_name"]),
            private: it["private"].as_bool() == Some(true),
            admin: it["permissions"]["admin"].as_bool() == Some(true),
        })
    }

    fn create(&self) -> Result<String> {
        let repo = format!("{}/{NAME}", self.login()?);
        match self.info(&repo) {
            // One that was renamed answers to its old name too, and this name is free then.
            Ok(info) if info.name.eq_ignore_ascii_case(&repo) => return Ok(info.name),
            Ok(_) => {}
            Err(e) if missing(&e) => {}
            Err(e) => return Err(e),
        }
        let about = format!("description={ABOUT}");
        let made = api(&["user/repos", "-f", &format!("name={NAME}"), "-f", &about, "-F", "private=true", "-F", "has_issues=false", "-F", "has_wiki=false", "-F", "has_projects=false"])?;
        Ok(text(&made["full_name"]))
    }

    fn describe(&self, repo: &str) -> Result<()> {
        api(&["-X", "PATCH", &format!("repos/{repo}"), "-f", &format!("description={ABOUT}")]).map(drop)
    }

    fn invite(&self, repo: &str, login: &str) -> Result<()> {
        api(&["-X", "PUT", &format!("repos/{repo}/collaborators/{login}"), "-f", "permission=push"]).map(drop).map_err(|e| {
            if missing(&e) { format!("GitHub has no account named {login}.") } else { e }
        })
    }

    fn remove(&self, repo: &str, login: &str) -> Result<()> {
        for it in list(api(&[&format!("repos/{repo}/invitations?per_page=100")])?) {
            if text(&it["invitee"]["login"]).eq_ignore_ascii_case(login) {
                api(&["-X", "DELETE", &format!("repos/{repo}/invitations/{}", it["id"])])?;
            }
        }
        api(&["-X", "DELETE", &format!("repos/{repo}/collaborators/{login}")]).map(drop)
    }

    fn invitations(&self) -> Result<Vec<Invitation>> {
        let all = list(api(&["user/repository_invitations?per_page=100"])?);
        let ours = all.iter().filter(|it| has_chats(&it["repository"]) && it["expired"].as_bool() != Some(true));
        Ok(ours
            .filter_map(|it| Some(Invitation { id: it["id"].as_u64()?, repo: text(&it["repository"]["full_name"]), by: text(&it["inviter"]["login"]) }))
            .filter(|it| is_repo(&it.repo))
            .collect())
    }

    fn answer(&self, id: u64, accept: bool) -> Result<()> {
        api(&["-X", if accept { "PATCH" } else { "DELETE" }, &format!("user/repository_invitations/{id}")]).map(drop)
    }

    fn repos(&self) -> Result<Vec<String>> {
        let all = list(api(&["user/repos?affiliation=owner,collaborator&sort=pushed&per_page=100"])?);
        Ok(all.iter().filter(|it| has_chats(it)).map(|it| text(&it["full_name"])).filter(|name| is_repo(name)).collect())
    }

    fn pushers(&self, repo: &str, branch: &str, commit: Option<&str>) -> Result<Vec<String>> {
        // Branch names are Brisa's own: hexadecimal, dashes and slashes.
        let all = list(api(&[&format!("repos/{repo}/activity?ref=refs/heads/{branch}&per_page=100")])?);
        let wanted = |it: &&Value| commit.is_none_or(|commit| it["after"].as_str() == Some(commit));
        Ok(all.iter().filter(wanted).map(|it| text(&it["actor"]["login"])).collect())
    }

    fn url(&self, repo: &str) -> String {
        format!("https://github.com/{repo}.git")
    }

    /// The account of `gh`, and not another one that git may know: GitHub says who pushed.
    fn auth(&self) -> Vec<String> {
        let program = crate::github::program().unwrap_or("gh");
        ["-c", "credential.helper=", "-c", &format!("credential.helper=!{program} auth git-credential")].map(str::to_owned).to_vec()
    }
}

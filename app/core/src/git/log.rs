//! The commit log.

use super::run::{git, name, read};

#[derive(serde::Serialize, Debug)]
pub struct Commit {
    pub hash: String,
    pub parents: Vec<String>,
    author: String,
    email: String,
    /// Seconds since 1970.
    time: i64,
    /// Full names, such as `refs/heads/master`, `HEAD` or `tag: refs/tags/v1`.
    pub refs: Vec<String>,
    pub subject: String,
}

const FIELDS: usize = 7;

/// Newest first, children before parents. `from` limits it to one branch's history.
pub fn log(root: &str, limit: u32, from: Option<String>) -> Result<Vec<Commit>, String> {
    let limit = format!("--max-count={limit}");
    let mut args = vec![
        "log",
        "-z",
        "--date-order",
        "--decorate=full",
        "--format=%H%x00%P%x00%an%x00%ae%x00%at%x00%D%x00%s",
        &limit,
    ];
    let from = from.map(name).transpose()?;
    match &from {
        Some(from) => args.push(from),
        None => {
            args.extend(["--branches", "--remotes", "--tags"]);
            // Missing before the first commit.
            if git(root, &["rev-parse", "--verify", "-q", "HEAD"]).is_some() {
                args.push("HEAD");
            }
        }
    }
    args.push("--");
    let output = read(root, &args)?;
    let fields: Vec<&str> = output.split('\0').collect();
    Ok(fields
        .chunks_exact(FIELDS)
        .map(|f| Commit {
            hash: f[0].into(),
            parents: f[1].split_whitespace().map(Into::into).collect(),
            author: f[2].into(),
            email: f[3].into(),
            time: f[4].parse().unwrap_or(0),
            refs: f[5]
                .split(", ")
                .filter(|r| !r.is_empty())
                // `HEAD -> refs/heads/x` is two names.
                .flat_map(|r| r.split(" -> "))
                .map(Into::into)
                .collect(),
            subject: f[6].into(),
        })
        .collect())
}

#[tauri::command]
pub async fn git_log(
    root: String,
    limit: u32,
    from: Option<String>,
) -> Result<Vec<Commit>, String> {
    log(&root, limit, from)
}

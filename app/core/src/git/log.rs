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
    super::run::blocking(move || log(&root, limit, from)).await
}

/// A commit that changed one file, with the name the file had then.
#[derive(serde::Serialize, Debug)]
pub struct Revision {
    pub hash: String,
    author: String,
    /// Seconds since 1970.
    time: i64,
    pub subject: String,
    /// Relative to the top folder.
    pub path: String,
    /// The previous name, when this commit renamed it.
    pub old: Option<String>,
}

/// The history of a file given by its absolute path, newest first, following renames.
pub fn file_log(path: &str, limit: u32) -> Result<Vec<Revision>, String> {
    let file = std::path::Path::new(path);
    let (Some(folder), Some(name)) = (file.parent(), file.file_name()) else {
        return Err(format!("{path} is not a file"));
    };
    let folder = folder.to_string_lossy();
    let top = read(&folder, &["rev-parse", "--show-toplevel"])?;
    let prefix = read(&folder, &["rev-parse", "--show-prefix"])?;
    let relative = format!("{}{}", prefix.trim_end(), name.to_string_lossy());
    let top = top.trim_end();
    let limit = format!("--max-count={limit}");
    let found = revisions(top, &relative, &limit)?;
    // A rename that is not committed yet has its history under the old name.
    match found
        .is_empty()
        .then(|| staged_name(top, &relative))
        .flatten()
    {
        Some(old) => revisions(top, &old, &limit),
        None => Ok(found),
    }
}

/// The committed name of a file that is renamed in the index.
fn staged_name(top: &str, relative: &str) -> Option<String> {
    let args = ["diff", "--cached", "-z", "--name-status", "--find-renames"];
    let output = read(top, &args).ok()?;
    let mut fields = output.split('\0');
    while let Some(status) = fields.next() {
        let first = fields.next()?;
        if status.starts_with(['R', 'C']) && fields.next()? == relative {
            return Some(first.into());
        }
    }
    None
}

fn revisions(top: &str, relative: &str, limit: &str) -> Result<Vec<Revision>, String> {
    let args = [
        "--literal-pathspecs",
        "log",
        "--follow",
        "-z",
        "--name-status",
        "--format=%x01%H%x00%an%x00%at%x00%s",
        limit,
        "--",
        relative,
    ];
    let output = read(top, &args)?;
    Ok(output
        .split('\x01')
        .filter_map(|record| {
            let mut fields = record.split('\0');
            let (hash, author, time, subject) = (
                fields.next()?,
                fields.next()?,
                fields.next()?,
                fields.next()?,
            );
            // The status starts on a new line; a rename is followed by both names.
            let mut rest = fields
                .map(|f| f.trim_start_matches('\n'))
                .filter(|f| !f.is_empty());
            let status = rest.next()?;
            let first = rest.next()?;
            let (path, old) = match rest.next() {
                Some(second) if status.starts_with(['R', 'C']) => (second, Some(first)),
                _ => (first, None),
            };
            Some(Revision {
                hash: hash.into(),
                author: author.into(),
                time: time.parse().unwrap_or(0),
                subject: subject.into(),
                path: path.into(),
                old: old.map(Into::into),
            })
        })
        .collect())
}

#[tauri::command]
pub async fn git_file_log(path: String, limit: u32) -> Result<Vec<Revision>, String> {
    super::run::blocking(move || file_log(&path, limit)).await
}

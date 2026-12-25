//! Diffs, a commit's details, and the patches behind a partial commit.

use super::{
    changes::Change,
    run::{self, git, name, read},
};

/// Beyond this a diff is cut: nobody reads it, and drawing it would stall the window.
const MAX_LINES: usize = 20_000;

/// Options that give the same patch whatever the user's configuration says.
pub const PATCH: [&str; 9] = [
    "--literal-pathspecs",
    "diff",
    "--no-color",
    "--no-ext-diff",
    "--no-textconv",
    "--unified=3",
    "--src-prefix=a/",
    "--dst-prefix=b/",
    "--find-renames",
];

/// A patch for one file, split where its hunks start.
pub struct Patch<'a> {
    pub header: &'a [u8],
    /// Identifies a hunk, and the bytes of it.
    pub hunks: Vec<(String, &'a [u8])>,
}

pub fn split(patch: &[u8]) -> Patch<'_> {
    let mut starts = Vec::new();
    let mut at = 0;
    for line in patch.split_inclusive(|&b| b == b'\n') {
        if line.starts_with(b"@@ ") {
            starts.push(at);
        }
        at += line.len();
    }
    let header = &patch[..starts.first().copied().unwrap_or(patch.len())];
    let ends = starts.iter().skip(1).copied().chain([patch.len()]);
    let hunks = starts
        .iter()
        .zip(ends)
        .map(|(&from, to)| {
            let hunk = &patch[from..to];
            let text = String::from_utf8_lossy(hunk);
            let (first, body) = text.split_once('\n').unwrap_or((&text, ""));
            // Only the old side's position: edits elsewhere in the file move the new one.
            let old = first.split(' ').nth(1).unwrap_or("");
            (format!("{old}\n{body}"), hunk)
        })
        .collect();
    Patch { header, hunks }
}

#[derive(serde::Serialize)]
pub struct Hunk {
    key: String,
    old_start: u32,
    new_start: u32,
    /// Each starts with ` `, `+`, `-` or `\`.
    lines: Vec<String>,
}

#[derive(serde::Serialize)]
pub struct Diff {
    binary: bool,
    truncated: bool,
    hunks: Vec<Hunk>,
}

fn parse(patch: &[u8]) -> Diff {
    let split = split(patch);
    let binary = String::from_utf8_lossy(split.header)
        .lines()
        .any(|line| line.starts_with("Binary files ") || line == "GIT binary patch");
    let mut left = MAX_LINES;
    let mut truncated = false;
    let hunks = split
        .hunks
        .into_iter()
        .filter_map(|(key, bytes)| {
            let text = String::from_utf8_lossy(bytes);
            let mut rest = text.split_terminator('\n');
            // `@@ -12,5 +14,6 @@`
            let mut starts = rest.next()?.split(' ').skip(1).map(|range| {
                let number = range.get(1..).and_then(|r| r.split(',').next());
                number.and_then(|n| n.parse().ok()).unwrap_or(0)
            });
            let (old_start, new_start) = (starts.next()?, starts.next()?);
            let lines: Vec<String> = rest.by_ref().take(left).map(Into::into).collect();
            truncated |= rest.next().is_some();
            left -= lines.len();
            Some(Hunk {
                key,
                old_start,
                new_start,
                lines,
            })
        })
        .filter(|hunk| !hunk.lines.is_empty())
        .collect();
    Diff {
        binary,
        truncated,
        hunks,
    }
}

/// The tree of a repository with nothing in it, to compare a first commit against.
pub fn empty_tree(root: &str) -> Result<String, String> {
    Ok(read(root, &["hash-object", "-t", "tree", "/dev/null"])?
        .trim()
        .into())
}

/// What a change on disk adds up to since the last commit.
pub fn working(top: &str, change: &Change) -> Result<Vec<u8>, String> {
    let mut args = PATCH.to_vec();
    if change.kind == "untracked" {
        // Compared with nothing; `--no-index` exits with 1 when there is a difference.
        args.extend(["--no-index", "--", "/dev/null", &change.path]);
        return run::bytes(top, &args, 1);
    }
    let base = match git(top, &["rev-parse", "--verify", "-q", "HEAD"]) {
        Some(_) => "HEAD".to_owned(),
        None => empty_tree(top)?,
    };
    args.extend([&base, "--", &change.path]);
    args.extend(change.old.as_deref());
    run::bytes(top, &args, 0)
}

#[tauri::command]
pub async fn git_working_diff(root: String, path: String) -> Result<Diff, String> {
    super::run::blocking(move || {
        let found = super::changes::overview(&root).ok_or("Not a git repository")?;
        match found.changes.iter().find(|c| c.path == path) {
            Some(change) => Ok(parse(&working(&found.top, change)?)),
            None => Ok(parse(&[])),
        }
    })
    .await
}

#[derive(serde::Serialize, Debug)]
pub struct Details {
    hash: String,
    parents: Vec<String>,
    author: String,
    email: String,
    time: i64,
    committer: String,
    message: String,
    /// Compared with the first parent, so a merge shows what it brought in.
    pub files: Vec<Change>,
}

fn base(root: &str, parents: &[String]) -> Result<String, String> {
    match parents.first() {
        Some(parent) => Ok(parent.clone()),
        None => empty_tree(root),
    }
}

fn parents(root: &str, hash: &str) -> Result<Vec<String>, String> {
    let list = read(root, &["show", "-s", "--format=%P", hash, "--"])?;
    Ok(list.split_whitespace().map(Into::into).collect())
}

pub fn details(root: &str, hash: String) -> Result<Details, String> {
    let hash = name(hash)?;
    let format = "--format=%H%x00%P%x00%an%x00%ae%x00%at%x00%cn%x00%B";
    let output = read(root, &["show", "-s", format, &hash, "--"])?;
    let f: Vec<&str> = output.splitn(7, '\0').collect();
    let [full, up, author, email, time, committer, message] = f[..] else {
        return Err("Unexpected output".into());
    };
    let parents: Vec<String> = up.split_whitespace().map(Into::into).collect();
    let from = base(root, &parents)?;
    let args = [
        "diff",
        "--name-status",
        "-z",
        "--find-renames",
        &from,
        full,
        "--",
    ];
    let output = read(root, &args)?;
    let mut fields = output.split_terminator('\0');
    let mut files = Vec::new();
    while let (Some(status), Some(first)) = (fields.next(), fields.next()) {
        let (kind, old, path) = match status.chars().next() {
            Some('R') => ("renamed", Some(first), fields.next().unwrap_or(first)),
            Some('C') => ("added", None, fields.next().unwrap_or(first)),
            Some('A') => ("added", None, first),
            Some('D') => ("deleted", None, first),
            _ => ("modified", None, first),
        };
        files.push(Change {
            path: path.into(),
            old: old.map(Into::into),
            kind,
            ..Default::default()
        });
    }
    Ok(Details {
        hash: full.into(),
        parents,
        author: author.into(),
        email: email.into(),
        time: time.parse().unwrap_or(0),
        committer: committer.into(),
        message: message.trim_end().into(),
        files,
    })
}

#[tauri::command]
pub async fn git_commit_details(root: String, hash: String) -> Result<Details, String> {
    details(&root, hash)
}

/// A file as a commit left it, for the colors of its diff.
pub fn text_at(root: &str, hash: String, path: &str) -> Result<String, String> {
    let hash = name(hash)?;
    let top = read(root, &["rev-parse", "--show-toplevel"])?;
    let blob = run::bytes(top.trim_end(), &["cat-file", "blob", &format!("{hash}:{path}")], 0)?;
    Ok(String::from_utf8_lossy(&blob).into_owned())
}

#[tauri::command]
pub async fn git_text_at(root: String, hash: String, path: String) -> Result<String, String> {
    run::blocking(move || text_at(&root, hash, &path)).await
}

#[tauri::command]
pub async fn git_commit_diff(
    root: String,
    hash: String,
    path: String,
    old: Option<String>,
) -> Result<Diff, String> {
    let hash = name(hash)?;
    // File paths are relative to the top folder.
    let top = read(&root, &["rev-parse", "--show-toplevel"])?;
    let top = top.trim_end();
    let from = base(top, &parents(top, &hash)?)?;
    let mut args = PATCH.to_vec();
    args.extend([&from, &hash, "--", &path]);
    args.extend(old.as_deref());
    Ok(parse(&run::bytes(top, &args, 0)?))
}

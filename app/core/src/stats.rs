//! Numbers for the Statistics card: the files as they are, and how git history got there.
//! Ignored files are left out, as in Go to file.

use crate::git::run::{blocking, read};
use std::{collections::HashMap, fs, io::Read as _, path::Path};

/// Larger files are listed with their size only.
const COUNT_LIMIT: u64 = 4 * 1024 * 1024;
/// Older commits are folded into the first one kept, so a long history stays small.
const COMMITS: usize = 5000;

#[derive(serde::Serialize)]
pub struct FileStat {
    path: String,
    size: u64,
    /// `None` for binary and very large files.
    lines: Option<usize>,
}

#[tauri::command]
pub async fn stats_files(root: String) -> Result<Vec<FileStat>, String> {
    let paths = crate::files::list_files(root.clone()).await;
    blocking(move || {
        Ok(paths
            .into_iter()
            .filter_map(|path| measure(Path::new(&root), path))
            .collect())
    })
    .await
}

/// `None` for what is not a plain file: deleted but still tracked, links, submodules.
fn measure(root: &Path, path: String) -> Option<FileStat> {
    let full = root.join(&path);
    let found = fs::symlink_metadata(&full).ok()?;
    if !found.is_file() {
        return None;
    }
    let size = found.len();
    let mut content = Vec::new();
    let lines = (size <= COUNT_LIMIT
        && fs::File::open(full)
            .and_then(|mut file| file.read_to_end(&mut content))
            .is_ok())
    .then(|| count_lines(&content))
    .flatten();
    Some(FileStat { path, size, lines })
}

fn count_lines(content: &[u8]) -> Option<usize> {
    // The same test git uses to call a file binary.
    if content.iter().take(8000).any(|&byte| byte == 0) {
        return None;
    }
    let ends = content.iter().filter(|&&byte| byte == b'\n').count();
    Some(ends + usize::from(content.last().is_some_and(|&byte| byte != b'\n')))
}

/// A file in one commit: index into `paths`, `A`, `M` or `D`, and lines added minus removed.
type Change = (usize, char, i64);

#[derive(serde::Serialize, Default)]
pub struct Commit {
    time: i64,
    author: String,
    subject: String,
    changes: Vec<Change>,
}

#[derive(serde::Serialize, Default)]
pub struct History {
    paths: Vec<String>,
    /// Oldest first.
    commits: Vec<Commit>,
    /// How many older commits the first one stands for.
    folded: usize,
}

/// Empty outside a git repository and before the first commit.
#[tauri::command]
pub async fn stats_history(root: String) -> Result<History, String> {
    blocking(move || {
        if read(&root, &["rev-parse", "--verify", "-q", "HEAD"]).is_err() {
            return Ok(History::default());
        }
        let args = [
            "-c",
            "core.quotePath=false",
            "log",
            // The branch as it grew: a merge counts once, with all it brought.
            "--first-parent",
            "--diff-merges=first-parent",
            "--reverse",
            "--no-renames",
            "--no-show-signature",
            "--relative",
            "--raw",
            "--numstat",
            "--format=%x01%ct%x09%an%x09%s",
        ];
        Ok(fold(parse(&read(&root, &args)?), COMMITS))
    })
    .await
}

fn parse(log: &str) -> History {
    let mut history = History::default();
    let mut known: HashMap<&str, usize> = HashMap::new();
    // Where each path of the current commit is in its changes.
    let mut current: HashMap<&str, usize> = HashMap::new();
    for line in log.lines() {
        if let Some(header) = line.strip_prefix('\u{1}') {
            let mut fields = header.splitn(3, '\t');
            current.clear();
            history.commits.push(Commit {
                time: fields.next().and_then(|t| t.parse().ok()).unwrap_or(0),
                author: fields.next().unwrap_or_default().to_owned(),
                subject: fields.next().unwrap_or_default().to_owned(),
                changes: Vec::new(),
            });
            continue;
        }
        let Some(commit) = history.commits.last_mut() else {
            continue;
        };
        if line.starts_with(':') {
            let Some((meta, path)) = line.split_once('\t') else {
                continue;
            };
            let status = match meta.rsplit(' ').next() {
                Some("A") => 'A',
                Some("D") => 'D',
                _ => 'M',
            };
            let id = *known.entry(path).or_insert_with(|| {
                history.paths.push(path.to_owned());
                history.paths.len() - 1
            });
            current.insert(path, commit.changes.len());
            commit.changes.push((id, status, 0));
        } else {
            let mut fields = line.splitn(3, '\t');
            let mut number = || fields.next().and_then(|n| n.parse::<i64>().ok());
            // Binary files show `-` and count no lines.
            let delta = number().unwrap_or(0) - number().unwrap_or(0);
            if let Some(&at) = fields.next().and_then(|path| current.get(path)) {
                commit.changes[at].2 = delta;
            }
        }
    }
    history
}

/// Joins the oldest commits into one that adds what existed after them.
fn fold(mut history: History, keep: usize) -> History {
    if history.commits.len() <= keep {
        return history;
    }
    let folded = history.commits.len() - keep + 1;
    let mut lines: HashMap<usize, i64> = HashMap::new();
    let mut last = Commit::default();
    for commit in history.commits.drain(..folded) {
        for &(id, status, delta) in &commit.changes {
            if status == 'D' {
                lines.remove(&id);
            } else {
                *lines.entry(id).or_default() += delta;
            }
        }
        last = commit;
    }
    let mut changes: Vec<Change> = lines.into_iter().map(|(id, n)| (id, 'A', n)).collect();
    changes.sort_unstable();
    history.commits.insert(0, Commit { changes, ..last });
    history.folded = folded - 1;
    history
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn counts_lines_of_text_only() {
        assert_eq!(count_lines(b""), Some(0));
        assert_eq!(count_lines(b"a\nb"), Some(2));
        assert_eq!(count_lines(b"a\nb\n"), Some(2));
        assert_eq!(count_lines(b"a\0b"), None);
    }

    #[test]
    fn reads_a_log_and_folds_old_commits() {
        let log = "\u{1}1\tAna\tfirst\n\n\
            :000000 100644 0 1 A\ta.ts\n:000000 100644 0 1 A\tb.png\n3\t0\ta.ts\n-\t-\tb.png\n\
            \u{1}2\tBo\tsecond\n\n:100644 100644 1 2 M\ta.ts\n5\t1\ta.ts\n\
            \u{1}3\tBo\tthird\n\n:100644 000000 1 0 D\tb.png\n-\t-\tb.png\n";
        let history = parse(log);
        assert_eq!(history.paths, ["a.ts", "b.png"]);
        assert_eq!(history.commits[0].changes, [(0, 'A', 3), (1, 'A', 0)]);
        assert_eq!(history.commits[1].changes, [(0, 'M', 4)]);
        assert_eq!(history.commits[2].changes, [(1, 'D', 0)]);

        let short = fold(history, 2);
        assert_eq!(short.folded, 1);
        assert_eq!(short.commits.len(), 2);
        assert_eq!(short.commits[0].subject, "second");
        assert_eq!(short.commits[0].changes, [(0, 'A', 7), (1, 'A', 0)]);
    }
}

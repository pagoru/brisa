//! Find in files: the project's files, without what `.gitignore` ignores, line by line.

use regex::{Regex, RegexBuilder};
use std::{
    fs,
    path::Path,
    sync::atomic::{AtomicU64, Ordering},
};

const MATCH_LIMIT: usize = 1000;
/// Larger files are generated or data, not something to read through.
const SIZE_LIMIT: u64 = 2_000_000;
/// Characters of the line shown before and after a match.
const BEFORE: usize = 60;
const AFTER: usize = 160;

#[derive(serde::Deserialize, Clone, Copy)]
#[serde(rename_all = "camelCase")]
pub struct Options {
    case_sensitive: bool,
    whole_word: bool,
    regexp: bool,
}

#[derive(serde::Serialize)]
pub struct Match {
    /// Relative to the project.
    path: String,
    /// From 1.
    line: usize,
    /// From 0, and the length: both in UTF-16 units, as the editor counts.
    column: usize,
    length: usize,
    /// The line around the match, in three parts.
    before: String,
    found: String,
    after: String,
}

#[derive(serde::Serialize, Default)]
pub struct Matches {
    matches: Vec<Match>,
    files: usize,
    /// There are more than were returned.
    more: bool,
}

fn pattern(query: &str, options: &Options) -> Result<Regex, String> {
    let mut source = if options.regexp {
        query.to_owned()
    } else {
        regex::escape(query)
    };
    if options.whole_word {
        // Half boundaries also work for text that starts or ends with a symbol.
        source = format!(r"\b{{start-half}}(?:{source})\b{{end-half}}");
    }
    RegexBuilder::new(&source)
        .case_insensitive(!options.case_sensitive)
        .build()
        .map_err(|e| {
            // The last line says what is wrong; the ones above draw the pattern.
            let text = e.to_string();
            let last = text.lines().last().unwrap_or_default();
            last.trim_start_matches("error: ").to_owned()
        })
}

fn utf16(text: &str) -> usize {
    text.encode_utf16().count()
}

/// Adds the matches of one file. False once the limit is reached.
fn scan(path: &str, text: &str, pattern: &Regex, out: &mut Matches) -> bool {
    let mut any = false;
    for (index, line) in text.lines().enumerate() {
        for hit in pattern.find_iter(line) {
            // Patterns like `x*` also match nothing, which is nowhere to jump to.
            if hit.is_empty() {
                continue;
            }
            if out.matches.len() == MATCH_LIMIT {
                out.more = true;
                return false;
            }
            if !any {
                any = true;
                out.files += 1;
            }
            let head = &line[..hit.start()];
            let skip = head.chars().count().saturating_sub(BEFORE);
            out.matches.push(Match {
                path: path.to_owned(),
                line: index + 1,
                column: utf16(head),
                length: utf16(hit.as_str()),
                before: head
                    .chars()
                    .skip(skip)
                    .collect::<String>()
                    .trim_start()
                    .into(),
                found: hit.as_str().chars().take(AFTER).collect(),
                after: line[hit.end()..].chars().take(AFTER).collect(),
            });
        }
    }
    true
}

fn search(root: &str, paths: &[String], pattern: &Regex, stop: impl Fn() -> bool) -> Matches {
    let mut out = Matches::default();
    for path in paths {
        if stop() {
            break;
        }
        let full = Path::new(root).join(path);
        if let Some(found) = crate::zips::read(&full, SIZE_LIMIT) {
            let text = found.ok().filter(|bytes| !bytes.contains(&0)).and_then(|bytes| String::from_utf8(bytes).ok());
            if text.is_some_and(|text| !scan(path, &text, pattern, &mut out)) {
                break;
            }
            continue;
        }
        // Links are skipped: their target is either listed itself or outside the project.
        let Ok(found) = fs::symlink_metadata(&full) else {
            continue;
        };
        if !found.is_file() || found.len() > SIZE_LIMIT {
            continue;
        }
        let Ok(bytes) = fs::read(full) else { continue };
        if bytes.contains(&0) {
            continue;
        }
        let Ok(text) = String::from_utf8(bytes) else {
            continue;
        };
        if !scan(path, &text, pattern, &mut out) {
            break;
        }
    }
    out
}

/// The newest search. Older ones give up, so typing does not pile them up.
static LATEST: AtomicU64 = AtomicU64::new(0);

#[tauri::command]
pub async fn find_in_files(
    root: String,
    query: String,
    options: Options,
    folder: Option<String>,
) -> Result<Matches, String> {
    let ticket = LATEST.fetch_add(1, Ordering::SeqCst) + 1;
    if query.is_empty() {
        return Ok(Matches::default());
    }
    let pattern = pattern(&query, &options)?;
    let mut paths = crate::files::list_files(root.clone()).await;
    paths.sort_unstable();
    paths.dedup();
    // Only inside the folder, when one is chosen.
    let folder = folder.unwrap_or_default();
    let folder = folder.trim_matches('/');
    if !folder.is_empty() {
        let prefix = format!("{folder}/");
        paths.retain(|path| path.starts_with(&prefix));
    }
    crate::git::run::blocking(move || {
        Ok(search(&root, &paths, &pattern, || {
            LATEST.load(Ordering::SeqCst) != ticket
        }))
    })
    .await
}

#[cfg(test)]
mod tests {
    use super::*;

    fn found(text: &str, query: &str, case: bool, word: bool, regexp: bool) -> Vec<(usize, usize)> {
        let options = Options {
            case_sensitive: case,
            whole_word: word,
            regexp,
        };
        let mut out = Matches::default();
        scan("a", text, &pattern(query, &options).unwrap(), &mut out);
        out.matches.iter().map(|m| (m.line, m.column)).collect()
    }

    #[test]
    fn follows_the_options() {
        let text = "Cat concat\ncat.";
        assert_eq!(found(text, "cat", false, false, false).len(), 3);
        assert_eq!(found(text, "cat", true, false, false), [(1, 7), (2, 0)]);
        assert_eq!(found(text, "cat", false, true, false), [(1, 0), (2, 0)]);
        assert_eq!(found(text, "cat.", false, false, false), [(2, 0)]);
        assert_eq!(found(text, "c.t$", false, false, true), [(1, 7)]);
        assert_eq!(found("a $x $xy", "$x", true, true, false), [(1, 2)]);
        assert!(found(text, "z*", false, false, true).is_empty());
    }

    #[test]
    fn counts_columns_as_the_editor_does() {
        assert_eq!(found("é😀 x", "x", true, false, false), [(1, 4)]);
    }

    #[test]
    fn explains_a_bad_pattern() {
        let options = Options {
            case_sensitive: true,
            whole_word: false,
            regexp: true,
        };
        assert_eq!(pattern("(", &options).unwrap_err(), "unclosed group");
    }

    #[test]
    fn leaves_ignored_and_binary_files_out() {
        let dir = std::env::temp_dir().join(format!("brisa-search-{}", std::process::id()));
        fs::create_dir_all(dir.join("sub")).unwrap();
        fs::write(dir.join(".gitignore"), "ignored.txt\n").unwrap();
        fs::write(dir.join("ignored.txt"), "needle").unwrap();
        fs::write(dir.join("sub/.gitignore"), "*.log\n").unwrap();
        fs::write(dir.join("sub/out.log"), "needle").unwrap();
        fs::write(dir.join("sub/binary"), "needle\0").unwrap();
        fs::write(dir.join("sub/kept.txt"), "a needle").unwrap();
        let root = dir.to_str().unwrap().to_owned();
        let options = Options {
            case_sensitive: true,
            whole_word: false,
            regexp: false,
        };
        let run = || {
            tauri::async_runtime::block_on(find_in_files(
                root.clone(),
                "needle".into(),
                options,
                None,
            ))
            .unwrap()
        };
        // Outside git, then in a repository.
        for git in [false, true] {
            if git {
                crate::git::run::change(&root, &["init", "-q"], None).unwrap();
            }
            let paths: Vec<String> = run().matches.into_iter().map(|m| m.path).collect();
            assert_eq!(paths, ["sub/kept.txt"], "git: {git}");
        }
        let inside = tauri::async_runtime::block_on(find_in_files(
            root.clone(),
            "needle".into(),
            options,
            Some("other/".into()),
        ))
        .unwrap();
        assert!(inside.matches.is_empty());
        let inside = tauri::async_runtime::block_on(find_in_files(
            root.clone(),
            "needle".into(),
            options,
            Some("sub".into()),
        ))
        .unwrap();
        assert_eq!(inside.matches.len(), 1);
        fs::remove_dir_all(dir).unwrap();
    }
}

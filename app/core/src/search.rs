//! Find in files: the project's files, without what `.gitignore` ignores, line by line.

use regex::{Regex, RegexBuilder};
use globset::{GlobBuilder, GlobMatcher};
use std::{
    borrow::Cow,
    collections::{BTreeMap, HashMap},
    fs,
    path::Path,
    sync::{
        Mutex,
        atomic::{AtomicU64, AtomicUsize, Ordering},
    },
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
    /// The whole match and what goes in its place, when replacing.
    #[serde(skip_serializing_if = "Option::is_none")]
    swap: Option<Swap>,
}

#[derive(serde::Serialize)]
pub struct Swap {
    from: String,
    to: String,
}

/// What a match is replaced with.
struct New {
    text: String,
    /// `$1` and `${name}` are groups of the pattern.
    groups: bool,
}

impl New {
    fn new(text: &str, options: &Options) -> New {
        // `$1st` is group 1 and `st`, as in other editors, and not the group `1st`.
        let digits = Regex::new(r"\$\$|\$(\d+)").unwrap();
        let text = if options.regexp {
            digits.replace_all(text, |c: &regex::Captures| c.get(1).map_or("$$".into(), |n| format!("${{{}}}", n.as_str())))
        } else {
            Cow::Borrowed(text)
        };
        New { text: text.into_owned(), groups: options.regexp }
    }

    /// Found again in its line, as what is around it can matter to the pattern.
    fn swap(&self, pattern: &Regex, line: &str, hit: &regex::Match) -> Swap {
        let mut to = String::new();
        match pattern.captures_at(line, hit.start()).filter(|_| self.groups) {
            Some(groups) => groups.expand(&self.text, &mut to),
            None => to.push_str(&self.text),
        }
        Swap { from: hit.as_str().to_owned(), to }
    }
}

/// Which files are looked at: names such as `*.php`, with commas between them. `!` leaves some out.
struct Mask(Vec<(bool, bool, GlobMatcher)>);

impl Mask {
    fn new(text: &str) -> Result<Mask, String> {
        let parts = text.split(',').map(str::trim).filter(|part| !part.is_empty());
        parts
            .map(|part| {
                let (wanted, glob) = part.strip_prefix('!').map_or((true, part), |rest| (false, rest));
                let glob = GlobBuilder::new(glob).case_insensitive(true).literal_separator(true).build();
                let glob = glob.map_err(|e| format!("File mask: {}", e.kind()))?;
                // With a slash it is about the whole path.
                Ok((wanted, part.contains('/'), glob.compile_matcher()))
            })
            .collect::<Result<_, _>>()
            .map(Mask)
    }

    fn takes(&self, path: &str) -> bool {
        let name = path.rsplit('/').next().unwrap_or(path);
        let hit = |wanted: bool| self.0.iter().filter(|it| it.0 == wanted).any(|(_, whole, glob)| glob.is_match(if *whole { path } else { name }));
        !hit(false) && (hit(true) || self.0.iter().all(|it| !it.0))
    }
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

/// Where a column of the editor is in the line.
fn byte(line: &str, column: usize) -> usize {
    let mut left = column;
    for (at, char) in line.char_indices() {
        if left == 0 {
            return at;
        }
        left = left.saturating_sub(char.len_utf16());
    }
    line.len()
}

/// Adds the matches of one file. False once the limit is reached.
fn scan(path: &str, text: &str, pattern: &Regex, new: Option<&New>, start: Option<&Start>, out: &mut Matches) -> bool {
    let mut any = false;
    let start = start.filter(|start| start.path == path);
    for (index, line) in text.lines().enumerate().skip(start.map_or(0, |start| start.line.saturating_sub(1))) {
        let mut at = start.filter(|start| start.line == index + 1).map_or(0, |start| byte(line, start.column));
        while let Some(hit) = pattern.find_at(line, at) {
            at = hit.end();
            // Patterns like `x*` also match nothing, which is nowhere to jump to.
            if hit.is_empty() {
                match line[at..].chars().next() {
                    Some(next) => at += next.len_utf8(),
                    None => break,
                }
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
                swap: new.map(|new| new.swap(pattern, line, &hit)),
            });
        }
    }
    true
}

/// Reading more at once than this only makes the disk wait.
const THREADS: usize = 4;

/// The text of a file, unless it is binary, too big or a link.
fn text_of(root: &str, path: &str) -> Option<String> {
    let full = Path::new(root).join(path);
    let bytes = match crate::zips::read(&full, SIZE_LIMIT) {
        Some(found) => found.ok()?,
        None => {
            // Links are skipped: their target is either listed itself or outside the project.
            let found = fs::symlink_metadata(&full).ok()?;
            if !found.is_file() || found.len() > SIZE_LIMIT {
                return None;
            }
            fs::read(full).ok()?
        }
    };
    if bytes.contains(&0) {
        return None;
    }
    String::from_utf8(bytes).ok()
}

/// Whether text that is not on disk yet would be searched if it was, by the limits of `text_of`.
fn searchable(root: &str, path: &str, text: &str) -> bool {
    let full = Path::new(root).join(path);
    text.len() as u64 <= SIZE_LIMIT
        && !text.contains('\0')
        && (crate::zips::has(&full) || fs::symlink_metadata(&full).is_ok_and(|found| found.is_file()))
}

/// Where a search goes on: what is before was already seen, and perhaps replaced.
#[derive(serde::Deserialize)]
pub struct Start {
    path: String,
    line: usize,
    /// As the editor counts them.
    column: usize,
}

/// Besides the pattern, what a search may be given.
#[derive(Default)]
struct More {
    new: Option<New>,
    /// The text of open files that is not on disk yet, by path.
    unsaved: HashMap<String, String>,
    start: Option<Start>,
}

/// `whole` says whether the pattern can be looked for in a whole text first, which is much faster than line by
/// line. Not one with `^` or `$` of its own.
fn search(root: &str, paths: &[String], pattern: &Regex, whole: bool, more: &More, stop: impl Fn() -> bool + Sync) -> Matches {
    // The files are taken in order, so those read when the limit is reached are the first ones.
    let next = AtomicUsize::new(0);
    let count = AtomicUsize::new(0);
    let found = Mutex::new(BTreeMap::new());
    let work = || {
        // Its own copy, as threads that share one wait for each other.
        let pattern = pattern.clone();
        while !stop() && count.load(Ordering::Relaxed) <= MATCH_LIMIT {
            let at = next.fetch_add(1, Ordering::Relaxed);
            let Some(path) = paths.get(at) else { break };
            let text = match more.unsaved.get(path) {
                Some(text) if searchable(root, path, text) => Cow::Borrowed(text.as_str()),
                Some(_) => continue,
                None => match text_of(root, path) {
                    Some(text) => Cow::Owned(text),
                    None => continue,
                },
            };
            if whole && !pattern.is_match(&text) {
                continue;
            }
            let mut matches = Matches::default();
            scan(path, &text, &pattern, more.new.as_ref(), more.start.as_ref(), &mut matches);
            if matches.files > 0 {
                count.fetch_add(matches.matches.len() + usize::from(matches.more), Ordering::Relaxed);
                found.lock().unwrap().insert(at, matches);
            }
        }
    };
    std::thread::scope(|scope| {
        for _ in 1..std::thread::available_parallelism().map_or(1, |n| n.get().min(THREADS)) {
            scope.spawn(work);
        }
        work();
    });
    let mut out = Matches::default();
    for (_, file) in found.into_inner().unwrap() {
        let room = MATCH_LIMIT - out.matches.len();
        out.more |= file.more || file.matches.len() > room;
        if room == 0 {
            break;
        }
        out.files += 1;
        out.matches.extend(file.matches.into_iter().take(room));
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
    mask: Option<String>,
    to: Option<String>,
    unsaved: Option<HashMap<String, String>>,
    start: Option<Start>,
) -> Result<Matches, String> {
    let ticket = LATEST.fetch_add(1, Ordering::SeqCst) + 1;
    if query.is_empty() {
        return Ok(Matches::default());
    }
    let pattern = pattern(&query, &options)?;
    let mask = Mask::new(&mask.unwrap_or_default())?;
    let more = More {
        new: to.map(|to| New::new(&to, &options)),
        unsaved: unsaved.unwrap_or_default(),
        start,
    };
    let mut paths = crate::listing::files(&root).await;
    // Only inside the folder, when one is chosen.
    let folder = folder.unwrap_or_default();
    let folder = folder.trim_matches('/');
    if !folder.is_empty() {
        let prefix = format!("{folder}/");
        paths = paths.iter().filter(|path| path.starts_with(&prefix)).cloned().collect::<Vec<_>>().into();
    }
    // They are sorted.
    if let Some(start) = &more.start {
        paths = paths.iter().filter(|path| **path >= start.path).cloned().collect::<Vec<_>>().into();
    }
    if !mask.0.is_empty() {
        paths = paths.iter().filter(|path| mask.takes(path)).cloned().collect::<Vec<_>>().into();
    }
    crate::git::run::blocking(move || {
        Ok(search(&root, &paths, &pattern, !options.regexp, &more, || {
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
        scan("a", text, &pattern(query, &options).unwrap(), None, None, &mut out);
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

    fn swapped(text: &str, query: &str, to: &str, regexp: bool, whole_word: bool) -> Vec<String> {
        let options = Options { case_sensitive: true, whole_word, regexp };
        let mut out = Matches::default();
        scan("a", text, &pattern(query, &options).unwrap(), Some(&New::new(to, &options)), None, &mut out);
        out.matches.into_iter().map(|m| m.swap.unwrap().to).collect()
    }

    #[test]
    fn says_what_goes_in_place_of_a_match() {
        assert_eq!(swapped("get(a) get(b)", r"get\((\w)\)", "$1.get", true, false), ["a.get", "b.get"]);
        // Digits end with the digits, and `$$` is a dollar.
        assert_eq!(swapped("a1", r"(?<word>[a-z])(\d)", "$2x$$1${word}", true, false), ["1x$1a"]);
        // Without a regular expression it is only text.
        assert_eq!(swapped("a.b", ".", "$1", false, false), ["$1"]);
        // What is around the match counts: `b` alone would not match at the start.
        assert_eq!(swapped("ab b", "(b)", "<$1>", true, true), ["<b>"]);
    }

    #[test]
    fn goes_on_from_a_place() {
        let options = Options { case_sensitive: true, whole_word: false, regexp: false };
        let from = |line, column| {
            let start = Start { path: "a".into(), line, column };
            let mut out = Matches::default();
            scan("a", "aa 😀aaa\naa", &pattern("aa", &options).unwrap(), None, Some(&start), &mut out);
            out.matches.iter().map(|m| (m.line, m.column)).collect::<Vec<_>>()
        };
        assert_eq!(from(1, 0), [(1, 0), (1, 5), (2, 0)]);
        // What is before does not take part of what comes next.
        assert_eq!(from(1, 1), [(1, 5), (2, 0)]);
        assert_eq!(from(1, 6), [(1, 6), (2, 0)]);
        assert_eq!(from(1, 99), [(2, 0)]);
        assert_eq!(from(3, 0), []);
    }

    #[test]
    fn text_that_is_not_saved_has_the_same_limits() {
        let dir = std::env::temp_dir().join(format!("brisa-search-unsaved-{}", std::process::id()));
        fs::create_dir_all(&dir).unwrap();
        fs::write(dir.join("a.txt"), "").unwrap();
        #[cfg(unix)]
        std::os::unix::fs::symlink(dir.join("a.txt"), dir.join("link.txt")).unwrap();
        let root = dir.to_str().unwrap();
        let options = Options { case_sensitive: true, whole_word: false, regexp: false };
        let files = |path: &str, text: String| {
            let more = More { unsaved: HashMap::from([(path.to_owned(), text)]), ..More::default() };
            search(root, &[path.to_owned()], &pattern("needle", &options).unwrap(), true, &more, || false).files
        };
        assert_eq!(files("a.txt", "needle".into()), 1);
        assert_eq!(files("a.txt", "needle\0".into()), 0);
        assert_eq!(files("a.txt", "needle".to_owned() + &" ".repeat(SIZE_LIMIT as usize)), 0);
        assert_eq!(files("link.txt", "needle".into()), 0);
        fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn a_mask_chooses_files_by_name_or_path() {
        let taken = |mask: &str| {
            let mask = Mask::new(mask).unwrap();
            let all = ["a.php", "src/b.PHP", "src/c.ts", "src/c.test.ts"];
            all.into_iter().filter(|path| mask.takes(path)).collect::<Vec<_>>()
        };
        assert_eq!(taken("*.php"), ["a.php", "src/b.PHP"]);
        assert_eq!(taken("*.ts, !*.test.ts"), ["src/c.ts"]);
        assert_eq!(taken("!*.ts"), ["a.php", "src/b.PHP"]);
        assert_eq!(taken("src/*.php"), ["src/b.PHP"]);
        assert_eq!(taken(" , ").len(), 4);
        assert!(Mask::new("[").is_err());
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

    /// As one thread that reads line by line finds them.
    #[test]
    fn finds_the_same_with_threads() {
        let dir = std::env::temp_dir().join(format!("brisa-search-threads-{}", std::process::id()));
        fs::create_dir_all(&dir).unwrap();
        let paths: Vec<String> = (0..300).map(|i| format!("{i:03}.txt")).collect();
        for (i, path) in paths.iter().enumerate() {
            fs::write(dir.join(path), "one\r\n".to_owned() + &"a Needle and a needle\n".repeat(i % 7)).unwrap();
        }
        let root = dir.to_str().unwrap();
        let options = |regexp| Options { case_sensitive: false, whole_word: false, regexp };
        for (query, regexp) in [("needle", false), ("a needle and", false), ("one$", true), ("nothing", false)] {
            let pattern = pattern(query, &options(regexp)).unwrap();
            let mut plain = Matches::default();
            for path in &paths {
                if !scan(path, &fs::read_to_string(dir.join(path)).unwrap(), &pattern, None, None, &mut plain) {
                    break;
                }
            }
            let threads = search(root, &paths, &pattern, !regexp, &More::default(), || false);
            assert_eq!(serde_json::to_string(&threads).unwrap(), serde_json::to_string(&plain).unwrap(), "{query}");
        }
        assert!(search(root, &paths, &pattern("n", &options(false)).unwrap(), true, &More::default(), || true).matches.is_empty());
        fs::remove_dir_all(dir).unwrap();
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
                None,
                None,
                None,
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
            None,
            None,
            None,
            None,
        ))
        .unwrap();
        assert!(inside.matches.is_empty());
        let inside = tauri::async_runtime::block_on(find_in_files(
            root.clone(),
            "needle".into(),
            options,
            Some("sub".into()),
            Some("*.txt".into()),
            None,
            // What is typed and not saved yet is what counts.
            Some(HashMap::from([("sub/kept.txt".into(), "needle, needle".into())])),
            None,
        ))
        .unwrap();
        assert_eq!(inside.matches.len(), 2);
        fs::remove_dir_all(dir).unwrap();
    }
}

//! Changing history and finishing what stops halfway: reset, cherry-pick, revert, merge,
//! rebase (also interactive), conflicts.

use super::{
    changes::operation,
    run::{self, blocking, git, name, read},
};
use std::{fs, path::PathBuf};

#[derive(serde::Serialize, Debug, Default)]
pub struct Outcome {
    /// Git stopped halfway, usually on conflicts: continue, skip or abort.
    pub stopped: bool,
    /// Something git said that must not go unnoticed.
    pub note: Option<String>,
}

/// Runs a command that may stop on conflicts, which is not a failure.
pub fn start(root: &str, args: &[&str], envs: &[(&str, &str)]) -> Result<Outcome, String> {
    if let Some(busy) = operation(root) {
        return Err(format!("Finish or abort the {busy} first"));
    }
    proceed(root, args, envs)
}

fn proceed(root: &str, args: &[&str], envs: &[(&str, &str)]) -> Result<Outcome, String> {
    let result = run::full(root, args, envs);
    let stopped = operation(root).is_some();
    match result {
        Ok(said) => Ok(Outcome {
            stopped,
            // Local changes were set aside and could not come back cleanly.
            note: said.contains("resulted in conflicts").then_some(said),
        }),
        Err(said) if stopped => Ok(Outcome {
            stopped,
            note: Some(said),
        }),
        Err(said) => Err(said),
    }
}

#[tauri::command]
pub async fn git_checkout_commit(root: String, hash: String) -> Result<(), String> {
    let hash = name(hash)?;
    run::write(
        root,
        ["switch", "--detach", &hash].map(String::from).to_vec(),
    )
    .await
}

/// Moves the branch to `hash`. A hard reset first puts uncommitted changes in a stash, so
/// they are never lost; the answer says whether it did.
pub fn reset(root: &str, hash: &str, mode: &str) -> Result<bool, String> {
    let flag = match mode {
        "soft" => "--soft",
        "mixed" => "--mixed",
        "keep" => "--keep",
        "hard" => "--hard",
        _ => return Err("Unknown reset mode".into()),
    };
    if let Some(busy) = operation(root) {
        return Err(format!("Finish or abort the {busy} first"));
    }
    let dirty = !read(root, &["status", "--porcelain"])?.is_empty();
    let stash = mode == "hard" && dirty;
    if stash {
        let message = "Brisa: before a hard reset";
        run::change(
            root,
            &["stash", "push", "--include-untracked", "-m", message],
            None,
        )?;
    }
    run::change(root, &["reset", flag, hash, "--"], None)?;
    Ok(stash)
}

#[tauri::command]
pub async fn git_reset(root: String, hash: String, mode: String) -> Result<bool, String> {
    let hash = name(hash)?;
    blocking(move || reset(&root, &hash, &mode)).await
}

/// Cherry-picks or reverts the commits, in the order given.
pub fn apply(root: &str, revert: bool, hashes: Vec<String>) -> Result<Outcome, String> {
    let hashes = hashes
        .into_iter()
        .map(name)
        .collect::<Result<Vec<_>, _>>()?;
    let mut merges = 0;
    for hash in &hashes {
        let parents = read(root, &["show", "-s", "--format=%P", hash, "--"])?;
        merges += usize::from(parents.split_whitespace().count() > 1);
    }
    if merges > 0 && merges < hashes.len() {
        return Err("Select merge commits on their own".into());
    }
    let mut args = if revert {
        vec!["revert", "--no-edit"]
    } else {
        vec!["cherry-pick"]
    };
    // A merge is applied or undone as what it brought into its first parent.
    if merges > 0 {
        args.extend(["--mainline", "1"]);
    }
    args.extend(hashes.iter().map(String::as_str));
    start(root, &args, &[])
}

#[tauri::command]
pub async fn git_apply(root: String, revert: bool, hashes: Vec<String>) -> Result<Outcome, String> {
    blocking(move || apply(&root, revert, hashes)).await
}

/// Merges a branch into the current one. Local changes are set aside and put back.
#[tauri::command]
pub async fn git_merge(root: String, from: String) -> Result<Outcome, String> {
    let from = name(from)?;
    blocking(move || start(&root, &["merge", "--no-edit", "--autostash", &from], &[])).await
}

#[derive(serde::Serialize, Debug)]
pub struct Planned {
    pub hash: String,
    author: String,
    message: String,
    /// Already on a remote, so rewriting it needs a force push.
    pushed: bool,
}

#[derive(serde::Serialize, Debug)]
pub struct Plan {
    /// The commit the others are replayed on; `None` when the first commit is rewritten too.
    pub base: Option<String>,
    pub head: String,
    /// Oldest first.
    pub commits: Vec<Planned>,
    /// Merge commits in the range, which a rebase flattens.
    merges: u32,
}

fn resolve(root: &str, commit: &str) -> Result<String, String> {
    let spec = format!("{commit}^{{commit}}");
    Ok(read(root, &["rev-parse", "--verify", &spec])?.trim().into())
}

/// The commits a rebase onto `base` replays: those HEAD has and `base` lacks, without merges
/// and without changes `base` already has.
fn replayed(root: &str, base: Option<&str>) -> Result<Vec<Planned>, String> {
    let range = base.map_or("HEAD".into(), |b| format!("{b}...HEAD"));
    let mut args = vec![
        "log",
        "-z",
        "--reverse",
        "--topo-order",
        "--no-merges",
        "--format=%H%x00%an%x00%B",
    ];
    if base.is_some() {
        args.extend(["--cherry-pick", "--right-only"]);
    }
    args.extend([&range, "--"]);
    let output = read(root, &args)?;

    let mut local = vec!["rev-list", "HEAD", "--not", "--remotes"];
    local.extend(base);
    local.push("--");
    let local = read(root, &local)?;
    let local: Vec<&str> = local.lines().collect();

    let fields: Vec<&str> = output.split('\0').collect();
    Ok(fields
        .chunks_exact(3)
        .map(|f| Planned {
            hash: f[0].into(),
            author: f[1].into(),
            message: f[2].trim_end().into(),
            pushed: !local.contains(&f[0]),
        })
        .collect())
}

/// What rebasing onto a branch (`onto`), or rewriting history from a commit (`from`), covers.
pub fn plan(root: &str, onto: Option<String>, from: Option<String>) -> Result<Plan, String> {
    let head = resolve(root, "HEAD")?;
    let base = match (onto, from) {
        (Some(onto), _) => Some(resolve(root, &name(onto)?)?),
        (None, Some(from)) => {
            let from = resolve(root, &name(from)?)?;
            if git(root, &["merge-base", "--is-ancestor", &from, "HEAD"]).is_none() {
                return Err("That commit is not in the current branch".into());
            }
            git(root, &["rev-parse", "--verify", "-q", &format!("{from}^")])
                .map(|parent| parent.trim().into())
        }
        (None, None) => return Err("Nothing to rebase".into()),
    };
    let range = base
        .as_ref()
        .map_or("HEAD".into(), |b| format!("{b}..HEAD"));
    let merges = read(root, &["rev-list", "--merges", "--count", &range, "--"])?;
    Ok(Plan {
        commits: replayed(root, base.as_deref())?,
        merges: merges.trim().parse().unwrap_or(0),
        base,
        head,
    })
}

#[tauri::command]
pub async fn git_rebase_plan(
    root: String,
    onto: Option<String>,
    from: Option<String>,
) -> Result<Plan, String> {
    blocking(move || plan(&root, onto, from)).await
}

#[derive(serde::Deserialize, Clone)]
pub struct Step {
    pub hash: String,
    /// `pick`, `reword`, `squash`, `fixup` or `drop`.
    pub action: String,
    /// The new message of a reword, or of a commit that others are squashed into.
    pub message: Option<String>,
}

/// Quotes a path for the shell that runs the rebase's commands.
fn quote(path: &std::path::Path) -> String {
    format!("'{}'", path.to_string_lossy().replace('\'', r"'\''"))
}

/// Writes git's to-do list. Messages go to files that outlive a stop on conflicts.
fn todo(dir: &std::path::Path, steps: &[Step]) -> Result<String, String> {
    let mut lines = Vec::new();
    let mut message: Option<(usize, &str)> = None;
    let mut open = false;
    let flush = |lines: &mut Vec<String>, message: &mut Option<(usize, &str)>| {
        let Some((n, text)) = message.take() else {
            return Ok(());
        };
        let file = dir.join(format!("{n}.txt"));
        fs::write(&file, text).map_err(|e| e.to_string())?;
        lines.push(format!(
            "exec git commit --amend --allow-empty --file={}",
            quote(&file)
        ));
        Ok::<_, String>(())
    };
    for (n, step) in steps.iter().enumerate() {
        let hash = &step.hash;
        let text = step.message.as_deref().filter(|m| !m.trim().is_empty());
        match step.action.as_str() {
            "pick" | "reword" => {
                flush(&mut lines, &mut message)?;
                lines.push(format!("pick {hash}"));
                message = text.map(|t| (n, t));
                open = true;
            }
            "squash" | "fixup" if open => lines.push(format!("fixup {hash}")),
            "squash" | "fixup" => return Err("The first commit has nothing to squash into".into()),
            "drop" => lines.push(format!("drop {hash}")),
            _ => return Err("Unknown rebase action".into()),
        }
    }
    flush(&mut lines, &mut message)?;
    Ok(lines.join("\n") + "\n")
}

/// Runs an interactive rebase exactly as `steps` say. `base` and `head` are those of the
/// plan: if the branch moved since, nothing happens.
pub fn rebase(
    root: &str,
    base: Option<String>,
    head: &str,
    steps: &[Step],
) -> Result<Outcome, String> {
    let base = base.map(name).transpose()?;
    let expected = replayed(root, base.as_deref())?;
    let same = expected.len() == steps.len()
        && expected
            .iter()
            .all(|c| steps.iter().any(|s| s.hash == c.hash));
    if resolve(root, "HEAD")? != head || !same {
        return Err("The branch changed since you opened this. Open it again.".into());
    }
    if let Some(busy) = operation(root) {
        return Err(format!("Finish or abort the {busy} first"));
    }
    let git_dir = read(root, &["rev-parse", "--absolute-git-dir"])?;
    let dir = PathBuf::from(git_dir.trim_end()).join("brisa-rebase");
    let _ = fs::remove_dir_all(&dir);
    fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    let list = dir.join("todo");
    fs::write(&list, todo(&dir, steps)?).map_err(|e| e.to_string())?;
    // Git runs this with its own to-do file as the argument, which ours replaces.
    let editor = format!("cp {}", quote(&list));
    let onto = base.as_deref().unwrap_or("--root");
    start(
        root,
        &["rebase", "--interactive", "--autostash", onto],
        &[("GIT_SEQUENCE_EDITOR", &editor)],
    )
}

#[tauri::command]
pub async fn git_rebase(
    root: String,
    base: Option<String>,
    head: String,
    steps: Vec<Step>,
) -> Result<Outcome, String> {
    blocking(move || rebase(&root, base, &head, &steps)).await
}

/// `continue`, `skip` or `abort` whatever stopped.
pub fn step(root: &str, how: &str) -> Result<Outcome, String> {
    let current = operation(root).ok_or("Nothing is in progress")?;
    let flag = match how {
        "continue" => "--continue",
        "abort" => "--abort",
        "skip" if current != "merge" => "--skip",
        _ => return Err("That is not possible here".into()),
    };
    let outcome = proceed(root, &[current, flag], &[])?;
    // Still stopped on the same thing: say why.
    match outcome {
        Outcome {
            stopped: true,
            note: Some(why),
        } if how == "abort" => Err(why),
        done => Ok(done),
    }
}

#[tauri::command]
pub async fn git_step(root: String, how: String) -> Result<Outcome, String> {
    blocking(move || step(&root, &how)).await
}

/// Runs git on one path of the repository, never read as a wildcard. `top` is the top folder.
fn on_path(top: &str, args: &[&str], path: &str) -> Result<String, String> {
    let mut all = vec!["--literal-pathspecs"];
    all.extend(args);
    all.extend(["--", path]);
    run::change(top, &all, None)
}

fn top(root: &str) -> Result<String, String> {
    Ok(read(root, &["rev-parse", "--show-toplevel"])?
        .trim_end()
        .into())
}

/// The versions git keeps of a conflicted file, as `<mode> <blob> <stage>\t<path>` lines.
/// Stage 1 is the common ancestor, 2 is ours, 3 is theirs; a side that deleted the file has none.
fn stages(top: &str, path: &str) -> Result<String, String> {
    let found = on_path(top, &["ls-files", "--unmerged"], path)?;
    if found.is_empty() {
        return Err(format!("{path} has no conflict"));
    }
    Ok(found)
}

/// Settles a conflicted file: take `ours` or `theirs` whole, or keep it as `edited`.
pub fn resolve_file(root: &str, path: &str, side: &str) -> Result<(), String> {
    let top = top(root)?;
    let run = |args: &[&str]| on_path(&top, args, path);
    let stages = stages(&top, path)?;
    let has = |stage: &str| {
        stages
            .lines()
            .any(|line| line.split_whitespace().nth(2) == Some(stage))
    };
    match side {
        "ours" if has("2") => run(&["checkout", "--ours"])?,
        "theirs" if has("3") => run(&["checkout", "--theirs"])?,
        "ours" | "theirs" => {
            run(&["rm", "--force", "--quiet"])?;
            return Ok(());
        }
        "edited" => {
            let content = fs::read(PathBuf::from(&top).join(path)).unwrap_or_default();
            if marked(&content) {
                return Err(format!("{path} still has conflict markers"));
            }
            String::new()
        }
        _ => return Err("Unknown side".into()),
    };
    // `--all` also records that the file was deleted by hand.
    run(&["add", "--all"]).map(|_| ())
}

fn marked(content: &[u8]) -> bool {
    let has = |mark: &[u8]| content.split(|&b| b == b'\n').any(|l| l.starts_with(mark));
    has(b"<<<<<<< ") && has(b">>>>>>> ")
}

/// What the merge view needs of a conflicted file.
#[derive(serde::Serialize, Debug, Default)]
pub struct Conflict {
    /// The versions, as they would be on disk. `None` for one that does not exist.
    pub base: Option<String>,
    pub ours: Option<String>,
    pub theirs: Option<String>,
    /// In bytes.
    pub ours_size: Option<usize>,
    pub theirs_size: Option<usize>,
    /// Some version is not text (or not a plain file), so there are no lines to merge.
    /// Its text is then only what can be read of its start.
    pub binary: bool,
    /// The file on disk is not what git left there: someone began to settle it by hand.
    pub edited: bool,
    /// Where each side comes from: a branch, or a commit and its subject.
    pub ours_name: String,
    pub theirs_name: String,
    /// Names these exact versions, for [`save_merge`].
    pub key: String,
}

/// A branch at this commit if there is one, else its short hash and subject.
fn describe(root: &str, commit: &str) -> String {
    let refs = [
        "for-each-ref",
        // `origin/HEAD` only points at another one, and reads as "origin".
        "--format=%(if)%(symref)%(then)%(else)%(refname:short)%(end)",
        "--points-at",
        commit,
        "refs/heads",
        "refs/remotes",
    ];
    let branches = git(root, &refs).unwrap_or_default();
    match branches.lines().find(|name| !name.is_empty()) {
        Some(branch) => branch.into(),
        None => subject(root, commit),
    }
}

fn subject(root: &str, commit: &str) -> String {
    git(root, &["show", "-s", "--format=%h %s", commit, "--"])
        .map(|line| line.trim_end().into())
        .unwrap_or_default()
}

/// Names of ours and theirs, by what is going on.
fn side_names(root: &str) -> (String, String) {
    let branch = || match git(root, &["symbolic-ref", "--short", "-q", "HEAD"]) {
        Some(name) => name.trim_end().to_owned(),
        None => describe(root, "HEAD"),
    };
    match operation(root) {
        Some("merge") => (branch(), describe(root, "MERGE_HEAD")),
        // Your commits are replayed onto the other branch, which is "ours" here.
        Some("rebase") => {
            let onto = git(root, &["rev-parse", "--git-path", "rebase-merge/onto"])
                .and_then(|file| fs::read_to_string(PathBuf::from(root).join(file.trim_end())).ok())
                .map(|hash| describe(root, hash.trim()));
            (onto.unwrap_or_else(branch), subject(root, "REBASE_HEAD"))
        }
        Some("cherry-pick") => (branch(), subject(root, "CHERRY_PICK_HEAD")),
        Some("revert") => (branch(), format!("before {}", subject(root, "REVERT_HEAD"))),
        // Only bringing back a stash conflicts without leaving anything in progress.
        _ => (branch(), "stashed changes".into()),
    }
}

pub fn conflict(root: &str, path: &str) -> Result<Conflict, String> {
    let top = top(root)?;
    let key = stages(&top, path)?;
    let (ours_name, theirs_name) = side_names(&top);
    let mut found = Conflict {
        ours_name,
        theirs_name,
        ..Default::default()
    };
    for line in key.lines() {
        let mut fields = line.split_whitespace();
        let (Some(mode), Some(blob), Some(stage)) = (fields.next(), fields.next(), fields.next())
        else {
            continue;
        };
        let content = version(&top, path, mode, blob)?;
        let size = content.len();
        // A link or a submodule has no lines to merge.
        let text = match String::from_utf8(content) {
            Ok(text) if mode.starts_with("100") && !text.contains('\0') => text,
            other => {
                found.binary = true;
                readable(&other.map_or_else(|e| e.into_bytes(), String::into_bytes))
            }
        };
        match stage {
            "1" => found.base = Some(text),
            "2" => (found.ours, found.ours_size) = (Some(text), Some(size)),
            _ => (found.theirs, found.theirs_size) = (Some(text), Some(size)),
        }
    }
    if !found.binary && found.ours.is_some() && found.theirs.is_some() {
        found.edited = edited(&PathBuf::from(&top).join(path), &found);
    }
    found.key = key;
    Ok(found)
}

/// A version of a file, with the line endings and filters it has on disk.
fn version(top: &str, path: &str, mode: &str, blob: &str) -> Result<Vec<u8>, String> {
    if mode == "160000" {
        // A submodule: git only keeps which commit it is at, and not that commit itself.
        return Ok(format!("Submodule at commit {blob}").into_bytes());
    }
    if !mode.starts_with("100") {
        return run::bytes(top, &["cat-file", "blob", blob], 0);
    }
    let place = format!("--path={path}");
    run::bytes(top, &["cat-file", "--filters", &place, blob], 0)
}

/// How much of a file without lines is shown.
const PREVIEW: usize = 64 * 1024;

/// What can be read of a binary file, with a dot for each run of anything else.
fn readable(content: &[u8]) -> String {
    let mut text = String::new();
    for c in String::from_utf8_lossy(&content[..content.len().min(PREVIEW)]).chars() {
        let odd = c == char::REPLACEMENT_CHARACTER || (c.is_control() && c != '\n' && c != '\t');
        if !odd {
            text.push(c);
        } else if !text.ends_with('·') {
            text.push('·');
        }
    }
    text
}

/// One side of a conflicted file, byte for byte, to show an image.
pub fn conflict_bytes(root: &str, path: &str, ours: bool) -> Result<Vec<u8>, String> {
    let top = top(root)?;
    let wanted = if ours { "2" } else { "3" };
    let stages = stages(&top, path)?;
    let found = stages.lines().find_map(|line| {
        let mut fields = line.split_whitespace();
        let (mode, blob) = (fields.next()?, fields.next()?);
        (fields.next()? == wanted).then_some((mode, blob))
    });
    let (mode, blob) = found.ok_or_else(|| format!("{path} was deleted on this side"))?;
    version(&top, path, mode, blob)
}

#[tauri::command]
pub async fn git_conflict_bytes(
    root: String,
    path: String,
    ours: bool,
) -> Result<tauri::ipc::Response, String> {
    blocking(move || conflict_bytes(&root, &path, ours).map(tauri::ipc::Response::new)).await
}

/// Whether the file has lines from no version, or lost its conflict markers.
fn edited(file: &std::path::Path, found: &Conflict) -> bool {
    let Ok(content) = fs::read(file) else {
        return false;
    };
    let text = String::from_utf8_lossy(&content);
    let known: std::collections::HashSet<&str> = [&found.base, &found.ours, &found.theirs]
        .into_iter()
        .flatten()
        .flat_map(|version| version.lines())
        .collect();
    let marks = ["<<<<<<<", "|||||||", "=======", ">>>>>>>"];
    !marked(&content)
        || text
            .lines()
            .any(|l| !known.contains(l) && !marks.iter().any(|m| l.starts_with(m)))
}

#[tauri::command]
pub async fn git_conflict(root: String, path: String) -> Result<Conflict, String> {
    blocking(move || conflict(&root, &path)).await
}

/// Writes the result of a merge and stages it. `key` is that of the [`Conflict`] it was made from.
pub fn save_merge(root: &str, path: &str, key: &str, content: &str) -> Result<(), String> {
    let top = top(root)?;
    if stages(&top, path)? != key {
        return Err(format!(
            "{path} is in another conflict now. Open it again to merge it."
        ));
    }
    let file = PathBuf::from(&top).join(path);
    crate::files::write_synced(&file, content).map_err(|e| format!("{}: {e}", file.display()))?;
    on_path(&top, &["add"], path).map(|_| ())
}

#[tauri::command]
pub async fn git_save_merge(
    root: String,
    path: String,
    key: String,
    content: String,
) -> Result<(), String> {
    blocking(move || save_merge(&root, &path, &key, &content)).await
}

#[tauri::command]
pub async fn git_resolve(root: String, path: String, side: String) -> Result<(), String> {
    blocking(move || resolve_file(&root, &path, &side)).await
}

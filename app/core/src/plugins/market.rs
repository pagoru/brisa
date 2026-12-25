//! Plugins from the official repository and from Git addresses: the list of what there is, installing,
//! and sending one of the user's own. See docs/plugins/publish.md.

use super::{Result, err, id, inside, installed, mine};
use serde::Serialize;
use serde_json::{Value, json};
use sha2::{Digest, Sha256};
use std::{
    fs,
    io::{Cursor, Read},
    path::Path,
    process::Stdio,
    sync::{LazyLock, Mutex},
    time::Duration,
};
use tauri::{AppHandle, Manager};

/// The release that `.github/workflows/plugins.yml` fills.
const RELEASE: &str = "https://github.com/pagoru/brisa/releases/download/plugins";
const INDEX: &str = "plugins-index.json";
/// Where an installed plugin came from.
pub const FROM: &str = ".from.json";
/// How long the list is good for, unless someone asks for a new one. It says which plugins are harmful.
const GOOD: Duration = Duration::from_secs(5 * 3600);
const LARGEST: usize = 40_000_000;
/// What it may be once unpacked, so that a small file cannot fill the disk.
const LARGEST_OPEN: u64 = 200_000_000;

static CLIENT: LazyLock<reqwest::Result<reqwest::Client>> = LazyLock::new(|| {
    reqwest::Client::builder().user_agent(concat!("brisa/", env!("CARGO_PKG_VERSION"))).connect_timeout(Duration::from_secs(20)).timeout(Duration::from_secs(300)).build()
});
/// One install at a time, as two of the same would write into one folder.
static ONE: Mutex<()> = Mutex::new(());

/// Another place to install from, for tests of Brisa itself.
fn release() -> String {
    let other = if cfg!(debug_assertions) { std::env::var("BRISA_PLUGINS").ok() } else { None };
    other.unwrap_or_else(|| RELEASE.into())
}

/// Nothing when it is not there.
async fn get(file: &str, most: usize) -> Result<Option<Vec<u8>>> {
    let plain = |e: reqwest::Error| format!("{file}: {}", if e.is_connect() || e.is_timeout() { "GitHub did not answer".into() } else { e.without_url().to_string() });
    let mut answer = CLIENT.as_ref().map_err(err)?.get(format!("{}/{file}", release())).send().await.map_err(plain)?;
    if answer.status() == 404 {
        return Ok(None);
    }
    answer.error_for_status_ref().map_err(plain)?;
    let mut data = Vec::new();
    while let Some(part) = answer.chunk().await.map_err(plain)? {
        data.extend_from_slice(&part);
        if data.len() > most {
            return Err(format!("{file} is too large"));
        }
    }
    Ok(Some(data))
}

/// The list of the plugins that there are, as `index.json` has it. Asks every few hours at most, unless `fresh`.
#[tauri::command]
pub async fn plugins_index(app: AppHandle, fresh: bool) -> Result<Option<String>> {
    let kept = app.path().app_data_dir().map_err(err)?.join(INDEX);
    let new = fs::metadata(&kept).and_then(|it| it.modified()).is_ok_and(|at| at.elapsed().is_ok_and(|age| age < GOOD));
    if new && !fresh {
        return fs::read_to_string(kept).map(Some).map_err(err);
    }
    match get("index.json", 10_000_000).await {
        Ok(None) => Ok(None),
        Ok(Some(data)) => {
            let text = String::from_utf8(data).map_err(err)?;
            fs::create_dir_all(kept.parent().unwrap()).map_err(err)?;
            fs::write(&kept, &text).map_err(err)?;
            Ok(Some(text))
        }
        // Without a network, the old one still says what is harmful.
        Err(e) => if fresh { Err(e) } else { fs::read_to_string(kept).map(Some).map_err(|_| e) },
    }
}

/// Everything in `data`, a zip, inside `folder`.
fn unpack(data: Vec<u8>, folder: &Path) -> Result<()> {
    let mut zip = zip::ZipArchive::new(Cursor::new(data)).map_err(err)?;
    let mut left = LARGEST_OPEN;
    for at in 0..zip.len() {
        let mut file = zip.by_index(at).map_err(err)?;
        if file.is_dir() {
            continue;
        }
        if file.is_symlink() {
            return Err("There is a link in it".into());
        }
        let to = inside(folder, &file.name().map_err(err)?)?;
        fs::create_dir_all(to.parent().unwrap()).map_err(err)?;
        let copied = std::io::copy(&mut (&mut file).take(left + 1), &mut fs::File::create(to).map_err(err)?).map_err(err)?;
        left = left.checked_sub(copied).ok_or("It is too large")?;
    }
    Ok(())
}

/// The id that its plugin.json says.
fn id_in(folder: &Path) -> Result<String> {
    let text = fs::read_to_string(folder.join("plugin.json")).map_err(|_| "It has no plugin.json")?;
    let about: Value = serde_json::from_str(&text).map_err(|e| format!("plugin.json: {e}"))?;
    Ok(id(about["id"].as_str().unwrap_or_default())?.to_owned())
}

/// Puts what is in `new` in the place of what there was of the plugin.
fn put(all: &Path, new: &Path, name: &str, from: &Value) -> Result<()> {
    if new.join("core/Cargo.toml").is_file() && !new.join("core.wasm").is_file() {
        return Err("Its part in Rust is not built: core.wasm is missing in its folder".into());
    }
    fs::write(new.join(FROM), from.to_string()).map_err(err)?;
    let (to, old) = (all.join(name), all.join(format!(".old-{name}")));
    if old.exists() {
        fs::remove_dir_all(&old).map_err(err)?;
    }
    if to.exists() {
        fs::rename(&to, &old).map_err(err)?;
    }
    if let Err(e) = fs::rename(new, &to) {
        let _ = fs::rename(&old, &to);
        return Err(err(e));
    }
    let _ = fs::remove_dir_all(old);
    Ok(())
}

/// Runs `fill` with an empty folder, which is gone afterward if it was not put in place.
fn with_new<T>(all: &Path, fill: impl FnOnce(&Path) -> Result<T>) -> Result<T> {
    let _one = ONE.lock().unwrap_or_else(|e| e.into_inner());
    let new = all.join(".new");
    if new.exists() {
        fs::remove_dir_all(&new).map_err(err)?;
    }
    fs::create_dir_all(&new).map_err(err)?;
    let done = fill(&new);
    if new.exists() {
        let _ = fs::remove_dir_all(&new);
    }
    done
}

/// Installs a plugin of the list, or its new version.
#[tauri::command]
pub async fn plugin_install(app: AppHandle, name: String, file: String, sha256: String) -> Result<()> {
    id(&name)?;
    if !file.chars().all(|c| c.is_ascii_alphanumeric() || "-._".contains(c)) {
        return Err(format!("“{file}” is no file of the list"));
    }
    let data = get(&file, LARGEST).await?.ok_or("It is not there anymore. Look for plugins again")?;
    let found: String = Sha256::digest(&data).iter().map(|byte| format!("{byte:02x}")).collect();
    if !found.eq_ignore_ascii_case(&sha256) {
        return Err("What came is not what was expected: its checksum is another one".into());
    }
    let all = installed(&app)?;
    tokio::task::spawn_blocking(move || {
        with_new(&all, |new| {
            unpack(data, new)?;
            if id_in(new)? != name {
                return Err("It is another plugin".into());
            }
            put(&all, new, &name, &json!({ "sha256": sha256 }))
        })
    })
    .await
    .map_err(err)?
}

fn git(args: &[&str], folder: Option<&Path>) -> Result<String> {
    let mut command = crate::spawn::command("git");
    if let Some(folder) = folder {
        command.current_dir(folder);
    }
    let output = command
        .args(args)
        .env("GIT_TERMINAL_PROMPT", "0")
        .env("GCM_INTERACTIVE", "never")
        .env("GIT_ALLOW_PROTOCOL", "https:ssh:file")
        .stdin(Stdio::null())
        .output()
        .map_err(|e| format!("git: {e}"))?;
    if output.status.success() { Ok(String::from_utf8_lossy(&output.stdout).trim().to_owned()) } else { Err(String::from_utf8_lossy(&output.stderr).trim().to_owned()) }
}

/// Installs the plugin in a Git repository, and gives its id. Nothing of it runs before the user agrees to it.
#[tauri::command]
pub async fn plugin_install_from(app: AppHandle, address: String) -> Result<String> {
    let address = crate::projects::address_of(&address)?;
    let all = installed(&app)?;
    tokio::task::spawn_blocking(move || {
        with_new(&all, |new| {
            let folder = new.join("it");
            git(&["clone", "--quiet", "--depth", "1", "--no-recurse-submodules", "--", &address, &folder.to_string_lossy()], None)?;
            let commit = git(&["rev-parse", "HEAD"], Some(&folder))?;
            fs::remove_dir_all(folder.join(".git")).map_err(err)?;
            let name = id_in(&folder)?;
            // One of the list stays what it is.
            let there = all.join(&name).join(FROM);
            let known = fs::read_to_string(there).ok().and_then(|text| serde_json::from_str::<Value>(&text).ok());
            if known.is_some_and(|from| from["address"] != address.as_str()) {
                return Err(format!("There is another plugin called {name}. Remove that one first"));
            }
            put(&all, &folder, &name, &json!({ "address": address, "commit": commit }))?;
            Ok(name)
        })
    })
    .await
    .map_err(err)?
}

/// The newest commit at an address, to know whether there is something new.
#[tauri::command]
pub async fn plugin_newest(address: String) -> Result<String> {
    let address = crate::projects::address_of(&address)?;
    tokio::task::spawn_blocking(move || Ok(git(&["ls-remote", "--", &address, "HEAD"], None)?.split_whitespace().next().unwrap_or_default().to_owned())).await.map_err(err)?
}

const REPOSITORY: &str = "pagoru/brisa";

fn gh(args: &[&str]) -> Result<String> {
    let output = crate::spawn::command("gh")
        .args(args)
        .env("GH_PROMPT_DISABLED", "1")
        .stdin(Stdio::null())
        .output()
        .map_err(|_| "The GitHub CLI (gh) is not installed. Settings > GitHub says how to connect")?;
    if output.status.success() { Ok(String::from_utf8_lossy(&output.stdout).trim().to_owned()) } else { Err(String::from_utf8_lossy(&output.stderr).trim().to_owned()) }
}

#[derive(Serialize)]
pub struct Sent {
    url: String,
}

fn copy(from: &Path, to: &Path) -> Result<()> {
    fs::create_dir_all(to).map_err(err)?;
    for entry in fs::read_dir(from).map_err(err)?.flatten() {
        let name = entry.file_name();
        let kind = entry.file_type().map_err(err)?;
        // What was built, what others wrote, and anything hidden, such as a .env.
        let skipped = name.to_str().is_none_or(|name| name.starts_with('.') || super::SKIPPED.contains(&name) || name == "core.wasm");
        if skipped || kind.is_symlink() {
            continue;
        }
        if kind.is_dir() {
            copy(&entry.path(), &to.join(name))?;
        } else {
            fs::copy(entry.path(), to.join(name)).map_err(err)?;
        }
    }
    Ok(())
}

/// Opens a pull request with one of the user's own plugins, from a fork of their account.
#[tauri::command]
pub async fn plugin_publish(name: String, title: String, about: String) -> Result<Sent> {
    let from = mine()?.join(id(&name)?);
    tokio::task::spawn_blocking(move || {
        let user = gh(&["api", "user", "--jq", ".login"])?;
        let work = std::env::temp_dir().join(format!("brisa-publish-{name}-{}", std::process::id()));
        if work.exists() {
            fs::remove_dir_all(&work).map_err(err)?;
        }
        let done = publish(&from, &work, &name, &user, &title, &about);
        let _ = fs::remove_dir_all(&work);
        done
    })
    .await
    .map_err(err)?
}

fn publish(from: &Path, work: &Path, name: &str, user: &str, title: &str, about: &str) -> Result<Sent> {
    let own = REPOSITORY.starts_with(&format!("{user}/"));
    let repository = if own { REPOSITORY.to_owned() } else { gh(&["api", "--method", "POST", &format!("repos/{REPOSITORY}/forks"), "--jq", ".full_name"])? };
    if !own {
        // The clone below has only the newest commit, which the fork has to know. A fork that went its own way may know it too.
        let _ = gh(&["api", "--method", "POST", &format!("repos/{repository}/merge-upstream"), "-f", "branch=master"]);
    }
    let official = format!("https://github.com/{REPOSITORY}.git");
    git(&["clone", "--quiet", "--depth", "1", "--filter=blob:none", "--sparse", "--", &official, &work.to_string_lossy()], None)?;
    let inside = Some(work);
    git(&["sparse-checkout", "set", &format!("plugins/{name}")], inside)?;
    let branch = format!("plugin/{name}");
    git(&["checkout", "--quiet", "-b", &branch], inside)?;
    let folder = work.join("plugins").join(name);
    let owners = fs::read_to_string(folder.join("OWNERS")).unwrap_or_else(|_| format!("{user}\n"));
    if folder.exists() {
        fs::remove_dir_all(&folder).map_err(err)?;
    }
    copy(from, &folder)?;
    fs::write(folder.join("OWNERS"), owners).map_err(err)?;
    git(&["add", "--all"], inside)?;
    if git(&["status", "--porcelain"], inside)?.is_empty() {
        return Err("It is published already, just as it is".into());
    }
    git(&["commit", "--quiet", "-m", title], inside)?;
    let helper = "credential.helper=!gh auth git-credential";
    // The branch of a try before is only of this plugin, so it can be replaced.
    let (to, what) = (format!("https://github.com/{repository}.git"), format!("HEAD:refs/heads/{branch}"));
    let push = || git(&["-c", "credential.helper=", "-c", helper, "push", "--quiet", "--force", &to, &what], inside);
    // GitHub makes a new fork little by little.
    if push().is_err() {
        std::thread::sleep(Duration::from_secs(5));
        push()?;
    }
    let owner = repository.split('/').next().unwrap_or(user);
    let head = format!("{owner}:{branch}");
    let open = gh(&["api", &format!("repos/{REPOSITORY}/pulls?state=open&head={head}"), "--jq", ".[0].html_url // \"\""])?;
    if !open.is_empty() {
        return Ok(Sent { url: open });
    }
    let fields = [format!("title={title}"), format!("head={head}"), "base=master".into(), format!("body={about}")];
    let mut args = vec!["api", "--method", "POST", "repos/pagoru/brisa/pulls", "--jq", ".html_url"];
    for field in &fields {
        args.extend(["-f", field]);
    }
    Ok(Sent { url: gh(&args)? })
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Write;

    fn zip_of(files: &[(&str, &str)]) -> Vec<u8> {
        let mut zip = zip::ZipWriter::new(Cursor::new(Vec::new()));
        for (name, text) in files {
            zip.start_file(*name, zip::write::SimpleFileOptions::default()).unwrap();
            zip.write_all(text.as_bytes()).unwrap();
        }
        zip.finish().unwrap().into_inner()
    }

    fn folder(name: &str) -> std::path::PathBuf {
        let folder = std::env::temp_dir().join(format!("brisa-market-{name}-{}", std::process::id()));
        let _ = fs::remove_dir_all(&folder);
        folder
    }

    #[test]
    fn a_new_version_takes_the_place_of_the_old_one() {
        let all = folder("put");
        for text in ["one", "two"] {
            with_new(&all, |new| {
                unpack(zip_of(&[("plugin.json", r#"{"id":"a"}"#), (&format!("{text}.ts"), text)]), new)?;
                assert_eq!(id_in(new)?, "a");
                put(&all, new, "a", &json!({}))
            })
            .unwrap();
        }
        let mut names: Vec<_> = fs::read_dir(all.join("a")).unwrap().map(|it| it.unwrap().file_name().into_string().unwrap()).collect();
        names.sort();
        assert_eq!(names, [FROM, "plugin.json", "two.ts"]);
        assert_eq!(fs::read_dir(&all).unwrap().count(), 1);
        fs::remove_dir_all(all).unwrap();
    }

    #[test]
    fn nothing_is_unpacked_outside() {
        let all = folder("outside");
        fs::create_dir_all(&all).unwrap();
        assert!(unpack(zip_of(&[("../bad.ts", "x")]), &all).is_err());
        assert!(!all.parent().unwrap().join("bad.ts").exists());
        fs::remove_dir_all(all).unwrap();
    }

    #[test]
    fn rust_must_come_built() {
        let all = folder("rust");
        let done = with_new(&all, |new| {
            unpack(zip_of(&[("plugin.json", r#"{"id":"a"}"#), ("core/Cargo.toml", "")]), new)?;
            put(&all, new, "a", &json!({}))
        });
        assert!(done.unwrap_err().contains("core.wasm"));
        assert_eq!(fs::read_dir(&all).unwrap().count(), 0);
        fs::remove_dir_all(all).unwrap();
    }
}

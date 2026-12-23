//! The Deno KRV and Deno KV databases of a project (docs/database-krv.md, docs/database-kv.md). The work is done by
//! app/core/krv and app/core/kv, each in a Deno process for each project that starts when the Database card first asks
//! for something. This starts it with only the permissions that it needs, passes questions and answers along, and keeps
//! the secrets that the user typed.

use crate::db::{self, Failure, export, store};
use serde::{Deserialize, Serialize};
use serde_json::{Map, Value, json};
use sha2::{Digest, Sha256};
use std::{
    collections::{BTreeMap, BTreeSet, HashMap, VecDeque},
    path::{Path, PathBuf},
    process::Stdio,
    sync::{Arc, Mutex},
};
use store::{Keep, Secret};
use tauri::{AppHandle, Manager, State, Url, path::BaseDirectory};
use tokio::{
    io::{AsyncBufReadExt, AsyncWriteExt, BufReader},
    process::Child,
    sync::{Mutex as Waiting, mpsc, oneshot},
};

type Answer = std::result::Result<Value, Value>;

fn told(failure: impl Into<Failure>) -> Value {
    serde_json::to_value(failure.into()).unwrap_or_default()
}

fn err(e: impl std::fmt::Display) -> Failure {
    e.to_string().into()
}

/// Which of the two services. Each has its own process and permissions.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Service {
    Krv,
    Kv,
}

impl Service {
    /// Of its folder, its file of permissions and its secrets.
    fn name(self) -> &'static str {
        match self {
            Self::Krv => "krv",
            Self::Kv => "kv",
        }
    }
    fn file(self) -> String {
        format!("{}.json", self.name())
    }
}

/// What the user allowed for a project, in `krv.json` or `kv.json` next to the settings. Only a choice in the card adds to it: the
/// project's code runs in the process that has these permissions.
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
#[serde(default)]
struct Grants {
    /// It has a remote database.
    network: bool,
    /// Of database files outside the project.
    folders: BTreeSet<PathBuf>,
    /// Where the typed secrets of a database are, by its key.
    keeps: BTreeMap<String, Keep>,
}

const LIBRARY: &str = "@da/deno-krv";
const SPECIFIER: &str = "jsr:@da/deno-krv@^1.5.3";

type All = BTreeMap<String, Grants>;

fn all(of: Service) -> db::Result<All> {
    let file = of.file();
    match crate::settings::read(&file)?.text {
        Some(text) => serde_json::from_str(&text).map_err(|e| format!("{file}: {e}").into()),
        None => Ok(All::new()),
    }
}

/// One at a time, as each change reads and writes the whole file.
static ALONE: Mutex<()> = Mutex::new(());

fn allow(of: Service, root: &str, change: impl FnOnce(&mut Grants)) -> db::Result<()> {
    let _alone = ALONE.lock().unwrap();
    let mut all = all(of)?;
    let before = all.get(root).cloned().unwrap_or_default();
    let grants = all.entry(root.to_owned()).or_default();
    change(grants);
    if *grants == before {
        return Ok(());
    }
    let text = serde_json::to_string_pretty(&all).map_err(err)?;
    Ok(crate::settings::replace(&of.file(), &text)?)
}

fn read_json(path: &Path) -> Option<Value> {
    let text = std::fs::read_to_string(path).ok()?;
    serde_json::from_str(&crate::toolchain::jsonc::strip(&text)).ok()
}

/// `deno.json` of a folder.
fn config(folder: &Path) -> Option<Value> {
    ["deno.json", "deno.jsonc"].iter().find_map(|name| read_json(&folder.join(name)))
}

/// What an import leads to: a file by its address, so that the map can be anywhere.
fn target(folder: &Path, to: &str) -> String {
    if !(to.starts_with("./") || to.starts_with("../") || to.starts_with('/')) {
        return to.to_owned();
    }
    let path = folder.join(to.trim_start_matches("./"));
    let made = if to.ends_with('/') { Url::from_directory_path(path) } else { Url::from_file_path(path) };
    made.map_or_else(|()| to.to_owned(), Into::into)
}

type Imports = BTreeMap<String, String>;

/// What `deno.json` and `package.json` of one folder say. The first one to say a name wins.
fn imports_of(folder: &Path) -> Imports {
    let mut found = Imports::new();
    let mut add = |folder: &Path, all: Option<&Map<String, Value>>| {
        for (name, to) in all.into_iter().flatten() {
            let Some(to) = to.as_str() else { continue };
            // In deno.json a package also gives what is under it, which an import map has to say.
            if let Some((scheme, package)) = to.split_once(':').filter(|(s, _)| matches!(*s, "npm" | "jsr"))
                && !name.ends_with('/')
            {
                let package = package.trim_start_matches('/');
                found.entry(format!("{name}/")).or_insert_with(|| format!("{scheme}:/{package}/"));
            }
            found.entry(name.clone()).or_insert_with(|| target(folder, to));
        }
    };
    let of = |v: &Value, key: &str| v.get(key).and_then(Value::as_object).cloned();
    if let Some(own) = config(folder) {
        if let Some(file) = own.get("importMap").and_then(Value::as_str).map(|f| folder.join(f)) {
            add(file.parent().unwrap_or(folder), read_json(&file).and_then(|m| of(&m, "imports")).as_ref());
        }
        add(folder, of(&own, "imports").as_ref());
    }
    if let Some(package) = read_json(&folder.join("package.json")) {
        for key in ["dependencies", "devDependencies"] {
            let all = of(&package, key).unwrap_or_default().into_iter();
            add(folder, Some(&all.filter_map(|(name, v)| Some((name.clone(), dependency(&name, v.as_str()?)?.into()))).collect()));
        }
    }
    found
}

/// A dependency of `package.json` as Deno names it. JSR ones come as `jsr:^1` or `npm:@jsr/std__ulid@^1`.
fn dependency(name: &str, version: &str) -> Option<String> {
    if let Some((scope, rest)) = version.strip_prefix("npm:@jsr/").and_then(|v| v.split_once("__")) {
        return Some(format!("jsr:@{scope}/{rest}"));
    }
    if let Some(version) = version.strip_prefix("jsr:") {
        return Some(if version.starts_with('@') { format!("jsr:{version}") } else { format!("jsr:{name}@{version}") });
    }
    if version.starts_with("npm:") {
        return Some(version.to_owned());
    }
    (!version.contains([':', '/'])).then(|| format!("npm:{name}@{version}"))
}

/// Folders above the project whose `deno.json` counts in it: the one of its workspace, or the nearest when it has none.
fn above(root: &Path) -> Option<PathBuf> {
    let own = config(root).is_some();
    root.ancestors().skip(1).find(|f| config(f).is_some_and(|c| !own || c.get("workspace").is_some())).map(Path::to_owned)
}

/// Folders in the project with a `deno.json` or `package.json` of their own, the nearest to its root first.
fn inside(root: &Path) -> Vec<PathBuf> {
    const SKIP: [&str; 6] = ["node_modules", "vendor", "dist", "build", "target", "coverage"];
    let (mut found, mut level) = (Vec::new(), vec![root.to_owned()]);
    for _ in 0..5 {
        let mut next = Vec::new();
        for entry in level.iter().filter_map(|f| std::fs::read_dir(f).ok()).flatten().flatten() {
            let name = entry.file_name();
            let name = name.to_string_lossy();
            // Links are not followed: they may lead anywhere.
            if entry.file_type().is_ok_and(|t| t.is_dir()) && !name.starts_with('.') && !SKIP.contains(&&*name) {
                next.push(entry.path());
            }
        }
        next.sort();
        let has = |f: &&PathBuf| ["deno.json", "deno.jsonc", "package.json"].iter().any(|name| f.join(name).is_file());
        found.extend(next.iter().filter(has).cloned());
        level = next;
    }
    found
}

/// The imports of a project, as its own Deno would have them, and those that differ in a folder of it, by its address.
fn imports(root: &Path) -> (Imports, BTreeMap<String, Imports>) {
    let mut all = imports_of(root);
    let mut add = |more: &Imports| {
        for (name, to) in more {
            all.entry(name.clone()).or_insert_with(|| to.clone());
        }
    };
    above(root).iter().for_each(|f| add(&imports_of(f)));
    let folders = inside(root).into_iter().map(|f| (target(&f, "./"), imports_of(&f))).collect::<Vec<_>>();
    // Also for the files that are run from elsewhere, as those of a copy.
    folders.iter().for_each(|(_, own)| add(own));
    let differ = |own: Imports| own.into_iter().filter(|(name, to)| all.get(name) != Some(to)).collect::<Imports>();
    let scopes = folders.into_iter().map(|(at, own)| (at, differ(own))).filter(|(_, own)| !own.is_empty()).collect();
    (all, scopes)
}

/// The project's own imports. For Deno KRV, with ours in place of deno-krv, which passes on to the project's version of it.
fn import_map(of: Service, root: &Path, service: &Path) -> String {
    let (mut imports, mut scopes) = imports(root);
    imports.insert("typescript".into(), "npm:typescript@5.9.3".into());
    imports.insert("jsonc-parser".into(), "npm:jsonc-parser@3.3.1".into());
    if of == Service::Kv {
        return json!({ "imports": imports, "scopes": scopes }).to_string();
    }
    let library = imports.get(LIBRARY).cloned().unwrap_or_else(|| SPECIFIER.into());
    let shim = target(service, "./shim.ts");
    // Code may also name the package in full.
    for name in [LIBRARY, "jsr:@da/deno-krv", SPECIFIER, library.as_str()] {
        imports.insert(name.into(), shim.clone());
    }
    imports.remove(&format!("{LIBRARY}/"));
    imports.insert("brisa:deno-krv".into(), library);
    for own in scopes.values_mut() {
        own.retain(|name, _| name.trim_end_matches('/') != LIBRARY);
    }
    json!({ "imports": imports, "scopes": scopes }).to_string()
}

type Asked = Arc<Mutex<HashMap<u64, oneshot::Sender<Answer>>>>;

struct Running {
    input: mpsc::UnboundedSender<String>,
    asked: Asked,
    /// What it wrote about itself last, for when it ends.
    log: Arc<Mutex<VecDeque<String>>>,
    /// What it was started with: when that changes, it starts again.
    made: (String, Grants),
    next: Mutex<u64>,
    _child: Child,
}

impl Running {
    async fn ask(&self, method: &str, key: &str, args: &Value) -> Answer {
        let (send, answer) = oneshot::channel();
        let id = {
            let mut next = self.next.lock().unwrap();
            *next += 1;
            *next
        };
        self.asked.lock().unwrap().insert(id, send);
        let line = json!({ "id": id, "method": method, "key": key, "args": args }).to_string();
        if self.input.send(line).is_err() {
            self.asked.lock().unwrap().remove(&id);
        }
        answer.await.unwrap_or_else(|_| {
            let log = self.log.lock().unwrap().iter().cloned().collect::<Vec<_>>().join("\n");
            let why = if log.is_empty() { "It was closed.".into() } else { log };
            Err(told(format!("The Deno process of these databases ended. {why}")))
        })
    }
}

#[derive(Default)]
pub struct Krv(Waiting<HashMap<(Service, String), Arc<Running>>>);

impl Krv {
    async fn get(&self, of: Service, root: &str, app: &AppHandle) -> db::Result<Arc<Running>> {
        let mut all = self.0.lock().await;
        let service = script(of, app)?;
        let folder = service.parent().unwrap_or(Path::new("")).to_owned();
        let path = PathBuf::from(root);
        let owner = root.to_owned();
        let made = db::blocking(move || {
            let grants = self::all(of)?.remove(&owner).unwrap_or_default();
            // Not a permission.
            Ok((import_map(of, &path, &folder), Grants { keeps: BTreeMap::new(), ..grants }))
        })
        .await?;
        let at = (of, root.to_owned());
        if let Some(old) = all.get(&at)
            && old.made == made
            && !old.input.is_closed()
        {
            return Ok(old.clone());
        }
        let running = Arc::new(start(of, root, &service, made)?);
        all.insert(at, running.clone());
        Ok(running)
    }

    pub fn close_all(&self) {
        if let Ok(mut all) = self.0.try_lock() {
            all.clear();
        }
    }
}

fn script(of: Service, app: &AppHandle) -> db::Result<PathBuf> {
    let main = format!("{}/main.ts", of.name());
    if cfg!(debug_assertions) {
        return Ok(PathBuf::from(env!("CARGO_MANIFEST_DIR")).join(main));
    }
    app.path().resolve(main, BaseDirectory::Resource).map_err(err)
}

/// Where the service keeps what is about a project on this computer.
fn state_of(of: Service, root: &str) -> db::Result<PathBuf> {
    let name: String = Sha256::digest(root).iter().take(12).map(|b| format!("{b:02x}")).collect();
    Ok(crate::settings::folder()?.join(of.name()).join(name))
}

/// The files where Deno keeps what `Deno.openKv()` opens, by the `deno.json` that it does that for. Whatever the project
/// runs may use them.
fn own(root: &Path) -> BTreeMap<String, PathBuf> {
    let Ok(deno) = crate::types::deno_of(root) else { return BTreeMap::new() };
    let mut command = crate::spawn::command(deno);
    crate::toolchain::apply(&mut command, root);
    let told = command.args(["info", "--json"]).current_dir(root).output().ok();
    let told = told.and_then(|o| serde_json::from_slice::<Value>(&o.stdout).ok()).unwrap_or_default();
    let Some(kept) = told["originStorage"].as_str().map(PathBuf::from) else { return BTreeMap::new() };
    let file = |config: &Path| {
        let digest: String = Sha256::digest(Url::from_file_path(config).ok()?.as_str()).iter().map(|b| format!("{b:02x}")).collect();
        Some(kept.join(digest).join("kv.sqlite3"))
    };
    let of = |folder: &Path| ["deno.json", "deno.jsonc"].map(|name| folder.join(name)).into_iter().find(|f| f.is_file());
    let folders = std::iter::once(root.to_owned()).chain(inside(root));
    let mut all: BTreeMap<_, _> = folders.filter_map(|f| of(&f)).filter_map(|c| Some((c.to_string_lossy().into_owned(), file(&c)?))).collect();
    // Of a folder without its own.
    if let Some(path) = of(root).or_else(|| of(&above(root)?)).and_then(|c| file(&c)) {
        all.insert(String::new(), path);
    }
    all
}

/// The permissions of the process. The project's own code runs in it.
fn permissions(root: &Path, service: &Path, state: &Path, grants: &Grants, own: &BTreeMap<String, PathBuf>) -> db::Result<Vec<String>> {
    let kept = own.values().filter_map(|p| p.parent()).collect::<BTreeSet<_>>();
    let folders = [root, state].into_iter().chain(grants.folders.iter().map(PathBuf::as_path)).chain(kept);
    let write = folders.map(|p| p.to_string_lossy().into_owned()).collect::<Vec<_>>();
    let mut read = write.clone();
    // Both, as they share files.
    read.extend(["krv", "kv"].map(|name| service.with_file_name(name).to_string_lossy().into_owned()));
    // Deno separates paths with commas, and knows no way to write one.
    if let Some(path) = read.iter().find(|p| p.contains(',')) {
        return Err(format!("{path}: Deno databases cannot be opened in a folder with a comma in its name.").into());
    }
    let mut all = vec![
        "--no-prompt".to_owned(),
        "--allow-env".into(),
        format!("--allow-read={}", read.join(",")),
        format!("--allow-write={}", write.join(",")),
        // What is there can run programs.
        format!("--deny-write={}", root.join(".git").to_string_lossy()),
    ];
    if grants.network {
        all.push("--allow-net".into());
    }
    Ok(all)
}

fn start(of: Service, root: &str, script: &Path, made: (String, Grants)) -> db::Result<Running> {
    let project = Path::new(root);
    let state = state_of(of, root)?;
    let own = if of == Service::Kv { own(project) } else { BTreeMap::new() };
    std::fs::create_dir_all(&state).map_err(err)?;
    let map = state.join("imports.json");
    std::fs::write(&map, &made.0).map_err(err)?;
    let mut command = crate::spawn::command(crate::types::deno_of(project)?);
    crate::toolchain::apply(&mut command, project);
    command
        .args(["run", "--quiet", "--no-config", "--no-lock", "--unstable-kv", "--import-map"])
        .arg(&map)
        .args(permissions(project, script.parent().unwrap_or(project), &state, &made.1, &own)?)
        .arg(script)
        .arg(root)
        .arg(&state)
        .arg(serde_json::to_string(&own).map_err(err)?)
        .current_dir(root)
        .env("NO_COLOR", "1")
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());
    let mut command = tokio::process::Command::from(command);
    let mut child = command.kill_on_drop(true).spawn().map_err(|e| format!("Could not start Deno for the databases: {e}"))?;
    let (Some(mut stdin), Some(stdout), Some(stderr)) = (child.stdin.take(), child.stdout.take(), child.stderr.take()) else {
        return Err("No way to talk to Deno.".into());
    };
    let (input, mut queue) = mpsc::unbounded_channel::<String>();
    let asked = Asked::default();
    let log = Arc::new(Mutex::new(VecDeque::new()));
    tauri::async_runtime::spawn(async move {
        while let Some(line) = queue.recv().await {
            if stdin.write_all(format!("{line}\n").as_bytes()).await.is_err() {
                break;
            }
        }
    });
    let kept = log.clone();
    let errors = tauri::async_runtime::spawn(async move {
        let mut lines = BufReader::new(stderr).lines();
        while let Ok(Some(line)) = lines.next_line().await {
            let mut kept = kept.lock().unwrap();
            kept.push_back(line);
            if kept.len() > 12 {
                kept.pop_front();
            }
        }
    });
    let waiting = asked.clone();
    tauri::async_runtime::spawn(async move {
        #[derive(Deserialize)]
        struct Line {
            id: u64,
            #[serde(default)]
            value: Value,
            error: Option<Value>,
        }
        let mut lines = BufReader::new(stdout).lines();
        while let Ok(Some(line)) = lines.next_line().await {
            let Ok(Line { id, value, error }) = serde_json::from_str(&line) else { continue };
            if let Some(to) = waiting.lock().unwrap().remove(&id) {
                let _ = to.send(error.map_or(Ok(value), Err));
            }
        }
        // It ended: what it said about that comes first, then whoever waits is told.
        let _ = errors.await;
        waiting.lock().unwrap().clear();
    });
    Ok(Running { input, asked, log, made, next: Mutex::default(), _child: child })
}

/// Key, pepper and access token of a database.
#[derive(Clone, Debug, Default, Serialize, Deserialize)]
pub struct Secrets {
    #[serde(default)]
    key: String,
    #[serde(default)]
    pepper: String,
    #[serde(default)]
    token: String,
}

/// How they are named where secrets are kept.
fn name(of: Service, root: &str, key: &str) -> String {
    let hash: String = Sha256::digest(root).iter().take(12).map(|b| format!("{b:02x}")).collect();
    format!("{} {hash} {key}", of.name())
}

fn saved(of: Service, root: &str, key: &str) -> db::Result<Option<Secrets>> {
    let Some(keep) = all(of)?.get(root).and_then(|g| g.keeps.get(key).copied()) else { return Ok(None) };
    let text = store::secret(&name(of, root, key), Secret::Database, keep)?;
    Ok(text.and_then(|t| serde_json::from_str(&t).ok()))
}

/// Saves them, where they are not already, and forgets them where they were. Empty ones stay as they are.
fn save(of: Service, root: &str, key: &str, typed: Secrets, keep: Keep) -> db::Result<Secrets> {
    let old = saved(of, root, key)?.unwrap_or_default();
    let or = |new: String, old: String| if new.is_empty() { old } else { new };
    let secrets = Secrets { key: or(typed.key, old.key), pepper: or(typed.pepper, old.pepper), token: or(typed.token, old.token) };
    let name = name(of, root, key);
    let text = serde_json::to_string(&secrets).map_err(err)?;
    store::keep(&name, Secret::Database, keep, &text)?;
    let from = all(of)?.get(root).and_then(|g| g.keeps.get(key).copied());
    if let Some(from) = from.filter(|from| *from != keep) {
        store::forget(&name, Secret::Database, from)?;
    }
    allow(of, root, |g| {
        g.keeps.insert(key.into(), keep);
    })?;
    Ok(secrets)
}

fn forget(of: Service, root: &str, key: &str) -> db::Result<()> {
    let from = all(of)?.get(root).and_then(|g| g.keeps.get(key).copied());
    if let Some(keep) = from {
        store::forget(&name(of, root, key), Secret::Database, keep)?;
        allow(of, root, |g| {
            g.keeps.remove(key);
        })?;
    }
    Ok(())
}

async fn work<T: Send + 'static>(work: impl FnOnce() -> db::Result<T> + Send + 'static) -> std::result::Result<T, Value> {
    db::blocking(work).await.map_err(told)
}

/// Asks the service. When it needs secrets that the user typed once, they are looked up and it is asked again.
async fn ask(krv: &Krv, app: &AppHandle, of: Service, root: &str, key: &str, method: &str, args: Value) -> Answer {
    let running = krv.get(of, root, app).await.map_err(told)?;
    let error = match running.ask(method, key, &args).await {
        Err(e) if e["kind"] == "secrets" => e,
        answer => return answer,
    };
    let owner = error["key"].as_str().unwrap_or(key).to_owned();
    let (project, name) = (root.to_owned(), owner.clone());
    let Some(secrets) = work(move || saved(of, &project, &name)).await? else { return Err(error) };
    running.ask("secrets", &owner, &json!({ "secrets": secrets })).await?;
    running.ask(method, key, &args).await
}

/// Everything that a database can be asked for, by the name of a method of app/core/krv/main.ts or app/core/kv/main.ts.
#[tauri::command]
pub async fn krv(service: Service, root: String, key: String, method: String, args: Value, app: AppHandle, krv: State<'_, Krv>) -> Answer {
    // They have commands of their own, which ask the user or check what is allowed.
    if matches!(method.as_str(), "choose" | "secrets" | "export" | "import") {
        return Err(told("This is not asked for here."));
    }
    let answer = ask(&krv, &app, service, &root, &key, &method, args).await?;
    if method == "forget" {
        let project = root.clone();
        work(move || forget(service, &project, &key)).await?;
        withdraw(&krv, &app, service, &root).await?;
    }
    Ok(answer)
}

/// Takes back what no database of the project needs any more.
async fn withdraw(krv: &Krv, app: &AppHandle, of: Service, root: &str) -> std::result::Result<(), Value> {
    let found = ask(krv, app, of, root, "", "databases", json!({})).await?;
    let all = found["all"].as_array().cloned().unwrap_or_default();
    let project = root.to_owned();
    work(move || {
        let remote = all.iter().any(|d| d["remote"] == true);
        let used = |folder: &PathBuf| all.iter().filter_map(|d| d["id"].as_str()).any(|id| Path::new(id).parent() == Some(folder));
        allow(of, &project, |g| {
            g.network &= remote;
            g.folders.retain(used);
        })
    })
    .await
}

#[derive(Deserialize)]
#[serde(untagged)]
pub enum Choice {
    Remote { url: String, secrets: Secrets, keep: Keep },
    Path { path: PathBuf },
    Create { create: String },
    /// The one that Deno keeps for the project.
    Own { own: bool },
}

/// Opens or makes a database. The user chose it, so the process may read its folder, or use the network.
#[tauri::command]
pub async fn krv_choose(service: Service, root: String, choice: Choice, general: Value, app: AppHandle, krv: State<'_, Krv>) -> Answer {
    let (project, allowed) = (root.clone(), match &choice {
        Choice::Path { path } => path.parent().filter(|p| !p.starts_with(&root)).map(Path::to_owned),
        _ => None,
    });
    let remote = matches!(choice, Choice::Remote { .. });
    work(move || {
        allow(service, &project, |g| {
            g.network |= remote;
            g.folders.extend(allowed);
        })
    })
    .await?;
    let choose = |choice: Value| ask(&krv, &app, service, &root, "", "choose", json!({ "choice": choice, "general": general }));
    match choice {
        Choice::Path { path } => match choose(json!({ "path": path })).await {
            Err(e) => {
                withdraw(&krv, &app, service, &root).await?;
                Err(e)
            }
            made => made,
        },
        Choice::Create { create } => choose(json!({ "create": create })).await,
        Choice::Own { own } => choose(json!({ "own": own })).await,
        Choice::Remote { url, secrets, keep } => {
            if keep == Keep::File {
                work(|| Ok(crate::vault::VAULT.ready()?)).await?;
            }
            let made = match choose(json!({ "url": url, "secrets": secrets, "token": secrets.token })).await {
                Err(e) => {
                    withdraw(&krv, &app, service, &root).await?;
                    return Err(e);
                }
                Ok(made) => made,
            };
            let (project, id) = (root.clone(), made["id"].as_str().unwrap_or_default().to_owned());
            work(move || save(service, &project, &id, secrets, keep)).await?;
            Ok(made)
        }
    }
}

/// The key, the pepper and the token that the user typed. Empty ones stay as they were.
#[tauri::command]
pub async fn krv_secrets(service: Service, root: String, key: String, secrets: Secrets, keep: Keep, app: AppHandle, krv: State<'_, Krv>) -> Answer {
    let (project, id) = (root.clone(), key.clone());
    let all = work(move || save(service, &project, &id, secrets, keep)).await?;
    ask(&krv, &app, service, &root, &key, "secrets", json!({ "secrets": all })).await
}

/// A backup file with a password, in a place that the user chose.
#[tauri::command]
pub async fn krv_file(root: String, key: String, path: PathBuf, password: String, restore: bool, general: Value, app: AppHandle, krv: State<'_, Krv>) -> Answer {
    use base64::prelude::{BASE64_STANDARD, Engine};
    if restore {
        let data = work(move || std::fs::read(path).map(|b| BASE64_STANDARD.encode(b)).map_err(err)).await?;
        return ask(&krv, &app, Service::Krv, &root, &key, "import", json!({ "data": data, "password": password, "general": general })).await;
    }
    let data = ask(&krv, &app, Service::Krv, &root, &key, "export", json!({ "password": password })).await?;
    work(move || {
        let bytes = BASE64_STANDARD.decode(data.as_str().unwrap_or_default()).map_err(err)?;
        std::fs::write(path, bytes).map_err(err)?;
        Ok(Value::Null)
    })
    .await
}

/// How the project imports deno-krv, if it does.
#[tauri::command]
pub async fn krv_find(root: String) -> db::Result<Option<String>> {
    db::blocking(move || Ok(imports(Path::new(&root)).0.remove(LIBRARY))).await
}

/// Whether the project has code that opens Deno KV itself.
#[tauri::command]
pub async fn kv_find(root: String) -> db::Result<bool> {
    db::blocking(move || Ok(opens_kv(Path::new(&root)))).await
}

fn opens_kv(root: &Path) -> bool {
    let code = |p: &Path| p.extension().is_some_and(|e| ["ts", "tsx", "mts", "js", "jsx", "mjs"].iter().any(|x| e == *x));
    let small = |p: &Path| p.metadata().is_ok_and(|m| m.len() < 500_000);
    let skip = |name: &std::ffi::OsStr| ["node_modules", "vendor", "dist", "build", "target", "coverage"].iter().any(|x| name == *x);
    let files = ignore::WalkBuilder::new(root).filter_entry(move |e| e.depth() == 0 || !skip(e.file_name())).build();
    files.flatten().any(|e| code(e.path()) && small(e.path()) && std::fs::read_to_string(e.path()).is_ok_and(|t| t.contains("Deno.openKv")))
}

/// Ends the processes of a project that closes.
#[tauri::command]
pub async fn krv_stop(root: String, krv: State<'_, Krv>) -> db::Result<()> {
    krv.0.lock().await.retain(|(_, of), _| *of != root);
    Ok(())
}

/// Rows that the card has, as text. A value that is not there is `null`, and one that was not chosen is not said.
#[tauri::command]
pub async fn krv_text(names: Vec<String>, rows: Vec<Vec<Option<Value>>>, format: export::Format) -> db::Result<String> {
    use export::{Field, Format};
    let field = |value: Option<Value>| match value {
        None => Field::Absent,
        Some(Value::Null) => Field::Null,
        Some(Value::Number(n)) => Field::Number(n.to_string()),
        Some(Value::String(text)) => Field::Text(text),
        Some(other) => Field::Text(other.to_string()),
    };
    let rows: Vec<Vec<Field>> = rows.into_iter().map(|row| row.into_iter().map(field).collect()).collect();
    match format {
        Format::Csv => Ok(export::separated(&names, &rows, ',')),
        Format::Tsv => Ok(export::separated(&names, &rows, '\t')),
        Format::Json => Ok(export::json(&names, &rows)),
        Format::Object => Ok(export::object(&names, &rows)?),
        Format::Sql => Err("These rows have no SQL.".into()),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    struct Folder(PathBuf);
    impl Folder {
        fn new(name: &str, files: &[(&str, &str)]) -> Self {
            let folder = std::env::temp_dir().join(format!("brisa-krv-{name}-{}", std::process::id()));
            for (file, text) in files {
                let path = folder.join(file);
                std::fs::create_dir_all(path.parent().unwrap()).unwrap();
                std::fs::write(path, text).unwrap();
            }
            Self(folder)
        }
    }
    impl Drop for Folder {
        fn drop(&mut self) {
            let _ = std::fs::remove_dir_all(&self.0);
        }
    }

    #[test]
    fn takes_the_imports_of_the_project() {
        let project = Folder::new(
            "imports",
            &[
                ("deno.jsonc", r#"{ "workspace": ["./apps/*"], /* own */ "imports": { "@da/deno-krv": "jsr:@da/deno-krv@1.5.0", "@/": "./src/", "zod": "npm:zod@3", }, }"#),
                ("apps/web/deno.json", r#"{ "imports": { "zod": "npm:zod@4", "ui": "./ui.ts", "@std/ulid": "jsr:@std/ulid@1" } }"#),
                ("node_modules/x/package.json", r#"{ "dependencies": { "deep": "1" } }"#),
                ("package.json", r#"{ "dependencies": { "ms": "^2.1.0", "own": "workspace:*", "@std/path": "npm:@jsr/std__path@^1" } }"#),
            ],
        );
        let (all, scopes) = imports(&project.0);
        let at = |path: &str| Url::from_file_path(project.0.join(path)).unwrap().to_string();
        assert_eq!(all["@/"], at("src") + "/");
        assert_eq!((all["zod"].as_str(), all["zod/"].as_str()), ("npm:zod@3", "npm:/zod@3/"));
        assert_eq!((all["ui"].clone(), all["ms"].as_str(), all.get("own")), (at("apps/web/ui.ts"), "npm:ms@^2.1.0", None));
        assert_eq!((all["@std/ulid"].as_str(), all["@std/path"].as_str(), all.get("deep")), ("jsr:@std/ulid@1", "jsr:@std/path@^1", None));
        // Each folder keeps its own version.
        assert_eq!(scopes[&(at("apps/web") + "/")]["zod"], "npm:zod@4");
        // The workspace counts when only a part of it is open.
        let part = imports(&project.0.join("apps/web")).0;
        assert_eq!((part["zod"].as_str(), part["@/"].clone()), ("npm:zod@4", at("src") + "/"));

        let map: Value = serde_json::from_str(&import_map(Service::Krv, &project.0, Path::new("/app/krv"))).unwrap();
        assert!(map["imports"][LIBRARY].as_str().unwrap().ends_with("/app/krv/shim.ts"));
        assert_eq!(map["imports"]["brisa:deno-krv"], "jsr:@da/deno-krv@1.5.0");
        let map: Value = serde_json::from_str(&import_map(Service::Kv, &project.0, Path::new("/app/kv"))).unwrap();
        assert_eq!(map["imports"][LIBRARY], "jsr:@da/deno-krv@1.5.0");
    }

    #[test]
    fn only_what_was_chosen_is_allowed() {
        let of = |grants: &Grants| permissions(Path::new("/p"), Path::new("/app/krv"), Path::new("/state"), grants, &BTreeMap::new()).unwrap().join(" ");
        let none = of(&Grants::default());
        assert!(none.contains("--allow-read=/p,/state,/app/krv,/app/kv ") && none.contains("--allow-write=/p,/state ") && !none.contains("net"));
        let more = of(&Grants { network: true, folders: [PathBuf::from("/other")].into(), ..Default::default() });
        assert!(more.contains("--allow-write=/p,/state,/other ") && more.contains("--allow-net"));
        assert!(permissions(Path::new("/a,/"), Path::new("/app/krv"), Path::new("/s"), &Grants::default(), &BTreeMap::new()).is_err());
        let own = BTreeMap::from([("/p/deno.json".to_owned(), PathBuf::from("/deno/x/kv.sqlite3"))]);
        let kept = permissions(Path::new("/p"), Path::new("/app/kv"), Path::new("/state"), &Grants::default(), &own).unwrap().join(" ");
        assert!(kept.contains("--allow-write=/p,/state,/deno/x "));
    }

    #[test]
    fn finds_code_that_opens_deno_kv() {
        let project = Folder::new("opens", &[("node_modules/x/a.js", "Deno.openKv()"), ("notes.md", "Deno.openKv()"), ("src/a.ts", "Deno.serve()")]);
        assert!(!opens_kv(&project.0));
        std::fs::write(project.0.join("src/b.ts"), "const kv = await Deno.openKv();").unwrap();
        assert!(opens_kv(&project.0));
    }
}

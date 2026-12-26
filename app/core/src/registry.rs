//! Finds packages that export a name, for the import completion in Deno and Node projects (docs/registry-completion.md).
//! Requests go to jsr.io, api.jsr.io and registry.npmjs.org, only when the editor asks, and only the typed word is sent.

use crate::registry_scan::{self as scan, Export};
use reqwest::Client;
use serde::{Deserialize, Serialize, de::DeserializeOwned};
use serde_json::Value;
use std::{
    collections::{HashMap, HashSet},
    fs,
    path::{Path, PathBuf},
    sync::{
        Arc, Mutex,
        atomic::{AtomicBool, Ordering},
    },
    time::{Duration, SystemTime, UNIX_EPOCH},
};
use tauri::{AppHandle, Manager, State};
use tokio::{
    sync::Semaphore,
    task::{AbortHandle, JoinSet},
};

pub mod library;

type Result<T> = std::result::Result<T, String>;

const API: &str = "https://api.jsr.io";
const SITE: &str = "https://jsr.io";
const NPM: &str = "https://registry.npmjs.org";
/// Answers are kept this long, in memory and (for the standard library) on disk.
const FRESH: Duration = Duration::from_secs(24 * 60 * 60);
/// Requests at once while reading packages.
const PARALLEL: usize = 8;
/// Packages from the general search whose exports are read.
const CANDIDATES: usize = 8;
/// Rows returned.
const LIMIT: usize = 12;
/// `export * from` is followed this deep.
const DEPTH: usize = 3;
/// A search that takes longer is given up with an error (the standard library is read once, which takes longer).
const SEARCH_TIMEOUT: Duration = Duration::from_secs(45);
const INDEX_TIMEOUT: Duration = Duration::from_secs(150);
/// The saved cache keeps at most this many answers and this many bytes; the oldest go first.
const MAX_ENTRIES: usize = 400;
const MAX_BYTES: usize = 3 * 1024 * 1024;

#[derive(Serialize, Deserialize, Clone, Debug, Default)]
pub struct Compat {
    pub deno: bool,
    pub node: bool,
    pub bun: bool,
    pub browser: bool,
    pub workerd: bool,
}

/// A package that exports a name, with what the preview card shows.
#[derive(Serialize, Deserialize, Clone, Debug)]
pub struct Hit {
    /// `std` for the standard library, `jsr` for any other JSR package, `npm` for an npm package.
    pub source: String,
    pub scope: String,
    pub package: String,
    /// `@scope/name`, also the key in `deno.json`.
    pub id: String,
    /// What the import names: `@scope/name`, or with the export's sub-path.
    pub specifier: String,
    pub name: String,
    pub kind: String,
    pub signature: String,
    pub doc: String,
    pub version: String,
    pub description: String,
    pub score: Option<u32>,
    /// Downloads in the last week, from npm.
    #[serde(default)]
    pub weekly: Option<u64>,
    pub compat: Compat,
    pub updated: String,
    pub repo: String,
    /// The value for `deno.json`: `jsr:@scope/name@^version`.
    pub value: String,
    /// The version range for a `package.json`: `^version`.
    #[serde(default)]
    pub range: String,
    pub link: String,
}

/// What one package exports, by export key (`.` or `./parse-args`).
#[derive(Serialize, Deserialize, Clone, Debug)]
struct Entry {
    key: String,
    export: Export,
}

#[derive(Serialize, Deserialize, Clone, Debug)]
struct Package {
    scope: String,
    name: String,
    version: String,
    description: String,
    score: Option<u32>,
    compat: Compat,
    updated: String,
    repo: String,
}

#[derive(Serialize, Deserialize, Default)]
struct Index {
    made: u64,
    packages: Vec<Package>,
    /// Name → what exports it, as (package index, entry).
    names: HashMap<String, Vec<(usize, Entry)>>,
}

/// Answers kept in memory and in `registry/cache.json` of Brisa's cache folder, by key, with when each was made.
#[derive(Default)]
pub struct Store {
    map: Mutex<HashMap<String, (u64, Value)>>,
    loaded: AtomicBool,
    file: Mutex<Option<PathBuf>>,
}

impl Store {
    /// Reads the saved answers, once.
    fn open(&self, file: Option<PathBuf>) {
        if self.loaded.swap(true, Ordering::SeqCst) {
            return;
        }
        if let Some(saved) = file
            .as_ref()
            .and_then(|f| fs::read_to_string(f).ok())
            .and_then(|t| serde_json::from_str::<HashMap<String, (u64, Value)>>(&t).ok())
        {
            *self.map.lock().unwrap() = saved;
        }
        *self.file.lock().unwrap() = file;
    }

    /// An answer no older than `FRESH`.
    fn fresh<T: DeserializeOwned>(&self, key: &str) -> Option<T> {
        self.read(key, Some(FRESH.as_secs()))
    }

    /// An answer of any age: all there is when offline.
    fn stale<T: DeserializeOwned>(&self, key: &str) -> Option<T> {
        self.read(key, None)
    }

    fn read<T: DeserializeOwned>(&self, key: &str, within: Option<u64>) -> Option<T> {
        let map = self.map.lock().unwrap();
        let (made, value) = map.get(key)?;
        if within.is_some_and(|w| now().saturating_sub(*made) >= w) {
            return None;
        }
        serde_json::from_value(value.clone()).ok()
    }

    fn put<T: Serialize>(&self, key: String, value: &T) {
        if let Ok(value) = serde_json::to_value(value) {
            self.map.lock().unwrap().insert(key, (now(), value));
        }
    }

    /// Writes the answers to disk, dropping the oldest until they fit.
    fn save(&self) {
        let Some(file) = self.file.lock().unwrap().clone() else {
            return;
        };
        let mut map = self.map.lock().unwrap();
        let mut text = prune(&mut map);
        // One more round if the size is still over after the count is.
        while text.len() > MAX_BYTES && !map.is_empty() {
            let drop = map.len().div_ceil(4);
            drop_oldest(&mut map, drop);
            text = serde_json::to_string(&*map).unwrap_or_default();
        }
        if let Some(dir) = file.parent()
            && fs::create_dir_all(dir).is_ok()
        {
            let _ = fs::write(file, text);
        }
    }

    /// Forgets everything, in memory and on disk.
    fn clear(&self) {
        self.map.lock().unwrap().clear();
        if let Some(file) = self.file.lock().unwrap().as_ref() {
            let _ = fs::remove_file(file);
        }
    }
}

fn drop_oldest(map: &mut HashMap<String, (u64, Value)>, count: usize) {
    let mut by_age: Vec<(u64, String)> = map.iter().map(|(k, (t, _))| (*t, k.clone())).collect();
    by_age.sort();
    for (_, key) in by_age.into_iter().take(count) {
        map.remove(&key);
    }
}

/// Keeps the newest `MAX_ENTRIES` and drops what is older than a week; returns the text to save.
fn prune(map: &mut HashMap<String, (u64, Value)>) -> String {
    let week = 7 * 24 * 60 * 60;
    map.retain(|_, (made, _)| now().saturating_sub(*made) < week);
    if map.len() > MAX_ENTRIES {
        drop_oldest(map, map.len() - MAX_ENTRIES);
    }
    serde_json::to_string(&*map).unwrap_or_default()
}

#[derive(Default)]
pub struct Cache {
    store: Arc<Store>,
    std: tokio::sync::Mutex<Option<Arc<Index>>>,
    /// Searches that run, by the editor's number for them, so one can be given up.
    running: Mutex<HashMap<u64, AbortHandle>>,
}

#[derive(Serialize, Deserialize)]
pub struct ImportEdit {
    pub at: usize,
    pub text: String,
}

fn http() -> Result<Client> {
    Client::builder()
        .user_agent("Brisa")
        .connect_timeout(Duration::from_secs(5))
        .timeout(Duration::from_secs(15))
        .build()
        .map_err(|e| e.to_string())
}

fn unreachable(e: reqwest::Error) -> String {
    format!("Could not reach the package registry: {e}")
}

async fn get(client: &Client, url: &str) -> Result<String> {
    let reply = client.get(url).send().await.map_err(unreachable)?;
    if !reply.status().is_success() {
        return Err(format!("{url}: {}", reply.status()));
    }
    reply.text().await.map_err(unreachable)
}

async fn json(client: &Client, url: &str) -> Result<Value> {
    serde_json::from_str(&get(client, url).await?).map_err(|e| e.to_string())
}

fn now() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_or(0, |d| d.as_secs())
}

fn package_of(item: &Value) -> Option<Package> {
    let flag = |key: &str| item["runtimeCompat"][key].as_bool().unwrap_or(false);
    let text = |key: &str| item[key].as_str().unwrap_or("").to_string();
    Some(Package {
        scope: item["scope"].as_str()?.to_string(),
        name: item["name"].as_str()?.to_string(),
        version: item["latestVersion"].as_str()?.to_string(),
        description: text("description"),
        score: item["score"].as_u64().map(|s| s as u32),
        compat: Compat {
            deno: flag("deno"),
            node: flag("node"),
            bun: flag("bun"),
            browser: flag("browser"),
            workerd: flag("workerd"),
        },
        updated: text("updatedAt"),
        repo: item["githubRepository"]["owner"]
            .as_str()
            .zip(item["githubRepository"]["name"].as_str())
            .map(|(o, n)| format!("{o}/{n}"))
            .unwrap_or_default(),
    })
}

/// The names a file exports, following `export *` and `export { } from` into the package's other files.
async fn exports_of(
    client: &Client,
    base: &str,
    path: String,
    seen: &mut HashMap<String, Vec<Export>>,
    depth: usize,
) -> Vec<Export> {
    if let Some(done) = seen.get(&path) {
        return done.clone();
    }
    seen.insert(path.clone(), Vec::new());
    let Ok(source) = get(client, &format!("{base}{path}")).await else {
        return Vec::new();
    };
    let found = scan::scan(&source);
    let mut all = found.exports;
    if depth < DEPTH {
        for from in found.stars {
            if let Some(next) = scan::resolve(&path, &from) {
                all.extend(Box::pin(exports_of(client, base, next, seen, depth + 1)).await);
            }
        }
        for (listed, from) in found.named {
            let Some(next) = scan::resolve(&path, &from) else {
                continue;
            };
            let there = Box::pin(exports_of(client, base, next, seen, depth + 1)).await;
            for name in listed {
                all.push(
                    there
                        .iter()
                        .find(|e| e.name == name)
                        .cloned()
                        .unwrap_or(Export {
                            name,
                            kind: "export".into(),
                            signature: String::new(),
                            doc: String::new(),
                        }),
                );
            }
        }
    }
    seen.insert(path, all.clone());
    all
}

/// Every export of a package, by export key, from its `_meta.json` and the files it points at.
async fn entries_of(client: &Client, package: &Package) -> Vec<Entry> {
    let base = format!(
        "{SITE}/@{}/{}/{}",
        package.scope, package.name, package.version
    );
    let Ok(meta) = json(client, &format!("{base}_meta.json")).await else {
        return Vec::new();
    };
    let Some(map) = meta["exports"].as_object() else {
        return Vec::new();
    };
    let mut keys: Vec<(&String, &Value)> = map.iter().collect();
    // The main entry first, so a name it re-exports is offered from there.
    keys.sort_by_key(|(k, _)| (k.as_str() != ".", k.to_string()));
    let mut seen = HashMap::new();
    let mut out = Vec::new();
    for (key, file) in keys {
        let Some(file) = file.as_str() else { continue };
        let path = format!("/{}", file.trim_start_matches("./"));
        for export in exports_of(client, &format!("{base}"), path, &mut seen, 0).await {
            out.push(Entry {
                key: key.clone(),
                export,
            });
        }
    }
    out
}

fn index_path(app: &AppHandle) -> Option<PathBuf> {
    app.path()
        .app_cache_dir()
        .ok()
        .map(|d| d.join("registry").join("std-index.json"))
}

/// The standard library's exports: read from disk when fresh, else built from jsr.io (some hundred small requests).
async fn std_index(app: &AppHandle, cache: &Cache, client: &Client) -> Result<Arc<Index>> {
    let mut held = cache.std.lock().await;
    if let Some(index) = held
        .as_ref()
        .filter(|i| now().saturating_sub(i.made) < FRESH.as_secs())
    {
        return Ok(index.clone());
    }
    let file = index_path(app);
    if let Some(index) = file
        .as_ref()
        .and_then(|f| fs::read_to_string(f).ok())
        .and_then(|t| serde_json::from_str::<Index>(&t).ok())
        && now().saturating_sub(index.made) < FRESH.as_secs()
    {
        let index = Arc::new(index);
        *held = Some(index.clone());
        return Ok(index);
    }
    let listing = json(client, &format!("{API}/scopes/std/packages?limit=100")).await?;
    let packages: Vec<Package> = listing["items"]
        .as_array()
        .map(|a| a.iter().filter_map(package_of).collect())
        .unwrap_or_default();
    let permits = Arc::new(Semaphore::new(PARALLEL));
    let mut tasks = JoinSet::new();
    for (i, package) in packages.iter().cloned().enumerate() {
        let (client, permits) = (client.clone(), permits.clone());
        tasks.spawn(async move {
            let _turn = permits.acquire().await;
            (i, entries_of(&client, &package).await)
        });
    }
    let mut names: HashMap<String, Vec<(usize, Entry)>> = HashMap::new();
    while let Some(done) = tasks.join_next().await {
        let Ok((i, entries)) = done else { continue };
        let mut taken = HashSet::new();
        for entry in entries {
            // One row per package and name, from its first export key.
            if taken.insert(entry.export.name.clone()) {
                names
                    .entry(entry.export.name.clone())
                    .or_default()
                    .push((i, entry));
            }
        }
    }
    let index = Arc::new(Index {
        made: now(),
        packages,
        names,
    });
    if let Some(file) = file
        && let Some(dir) = file.parent()
        && fs::create_dir_all(dir).is_ok()
        && let Ok(text) = serde_json::to_string(&*index)
    {
        let _ = fs::write(file, text);
    }
    *held = Some(index.clone());
    Ok(index)
}

fn specifier(package: &Package, key: &str) -> String {
    let id = format!("@{}/{}", package.scope, package.name);
    match key.trim_start_matches('.') {
        "" => id,
        rest => format!("{id}{rest}"),
    }
}

fn hit(source: &str, package: &Package, entry: &Entry) -> Hit {
    let id = format!("@{}/{}", package.scope, package.name);
    Hit {
        source: source.into(),
        scope: package.scope.clone(),
        package: package.name.clone(),
        specifier: specifier(package, &entry.key),
        name: entry.export.name.clone(),
        kind: entry.export.kind.clone(),
        signature: entry.export.signature.clone(),
        doc: entry.export.doc.clone(),
        version: package.version.clone(),
        description: package.description.clone(),
        score: package.score,
        weekly: None,
        compat: package.compat.clone(),
        updated: package.updated.clone(),
        repo: package.repo.clone(),
        value: format!("jsr:{id}@^{}", package.version),
        range: format!("^{}", package.version),
        link: format!("{SITE}/{id}"),
        id,
    }
}

/// Exact name first, then names that start with the query, ignoring case.
fn matching(query: &str, name: &str) -> Option<u8> {
    if name == query {
        Some(0)
    } else if name.to_lowercase().starts_with(&query.to_lowercase()) {
        Some(1)
    } else {
        None
    }
}

fn ranked(mut hits: Vec<(u8, Hit)>) -> Vec<Hit> {
    // By how well the name matches, then by score.
    hits.sort_by(|a, b| {
        (a.0, std::cmp::Reverse(a.1.score), &a.1.id).cmp(&(
            b.0,
            std::cmp::Reverse(b.1.score),
            &b.1.id,
        ))
    });
    hits.into_iter().map(|(_, h)| h).take(LIMIT).collect()
}

/// The standard library's exports that match.
async fn search_std(app: &AppHandle, _cache: &Cache, query: &str) -> Result<Vec<Hit>> {
    // Built on its own task: giving this search up leaves the index to be finished for the next one.
    let index = {
        let (app, client) = (app.clone(), http()?);
        tokio::spawn(async move {
            let cache = app.state::<Cache>();
            std_index(&app, &cache, &client).await
        })
        .await
        .map_err(|e| e.to_string())??
    };
    let mut hits = Vec::new();
    for (name, rows) in &index.names {
        if let Some(rank) = matching(query, name) {
            hits.extend(
                rows.iter()
                    .map(|(i, e)| (rank, hit("std", &index.packages[*i], e))),
            );
        }
    }
    Ok(ranked(hits))
}

/// Other packages: those whose name or description match, then the ones that really export the name.
async fn search_jsr(query: &str, store: Arc<Store>) -> Result<Vec<Hit>> {
    let client = http()?;
    let found = json(
        &client,
        &format!(
            "{API}/packages?query={}&limit={CANDIDATES}",
            urlencode(query)
        ),
    )
    .await?;
    let candidates: Vec<Package> = found["items"]
        .as_array()
        .map(|a| {
            a.iter()
                .filter_map(package_of)
                .filter(|p| p.scope != "std")
                .collect()
        })
        .unwrap_or_default();
    let mut tasks = JoinSet::new();
    for package in candidates {
        let (client, store) = (client.clone(), store.clone());
        tasks.spawn(async move {
            // What a version exports never changes, so it is kept as long as the cache is.
            let key = format!(
                "exports:@{}/{}@{}",
                package.scope, package.name, package.version
            );
            let entries = match store.stale::<Vec<Entry>>(&key) {
                Some(kept) => kept,
                None => {
                    let read = entries_of(&client, &package).await;
                    if !read.is_empty() {
                        store.put(key, &read);
                    }
                    read
                }
            };
            (package, entries)
        });
    }
    let mut hits = Vec::new();
    while let Some(Ok((package, entries))) = tasks.join_next().await {
        let mut taken = HashSet::new();
        for entry in entries {
            if let Some(rank) = matching(query, &entry.export.name)
                && taken.insert(entry.export.name.clone())
            {
                hits.push((rank, hit("jsr", &package, &entry)));
            }
        }
    }
    Ok(ranked(hits))
}

/// What a package is called in code: `vue-router` is `vueRouter`, `@tanstack/react-query` is `reactQuery`.
fn identifier(package: &str) -> String {
    let last = package.rsplit('/').next().unwrap_or(package);
    let mut out = String::new();
    let mut up = false;
    for c in last.chars() {
        if c.is_ascii_alphanumeric() || c == '_' || c == '$' {
            out.push(if up { c.to_ascii_uppercase() } else { c });
            up = false;
        } else {
            up = !out.is_empty();
        }
    }
    if out.is_empty() || out.starts_with(|c: char| c.is_ascii_digit()) {
        out.insert(0, '_');
    }
    out
}

/// Letters and digits only, lowercase, so `react-query` and `reactQuery` compare equal.
fn squash(text: &str) -> String {
    text.chars()
        .filter(|c| c.is_ascii_alphanumeric())
        .map(|c| c.to_ascii_lowercase())
        .collect()
}

/// 0: the query is the package name (or its name after the scope), 1: the name starts with it, 2: only the
/// description or keywords match, as npm found them.
fn npm_rank(query: &str, package: &str) -> u8 {
    let (q, full) = (squash(query), squash(package));
    let last = squash(package.rsplit('/').next().unwrap_or(package));
    if q == full || q == last {
        0
    } else if full.starts_with(&q) || last.starts_with(&q) {
        1
    } else {
        2
    }
}

fn npm_hit(item: &Value) -> Option<(u8, Hit)> {
    let package = &item["package"];
    let id = package["name"].as_str()?.to_string();
    if id.starts_with("@types/") {
        return None;
    }
    let version = package["version"].as_str()?.to_string();
    let text = |v: &Value| v.as_str().unwrap_or("").to_string();
    let scope = id
        .strip_prefix('@')
        .and_then(|rest| rest.split('/').next())
        .unwrap_or("")
        .to_string();
    let name = identifier(&id);
    Some((
        0,
        Hit {
            source: "npm".into(),
            scope,
            package: id.rsplit('/').next().unwrap_or(&id).to_string(),
            specifier: id.clone(),
            kind: "package".into(),
            signature: String::new(),
            doc: String::new(),
            version: version.clone(),
            description: text(&package["description"]),
            // Its search score has no upper limit, so it says nothing by itself.
            score: None,
            weekly: item["downloads"]["weekly"].as_u64(),
            compat: Compat::default(),
            updated: text(&package["date"]),
            repo: text(&package["links"]["repository"])
                .trim_start_matches("https://github.com/")
                .trim_start_matches("git+")
                .to_string(),
            value: format!("npm:{id}@^{version}"),
            range: format!("^{version}"),
            link: format!("https://www.npmjs.com/package/{id}"),
            name,
            id,
        },
    ))
}

/// npm packages whose name, description or keywords match, the closest names first.
async fn search_npm(query: &str) -> Result<Vec<Hit>> {
    let found = json(
        &http()?,
        &format!("{NPM}/-/v1/search?text={}&size=25", urlencode(query)),
    )
    .await?;
    let mut hits: Vec<(u8, Hit)> = found["objects"]
        .as_array()
        .map(|a| a.iter().filter_map(npm_hit).collect())
        .unwrap_or_default();
    for (rank, hit) in &mut hits {
        *rank = npm_rank(query, &hit.id);
    }
    // Stable: within a rank, npm's own order (its search score) stays.
    hits.sort_by_key(|(rank, _)| *rank);
    Ok(hits.into_iter().map(|(_, h)| h).take(LIMIT).collect())
}

fn urlencode(text: &str) -> String {
    text.bytes()
        .map(|b| {
            if b.is_ascii_alphanumeric() || b"-_.~".contains(&b) {
                (b as char).to_string()
            } else {
                format!("%{b:02X}")
            }
        })
        .collect()
}

/// Runs a request that `registry_cancel` can give up by its number, for `timeout` at most.
async fn numbered<T: Send + 'static>(
    cache: &Cache,
    id: u64,
    timeout: Duration,
    who: &str,
    work: impl Future<Output = Result<T>> + Send + 'static,
) -> Result<T> {
    let work = tokio::spawn(work);
    let handle = work.abort_handle();
    cache.running.lock().unwrap().insert(id, handle.clone());
    let outcome = tokio::time::timeout(timeout, work).await;
    cache.running.lock().unwrap().remove(&id);
    match outcome {
        Err(_) => {
            handle.abort();
            Err(format!(
                "{who} did not answer in {} seconds. Try again, or press Ctrl+Space later.",
                timeout.as_secs()
            ))
        }
        Ok(Err(_)) => Err("cancelled".into()),
        Ok(Ok(result)) => result,
    }
}

/// Packages of one registry that export a name like `query`: `std` is the Deno standard library, `jsr` the other
/// JSR packages, `npm` the packages of npmjs.com. Each registry is asked on its own, so the editor can show progress
/// for each. `id` is the editor's number for this search: `registry_cancel` with it gives the search up. Answers are
/// kept for 24 hours, also on disk; offline, an older answer is better than none. Fails with what to do when the
/// registry cannot be reached, or takes too long.
#[tauri::command]
pub async fn registry_search(
    app: AppHandle,
    cache: State<'_, Cache>,
    id: u64,
    registry: String,
    query: String,
) -> Result<Vec<Hit>> {
    let query = query.trim().to_string();
    if query.len() < 2 || query.len() > 100 {
        return Ok(Vec::new());
    }
    let store = cache.store.clone();
    store.open(index_path(&app).and_then(|f| f.parent().map(|d| d.join("cache.json"))));
    let key = format!("search:{registry}:{query}");
    if let Some(hits) = store.fresh::<Vec<Hit>>(&key) {
        return Ok(hits);
    }
    let timeout = if registry == "std" {
        INDEX_TIMEOUT
    } else {
        SEARCH_TIMEOUT
    };
    let work = {
        let (app, registry, query, store) =
            (app.clone(), registry.clone(), query.clone(), store.clone());
        async move {
            let cache = app.state::<Cache>();
            match registry.as_str() {
                "std" => search_std(&app, &cache, &query).await,
                "jsr" => search_jsr(&query, store).await,
                "npm" => search_npm(&query).await,
                other => Err(format!("Unknown registry {other}")),
            }
        }
    };
    let result = numbered(&cache, id, timeout, &registry, work).await;
    match result {
        Ok(hits) => {
            store.put(key, &hits);
            store.save();
            Ok(hits)
        }
        // Offline: what was found before, however old.
        Err(error) => store.stale::<Vec<Hit>>(&key).ok_or(error),
    }
}

/// Gives up the search the editor numbered `id`: the cursor moved, or the popup closed. Its request stops, not
/// only the wait for it. The standard library's index, which is shared, keeps being built.
#[tauri::command]
pub fn registry_cancel(cache: State<'_, Cache>, id: u64) {
    if let Some(handle) = cache.running.lock().unwrap().remove(&id) {
        handle.abort();
    }
}

/// Forgets every saved search and package, for Settings > Storage.
pub fn clear_searches(app: &AppHandle, cache: &Cache) {
    cache
        .store
        .open(index_path(app).and_then(|f| f.parent().map(|d| d.join("cache.json"))));
    cache.store.clear();
}

/// Forgets the standard library index. Not while it is being built, which can take minutes.
pub fn clear_index(app: &AppHandle, cache: &Cache) -> Result<()> {
    let Ok(mut held) = cache.std.try_lock() else {
        return Err("The standard library index is being read. Try again when it finishes.".into());
    };
    *held = None;
    if let Some(file) = index_path(app) {
        let _ = fs::remove_file(file);
    }
    Ok(())
}

/// Which kind of project a config file makes.
#[derive(Clone, Copy, PartialEq, Debug)]
enum Kind {
    Deno,
    Node,
}

/// The nearest config at or above `file`: `deno.json(c)` or, unless `deno_only`, `package.json`. In one folder
/// `deno.json` wins. The search stops at the project's root.
fn config_of(root: &str, file: &str, deno_only: bool) -> Option<(PathBuf, Kind)> {
    let root = PathBuf::from(root);
    let mut dir = PathBuf::from(file);
    dir.pop();
    if !dir.starts_with(&root) {
        dir = root.clone();
    }
    loop {
        if let Some(found) = ["deno.json", "deno.jsonc"]
            .iter()
            .map(|n| dir.join(n))
            .find(|p| p.is_file())
        {
            return Some((found, Kind::Deno));
        }
        let node = dir.join("package.json");
        if !deno_only && node.is_file() {
            return Some((node, Kind::Node));
        }
        if dir == root || !dir.pop() {
            return None;
        }
    }
}

/// The config that governs a file, and the names it already lists.
#[derive(Serialize)]
pub struct Config {
    /// Relative to the project.
    pub path: String,
    /// `deno` or `node`.
    pub kind: String,
    /// The `imports` of a `deno.json`, or the `dependencies` of a `package.json`: these are installed, never searched.
    pub known: Vec<String>,
}

/// Which config file a package would be added to for `file`, or `None` when neither a `deno.json` nor a
/// `package.json` governs it.
#[tauri::command(async)]
pub fn registry_config(root: String, file: String) -> Option<Config> {
    let (found, kind) = config_of(&root, &file, false)?;
    let text = fs::read_to_string(&found).unwrap_or_default();
    let mut known = match kind {
        Kind::Deno => scan::keys_of(&text, "imports"),
        Kind::Node => ["dependencies", "devDependencies", "peerDependencies"]
            .iter()
            .flat_map(|s| scan::keys_of(&text, s))
            .collect(),
    };
    // A project with both files uses both.
    if let Some(other) = found
        .parent()
        .map(|d| d.join("package.json"))
        .filter(|p| kind == Kind::Deno && p.is_file())
    {
        let text = fs::read_to_string(other).unwrap_or_default();
        known.extend(
            ["dependencies", "devDependencies"]
                .iter()
                .flat_map(|s| scan::keys_of(&text, s)),
        );
    }
    Some(Config {
        path: found
            .strip_prefix(&root)
            .ok()?
            .to_string_lossy()
            .replace('\\', "/"),
        kind: match kind {
            Kind::Deno => "deno",
            Kind::Node => "node",
        }
        .into(),
        known,
    })
}

#[derive(Serialize)]
pub struct Applied {
    pub edit: Option<ImportEdit>,
    /// The folder (relative to the project, `""` for its root) of a `package.json` that got a new dependency, so
    /// the editor can offer to install it.
    pub install: Option<String>,
}

/// Adds the package to the config that governs `file`: `imports` of a `deno.json` (`key: value`, for npm too, as
/// `npm:name@^version`), or `dependencies` of a `package.json` (`key: range`) when only that one governs an npm
/// package. Returns where `name` is imported in `content` (the open file), unless it already is.
#[tauri::command(async)]
pub fn registry_apply(
    root: String,
    file: String,
    content: String,
    source: String,
    name: String,
    specifier: String,
    key: String,
    value: String,
    range: String,
) -> Result<Applied> {
    // Off the main thread two of these can run at once, and the second must see what the first added.
    static ONE: std::sync::Mutex<()> = std::sync::Mutex::new(());
    let _one = ONE.lock().unwrap_or_else(|e| e.into_inner());
    let npm = source == "npm";
    let (config, kind) = config_of(&root, &file, !npm).ok_or(if npm {
        "No deno.json or package.json governs this file, so there is nowhere to add the package."
    } else {
        "No deno.json governs this file, so there is nowhere to add the package."
    })?;
    let text = fs::read_to_string(&config).map_err(|e| e.to_string())?;
    let changed = match kind {
        Kind::Deno => scan::add_import(&text, &key, &value)?,
        Kind::Node => scan::add_dependency(&text, &key, &range)?,
    };
    let mut install = None;
    if let Some(changed) = changed {
        crate::files::write_synced(&config, &changed).map_err(|e| e.to_string())?;
        if kind == Kind::Node {
            install = config
                .parent()
                .and_then(|d| d.strip_prefix(&root).ok())
                .map(|d| d.to_string_lossy().replace('\\', "/"));
        }
    }
    // An npm package's default export is what is named; JSR names are exports.
    Ok(Applied {
        edit: scan::import_edit(&content, &name, &specifier, npm)
            .map(|(at, text)| ImportEdit { at, text }),
        install,
    })
}

/// The package manager of a folder: the one whose lock file is nearest, else npm.
fn manager_of(root: &Path, dir: &Path) -> &'static str {
    let mut at = dir.to_path_buf();
    loop {
        for (file, program) in [
            ("pnpm-lock.yaml", "pnpm"),
            ("yarn.lock", "yarn"),
            ("bun.lock", "bun"),
            ("bun.lockb", "bun"),
            ("package-lock.json", "npm"),
        ] {
            if at.join(file).is_file() {
                return program;
            }
        }
        if at == root || !at.pop() {
            return "npm";
        }
    }
}

/// Runs the project's package manager `install` in `dir` (relative to the project), with the Node pinned in
/// `brisa.json`. Answers the command it ran, or why it failed.
#[tauri::command]
pub async fn registry_install(root: String, dir: String) -> Result<String> {
    tauri::async_runtime::spawn_blocking(move || {
        let root = PathBuf::from(&root);
        let dir = root.join(&dir);
        if !dir.starts_with(&root)
            || dir.components().any(|c| c.as_os_str() == "..")
            || !dir.join("package.json").is_file()
        {
            return Err("No package.json there to install for.".to_string());
        }
        let program = manager_of(&root, &dir);
        let exe = if cfg!(windows) {
            format!("{program}.cmd")
        } else {
            program.to_string()
        };
        let mut command = crate::spawn::command(&exe);
        crate::toolchain::apply(&mut command, &root);
        let output = command
            .arg("install")
            .current_dir(&dir)
            .stdin(std::process::Stdio::null())
            .output()
            .map_err(|e| format!("Could not start {program}: {e}"))?;
        if output.status.success() {
            return Ok(format!("{program} install"));
        }
        let why = String::from_utf8_lossy(&output.stderr);
        Err(why
            .lines()
            .rev()
            .find(|l| !l.trim().is_empty())
            .map_or(format!("{program} install failed"), |l| {
                format!("{program} install: {}", l.trim())
            }))
    })
    .await
    .map_err(|e| e.to_string())?
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn matches_exact_before_prefix() {
        assert_eq!(matching("parseArgs", "parseArgs"), Some(0));
        assert_eq!(matching("parse", "parseArgs"), Some(1));
        assert_eq!(matching("PARSE", "parseArgs"), Some(1));
        assert_eq!(matching("args", "parseArgs"), None);
    }

    #[test]
    fn names_the_sub_path_of_an_export() {
        let p = Package {
            scope: "std".into(),
            name: "cli".into(),
            version: "1.0.9".into(),
            description: String::new(),
            score: None,
            compat: Compat::default(),
            updated: String::new(),
            repo: String::new(),
        };
        assert_eq!(specifier(&p, "."), "@std/cli");
        assert_eq!(specifier(&p, "./parse-args"), "@std/cli/parse-args");
    }

    #[test]
    fn reads_a_package_from_the_api() {
        let item = serde_json::json!({"scope":"std","name":"cli","latestVersion":"1.0.9","description":"d","score":100,"runtimeCompat":{"deno":true,"node":true},"githubRepository":{"owner":"denoland","name":"std"}});
        let p = package_of(&item).unwrap();
        assert_eq!(
            (
                p.version.as_str(),
                p.score,
                p.compat.deno,
                p.compat.browser,
                p.repo.as_str()
            ),
            ("1.0.9", Some(100), true, false, "denoland/std")
        );
        assert!(package_of(&serde_json::json!({"scope":"x","name":"y"})).is_none());
    }

    #[test]
    fn finds_the_nearest_config() {
        let dir = std::env::temp_dir().join(format!("brisa-registry-{}", std::process::id()));
        let sub = dir.join("apps/api/src");
        fs::create_dir_all(&sub).unwrap();
        fs::write(dir.join("deno.json"), "{}").unwrap();
        let (root, file) = (
            dir.to_string_lossy().to_string(),
            sub.join("main.ts").to_string_lossy().to_string(),
        );
        assert_eq!(
            registry_config(root.clone(), file.clone())
                .map(|c| c.path)
                .as_deref(),
            Some("deno.json")
        );
        fs::write(dir.join("apps/api/deno.jsonc"), "{}").unwrap();
        assert_eq!(
            registry_config(root.clone(), file)
                .map(|c| c.path)
                .as_deref(),
            Some("apps/api/deno.jsonc")
        );
        assert!(
            registry_config(
                root,
                dir.join("..").join("x.ts").to_string_lossy().to_string()
            )
            .is_some()
        );
        fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn names_a_package_in_code() {
        assert_eq!(identifier("express"), "express");
        assert_eq!(identifier("vue-router"), "vueRouter");
        assert_eq!(identifier("@tanstack/react-query"), "reactQuery");
        assert_eq!(identifier("lodash.debounce"), "lodashDebounce");
        assert_eq!(identifier("3d-view"), "_3dView");
    }

    #[test]
    fn ranks_npm_names_before_descriptions() {
        assert_eq!(npm_rank("reactQuery", "@tanstack/react-query"), 0);
        assert_eq!(npm_rank("express", "express"), 0);
        assert_eq!(npm_rank("expr", "express"), 1);
        assert_eq!(npm_rank("web", "express"), 2);
    }

    #[test]
    fn reads_an_npm_result() {
        let item = serde_json::json!({"package":{"name":"express","version":"5.1.0","description":"Fast web framework","date":"2026-01-01T00:00:00Z","links":{"repository":"git+https://github.com/expressjs/express.git"}},"downloads":{"weekly":92}});
        let (_, h) = npm_hit(&item).unwrap();
        assert_eq!(
            (
                h.value.as_str(),
                h.range.as_str(),
                h.name.as_str(),
                h.weekly,
                h.source.as_str()
            ),
            ("npm:express@^5.1.0", "^5.1.0", "express", Some(92), "npm")
        );
        assert!(
            npm_hit(&serde_json::json!({"package":{"name":"@types/node","version":"1.0.0"}}))
                .is_none()
        );
    }

    #[test]
    fn node_projects_write_dependencies() {
        let dir = std::env::temp_dir().join(format!("brisa-registry-node-{}", std::process::id()));
        fs::create_dir_all(dir.join("src")).unwrap();
        fs::write(
            dir.join("package.json"),
            "{\n  \"name\": \"x\",\n  \"dependencies\": {\n    \"a\": \"^1.0.0\"\n  }\n}\n",
        )
        .unwrap();
        fs::write(dir.join("pnpm-lock.yaml"), "").unwrap();
        let (root, file) = (
            dir.to_string_lossy().to_string(),
            dir.join("src/main.ts").to_string_lossy().to_string(),
        );
        let config = registry_config(root.clone(), file.clone()).unwrap();
        assert_eq!(
            (config.kind.as_str(), config.known.clone()),
            ("node", vec!["a".to_string()])
        );
        // JSR needs a deno.json, npm does not.
        assert!(
            registry_apply(
                root.clone(),
                file.clone(),
                String::new(),
                "jsr".into(),
                "x".into(),
                "@a/x".into(),
                "@a/x".into(),
                "jsr:@a/x@^1".into(),
                "^1".into()
            )
            .is_err()
        );
        let done = registry_apply(
            root.clone(),
            file,
            "import a from \"a\";\n".into(),
            "npm".into(),
            "express".into(),
            "express".into(),
            "express".into(),
            "npm:express@^5.1.0".into(),
            "^5.1.0".into(),
        )
        .unwrap();
        assert_eq!(done.install.as_deref(), Some(""));
        assert_eq!(
            done.edit.unwrap().text,
            "import express from \"express\";\n"
        );
        let text = fs::read_to_string(dir.join("package.json")).unwrap();
        assert!(text.contains("\"express\": \"^5.1.0\""), "{text}");
        assert_eq!(manager_of(&dir, &dir.join("src")), "pnpm");
        fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn deno_projects_write_npm_specifiers() {
        let dir = std::env::temp_dir().join(format!("brisa-registry-deno-{}", std::process::id()));
        fs::create_dir_all(&dir).unwrap();
        fs::write(dir.join("deno.json"), "{}").unwrap();
        fs::write(dir.join("package.json"), "{}").unwrap();
        let (root, file) = (
            dir.to_string_lossy().to_string(),
            dir.join("main.ts").to_string_lossy().to_string(),
        );
        let done = registry_apply(
            root,
            file,
            String::new(),
            "npm".into(),
            "express".into(),
            "express".into(),
            "express".into(),
            "npm:express@^5.1.0".into(),
            "^5.1.0".into(),
        )
        .unwrap();
        assert!(done.install.is_none());
        let text = fs::read_to_string(dir.join("deno.json")).unwrap();
        assert!(
            text.contains("\"express\": \"npm:express@^5.1.0\""),
            "{text}"
        );
        fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn keeps_answers_on_disk_and_forgets_them() {
        let dir = std::env::temp_dir().join(format!("brisa-registry-cache-{}", std::process::id()));
        let file = dir.join("cache.json");
        let store = Store::default();
        store.open(Some(file.clone()));
        store.put("search:npm:express".into(), &vec!["a".to_string()]);
        store.save();
        // A second run reads what the first saved.
        let again = Store::default();
        again.open(Some(file.clone()));
        assert_eq!(
            again.fresh::<Vec<String>>("search:npm:express"),
            Some(vec!["a".to_string()])
        );
        // An old answer is not fresh, but is there when offline.
        again
            .map
            .lock()
            .unwrap()
            .get_mut("search:npm:express")
            .unwrap()
            .0 = now() - 2 * 24 * 60 * 60;
        assert!(again.fresh::<Vec<String>>("search:npm:express").is_none());
        assert!(again.stale::<Vec<String>>("search:npm:express").is_some());
        again.clear();
        assert!(!file.exists() && again.stale::<Vec<String>>("search:npm:express").is_none());
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn keeps_the_cache_small() {
        let mut map = HashMap::new();
        for i in 0..MAX_ENTRIES + 20 {
            map.insert(
                format!("k{i}"),
                (now() - (MAX_ENTRIES + 20 - i) as u64, Value::Null),
            );
        }
        map.insert("ancient".into(), (now() - 30 * 24 * 60 * 60, Value::Null));
        prune(&mut map);
        assert_eq!(map.len(), MAX_ENTRIES);
        assert!(
            !map.contains_key("ancient")
                && !map.contains_key("k0")
                && map.contains_key(&format!("k{}", MAX_ENTRIES + 19))
        );
    }

    #[test]
    fn encodes_queries() {
        assert_eq!(urlencode("a b&c"), "a%20b%26c");
    }
}

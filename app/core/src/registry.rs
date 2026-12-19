//! Finds packages that export a name, for the import completion in Deno projects (docs/registry-completion.md).
//! Requests go to jsr.io and api.jsr.io, only when the editor asks on Ctrl+Space, and nothing else is sent.

use crate::registry_scan::{self as scan, Export};
use reqwest::Client;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::{
    collections::{HashMap, HashSet},
    fs,
    path::PathBuf,
    sync::{Arc, Mutex},
    time::{Duration, SystemTime, UNIX_EPOCH},
};
use tauri::{AppHandle, Manager, State};
use tokio::{sync::Semaphore, task::JoinSet};

type Result<T> = std::result::Result<T, String>;

const API: &str = "https://api.jsr.io";
const SITE: &str = "https://jsr.io";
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
    /// `std` for the standard library, `jsr` for any other package.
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
    pub compat: Compat,
    pub updated: String,
    pub repo: String,
    /// The value for `deno.json`: `jsr:@scope/name@^version`.
    pub value: String,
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

#[derive(Default)]
pub struct Cache {
    searches: Mutex<HashMap<String, (SystemTime, Vec<Hit>)>>,
    std: tokio::sync::Mutex<Option<Arc<Index>>>,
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
    format!("Could not reach jsr.io: {e}")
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
        compat: package.compat.clone(),
        updated: package.updated.clone(),
        repo: package.repo.clone(),
        value: format!("jsr:{id}@^{}", package.version),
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

async fn search(app: &AppHandle, cache: &Cache, query: &str) -> Result<Vec<Hit>> {
    let client = http()?;
    let mut hits: Vec<(u8, Hit)> = Vec::new();
    let std = std_index(app, cache, &client).await;
    if let Ok(index) = &std {
        for (name, rows) in &index.names {
            if let Some(rank) = matching(query, name) {
                hits.extend(
                    rows.iter()
                        .map(|(i, e)| (rank, hit("std", &index.packages[*i], e))),
                );
            }
        }
    }
    // Other packages: those whose name or description match, then the ones that really export the name.
    let found = json(
        &client,
        &format!(
            "{API}/packages?query={}&limit={CANDIDATES}",
            urlencode(query)
        ),
    )
    .await;
    if let Ok(found) = &found {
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
            let client = client.clone();
            tasks.spawn(async move {
                let entries = entries_of(&client, &package).await;
                (package, entries)
            });
        }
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
    }
    if let (Err(e), Err(_)) = (&std, &found) {
        return Err(e.clone());
    }
    // The standard library first, then by how well the name matches, then by score.
    hits.sort_by(|a, b| {
        (
            a.1.source != "std",
            a.0,
            std::cmp::Reverse(a.1.score),
            &a.1.id,
        )
            .cmp(&(
                b.1.source != "std",
                b.0,
                std::cmp::Reverse(b.1.score),
                &b.1.id,
            ))
    });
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

/// Packages that export a name like `query`: the standard library first, then other JSR packages.
/// Answers are kept for 24 hours. Fails with what to do when jsr.io cannot be reached.
#[tauri::command]
pub async fn registry_search(
    app: AppHandle,
    cache: State<'_, Cache>,
    query: String,
) -> Result<Vec<Hit>> {
    let query = query.trim().to_string();
    if query.len() < 2 || query.len() > 100 {
        return Ok(Vec::new());
    }
    if let Some((made, hits)) = cache.searches.lock().unwrap().get(&query)
        && made.elapsed().is_ok_and(|age| age < FRESH)
    {
        return Ok(hits.clone());
    }
    let hits = search(&app, &cache, &query).await?;
    cache
        .searches
        .lock()
        .unwrap()
        .insert(query, (SystemTime::now(), hits.clone()));
    Ok(hits)
}

/// The `deno.json` (or `deno.jsonc`) that governs `file`: the nearest one in its folder or above it, up to `root`.
fn config_of(root: &str, file: &str) -> Option<PathBuf> {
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
            return Some(found);
        }
        if dir == root || !dir.pop() {
            return None;
        }
    }
}

/// Which config file a package would be added to for `file`, relative to the project, or `None` when no `deno.json` governs it.
#[tauri::command]
pub fn registry_config(root: String, file: String) -> Option<String> {
    let found = config_of(&root, &file)?;
    found
        .strip_prefix(&root)
        .ok()
        .map(|p| p.to_string_lossy().replace('\\', "/"))
}

/// Adds `key: value` to the `imports` of the `deno.json` that governs `file`, and returns where `name` is imported
/// in `content` (the open file). `None` when the file already imports it.
#[tauri::command]
pub fn registry_apply(
    root: String,
    file: String,
    content: String,
    name: String,
    specifier: String,
    key: String,
    value: String,
) -> Result<Option<ImportEdit>> {
    let config = config_of(&root, &file)
        .ok_or("No deno.json governs this file, so there is nowhere to add the package.")?;
    let text = fs::read_to_string(&config).map_err(|e| e.to_string())?;
    if let Some(changed) = scan::add_import(&text, &key, &value)? {
        fs::write(&config, changed).map_err(|e| e.to_string())?;
    }
    Ok(scan::import_edit(&content, &name, &specifier, false)
        .map(|(at, text)| ImportEdit { at, text }))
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
            registry_config(root.clone(), file.clone()).as_deref(),
            Some("deno.json")
        );
        fs::write(dir.join("apps/api/deno.jsonc"), "{}").unwrap();
        assert_eq!(
            registry_config(root.clone(), file).as_deref(),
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
    fn encodes_queries() {
        assert_eq!(urlencode("a b&c"), "a%20b%26c");
    }
}

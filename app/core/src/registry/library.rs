//! Finds and installs the library that an import names when the project does not have it (docs/missing-library.md).
//! Asked only on Ctrl+Space. The library of that exact name comes first; close names when there is none.

use super::*;

/// Names that differ from what was typed are offered only when this many people install them a week, as rare names
/// close to a known one are often there to deceive.
const KNOWN_WEEKLY: u64 = 1000;
const LOOKUP_TIMEOUT: Duration = Duration::from_secs(30);
/// What is nice to know (downloads, exports) is left out when it takes longer.
const DETAILS_TIMEOUT: Duration = Duration::from_secs(6);
const SIMILAR: usize = 8;

/// The package with the types of a library that has none of its own.
#[derive(Serialize, Deserialize, Clone, Debug)]
pub struct Types {
    id: String,
    value: String,
}

#[derive(Serialize, Deserialize, Clone, Debug, Default)]
pub struct Library {
    /// `std`, `jsr` or `npm`.
    source: String,
    id: String,
    version: String,
    description: String,
    repo: String,
    updated: String,
    weekly: Option<u64>,
    /// The imported names that it really exports. Only JSR shows its files.
    exports: Vec<String>,
    signature: String,
    /// The package name the import has once this is installed, also the key in the config.
    key: String,
    value: String,
    types: Option<Types>,
    link: String,
}

#[derive(Serialize, Deserialize, Default)]
struct Found {
    exact: Vec<Library>,
    similar: Vec<Library>,
}

#[derive(Serialize)]
pub struct Lookup {
    config: String,
    kind: String,
    /// The config names it already, so only the install is missing.
    listed: bool,
    /// It is on disk, so something else is wrong and nothing is offered.
    installed: bool,
    /// The command that installs it, empty in a Deno project.
    run: String,
    exact: Vec<Library>,
    similar: Vec<Library>,
}

/// `@scope/name` of `@scope/name/sub/path`, or `name` of `name/sub`. `None` for what is no package name.
fn package_name(specifier: &str) -> Option<&str> {
    let slashes = if specifier.starts_with('@') { 2 } else { 1 };
    let end = specifier
        .match_indices('/')
        .nth(slashes - 1)
        .map_or(specifier.len(), |(i, _)| i);
    let name = &specifier[..end];
    let (scope, last) = match name.strip_prefix('@') {
        Some(rest) => rest.split_once('/').map(|(s, n)| (Some(s), n))?,
        None => (None, name),
    };
    let part = |p: &str| {
        p.starts_with(|c: char| c.is_ascii_alphanumeric())
            && p.chars()
                .all(|c| c.is_ascii_alphanumeric() || "-_.".contains(c))
    };
    (name.len() <= 214 && part(last) && scope.is_none_or(part)).then_some(name)
}

/// How many letters must change, move or go to make one of the other.
fn distance(a: &str, b: &str) -> usize {
    let (a, b): (Vec<char>, Vec<char>) = (a.chars().collect(), b.chars().collect());
    let mut rows = vec![vec![0; b.len() + 1]; a.len() + 1];
    for i in 0..=a.len() {
        for j in 0..=b.len() {
            rows[i][j] = if i == 0 || j == 0 {
                i + j
            } else {
                let swap = usize::from(a[i - 1] != b[j - 1]);
                let mut least = (rows[i - 1][j] + 1)
                    .min(rows[i][j - 1] + 1)
                    .min(rows[i - 1][j - 1] + swap);
                if i > 1 && j > 1 && a[i - 1] == b[j - 2] && a[i - 2] == b[j - 1] {
                    least = least.min(rows[i - 2][j - 2] + 1);
                }
                least
            };
        }
    }
    rows[a.len()][b.len()]
}

/// The distance between two package names, by whole name or by the part after the scope.
fn apart(asked: &str, other: &str) -> usize {
    let last = |name: &str| squash(name.rsplit('/').next().unwrap_or(name));
    distance(&squash(asked), &squash(other)).min(distance(&last(asked), &last(other)))
}

/// A misspelling: one letter in a short name, two in a longer one.
fn is_close(asked: &str, other: &str) -> bool {
    apart(asked, other) <= if squash(asked).len() > 5 { 2 } else { 1 }
}

/// The names one slip away from `name`: a letter too many, or two that changed places.
fn slips(name: &str) -> Vec<String> {
    let chars: Vec<char> = name.chars().collect();
    let mut out = Vec::new();
    for i in 0..chars.len() {
        let mut less = chars.clone();
        less.remove(i);
        out.push(less.into_iter().collect::<String>());
        if i + 1 < chars.len() {
            let mut moved = chars.clone();
            moved.swap(i, i + 1);
            out.push(moved.into_iter().collect());
        }
    }
    let mut seen = HashSet::from([name.to_string()]);
    out.retain(|n| n.len() > 1 && package_name(n) == Some(n) && seen.insert(n.clone()));
    out.truncate(40);
    out
}

/// The answer of an address, `None` when there is nothing there.
async fn maybe(client: &Client, url: &str) -> Result<Option<Value>> {
    let reply = client.get(url).send().await.map_err(unreachable)?;
    if reply.status() == reqwest::StatusCode::NOT_FOUND {
        return Ok(None);
    }
    if !reply.status().is_success() {
        return Err(format!("{url}: {}", reply.status()));
    }
    let text = reply.text().await.map_err(unreachable)?;
    serde_json::from_str(&text)
        .map(Some)
        .map_err(|e| e.to_string())
}

/// `owner/name` of a GitHub address, as npm writes it in many ways.
fn github(url: &str) -> String {
    let Some((_, rest)) = url.split_once("github.com") else {
        return String::new();
    };
    let mut parts = rest.trim_start_matches(['/', ':']).split(['/', '#']);
    match (parts.next(), parts.next()) {
        (Some(owner), Some(name)) if !owner.is_empty() && !name.is_empty() => {
            format!("{owner}/{}", name.trim_end_matches(".git"))
        }
        _ => String::new(),
    }
}

fn from_npm(id: &str, version: &str, kind: Kind) -> Library {
    Library {
        source: "npm".into(),
        id: id.into(),
        key: id.into(),
        version: version.into(),
        value: match kind {
            Kind::Deno => format!("npm:{id}@^{version}"),
            Kind::Node => format!("^{version}"),
        },
        link: format!("https://www.npmjs.com/package/{id}"),
        ..Library::default()
    }
}

fn from_jsr(package: &Package, key: &str) -> Library {
    let id = format!("@{}/{}", package.scope, package.name);
    Library {
        source: if package.scope == "std" { "std" } else { "jsr" }.into(),
        key: key.into(),
        version: package.version.clone(),
        description: package.description.clone(),
        repo: package.repo.clone(),
        updated: package.updated.clone(),
        value: format!("jsr:{id}@^{}", package.version),
        link: format!("{SITE}/{id}"),
        id,
        ..Library::default()
    }
}

/// The libraries of an answer of npm's search.
fn npm_results(found: &Value, kind: Kind) -> Vec<Library> {
    let text = |v: &Value| v.as_str().unwrap_or("").to_string();
    let Some(items) = found["objects"].as_array() else {
        return Vec::new();
    };
    items
        .iter()
        .filter_map(|item| {
            let package = &item["package"];
            let id = package["name"].as_str()?;
            if id.starts_with("@types/") {
                return None;
            }
            Some(Library {
                description: text(&package["description"]),
                repo: github(&text(&package["links"]["repository"])),
                updated: text(&package["date"]),
                weekly: item["downloads"]["weekly"].as_u64(),
                ..from_npm(id, package["version"].as_str()?, kind)
            })
        })
        .collect()
}

async fn npm_search(client: &Client, query: &str, kind: Kind) -> Result<Vec<Library>> {
    let url = format!("{NPM}/-/v1/search?text={}&size=25", urlencode(query));
    Ok(npm_results(&json(client, &url).await?, kind))
}

fn has_types(manifest: &Value) -> bool {
    manifest["types"].is_string()
        || manifest["typings"].is_string()
        || manifest["exports"].to_string().contains("\"types\"")
}

/// The npm package of exactly this name, with its types when it has none and `typed` asks for them.
async fn npm_exact(client: &Client, id: &str, kind: Kind, typed: bool) -> Result<Option<Library>> {
    let latest = |id: &str| format!("{NPM}/{}/latest", id.replace('/', "%2f"));
    let Some(manifest) = maybe(client, &latest(id)).await? else {
        return Ok(None);
    };
    let Some(version) = manifest["version"].as_str() else {
        return Ok(None);
    };
    let repository = &manifest["repository"];
    let mut library = Library {
        description: manifest["description"].as_str().unwrap_or("").into(),
        repo: github(
            repository["url"]
                .as_str()
                .or(repository.as_str())
                .unwrap_or(""),
        ),
        ..from_npm(id, version, kind)
    };
    if kind == Kind::Node && typed && !id.starts_with("@types/") && !has_types(&manifest) {
        // `@a/b` is `@types/a__b`.
        let types = format!(
            "@types/{}",
            id.trim_start_matches('@').replacen('/', "__", 1)
        );
        if let Ok(Some(found)) = maybe(client, &latest(&types)).await
            && let Some(version) = found["version"].as_str()
        {
            library.types = Some(Types {
                id: types,
                value: format!("^{version}"),
            });
        }
    }
    Ok(Some(library))
}

/// The JSR package `@scope/name`, with which of the imported names it exports.
async fn jsr_exact(
    client: &Client,
    id: &str,
    sub: &str,
    names: &[String],
) -> Result<Option<Library>> {
    let Some((scope, name)) = id.strip_prefix('@').and_then(|r| r.split_once('/')) else {
        return Ok(None);
    };
    let Some(meta) = maybe(client, &format!("{SITE}/{id}/meta.json")).await? else {
        return Ok(None);
    };
    let Some(version) = meta["latest"].as_str() else {
        return Ok(None);
    };
    let mut package = Package {
        scope: scope.into(),
        name: name.into(),
        version: version.into(),
        description: String::new(),
        score: None,
        compat: Compat::default(),
        updated: meta["versions"][version]["createdAt"]
            .as_str()
            .unwrap_or("")
            .into(),
        repo: meta["githubRepository"]["owner"]
            .as_str()
            .zip(meta["githubRepository"]["name"].as_str())
            .map(|(o, n)| format!("{o}/{n}"))
            .unwrap_or_default(),
    };
    let about = format!("{API}/scopes/{scope}/packages/{name}");
    let (details, exports) = tokio::join!(
        tokio::time::timeout(DETAILS_TIMEOUT, json(client, &about)),
        tokio::time::timeout(DETAILS_TIMEOUT, jsr_exports(client, &package, sub, names)),
    );
    if let Some(known) = details
        .ok()
        .and_then(|r| r.ok())
        .and_then(|v| package_of(&v))
    {
        package.description = known.description;
        package.repo = known.repo;
    }
    let mut library = from_jsr(&package, id);
    let exports = exports.unwrap_or_default();
    library.signature = exports
        .first()
        .map_or_else(String::new, |e| e.signature.clone());
    library.exports = exports.into_iter().map(|e| e.name).collect();
    Ok(Some(library))
}

/// The exports of a package's entry (`sub` is `/walk` for `@std/fs/walk`) that `names` lists, in their order.
async fn jsr_exports(
    client: &Client,
    package: &Package,
    sub: &str,
    names: &[String],
) -> Vec<Export> {
    if names.is_empty() {
        return Vec::new();
    }
    let base = format!(
        "{SITE}/@{}/{}/{}",
        package.scope, package.name, package.version
    );
    let Ok(meta) = json(client, &format!("{base}_meta.json")).await else {
        return Vec::new();
    };
    let Some(file) = meta["exports"][format!(".{sub}")].as_str() else {
        return Vec::new();
    };
    let path = format!("/{}", file.trim_start_matches("./"));
    let all = exports_of(client, &base, path, &mut HashMap::new(), 0).await;
    names
        .iter()
        .filter_map(|name| all.iter().find(|e| e.name == *name).cloned())
        .collect()
}

async fn jsr_search(client: &Client, query: &str) -> Result<Vec<Package>> {
    let url = format!("{API}/packages?query={}&limit=20", urlencode(query));
    Ok(json(client, &url).await?["items"]
        .as_array()
        .map(|a| a.iter().filter_map(package_of).collect())
        .unwrap_or_default())
}

/// Which of the results to offer, best first. After a misspelling only close names, and only well known ones.
fn similar_of(asked: &str, found: Vec<Library>, exact: &[Library]) -> Vec<Library> {
    let last = squash(asked.rsplit('/').next().unwrap_or(asked));
    let mut seen: HashSet<String> = exact.iter().map(|l| l.id.clone()).collect();
    let mut kept: Vec<(usize, Library)> = found
        .into_iter()
        .filter(|l| seen.insert(l.id.clone()))
        .filter(|l| l.source != "npm" || l.weekly.unwrap_or(0) >= KNOWN_WEEKLY)
        .filter(|l| {
            if exact.is_empty() {
                is_close(asked, &l.id)
            } else {
                squash(&l.id).contains(&last)
            }
        })
        .map(|l| {
            (
                if exact.is_empty() {
                    apart(asked, &l.id)
                } else {
                    0
                },
                l,
            )
        })
        .collect();
    kept.sort_by_key(|(far, l)| (*far, std::cmp::Reverse(l.weekly)));
    kept.into_iter().map(|(_, l)| l).take(SIMILAR).collect()
}

/// The time `ago` before now as registries write it, so that the two compare as text.
fn iso(ago: Duration) -> String {
    let seconds = now().saturating_sub(ago.as_secs()) as i64;
    let (days, rest) = (seconds / 86_400, seconds % 86_400);
    // The civil date of a day count, with years that start in March.
    let z = days + 719_468;
    let era = z / 146_097;
    let doe = z - era * 146_097;
    let yoe = (doe - doe / 1460 + doe / 36_524 - doe / 146_096) / 365;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let day = doy - (153 * mp + 2) / 5 + 1;
    let month = if mp < 10 { mp + 3 } else { mp - 9 };
    let year = yoe + era * 400 + i64::from(month <= 2);
    format!(
        "{year:04}-{month:02}-{day:02}T{:02}:{:02}:{:02}",
        rest / 3600,
        rest / 60 % 60,
        rest % 60
    )
}

/// The newest stable version that was out at `cutoff`.
fn newest_before<'a>(
    versions: impl Iterator<Item = (&'a str, &'a str)>,
    cutoff: &str,
) -> Option<&'a str> {
    versions
        .filter(|(_, date)| *date <= cutoff)
        .filter_map(|(version, _)| {
            let numbers: Vec<u64> = version
                .split('.')
                .map(|n| n.parse().ok())
                .collect::<Option<_>>()?;
            Some((numbers, version))
        })
        .max()
        .map(|(_, version)| version)
}

/// Deno does not install a version until it has been out for a day, so a newer one is offered as the one before it.
async fn settled(client: &Client, mut library: Library) -> Library {
    // A bit more than the day, for the time that installing takes.
    let cutoff = iso(Duration::from_secs(25 * 60 * 60));
    if library.updated <= cutoff {
        return library;
    }
    let npm = library.source == "npm";
    let url = if npm {
        format!("{NPM}/{}", library.id.replace('/', "%2f"))
    } else {
        format!("{SITE}/{}/meta.json", library.id)
    };
    let Ok(about) = json(client, &url).await else {
        return library;
    };
    let versions = if npm {
        &about["time"]
    } else {
        &about["versions"]
    };
    let dated = versions
        .as_object()
        .into_iter()
        .flatten()
        .filter_map(|(version, v)| {
            if npm {
                // The dates stay when a version is taken back.
                about["versions"].get(version)?;
                return Some((version.as_str(), v.as_str()?));
            }
            let gone = v["yanked"].as_bool() == Some(true);
            (!gone).then_some((version.as_str(), v["createdAt"].as_str()?))
        });
    let latest = library.version.as_str();
    let latest_date = if npm {
        &versions[latest]
    } else {
        &versions[latest]["createdAt"]
    };
    if latest_date
        .as_str()
        .is_some_and(|date| date <= cutoff.as_str())
    {
        return library;
    }
    if let Some(version) = newest_before(dated, &cutoff) {
        library.value = library
            .value
            .replace(&format!("@^{latest}"), &format!("@^{version}"));
        library.version = version.into();
    }
    library
}

async fn all_settled(client: &Client, libraries: Vec<Library>) -> Vec<Library> {
    let mut out = Vec::new();
    for library in libraries {
        out.push(settled(client, library).await);
    }
    out
}

/// Known npm packages one slip away: npm's search does not find `zod` for `zood`.
async fn npm_slips(client: &Client, asked: &str, kind: Kind) -> Vec<Library> {
    let permits = Arc::new(Semaphore::new(PARALLEL));
    let mut tasks = JoinSet::new();
    for name in slips(asked) {
        let (client, permits) = (client.clone(), permits.clone());
        tasks.spawn(async move {
            let _turn = permits.acquire().await;
            let there = npm_exact(&client, &name, kind, false).await.ok()??;
            // The search is what knows how many use it.
            npm_search(&client, &there.id, kind)
                .await
                .ok()?
                .into_iter()
                .find(|l| l.id == there.id)
        });
    }
    let mut out = Vec::new();
    while let Some(done) = tasks.join_next().await {
        out.extend(done.ok().flatten());
    }
    out
}

/// What a lookup asks for.
#[derive(Clone, Copy)]
struct Ask {
    /// The registries that are turned on.
    jsr: bool,
    npm: bool,
    /// Whether a package with the types is of use, in a TypeScript file.
    typed: bool,
    /// Similar names too, also when the exact one is there.
    wide: bool,
}

/// Asks the registries for the library of `specifier`.
async fn look_up(specifier: String, names: Vec<String>, kind: Kind, ask: Ask) -> Result<Found> {
    let id = package_name(&specifier).ok_or("That is not the name of a library.")?;
    let sub = &specifier[id.len()..];
    let client = http()?;
    let deno = kind == Kind::Deno && ask.jsr;
    let last = id.rsplit('/').next().unwrap_or(id);
    let (npm, jsr, results, others) = tokio::join!(
        async {
            if ask.npm {
                npm_exact(&client, id, kind, ask.typed).await
            } else {
                Ok(None)
            }
        },
        async {
            if deno {
                jsr_exact(&client, id, sub, &names).await
            } else {
                Ok(None)
            }
        },
        async {
            if ask.npm {
                npm_search(&client, id, kind).await
            } else {
                Ok(Vec::new())
            }
        },
        async {
            if deno {
                jsr_search(&client, last).await
            } else {
                Ok(Vec::new())
            }
        },
    );
    let failed = [
        npm.as_ref().err(),
        jsr.as_ref().err(),
        results.as_ref().err(),
    ]
    .into_iter()
    .flatten()
    .next()
    .cloned();
    let results = results.unwrap_or_default();
    let others = others.unwrap_or_default();
    let mut exact: Vec<Library> = Vec::new();
    if let Ok(Some(mut library)) = npm {
        if let Some(same) = results.iter().find(|l| l.id == library.id) {
            library.weekly = same.weekly;
            library.updated = same.updated.clone();
        }
        // JSR can have the same library under a scope, which the config can give the name the import has.
        let twin = others.iter().find(|p| {
            deno && !id.starts_with('@')
                && !p.repo.is_empty()
                && p.repo.eq_ignore_ascii_case(&library.repo)
                && p.name == id
        });
        if let Some(twin) = twin {
            let name = format!("@{}/{}", twin.scope, twin.name);
            if let Ok(Some(same)) = jsr_exact(&client, &name, sub, &names).await {
                exact.push(Library {
                    key: id.into(),
                    ..same
                });
            }
        }
        exact.insert(0, library);
    }
    if let Ok(Some(library)) = jsr {
        // Of two unrelated packages with one name, the one that people use is meant.
        let known = exact
            .first()
            .is_some_and(|l| l.weekly.unwrap_or(0) >= KNOWN_WEEKLY);
        let at = if known && library.source != "std" {
            exact.len()
        } else {
            0
        };
        exact.insert(at, library);
    }
    // "No library has this name" is only said when every registry answered.
    if exact.is_empty()
        && let Some(why) = failed
    {
        return Err(why);
    }
    let mut similar = Vec::new();
    if ask.wide || exact.is_empty() {
        let mut found: Vec<Library> = others
            .iter()
            .map(|p| from_jsr(p, &format!("@{}/{}", p.scope, p.name)))
            .collect();
        if exact.is_empty() {
            found.retain(|l| is_close(id, &l.id));
        }
        found.extend(results);
        if ask.npm && exact.is_empty() && similar_of(id, found.clone(), &exact).is_empty() {
            found.extend(npm_slips(&client, id, kind).await);
        }
        similar = similar_of(id, found, &exact);
    }
    if kind == Kind::Deno {
        exact = all_settled(&client, exact).await;
        similar = all_settled(&client, similar).await;
    }
    Ok(Found { exact, similar })
}

/// Whether `node_modules` holds the package, at the config or at any folder above it as Node looks.
fn on_disk(dir: &Path, package: &str) -> bool {
    dir.ancestors().any(|d| {
        d.join("node_modules")
            .join(package)
            .join("package.json")
            .is_file()
    })
}

/// The library that `specifier` names, for an import in `file` that finds none, and close names with `wide` or when
/// none has the name. `names` are the imported names. Nothing is offered for a package that is on disk: then
/// something else is wrong. Answers are kept for 24 hours, but never that a name does not exist. `id` numbers the
/// lookup for `registry_cancel`.
#[tauri::command]
pub async fn registry_lookup(
    app: AppHandle,
    cache: State<'_, Cache>,
    id: u64,
    root: String,
    file: String,
    specifier: String,
    names: Vec<String>,
    wide: bool,
    jsr: bool,
    npm: bool,
) -> Result<Lookup> {
    let package = package_name(&specifier).ok_or("That is not the name of a library.")?;
    let (path, kind) = config_of(&root, &file, false)
        .ok_or("No deno.json or package.json governs this file, so nothing can be added.")?;
    let config = registry_config(root.clone(), file.clone())
        .ok_or("No deno.json or package.json governs this file, so nothing can be added.")?;
    let dir = path.parent().unwrap_or(Path::new(&root)).to_path_buf();
    let mut lookup = Lookup {
        listed: config.known.iter().any(|k| k == package),
        run: match kind {
            Kind::Deno => String::new(),
            Kind::Node => {
                let below = dir.strip_prefix(&root).unwrap_or(Path::new(""));
                let place = below.to_string_lossy().replace('\\', "/");
                let program = manager_of(Path::new(&root), &dir);
                if place.is_empty() {
                    format!("{program} install")
                } else {
                    format!("{program} install in {place}/")
                }
            }
        },
        config: config.path,
        kind: config.kind,
        installed: kind == Kind::Node && on_disk(&dir, package),
        exact: Vec::new(),
        similar: Vec::new(),
    };
    if lookup.installed {
        return Ok(lookup);
    }
    let store = cache.store.clone();
    store.open(index_path(&app).and_then(|f| f.parent().map(|d| d.join("cache.json"))));
    let typed = Path::new(&file)
        .extension()
        .and_then(|e| e.to_str())
        .is_some_and(|e| matches!(e, "ts" | "tsx" | "mts" | "cts"));
    let key = format!(
        "library:{}:{specifier}:{}:{typed}:{wide}:{jsr}:{npm}",
        lookup.kind,
        names.join(",")
    );
    let found = match store.fresh::<Found>(&key) {
        Some(found) => found,
        None => {
            let work = look_up(
                specifier.clone(),
                names,
                kind,
                Ask {
                    jsr,
                    npm,
                    typed,
                    wide,
                },
            );
            match numbered(&cache, id, LOOKUP_TIMEOUT, "The package registry", work).await {
                Ok(found) => {
                    if !found.exact.is_empty() {
                        store.put(key, &found);
                        store.save();
                    }
                    found
                }
                Err(error) => store.stale::<Found>(&key).ok_or(error)?,
            }
        }
    };
    lookup.exact = found.exact;
    lookup.similar = found.similar;
    Ok(lookup)
}

/// Writes the library, and its types, to the config that governs `file`. Answers the folder to install in for a
/// Node project (relative to `root`), also when the config had it already.
fn write_library(root: &str, file: &str, library: &Library) -> Result<Option<String>> {
    // Two of these can run at once, and the second must see what the first added.
    static ONE: Mutex<()> = Mutex::new(());
    let _one = ONE.lock().unwrap_or_else(|e| e.into_inner());
    if package_name(&library.key) != Some(library.key.as_str())
        || library.value.contains(['"', '\\', '\n'])
    {
        return Err("That is not the name of a library.".into());
    }
    let (config, kind) = config_of(root, file, false)
        .ok_or("No deno.json or package.json governs this file, so there is nowhere to add it.")?;
    let dir = config.parent().unwrap_or(Path::new(root));
    let listed =
        registry_config(root.into(), file.into()).is_some_and(|c| c.known.contains(&library.key));
    if !listed {
        let text = fs::read_to_string(&config).map_err(|e| e.to_string())?;
        let mut changed = match kind {
            Kind::Deno => scan::add_import(&text, &library.key, &library.value)?,
            Kind::Node => scan::add_dependency(&text, &library.key, &library.value)?,
        };
        if kind == Kind::Node
            && let Some(types) = &library.types
        {
            let so_far = changed.as_deref().unwrap_or(&text);
            if let Some(more) = scan::add_dev_dependency(so_far, &types.id, &types.value)? {
                changed = Some(more);
            }
        }
        if let Some(changed) = changed {
            crate::files::write_synced(&config, &changed).map_err(|e| e.to_string())?;
        }
    }
    Ok((kind == Kind::Node).then(|| {
        dir.strip_prefix(root)
            .map(|d| d.to_string_lossy().replace('\\', "/"))
            .unwrap_or_default()
    }))
}

/// Adds a library to the config that governs `file` and, in a Node project, runs the package manager's `install`.
#[tauri::command]
pub async fn registry_add(root: String, file: String, library: Library) -> Result<()> {
    if let Some(dir) = write_library(&root, &file, &library)? {
        registry_install(root, dir).await?;
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn library(id: &str, weekly: u64) -> Library {
        Library {
            weekly: Some(weekly),
            ..from_npm(id, "1.0.0", Kind::Node)
        }
    }

    #[test]
    fn reads_the_package_of_a_specifier() {
        assert_eq!(package_name("@std/fs/walk"), Some("@std/fs"));
        assert_eq!(package_name("date-fns/locale/es"), Some("date-fns"));
        assert_eq!(package_name("zod"), Some("zod"));
        for wrong in ["@std", "./a", "@/a", "#a", "node:fs", "", "a b", "../x"] {
            assert_eq!(package_name(wrong), None, "{wrong}");
        }
    }

    #[test]
    fn tells_a_slip_from_another_name() {
        assert_eq!(distance("exprss", "express"), 1);
        assert_eq!(distance("raect", "react"), 1);
        assert!(is_close("date-fnss", "date-fns"));
        assert!(is_close("@std/fss", "@std/fs"));
        assert!(!is_close("date-fnss", "postgres-date"));
        assert!(slips("zood").contains(&"zod".to_string()));
        assert!(slips("raect").contains(&"react".to_string()));
        assert!(!slips("@a/b").iter().any(|n| package_name(n).is_none()));
    }

    #[test]
    fn offers_known_names_close_first() {
        let found = vec![
            library("postgres-date", 900_000_000),
            library("date-fns-tz", 13_000_000),
            library("date-fnsx", 3),
            library("date-fns", 120_000_000),
        ];
        let ids = |l: Vec<Library>| l.into_iter().map(|l| l.id).collect::<Vec<_>>();
        assert_eq!(
            ids(similar_of("date-fnss", found, &[])),
            ["date-fns", "date-fns-tz"]
        );
        let found = vec![
            library("fs-extra", 5000),
            library("graceful-fs", 9000),
            library("memo", 9000),
        ];
        assert_eq!(
            ids(similar_of("@std/fs", found, &[library("@std/fs", 0)])),
            ["graceful-fs", "fs-extra"]
        );
    }

    #[test]
    fn a_version_must_be_a_day_old_for_deno() {
        assert!(iso(Duration::ZERO).as_str() > "2026-12-01T00:00:00");
        let from_epoch = Duration::from_secs(now() - 951_827_696);
        assert_eq!(&iso(from_epoch)[..18], "2000-02-29T12:34:5");
        let versions = [
            ("1.9.0", "2026-01-01T00:00:00Z"),
            ("1.10.0", "2026-02-01T00:00:00Z"),
            ("2.0.0-rc.1", "2026-02-02T00:00:00Z"),
            ("2.0.0", "2026-03-01T00:00:00Z"),
        ];
        assert_eq!(
            newest_before(versions.into_iter(), "2026-02-15T00:00:00"),
            Some("1.10.0")
        );
    }

    #[test]
    fn reads_how_npm_writes_a_repository() {
        for url in [
            "git+https://github.com/honojs/hono.git",
            "git@github.com:honojs/hono.git",
            "https://github.com/honojs/hono/tree/main/packages/x",
        ] {
            assert_eq!(github(url), "honojs/hono");
        }
        assert_eq!(github("https://gitlab.com/a/b"), "");
    }

    #[test]
    fn writes_the_library_and_its_types() {
        let dir = std::env::temp_dir().join(format!("brisa-library-{}", std::process::id()));
        fs::create_dir_all(dir.join("web/src")).unwrap();
        fs::create_dir_all(dir.join("api")).unwrap();
        fs::write(dir.join("web/package.json"), "{\n  \"name\": \"web\"\n}\n").unwrap();
        fs::write(dir.join("api/deno.json"), "{}\n").unwrap();
        let root = dir.to_string_lossy().to_string();
        let at = |p: &str| dir.join(p).to_string_lossy().to_string();
        let mut express = library("express", 1);
        express.types = Some(Types {
            id: "@types/express".into(),
            value: "^5.0.6".into(),
        });
        let web = at("web/src/a.ts");
        assert_eq!(
            write_library(&root, &web, &express).unwrap().as_deref(),
            Some("web")
        );
        let text = fs::read_to_string(dir.join("web/package.json")).unwrap();
        let json: Value = serde_json::from_str(&text).unwrap();
        assert_eq!(json["dependencies"]["express"], "^1.0.0");
        assert_eq!(json["devDependencies"]["@types/express"], "^5.0.6");
        // A second time only the install is left.
        assert_eq!(
            write_library(&root, &web, &express).unwrap().as_deref(),
            Some("web")
        );
        assert_eq!(
            fs::read_to_string(dir.join("web/package.json")).unwrap(),
            text
        );
        // The config can give a JSR package the name that the import has.
        let hono = Library {
            key: "hono".into(),
            value: "jsr:@hono/hono@^5.0.6".into(),
            ..Library::default()
        };
        assert_eq!(write_library(&root, &at("api/a.ts"), &hono).unwrap(), None);
        let text = fs::read_to_string(dir.join("api/deno.json")).unwrap();
        assert!(
            text.contains("\"hono\": \"jsr:@hono/hono@^5.0.6\""),
            "{text}"
        );
        assert!(!on_disk(&dir.join("web"), "express"));
        fs::create_dir_all(dir.join("node_modules/express")).unwrap();
        fs::write(dir.join("node_modules/express/package.json"), "{}").unwrap();
        assert!(on_disk(&dir.join("web"), "express"));
        fs::remove_dir_all(&dir).unwrap();
    }

    /// Asks the real registries: `cargo test library -- --ignored --nocapture`.
    #[tokio::test]
    #[ignore = "needs the network"]
    async fn asks_the_registries() {
        for (specifier, names, kind) in [
            ("@std/fs", vec!["walk"], Kind::Deno),
            ("@std/fs/walk", vec!["walk"], Kind::Deno),
            ("hono", vec!["Hono"], Kind::Deno),
            ("@hono/hono", vec!["Hono"], Kind::Deno),
            ("express", vec![], Kind::Node),
            ("date-fnss", vec!["format"], Kind::Node),
            ("zood", vec!["z"], Kind::Node),
            ("zod", vec!["z"], Kind::Node),
        ] {
            let began = std::time::Instant::now();
            let names = names.into_iter().map(String::from).collect();
            let found = look_up(
                specifier.into(),
                names,
                kind,
                Ask {
                    jsr: true,
                    npm: true,
                    typed: true,
                    wide: false,
                },
            )
            .await;
            println!("== {specifier} {:?}", began.elapsed());
            match found {
                Ok(found) => {
                    for l in &found.exact {
                        println!("exact {l:?}");
                    }
                    for l in &found.similar {
                        println!("similar {} {:?}", l.id, l.weekly);
                    }
                }
                Err(why) => println!("failed {why}"),
            }
        }
    }
}

//! Where a project has its SQLite code, and what this computer remembers of its databases.

use super::file::{err, is_sqlite};
use crate::{
    db::{Failure, Result},
    files::{read_to_change, with_lines, write_synced},
    toolchain::jsonc,
};
use regex::Regex;
use serde::{Deserialize, Serialize, de::DeserializeOwned};
use serde_json::Value;
use std::{
    collections::BTreeMap,
    fs,
    io::ErrorKind,
    path::{Component, Path, PathBuf},
    sync::LazyLock,
};

/// Both from the root of the project, with `/`.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct Paths {
    /// A folder with a `.sql` file for each one.
    pub migrations: String,
    /// The file that opens the database, which the app imports.
    pub app: String,
}

#[derive(Clone, Debug, Default, Deserialize)]
pub struct SomePaths {
    pub migrations: Option<String>,
    pub app: Option<String>,
}

pub type Places = BTreeMap<String, [f64; 2]>;

/// What a database keeps for itself. Without a value it goes by Settings > Databases.
#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(default, rename_all = "camelCase")]
pub struct Options {
    /// Its setup was done.
    pub ready: bool,
    pub name: String,
    pub read_only: bool,
    pub foreign_keys: bool,
    pub wait: u64,
    pub confirm: String,
    pub before: String,
    pub daily: String,
    pub keep: Option<usize>,
    pub refresh: Option<u32>,
}

impl Default for Options {
    fn default() -> Self {
        let none = String::new;
        Self { ready: false, name: none(), read_only: false, foreign_keys: true, wait: 5000, confirm: none(), before: none(), daily: none(), keep: None, refresh: None }
    }
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Copy {
    pub of: String,
    pub name: String,
    pub of_name: String,
}

#[derive(Clone, Debug, Default, Serialize, Deserialize)]
#[serde(default)]
pub struct State {
    /// Files that were opened or made here, from the root or absolute.
    pub files: Vec<String>,
    pub hidden: Vec<String>,
    pub copies: BTreeMap<String, Copy>,
    pub options: BTreeMap<String, Options>,
    /// Where the tables of a database without migrations are drawn.
    pub places: BTreeMap<String, Places>,
}

#[derive(Clone, Debug, PartialEq)]
pub struct Migration {
    /// Without `.sql`.
    pub name: String,
    pub path: PathBuf,
}

impl Migration {
    pub fn text(&self) -> Result<String> {
        fs::read_to_string(&self.path).map_err(|e| format!("{}: {e}", self.path.display()).into())
    }
}

static NAME: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"^\d{4}-\d{2}-\d{2}--\d{3}--[a-z0-9-]+$").unwrap());
pub fn is_name(name: &str) -> bool {
    NAME.is_match(name)
}

pub fn write(path: &Path, text: &str) -> Result<()> {
    fs::create_dir_all(path.parent().unwrap_or(Path::new("."))).map_err(err)?;
    write_synced(path, text).map_err(|e| format!("{}: {e}", path.display()).into())
}

pub fn read(path: &Path) -> Option<String> {
    fs::read_to_string(path).ok()
}

pub fn json<T: DeserializeOwned + Default>(path: &Path) -> T {
    read(path).and_then(|t| serde_json::from_str(&jsonc::strip(&t)).ok()).unwrap_or_default()
}

pub fn migrations_in(folder: &Path) -> Result<Vec<Migration>> {
    let mut found = Vec::new();
    match fs::read_dir(folder) {
        Ok(all) => {
            for path in all.flatten().map(|e| e.path()) {
                if let Some(name) = path.file_name().and_then(|n| n.to_str()?.strip_suffix(".sql")) {
                    found.push(Migration { name: name.to_owned(), path: path.clone() });
                }
            }
        }
        Err(e) if e.kind() == ErrorKind::NotFound => {}
        Err(e) => return Err(err(e)),
    }
    found.sort_by(|a, b| a.name.cmp(&b.name));
    Ok(found)
}

pub fn diagram_text(places: &Places) -> String {
    let lines: Vec<_> = places.iter().map(|(name, [x, y])| format!("  {}: [{}, {}]", Value::from(name.as_str()), x.round(), y.round())).collect();
    format!("{{\n{}\n}}\n", lines.join(",\n"))
}

/// `a/b/` of `a/b/c`.
pub fn folder_of(path: &str) -> &str {
    path.rfind('/').map_or("", |i| &path[..=i])
}

/// How a file names another. Both are from the root.
fn relative(from: &str, to: &str) -> String {
    let (mut a, mut b): (Vec<_>, Vec<_>) = (folder_of(from).split('/').filter(|p| !p.is_empty()).collect(), to.split('/').collect());
    while !a.is_empty() && b.len() > 1 && a[0] == b[0] {
        a.remove(0);
        b.remove(0);
    }
    format!("{}{}", if a.is_empty() { "./".into() } else { "../".repeat(a.len()) }, b.join("/"))
}

const SKIP: [&str; 8] = ["node_modules", "vendor", "dist", "build", "target", "coverage", "backups", "__pycache__"];

/// The files of a project down to some folders deep, the nearest to its root first.
fn files(root: &Path, depth: usize) -> Vec<PathBuf> {
    let (mut found, mut level) = (Vec::new(), vec![root.to_owned()]);
    for _ in 0..=depth {
        let mut next = Vec::new();
        for folder in &level {
            let mut all: Vec<_> = fs::read_dir(folder).into_iter().flatten().flatten().collect();
            all.sort_by_key(fs::DirEntry::file_name);
            for entry in all {
                let name = entry.file_name();
                let name = name.to_string_lossy();
                // Links are not followed: they may lead anywhere.
                match entry.file_type() {
                    Ok(kind) if kind.is_file() => found.push(entry.path()),
                    Ok(kind) if kind.is_dir() && !name.starts_with('.') && !SKIP.contains(&&*name) => next.push(entry.path()),
                    _ => {}
                }
            }
        }
        level = next;
    }
    found
}

fn could_be_database(path: &Path) -> bool {
    let name = path.file_name().and_then(|n| n.to_str()).unwrap_or(".");
    !name.contains('.') || [".db", ".db3", ".s3db", ".sqlite", ".sqlite3"].iter().any(|end| name.ends_with(end))
}

const LIBRARIES: [&str; 8] = ["node:sqlite", "bun:sqlite", "better-sqlite3", "@db/sqlite", "x/sqlite", "\"sqlite3\"", "'sqlite3'", "@libsql/client"];
/// The path of a database in code, in quotes, with what `file:` puts before it.
static LITERAL: LazyLock<Regex> = LazyLock::new(|| Regex::new(r#"["'`](?:file:)?([^"'`\s$:]+\.(?:db3?|s3db|sqlite3?))["'`]"#).unwrap());

/// What a search found that could be each thing.
#[derive(Debug, Default, Serialize)]
pub struct Found {
    pub migrations: Vec<String>,
    pub app: Vec<String>,
    #[serde(skip)]
    pub databases: Vec<String>,
}

#[derive(Clone, Debug)]
pub struct Project {
    pub root: PathBuf,
    /// Where Brisa keeps what is about it on this computer.
    pub dir: PathBuf,
}

impl Project {
    pub fn at(&self, path: &str) -> PathBuf {
        self.root.join(path)
    }

    /// From the root with `/`, or as it is when it is elsewhere.
    pub fn rel(&self, path: &Path) -> String {
        let clean: PathBuf = path.components().fold(PathBuf::new(), |mut all, part| {
            match part {
                Component::CurDir => {}
                Component::ParentDir => drop(all.pop()),
                part => all.push(part),
            }
            all
        });
        match clean.strip_prefix(&self.root) {
            Ok(inside) => inside.components().map(|c| c.as_os_str().to_string_lossy()).collect::<Vec<_>>().join("/"),
            Err(_) => clean.to_string_lossy().into_owned(),
        }
    }

    pub fn state(&self) -> State {
        json(&self.dir.join("state.json"))
    }

    /// Changes what is remembered. One at a time, also between windows, as each is a program of its own. A file that is
    /// there and cannot be read is not written over.
    pub fn change<T>(&self, work: impl FnOnce(&mut State) -> T) -> Result<T> {
        fs::create_dir_all(&self.dir).map_err(err)?;
        let lock = fs::File::create(self.dir.join("state.lock")).map_err(err)?;
        lock.lock().map_err(err)?;
        let file = self.dir.join("state.json");
        let mut state = match read_to_change(&file)? {
            Some(text) => serde_json::from_str(&text).map_err(|e| format!("{} cannot be read, so it was not changed: {e}", file.display()))?,
            None => State::default(),
        };
        let answer = work(&mut state);
        write(&file, &(serde_json::to_string_pretty(&state).map_err(err)? + "\n"))?;
        Ok(answer)
    }

    pub fn copy_folder(&self, key: &str) -> PathBuf {
        self.dir.join("copies").join(key.trim_start_matches("c:"))
    }

    pub fn scan(&self) -> Found {
        let mut found = Found::default();
        // The folders with the code of a MySQL database, whose migrations are not for SQLite.
        let mut mysql = Vec::new();
        for path in files(&self.root, 6) {
            let name = path.file_name().unwrap_or_default().to_string_lossy();
            let rel = self.rel(&path);
            if let Some(name) = name.strip_suffix(".sql") {
                let folder = folder_of(&rel).trim_end_matches('/').to_owned();
                if (is_name(name) || folder.ends_with("migrations")) && !folder.is_empty() && !found.migrations.contains(&folder) {
                    found.migrations.push(folder);
                }
            } else if [".ts", ".mts", ".js", ".mjs", ".cjs"].iter().any(|end| name.ends_with(end)) && !name.ends_with(".d.ts") && !name.contains(".test.") {
                let small = path.metadata().is_ok_and(|m| m.len() < 500_000);
                let text = if small { read(&path).unwrap_or_default() } else { String::new() };
                if LIBRARIES.iter().any(|l| text.contains(l)) && LITERAL.is_match(&text) {
                    found.app.push(rel);
                } else if text.contains("mysql2") {
                    mysql.push(folder_of(&rel).to_owned());
                }
            } else if could_be_database(&path) && is_sqlite(&path) {
                found.databases.push(rel);
            }
        }
        let theirs = |folder: &String| mysql.iter().any(|m| m == folder_of(folder)) && !found.app.iter().any(|a| folder_of(a) == folder_of(folder));
        found.migrations.retain(|folder| !theirs(folder));
        found
    }

    /// The paths of `brisa.json`, or else what the project has. Migrations of another tool are not taken for ours: they
    /// have other names, and that tool keeps which ones ran.
    pub fn paths(&self, found: &Found) -> Paths {
        #[derive(Default, Deserialize)]
        struct Own {
            #[serde(default)]
            sqlite: SomePaths,
        }
        let own = json::<Own>(&self.at("brisa.json")).sqlite;
        let inside = |p: Option<String>| p.filter(|p| within(p));
        let app = inside(own.app).or_else(|| found.app.iter().find(|p| *p == "db/mod.ts").or(found.app.first()).cloned());
        let ours = |folder: &&String| migrations_in(&self.at(folder)).is_ok_and(|all| all.iter().any(|m| is_name(&m.name)));
        let migrations = inside(own.migrations).or_else(|| found.migrations.iter().find(ours).cloned());
        // Another kind of database may have the usual place.
        let taken = read(&self.at("db/mod.ts")).is_some_and(|text| text.contains("mysql2"));
        let app = app.unwrap_or(if taken { "db/sqlite/mod.ts" } else { "db/mod.ts" }.into());
        Paths { migrations: migrations.unwrap_or(format!("{}migrations", folder_of(&app))), app }
    }

    /// Writes them in `brisa.json`, for everyone who has the project.
    pub fn save_paths(&self, paths: &Paths) -> Result<()> {
        let file = self.at("brisa.json");
        let value = format!("{{ \"migrations\": {}, \"app\": {} }}", Value::from(paths.migrations.as_str()), Value::from(paths.app.as_str()));
        write(&file, &set(&read_to_change(&file)?.unwrap_or_else(|| "{}\n".into()), "sqlite", &value)?)
    }

    pub fn migrations(&self, paths: &Paths) -> Result<Vec<Migration>> {
        migrations_in(&self.at(&paths.migrations))
    }

    pub fn diagram(&self, paths: &Paths) -> PathBuf {
        self.at(folder_of(&paths.app)).join("diagram.json")
    }

    /// The database that the project's code names, from the root, and how it is written there.
    pub fn main(&self, paths: &Paths) -> Option<(String, String)> {
        let text = read(&self.at(&paths.app))?;
        let written = LITERAL.captures(&text)?[1].to_owned();
        let near = self.at(folder_of(&paths.app)).join(&written);
        let home = self.at(&written);
        // From the folder that the app starts in, unless it is only next to the code.
        let path = if !home.exists() && near.exists() { near } else { home };
        Some((self.rel(&path), written))
    }

    /// Makes the project's code open another one. Writes the file if there is none.
    pub fn set_main(&self, paths: &Paths, key: &str) -> Result<()> {
        let file = self.at(&paths.app);
        let Some(text) = read(&file) else { return write(&file, &app_text(paths, key)) };
        let Some((was, written)) = self.main(paths) else {
            return Err(format!("{} does not name a database file that Brisa could change.", paths.app).into());
        };
        // Written from the folder of the code, if the other one was.
        let near = was != written.trim_start_matches("./") && !Path::new(&written).is_absolute();
        let next = if near { relative(&paths.app, key) } else if written.starts_with("./") && !Path::new(key).is_absolute() { format!("./{key}") } else { key.to_owned() };
        let at = LITERAL.captures(&text).unwrap().get(1).unwrap().range();
        write(&file, &format!("{}{next}{}", &text[..at.start], &text[at.end..]))
    }

    /// Whether the project's code runs the migrations, as far as its text tells.
    pub fn runs(&self, paths: &Paths) -> Option<bool> {
        let text = read(&self.at(&paths.app))?;
        Some(text.contains(paths.migrations.rsplit('/').next().unwrap_or_default()))
    }

    /// The file that opens the database, for a project in TypeScript or JavaScript that has none. Answers it if it was made.
    pub fn first_files(&self, paths: &Paths, key: &str) -> Result<Option<PathBuf>> {
        let file = self.at(&paths.app);
        let scripts = ["deno.json", "deno.jsonc", "package.json", "tsconfig.json"].iter().any(|f| self.at(f).exists());
        if file.exists() || !scripts {
            return Ok(None);
        }
        write(&file, &app_text(paths, key))?;
        Ok(Some(file))
    }
}

/// Whether a path of a setting stays in the project.
pub fn within(path: &str) -> bool {
    static INSIDE: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"^[\w@-][\w.@-]*(/[\w@-][\w.@-]*)*$").unwrap());
    INSIDE.is_match(path)
}

pub fn check_paths(paths: &SomePaths) -> Result<()> {
    if let Some(bad) = [&paths.migrations, &paths.app].into_iter().flatten().find(|p| !within(p)) {
        return Err(format!("{bad} is not a path inside the project.").into());
    }
    let script = |p: &String| [".ts", ".mts", ".js", ".mjs", ".cjs"].iter().any(|end| p.ends_with(end));
    if paths.app.as_ref().is_some_and(|p| !script(p)) {
        return Err("This has to be a .ts or .js file.".into());
    }
    Ok(())
}

/// The code that opens a database and runs its migrations, in Node, Deno and Bun's Node API.
fn app_text(paths: &Paths, key: &str) -> String {
    include_str!("mod.ts.txt").replace("__FILE__", key).replace("__MIGRATIONS__", &relative(&paths.app, &paths.migrations))
}

/// How the code that Brisa writes names its migrations. For when either moves.
pub fn moved(text: &str, was: &Paths, now: &Paths) -> String {
    let of = |p: &Paths| format!("\"{}/\"", relative(&p.app, &p.migrations));
    text.replace(&of(was), &of(now))
}

/// Keeps a new database out of git, in the `.gitignore` of its folder.
pub fn ignore(path: &Path) -> Result<()> {
    let (Some(folder), Some(name)) = (path.parent(), path.file_name().and_then(|n| n.to_str())) else { return Ok(()) };
    let file = folder.join(".gitignore");
    let text = read_to_change(&file)?.unwrap_or_default();
    let known = ["*".into(), "*.db*".into(), format!("{name}*"), format!("/{name}*")];
    if text.lines().any(|l| known.iter().any(|k| k == l.trim())) {
        return Ok(());
    }
    write(&file, &with_lines(&text, |all| all.push(format!("{name}*"))))
}

/// Sets a key of an object in JSON with comments, and leaves the rest as it is written.
pub fn set(text: &str, key: &str, value: &str) -> Result<String> {
    let bad = || Failure::from("brisa.json cannot be read, so nothing was changed.");
    let object: Value = serde_json::from_str(&jsonc::strip(text)).map_err(|_| bad())?;
    let object = object.as_object().ok_or_else(bad)?;
    let bytes = text.as_bytes();
    // Each key of the first level, with where its value starts and ends.
    let (mut depth, mut i, mut open) = (0, 0, 0);
    let (mut last, mut colon): (Option<(usize, usize)>, Option<usize>) = (None, None);
    let close = |from: Option<usize>, end: usize, last: Option<(usize, usize)>| -> Option<(usize, usize)> {
        let ((a, b), from) = (last?, from?);
        (text[a..b] == *format!("\"{key}\"")).then_some((from, end))
    };
    let (mut found, mut end) = (None, 0);
    while i < bytes.len() {
        match bytes[i] {
            b'"' => {
                let from = i;
                i += 1;
                while i < bytes.len() && bytes[i] != b'"' {
                    i += if bytes[i] == b'\\' { 2 } else { 1 };
                }
                if depth == 1 && colon.is_none() {
                    last = Some((from, i + 1));
                }
                end = i + 1;
            }
            b'/' if bytes.get(i + 1) == Some(&b'/') => i += text[i..].find('\n').unwrap_or(text.len() - i) - 1,
            b'/' if bytes.get(i + 1) == Some(&b'*') => i += text[i..].find("*/").ok_or_else(bad)? + 1,
            b'{' | b'[' => {
                depth += 1;
                if depth == 1 {
                    open = i + 1;
                }
            }
            b':' if depth == 1 && colon.is_none() => colon = Some(i + 1),
            c @ (b',' | b'}' | b']') => {
                if depth == 1 {
                    found = found.or(close(colon, end, last));
                    colon = None;
                }
                if c != b',' {
                    depth -= 1;
                    end = i + 1;
                }
            }
            c if !c.is_ascii_whitespace() => end = i + 1,
            _ => {}
        }
        i += 1;
    }
    Ok(match found {
        Some((from, end)) => format!("{} {value}{}", &text[..from], &text[end..]),
        None => format!("{}\n  \"{key}\": {value}{}{}", &text[..open], if object.is_empty() { "\n" } else { "," }, &text[open..]),
    })
}

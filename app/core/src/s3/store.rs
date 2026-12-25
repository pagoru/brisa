//! The connections and where they are written: for every project in `s3.json` next to the settings, which settings sync
//! takes along; for one project in `s3-projects.json`, which stays on this computer; for a team in `brisa.json`. Keys
//! are in none of them as they are: `Keep` says where. See docs/s3-connections.md.

use super::{Failure, Result, client::Creds, find};
use crate::{
    files::{read_to_change, write_synced},
    sqlite::project::{json, set},
    vault::{RING, VAULT},
};
use serde::{Deserialize, Serialize};
use serde_json::{Map, Value, json};
use sha2::{Digest, Sha256};
use std::{collections::BTreeMap, path::Path};

/// Synced: see sync.rs.
pub const FILE: &str = "s3.json";
const PROJECTS: &str = "s3-projects.json";
const SERVICE: &str = "Brisa S3";

#[derive(Clone, Copy, Debug, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Kind {
    #[default]
    Aws,
    R2,
    Spaces,
    B2,
    Other,
}

#[derive(Clone, Copy, Debug, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum SignIn {
    Env,
    Profile,
    #[default]
    Typed,
}

#[derive(Clone, Copy, Debug, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Keep {
    /// Nowhere, until Brisa closes.
    #[default]
    None,
    Keychain,
    /// Brisa's encrypted file, on this computer.
    File,
    /// Encrypted in `s3.json`, so other computers have them too.
    Synced,
}

#[derive(Clone, Copy, Debug, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Where {
    All,
    /// Every project on this computer, with the keys in the `.env` of the one that it is from.
    Here,
    #[default]
    Project,
    Team,
}

#[derive(Clone, Copy, Debug, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Stage {
    Local,
    #[default]
    Staging,
    Production,
}

#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
#[serde(default, rename_all = "camelCase")]
pub struct Connection {
    pub id: String,
    pub name: String,
    pub kind: Kind,
    /// Empty is AWS's own.
    pub endpoint: String,
    pub region: String,
    pub path_style: bool,
    pub sign_in: SignIn,
    pub key_name: String,
    pub secret_name: String,
    pub profile: String,
    pub keep: Keep,
    pub buckets: Vec<String>,
    pub stage: Stage,
    pub read_only: bool,
    #[serde(rename = "where")]
    pub place: Where,
    pub refresh: Option<u32>,
    pub sites: BTreeMap<String, String>,
    /// Where it was found, until it is set up.
    #[serde(skip_serializing_if = "String::is_empty")]
    pub found: String,
    /// Tells which keys of a `.env` it has, without telling them: see `mark`.
    #[serde(skip_serializing_if = "String::is_empty")]
    pub mark: String,
    /// The project that it is from, for `Where::Here`.
    #[serde(skip_serializing_if = "String::is_empty")]
    pub folder: String,
    /// The user chose that other projects do not see it. In the file only.
    #[serde(skip_serializing_if = "std::ops::Not::not")]
    pub only: bool,
}

/// So that a project with the same keys in its `.env` is not offered them again, also while they are locked.
pub fn mark(key: &str) -> String {
    Sha256::digest(format!("brisa s3 {key}")).iter().take(8).map(|b| format!("{b:02x}")).collect()
}

impl Connection {
    /// As it is in `s3-projects.json`, which says neither its id nor its folder. One with the keys in `.env` could not be
    /// for every project once, so without a choice it is. Storage on this computer belongs to its project.
    fn of_project(self, id: String, root: &str) -> Self {
        let here = self.sign_in == SignIn::Env && !self.only && !find::is_local(&self.endpoint);
        Self { id, place: if here { Where::Here } else { Where::Project }, folder: if here { root.into() } else { String::new() }, only: false, ..self }
    }

    /// The project whose files it is about.
    pub fn root<'a>(&'a self, root: &'a str) -> &'a str {
        if self.folder.is_empty() { root } else { &self.folder }
    }

    /// What decides where the keys go and which they are.
    fn target(&self) -> String {
        json!([self.kind, self.endpoint, self.region, self.sign_in, self.key_name, self.secret_name, self.profile]).to_string()
    }
}

/// What this computer adds to a connection of `brisa.json`.
#[derive(Clone, Debug, Default, Serialize, Deserialize)]
#[serde(default)]
struct Mine {
    keep: Keep,
    refresh: Option<u32>,
    /// The `target` that the user agreed to. The project can change under it.
    trusted: String,
}

#[derive(Clone, Debug, Default, Serialize, Deserialize)]
#[serde(default)]
struct Project {
    connections: BTreeMap<String, Connection>,
    team: BTreeMap<String, Mine>,
}

type Projects = BTreeMap<String, Project>;

fn read<T: Default + for<'a> Deserialize<'a>>(file: &str) -> Result<T> {
    match crate::settings::read(file)?.text {
        Some(text) if !text.trim().is_empty() => serde_json::from_str(&text).map_err(|e| format!("{file}: {e}").into()),
        _ => Ok(T::default()),
    }
}

/// A file with secrets, that only its owner may read.
pub fn write_private(path: &Path, bytes: &[u8]) -> Result<()> {
    let mut options = std::fs::OpenOptions::new();
    options.write(true).create(true).truncate(true);
    #[cfg(unix)]
    std::os::unix::fs::OpenOptionsExt::mode(&mut options, 0o600);
    let done = options.open(path).and_then(|mut file| std::io::Write::write_all(&mut file, bytes));
    done.map_err(|e| format!("{}: {e}", path.display()).into())
}

fn write(file: &str, value: &impl Serialize) -> Result<()> {
    let text = serde_json::to_string_pretty(value).map_err(|e| e.to_string())?;
    Ok(crate::settings::replace(file, &(text + "\n"))?)
}

/// Every window is a process of its own: only one at a time reads and writes back.
fn alone() -> Result<std::fs::File> {
    let folder = crate::settings::folder()?;
    std::fs::create_dir_all(&folder).map_err(|e| e.to_string())?;
    let file = std::fs::File::create(folder.join("s3.lock")).map_err(|e| e.to_string())?;
    file.lock().map_err(|e| e.to_string())?;
    Ok(file)
}

fn own(root: &str) -> Map<String, Value> {
    let all: Map<String, Value> = json(&Path::new(root).join("brisa.json"));
    all.get("s3").and_then(Value::as_object).cloned().unwrap_or_default()
}

/// Changes the `s3` of `brisa.json`.
fn set_own(root: &str, change: impl FnOnce(&mut Map<String, Value>)) -> Result<()> {
    let path = Path::new(root).join("brisa.json");
    let text = read_to_change(&path)?.unwrap_or_else(|| "{}\n".into());
    let mut s3 = own(root);
    let before = s3.clone();
    change(&mut s3);
    s3.retain(|_, v| v.as_object().is_none_or(|o| !o.is_empty()));
    if s3 == before {
        return Ok(());
    }
    let value = serde_json::to_string_pretty(&s3).map_err(|e| e.to_string())?.replace('\n', "\n  ");
    let text = set(&text, "s3", &value).map_err(|e| if let crate::db::Failure::Message { message } = e { message } else { "brisa.json was not changed.".into() })?;
    write_synced(&path, &text).map_err(|e| format!("{}: {e}", path.display()).into())
}

fn entry<'a>(s3: &'a mut Map<String, Value>, name: &str) -> &'a mut Map<String, Value> {
    let value = s3.entry(name).or_insert_with(|| json!({}));
    if !value.is_object() {
        *value = json!({});
    }
    value.as_object_mut().unwrap()
}

/// Whether both have the same keys for the same place. `None` when that cannot be told.
pub fn same_keys(a: &Connection, a_root: &str, b: &Connection, b_root: &str) -> Option<bool> {
    let mark = |c: &Connection, root: &str| match c.sign_in {
        SignIn::Env => find::env(Path::new(c.root(root))).remove(&c.key_name).filter(|key| !key.is_empty()).map(|key| mark(&key)),
        _ => Some(c.mark.clone()).filter(|m| !m.is_empty()),
    };
    Some(a.endpoint == b.endpoint && mark(a, a_root)? == mark(b, b_root)?)
}

/// Those of the project first, then those of all. By name.
pub fn list(root: &str) -> Result<Vec<Connection>> {
    let mut projects = read::<Projects>(PROJECTS)?;
    let project = projects.remove(root).unwrap_or_default();
    let mut all = Vec::new();
    if let Some(team) = own(root).get("connections").and_then(Value::as_object) {
        for (id, value) in team {
            let Ok(c) = serde_json::from_value::<Connection>(value.clone()) else { continue };
            let mine = project.team.get(id).cloned().unwrap_or_default();
            all.push(Connection { id: id.clone(), place: Where::Team, keep: mine.keep, refresh: mine.refresh, ..c });
        }
    }
    all.extend(project.connections.into_iter().map(|(id, c)| c.of_project(id, root)));
    for (id, value) in read::<Map<String, Value>>(FILE)? {
        // One that a newer Brisa wrote stays in the file.
        let Ok(c) = serde_json::from_value::<Connection>(value) else { continue };
        all.push(Connection { id, place: Where::All, ..c });
    }
    for (folder, project) in projects {
        for (id, c) in project.connections {
            let c = c.of_project(id, &folder);
            // Two projects can have the same keys.
            if c.place == Where::Here && !all.iter().any(|o| same_keys(o, root, &c, &folder) == Some(true)) {
                all.push(c);
            }
        }
    }
    all.sort_by_key(|c| (matches!(c.place, Where::All | Where::Here), c.name.to_lowercase()));
    Ok(all)
}

/// Whether the user agreed to where a connection of `brisa.json` sends their keys.
pub fn trusted(root: &str, c: &Connection) -> Result<bool> {
    let all = read::<Projects>(PROJECTS)?;
    Ok(c.place != Where::Team || all.get(root).and_then(|p| p.team.get(&c.id)).is_some_and(|m| m.trusted == c.target()))
}

pub fn trust(root: &str, id: &str) -> Result<()> {
    let _alone = alone()?;
    let Some(c) = list(root)?.into_iter().find(|c| c.id == id) else { return Err("This connection was removed.".into()) };
    let mut all = read::<Projects>(PROJECTS)?;
    all.entry(root.into()).or_default().team.entry(id.into()).or_default().trusted = c.target();
    write(PROJECTS, &all)
}

fn vault_name(id: &str) -> String {
    format!("s3 {id}")
}

fn keychain(id: &str) -> Result<keyring::Entry> {
    keyring::Entry::new(SERVICE, id).map_err(|e| format!("The system's keychain said: {e}").into())
}

fn sealed(all: &Map<String, Value>) -> Vec<Value> {
    all.values().filter_map(|v| v.get("keys").cloned()).collect()
}

fn ring(e: crate::vault::Error) -> Failure {
    match e {
        crate::vault::Error::Locked { exists } => Failure::Synced { exists },
        crate::vault::Error::Message(message) => message.into(),
    }
}

fn vault(e: crate::vault::Error) -> Failure {
    match e {
        crate::vault::Error::Locked { exists } => Failure::Vault { exists },
        crate::vault::Error::Message(message) => message.into(),
    }
}

pub fn unlock(password: &str) -> Result<bool> {
    RING.unlock(password, &sealed(&read(FILE)?)).map_err(ring)
}

/// The keys that were typed for it, as far as they are kept.
fn kept(id: &str, keep: Keep) -> Result<Option<Creds>> {
    let text = match keep {
        Keep::None => None,
        Keep::Keychain => match keychain(id)?.get_password() {
            Ok(text) => Some(text),
            Err(keyring::Error::NoEntry | keyring::Error::NoDefaultStore) => None,
            Err(e) => return Err(format!("The system's keychain said: {e}").into()),
        },
        Keep::File => VAULT.get(&vault_name(id)).map_err(vault)?,
        Keep::Synced => match read::<Map<String, Value>>(FILE)?.get(id).and_then(|v| v.get("keys")) {
            Some(keys) => Some(RING.open(keys).map_err(ring)?),
            None => None,
        },
    };
    Ok(text.and_then(|t| serde_json::from_str(&t).ok()))
}

fn forget(id: &str, keep: Keep) -> Result<()> {
    match keep {
        // `s3.json` is written without them.
        Keep::None | Keep::Synced => Ok(()),
        Keep::File => VAULT.forget(&vault_name(id)).map_err(vault),
        Keep::Keychain => match keychain(id)?.delete_credential() {
            Ok(()) | Err(keyring::Error::NoEntry | keyring::Error::NoDefaultStore) => Ok(()),
            Err(e) => Err(format!("The system's keychain said: {e}").into()),
        },
    }
}

/// Other projects do not have this `.env`: one that goes to all of them takes its keys along, as if they were typed.
pub fn take_env(root: &str, c: &mut Connection) -> Result<Option<Creds>> {
    if c.sign_in != SignIn::Env || c.place != Where::All {
        return Ok(None);
    }
    let creds = creds(root, c)?;
    c.sign_in = SignIn::Typed;
    c.mark = mark(&creds.key);
    Ok(Some(creds))
}

/// Saves it, and its keys if some were typed. Answers it as it is now.
pub fn save(root: &str, mut c: Connection, typed: Option<Creds>) -> Result<Connection> {
    let root = &c.root(root).to_owned();
    let _alone = alone()?;
    // What was found has the same id in every project.
    if c.id.is_empty() || !c.found.is_empty() {
        c.id = new_id()?;
    }
    c.found.clear();
    if c.sign_in == SignIn::Env && c.place == Where::All {
        c.place = Where::Here;
    }
    if c.place == Where::Here && (c.sign_in != SignIn::Env || find::is_local(&c.endpoint)) {
        c.place = Where::Project;
    }
    c.only = c.place == Where::Project;
    c.folder.clear();
    if c.place != Where::All && c.keep == Keep::Synced {
        c.keep = Keep::Keychain;
    }
    let old = list(root)?.into_iter().find(|o| o.id == c.id);
    let mut all = read::<Map<String, Value>>(FILE)?;
    let had = all.remove(&c.id);
    // They move along when only their place changes.
    let creds = match (typed, &old) {
        (Some(typed), _) => Some(typed),
        (None, Some(old)) if old.keep != c.keep && c.sign_in == SignIn::Typed => kept(&c.id, old.keep)?,
        _ => None,
    };
    if creds.is_none() && c.sign_in == SignIn::Typed && c.keep == Keep::Synced && old.as_ref().is_some_and(|o| o.keep != Keep::Synced) {
        return Err(Failure::Keys { message: format!("The keys of {} are not on this computer. Type them once, or do this on the computer that has them.", c.name) });
    }
    if c.sign_in != SignIn::Typed || c.place == Where::Team {
        c.mark.clear();
    } else if let Some(creds) = creds.as_ref().filter(|_| !c.mark.is_empty()) {
        c.mark = mark(&creds.key);
    }
    let mut keys = had.as_ref().and_then(|v| v.get("keys")).cloned().filter(|_| c.keep == Keep::Synced && c.sign_in == SignIn::Typed);
    if let Some(creds) = &creds {
        let text = serde_json::to_string(creds).map_err(|e| e.to_string())?;
        match c.keep {
            Keep::None => {}
            Keep::Keychain => keychain(&c.id)?.set_password(&text).map_err(|e| format!("The keys were not saved. The system's keychain said: {e}"))?,
            Keep::File => VAULT.set(&vault_name(&c.id), &text).map_err(vault)?,
            Keep::Synced => keys = Some(RING.seal(&text, &sealed(&all)).map_err(ring)?),
        }
    }

    // Written where it goes first, and only then taken from where it was.
    let mut value = serde_json::to_value(&c).map_err(|e| e.to_string())?;
    let fields = value.as_object_mut().unwrap();
    for name in ["id", "where", "only"] {
        fields.remove(name);
    }
    if c.place == Where::All {
        // What a newer Brisa wrote there stays.
        for (name, v) in had.iter().filter_map(Value::as_object).flatten() {
            if name != "keys" {
                fields.entry(name).or_insert_with(|| v.clone());
            }
        }
        if let Some(keys) = keys {
            fields.insert("keys".into(), keys);
        }
        all.insert(c.id.clone(), value);
        write(FILE, &all)?;
    } else if c.place == Where::Team {
        fields.remove("keep");
        fields.remove("refresh");
        set_own(root, |s3| _ = entry(s3, "connections").insert(c.id.clone(), value))?;
    }
    let mut projects = read::<Projects>(PROJECTS)?;
    let project = projects.entry(root.into()).or_default();
    project.connections.remove(&c.id);
    project.team.remove(&c.id);
    if matches!(c.place, Where::Project | Where::Here) {
        // An older Brisa does not know the other place.
        project.connections.insert(c.id.clone(), Connection { place: Where::Project, ..c.clone() });
    } else if c.place == Where::Team {
        project.team.insert(c.id.clone(), Mine { keep: c.keep, refresh: c.refresh, trusted: c.target() });
    }
    projects.retain(|_, p| !p.connections.is_empty() || !p.team.is_empty());
    write(PROJECTS, &projects)?;
    if c.place != Where::All && had.is_some() {
        write(FILE, &all)?;
    }
    if c.place != Where::Team {
        set_own(root, |s3| _ = entry(s3, "connections").remove(&c.id))?;
    }
    if let Some(old) = old.filter(|o| o.keep != c.keep || (o.sign_in == SignIn::Typed && c.sign_in != SignIn::Typed)) {
        forget(&c.id, old.keep)?;
    }
    c.only = false;
    if c.place == Where::Here {
        c.folder = root.clone();
    }
    Ok(c)
}

pub fn remove(root: &str, id: &str) -> Result<()> {
    let _alone = alone()?;
    let Some(c) = list(root)?.into_iter().find(|c| c.id == id) else { return Ok(()) };
    let root = c.root(root);
    match c.place {
        Where::All => {
            let mut all = read::<Map<String, Value>>(FILE)?;
            all.remove(id);
            write(FILE, &all)?;
        }
        Where::Team => set_own(root, |s3| _ = entry(s3, "connections").remove(id))?,
        Where::Project | Where::Here => {}
    }
    let mut projects = read::<Projects>(PROJECTS)?;
    if let Some(project) = projects.get_mut(root) {
        project.connections.remove(id);
        project.team.remove(id);
        projects.retain(|_, p| !p.connections.is_empty() || !p.team.is_empty());
        write(PROJECTS, &projects)?;
    }
    forget(id, c.keep)
}

fn new_id() -> Result<String> {
    let mut bytes = [0u8; 8];
    aws_lc_rs::rand::fill(&mut bytes).map_err(|_| "No random numbers.")?;
    Ok(bytes.iter().map(|b| format!("{b:02x}")).collect())
}

/// The keys of a connection, from wherever they are.
pub fn creds(root: &str, c: &Connection) -> Result<Creds> {
    match c.sign_in {
        SignIn::Env => {
            let vars = find::env(Path::new(c.root(root)));
            let of = |name: &str| vars.get(name).filter(|v| !v.is_empty()).cloned().ok_or_else(|| Failure::from(format!("{} has no value for {name}.", if c.folder.is_empty() { ".env".into() } else { Path::new(&c.folder).join(".env").display().to_string() })));
            Ok(Creds { key: of(&c.key_name)?, secret: of(&c.secret_name)?, token: None, until: None })
        }
        SignIn::Profile => find::profile(&c.profile),
        SignIn::Typed => kept(&c.id, c.keep)?.ok_or(Failure::Keys { message: format!("The keys of {} are not on this computer.", c.name) }),
    }
}

/// The folders that are kept in step with a bucket. Shared with the project.
pub fn jobs(root: &str, id: &str) -> Value {
    own(root).get("sync").and_then(|s| s.get(id)).filter(|v| v.is_array()).cloned().unwrap_or_else(|| json!([]))
}

pub fn save_jobs(root: &str, id: &str, jobs: Value) -> Result<()> {
    let _alone = alone()?;
    set_own(root, |s3| {
        let all = entry(s3, "sync");
        if jobs.as_array().is_some_and(|j| j.is_empty()) { all.remove(id) } else { all.insert(id.into(), jobs) };
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;

    /// The settings folder is of the process, so this runs in one of its own.
    #[test]
    fn connections_move_with_their_keys() {
        const NAME: &str = "s3::store::tests::connections_move_with_their_keys";
        let Some(folder) = std::env::var_os("S3_STORE_TEST") else {
            let folder = std::env::temp_dir().join(format!("brisa-s3-store-{}", std::process::id()));
            fs::create_dir_all(folder.join("shop")).unwrap();
            let run = std::process::Command::new(std::env::current_exe().unwrap()).args([NAME, "--exact"]).env("S3_STORE_TEST", &folder).env("XDG_CONFIG_HOME", &folder).env("APPDATA", &folder).output().unwrap();
            assert!(run.status.success(), "{}{}", String::from_utf8_lossy(&run.stdout), String::from_utf8_lossy(&run.stderr));
            return fs::remove_dir_all(&folder).unwrap();
        };
        let folder = std::path::PathBuf::from(folder);
        let root = folder.join("shop");
        let brisa = root.join("brisa.json");
        fs::write(&brisa, "{\n  // Ours\n  \"run\": \"x\"\n}\n").unwrap();
        fs::write(root.join(".env"), "K=key\nS=secret\n").unwrap();
        let root = root.to_str().unwrap();
        let text = |name: &str| fs::read_to_string(folder.join("brisa").join(name)).unwrap_or_default();
        let get = |root: &str, id: &str| list(root).unwrap().into_iter().find(|c| c.id == id);
        let typed = || Some(Creds { key: "AK".into(), secret: "hush".into(), ..Creds::default() });

        // Encrypted in the synced file, once there is a password.
        let c = Connection { name: "All".into(), place: Where::All, keep: Keep::Synced, ..Connection::default() };
        assert_eq!(save(root, c.clone(), typed()), Err(Failure::Synced { exists: false }));
        assert!(list(root).unwrap().is_empty() && unlock("one").unwrap());
        let id = save(root, c, typed()).unwrap().id;
        let mut c = get("/other", &id).unwrap();
        assert!(!text(FILE).contains("hush") && text(FILE).contains("\"keys\"") && !text(FILE).contains("\"id\""));
        assert_eq!(creds(root, &c).unwrap().secret, "hush");
        // Its name changes, and the keys stay.
        c.name = "New".into();
        save(root, c.clone(), None).unwrap();
        assert_eq!(creds(root, &c).unwrap().secret, "hush");

        // Only in one project: no longer in the synced file.
        c.place = Where::Project;
        c.keep = Keep::None;
        save(root, c.clone(), None).unwrap();
        assert_eq!((get("/other", &id), get(root, &id).unwrap().name.as_str(), text(FILE).trim()), (None, "New", "{}"));
        assert!(matches!(creds(root, &c), Err(Failure::Keys { .. })));

        // For the team: where the keys are is not told.
        c.place = Where::Team;
        c.sign_in = SignIn::Env;
        (c.key_name, c.secret_name) = ("K".into(), "S".into());
        save(root, c.clone(), None).unwrap();
        let own = fs::read_to_string(&brisa).unwrap();
        assert!(own.contains("// Ours") && own.contains("\"New\"") && !own.contains("keep"), "{own}");
        assert!(!text(PROJECTS).contains("New"));
        assert_eq!(creds(root, &get(root, &id).unwrap()).unwrap().key, "key");
        assert!(trusted(root, &get(root, &id).unwrap()).unwrap());
        // Somebody changes where it leads.
        fs::write(&brisa, own.replace("\"endpoint\": \"\"", "\"endpoint\": \"https://bad.example\"")).unwrap();
        assert!(!trusted(root, &get(root, &id).unwrap()).unwrap());
        trust(root, &id).unwrap();
        assert!(trusted(root, &get(root, &id).unwrap()).unwrap());

        // Every project here, without a copy of the keys: also those from before there was a choice.
        let mut c = get(root, &id).unwrap();
        (c.place, c.endpoint) = (Where::Here, "https://s3.shop.example".into());
        save(root, c, None).unwrap();
        let mut c = get("/other", &id).unwrap();
        assert_eq!((c.place, c.folder.as_str(), creds("/other", &c).unwrap().secret.as_str()), (Where::Here, root, "secret"));
        assert!(["\"here\"", "\"only\"", "\"folder\""].iter().all(|w| !text(PROJECTS).contains(w)));
        // Changed from another project, it stays where it is.
        c.name = "New two".into();
        save("/other", c.clone(), None).unwrap();
        assert_eq!(get(root, &id).unwrap().name, "New two");
        // Not shown twice in a project that has the same keys.
        let twin = folder.join("twin");
        fs::create_dir_all(&twin).unwrap();
        fs::write(twin.join(".env"), "K=key\nS=secret\n").unwrap();
        let twin = twin.to_str().unwrap();
        let other = save(twin, Connection { id: String::new(), folder: String::new(), ..c.clone() }, None).unwrap();
        assert_eq!((list(twin).unwrap().len(), list(root).unwrap().len(), list("/other").unwrap().len()), (1, 1, 1));
        remove(twin, &other.id).unwrap();
        // Only for its project, when that is chosen.
        c.place = Where::Project;
        save("/other", c.clone(), None).unwrap();
        assert!(get("/other", &id).is_none() && get(root, &id).unwrap().place == Where::Project);

        // To every project: the keys of `.env` come along, encrypted.
        let mut c = get(root, &id).unwrap();
        (c.place, c.keep) = (Where::All, Keep::Synced);
        let keys = take_env(root, &mut c).unwrap();
        save(root, c, keys).unwrap();
        let mut c = get("/other", &id).unwrap();
        assert_eq!((c.sign_in, c.mark == mark("key"), creds("/other", &c).unwrap().secret.as_str()), (SignIn::Typed, true, "secret"));
        assert!(!text(FILE).contains("\"secret\"") && text(PROJECTS).trim() == "{}");
        // Another key in it is another mark.
        save(root, c.clone(), typed()).unwrap();
        c = get(root, &id).unwrap();
        assert_eq!(c.mark, mark("AK"));

        // Keys that are not here cannot be encrypted.
        c.keep = Keep::None;
        save(root, c.clone(), None).unwrap();
        c.keep = Keep::Synced;
        assert!(matches!(save(root, c, None), Err(Failure::Keys { .. })));

        save_jobs(root, &id, json!([{ "folder": "dist" }])).unwrap();
        assert_eq!(jobs(root, &id)[0]["folder"], "dist");
        save_jobs(root, &id, json!([])).unwrap();
        remove(root, &id).unwrap();
        let own = fs::read_to_string(&brisa).unwrap();
        assert!(list(root).unwrap().is_empty() && own.contains("// Ours") && !own.contains("New"), "{own}");
    }
}

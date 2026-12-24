//! The secrets that Brisa keeps in a file of its own, `secrets.json` next to the settings, for any part of the app. One
//! password opens all of them. It is asked for when a secret is first needed, and its key stays in memory until the app
//! stops; neither is ever written. See docs/secrets.md.

use argon2::{Algorithm, Argon2, Params, Version};
use aws_lc_rs::{
    aead::{AES_256_GCM, Aad, LessSafeKey, NONCE_LEN, Nonce, UnboundKey},
    rand,
};
use base64::{Engine, engine::general_purpose::STANDARD};
use serde::{Deserialize, Serialize};
use std::{
    collections::BTreeMap,
    fs,
    io::{ErrorKind, Write},
    path::PathBuf,
    sync::Mutex,
};

const FILE: &str = "secrets.json";
const CIPHER: &str = "AES-256-GCM";
const KDF: &str = "argon2id";
/// A file that asks for more was not written by Brisa, and would only take the memory.
const MOST_MEMORY: u32 = 1 << 20;

#[derive(Debug, PartialEq)]
pub enum Error {
    /// Its password is needed first, or a new one when the file does not exist.
    Locked { exists: bool },
    Message(String),
}

impl From<String> for Error {
    fn from(message: String) -> Self {
        Self::Message(message)
    }
}

type Result<T> = std::result::Result<T, Error>;
type Entries = BTreeMap<String, String>;

fn err(e: impl std::fmt::Display) -> Error {
    Error::Message(format!("{FILE}: {e}"))
}

/// What it takes to turn the password into the key.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
struct Cost {
    kdf: String,
    /// KiB.
    memory: u32,
    passes: u32,
    lanes: u32,
    salt: String,
}

#[derive(Serialize, Deserialize)]
struct Sealed {
    version: u32,
    cipher: String,
    #[serde(flatten)]
    cost: Cost,
    /// New on every write: with AES-GCM the same one must never be used twice.
    nonce: String,
    /// All secrets together with their names, so the file tells neither.
    data: String,
    /// Names to drop the next time it is open: forgetting a secret does not need the password.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    forget: Vec<String>,
}

impl Sealed {
    /// Part of what is authenticated, so that it cannot be changed either.
    fn header(&self) -> Aad<Vec<u8>> {
        header(self.version, &self.cipher, &self.cost)
    }
}

fn header(version: u32, cipher: &str, c: &Cost) -> Aad<Vec<u8>> {
    Aad::from(format!("brisa {version} {cipher} {} {} {} {} {}", c.kdf, c.memory, c.passes, c.lanes, c.salt).into_bytes())
}

struct Open {
    cost: Cost,
    key: LessSafeKey,
}

pub struct Vault {
    /// `None` is the folder of the settings.
    folder: Option<PathBuf>,
    /// Of a new file, in KiB and passes.
    memory: u32,
    passes: u32,
    open: Mutex<Option<Open>>,
}

pub static VAULT: Vault = Vault { folder: None, memory: 64 * 1024, passes: 3, open: Mutex::new(None) };

fn random<const N: usize>() -> Result<[u8; N]> {
    let mut bytes = [0; N];
    rand::fill(&mut bytes).map_err(|_| err("no random numbers"))?;
    Ok(bytes)
}

fn derive(password: &str, cost: &Cost) -> Result<LessSafeKey> {
    if cost.kdf != KDF || cost.memory > MOST_MEMORY || cost.passes > 100 || cost.lanes > 64 {
        return Err(err("written by another version of Brisa"));
    }
    let salt = STANDARD.decode(&cost.salt).map_err(err)?;
    let params = Params::new(cost.memory, cost.passes, cost.lanes, Some(32)).map_err(err)?;
    let mut key = [0; 32];
    Argon2::new(Algorithm::Argon2id, Version::V0x13, params)
        .hash_password_into(password.as_bytes(), &salt, &mut key)
        .map_err(err)?;
    Ok(LessSafeKey::new(UnboundKey::new(&AES_256_GCM, &key).map_err(|_| err("no key"))?))
}

/// `None` when the key is not the right one, or the file was changed.
fn unseal(sealed: &Sealed, key: &LessSafeKey) -> Result<Option<Entries>> {
    let nonce = Nonce::try_assume_unique_for_key(&STANDARD.decode(&sealed.nonce).map_err(err)?).map_err(|_| err("damaged"))?;
    let mut data = STANDARD.decode(&sealed.data).map_err(err)?;
    let Ok(text) = key.open_in_place(nonce, sealed.header(), &mut data) else { return Ok(None) };
    let mut entries: Entries = serde_json::from_slice(text).map_err(|_| err("damaged"))?;
    entries.retain(|name, _| !sealed.forget.contains(name));
    Ok(Some(entries))
}

fn seal(entries: &Entries, open: &Open) -> Result<Sealed> {
    let nonce = random::<NONCE_LEN>()?;
    let mut data = serde_json::to_vec(entries).map_err(err)?;
    open.key
        .seal_in_place_append_tag(Nonce::assume_unique_for_key(nonce), header(1, CIPHER, &open.cost), &mut data)
        .map_err(|_| err("could not be encrypted"))?;
    Ok(Sealed {
        version: 1,
        cipher: CIPHER.into(),
        cost: open.cost.clone(),
        nonce: STANDARD.encode(nonce),
        data: STANDARD.encode(data),
        forget: Vec::new(),
    })
}

impl Vault {
    fn path(&self) -> Result<PathBuf> {
        let folder = match &self.folder {
            Some(folder) => folder.clone(),
            None => crate::settings::folder()?,
        };
        fs::create_dir_all(&folder).map_err(err)?;
        let path = folder.join(FILE);
        // A link stays a link.
        Ok(fs::canonicalize(&path).unwrap_or(path))
    }

    /// Every window is a process of its own: only one at a time reads and writes back. Until it is dropped.
    fn alone(&self) -> Result<fs::File> {
        let file = fs::File::create(self.path()?.with_extension("lock")).map_err(err)?;
        file.lock().map_err(err)?;
        Ok(file)
    }

    fn read(&self) -> Result<Option<Sealed>> {
        let text = match fs::read_to_string(self.path()?) {
            Ok(text) => text,
            Err(e) if e.kind() == ErrorKind::NotFound => return Ok(None),
            Err(e) => return Err(err(e)),
        };
        let sealed: Sealed = serde_json::from_str(&text).map_err(err)?;
        if sealed.version != 1 || sealed.cipher != CIPHER {
            return Err(err("written by another version of Brisa"));
        }
        Ok(Some(sealed))
    }

    /// Through a temporary file, so there is never half a file.
    fn write(&self, sealed: &Sealed) -> Result<()> {
        let path = self.path()?;
        let temporary = path.with_extension(format!("json.{}.tmp", std::process::id()));
        let mut options = fs::OpenOptions::new();
        options.write(true).create(true).truncate(true);
        #[cfg(unix)]
        std::os::unix::fs::OpenOptionsExt::mode(&mut options, 0o600);
        let mut file = options.open(&temporary).map_err(err)?;
        file.write_all(serde_json::to_string_pretty(sealed).map_err(err)?.as_bytes()).map_err(err)?;
        file.sync_all().map_err(err)?;
        fs::rename(&temporary, &path).map_err(err)
    }

    /// The file's secrets, with the key that is in memory.
    fn entries(&self, open: &Option<Open>) -> Result<Entries> {
        let Some(sealed) = self.read()? else { return Err(Error::Locked { exists: false }) };
        // Another password may have been set since, as after the file was replaced.
        let Some(open) = open.as_ref().filter(|o| o.cost == sealed.cost) else { return Err(Error::Locked { exists: true }) };
        unseal(&sealed, &open.key)?.ok_or_else(|| err("damaged"))
    }

    /// Whether the password was right. Without a file, it becomes the password of a new one.
    pub fn unlock(&self, password: &str) -> Result<bool> {
        if password.is_empty() {
            return Err(Error::Message("The password cannot be empty.".into()));
        }
        let mut now = self.open.lock().unwrap();
        let _alone = self.alone()?;
        if let Some(sealed) = self.read()? {
            let open = Open { key: derive(password, &sealed.cost)?, cost: sealed.cost.clone() };
            let Some(entries) = unseal(&sealed, &open.key)? else { return Ok(false) };
            if !sealed.forget.is_empty() {
                self.write(&seal(&entries, &open)?)?;
            }
            *now = Some(open);
            return Ok(true);
        }
        let salt = STANDARD.encode(random::<16>()?);
        let cost = Cost { kdf: KDF.into(), memory: self.memory, passes: self.passes, lanes: 1, salt };
        let open = Open { key: derive(password, &cost)?, cost };
        self.write(&seal(&Entries::new(), &open)?)?;
        *now = Some(open);
        Ok(true)
    }

    /// Fails with `Locked` unless secrets can be saved now.
    pub fn ready(&self) -> Result<()> {
        self.entries(&self.open.lock().unwrap()).map(drop)
    }

    pub fn get(&self, name: &str) -> Result<Option<String>> {
        match self.entries(&self.open.lock().unwrap()) {
            Ok(mut entries) => Ok(entries.remove(name)),
            Err(Error::Locked { exists: false }) => Ok(None),
            Err(e) => Err(e),
        }
    }

    pub fn set(&self, name: &str, secret: &str) -> Result<()> {
        let now = self.open.lock().unwrap();
        let _alone = self.alone()?;
        let mut entries = self.entries(&now)?;
        entries.insert(name.into(), secret.into());
        self.write(&seal(&entries, now.as_ref().unwrap())?)
    }

    /// Never asks for the password: while it is closed, the secret goes the next time it opens.
    pub fn forget(&self, name: &str) -> Result<()> {
        let now = self.open.lock().unwrap();
        let _alone = self.alone()?;
        match self.entries(&now) {
            Ok(mut entries) => match entries.remove(name) {
                Some(_) => self.write(&seal(&entries, now.as_ref().unwrap())?),
                None => Ok(()),
            },
            Err(Error::Locked { exists: true }) => {
                let Some(mut sealed) = self.read()? else { return Ok(()) };
                if !sealed.forget.iter().any(|n| n == name) {
                    sealed.forget.push(name.into());
                    self.write(&sealed)?;
                }
                Ok(())
            }
            Err(Error::Locked { exists: false }) => Ok(()),
            Err(e) => Err(e),
        }
    }
}

/// Secrets that travel in a file of their own, each sealed alone so that two computers can change different ones. Their
/// password is another one, as those files leave this computer: see docs/s3-connections.md.
pub struct Ring(Mutex<Vec<Open>>);

pub static RING: Ring = Ring(Mutex::new(Vec::new()));

impl Ring {
    fn sealed(value: &serde_json::Value) -> Result<Sealed> {
        let sealed: Sealed = serde_json::from_value(value.clone()).map_err(|_| Error::Message("The encrypted keys are damaged.".into()))?;
        if sealed.version != 1 || sealed.cipher != CIPHER { Err(Error::Message("The keys were encrypted by another version of Brisa.".into())) } else { Ok(sealed) }
    }

    /// `others` are those that the file has: a new one takes the same password.
    pub fn seal(&self, secret: &str, others: &[serde_json::Value]) -> Result<serde_json::Value> {
        let open = self.0.lock().unwrap();
        let costs: Vec<_> = others.iter().filter_map(|v| Self::sealed(v).ok()).map(|s| s.cost).collect();
        let one = open.iter().find(|o| costs.is_empty() || costs.contains(&o.cost)).ok_or(Error::Locked { exists: !costs.is_empty() })?;
        serde_json::to_value(seal(&Entries::from([(String::new(), secret.to_owned())]), one)?).map_err(|e| Error::Message(e.to_string()))
    }

    pub fn open(&self, value: &serde_json::Value) -> Result<String> {
        let sealed = Self::sealed(value)?;
        let open = self.0.lock().unwrap();
        let one = open.iter().find(|o| o.cost == sealed.cost).ok_or(Error::Locked { exists: true })?;
        let entries = unseal(&sealed, &one.key)?;
        entries.and_then(|mut e| e.remove("")).ok_or_else(|| Error::Message("The encrypted keys are damaged.".into()))
    }

    /// Whether the password opens any of them. Without any, it becomes the password of the first.
    pub fn unlock(&self, password: &str, all: &[serde_json::Value]) -> Result<bool> {
        self.unlock_with(password, all, VAULT.memory, VAULT.passes)
    }

    fn unlock_with(&self, password: &str, all: &[serde_json::Value], memory: u32, passes: u32) -> Result<bool> {
        if password.is_empty() {
            return Err(Error::Message("The password cannot be empty.".into()));
        }
        if all.is_empty() {
            let cost = Cost { kdf: KDF.into(), memory, passes, lanes: 1, salt: STANDARD.encode(random::<16>()?) };
            let key = derive(password, &cost)?;
            self.0.lock().unwrap().push(Open { cost, key });
            return Ok(true);
        }
        let (mut right, mut tried) = (false, Vec::new());
        for sealed in all.iter().filter_map(|v| Self::sealed(v).ok()) {
            if tried.contains(&sealed.cost) || self.0.lock().unwrap().iter().any(|o| o.cost == sealed.cost) {
                continue;
            }
            let open = Open { key: derive(password, &sealed.cost)?, cost: sealed.cost.clone() };
            if unseal(&sealed, &open.key)?.is_some() {
                right = true;
                self.0.lock().unwrap().push(open);
            }
            tried.push(sealed.cost);
        }
        Ok(right)
    }
}

/// Whether the password was right.
#[tauri::command]
pub async fn vault_unlock(password: String) -> std::result::Result<bool, String> {
    // Slow on purpose.
    let done = tauri::async_runtime::spawn_blocking(move || VAULT.unlock(&password)).await;
    done.map_err(|e| e.to_string())?.map_err(|e| match e {
        Error::Message(message) => message,
        Error::Locked { .. } => "The saved secrets are locked.".into(),
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::atomic::{AtomicU32, Ordering};

    struct Folder(PathBuf);

    impl Folder {
        fn new() -> Self {
            static NEXT: AtomicU32 = AtomicU32::new(0);
            let name = format!("brisa-vault-{}-{}", std::process::id(), NEXT.fetch_add(1, Ordering::Relaxed));
            let folder = std::env::temp_dir().join(name);
            fs::create_dir(&folder).unwrap();
            Self(folder)
        }

        /// As after the app starts.
        fn vault(&self) -> Vault {
            Vault { folder: Some(self.0.clone()), memory: 64, passes: 1, open: Mutex::new(None) }
        }

        fn text(&self) -> String {
            fs::read_to_string(self.0.join(FILE)).unwrap()
        }
    }

    impl Drop for Folder {
        fn drop(&mut self) {
            for name in [FILE, "secrets.lock"] {
                let _ = fs::remove_file(self.0.join(name));
            }
            let _ = fs::remove_dir(&self.0);
        }
    }

    #[test]
    fn one_password_opens_everything_until_the_app_stops() {
        let folder = Folder::new();
        let vault = folder.vault();
        assert_eq!(vault.get("a"), Ok(None));
        assert_eq!(vault.set("a", "x"), Err(Error::Locked { exists: false }));
        assert!(vault.unlock("").is_err());
        assert_eq!(vault.unlock("master"), Ok(true));
        vault.set("a", "señal").unwrap();
        vault.set("b", "two").unwrap();
        assert_eq!(vault.get("a"), Ok(Some("señal".into())));

        let vault = folder.vault();
        assert_eq!(vault.get("a"), Err(Error::Locked { exists: true }));
        assert_eq!(vault.unlock("wrong"), Ok(false));
        assert_eq!(vault.ready(), Err(Error::Locked { exists: true }));
        assert_eq!(vault.unlock("master"), Ok(true));
        assert_eq!(vault.get("b"), Ok(Some("two".into())));
    }

    #[test]
    fn the_file_tells_nothing_and_no_nonce_comes_twice() {
        let folder = Folder::new();
        let vault = folder.vault();
        vault.unlock("master").unwrap();
        let mut nonces = std::collections::BTreeSet::new();
        for _ in 0..20 {
            vault.set("the name", "the secret").unwrap();
            let text = folder.text();
            assert!(!text.contains("the name") && !text.contains("the secret") && !text.contains("master"));
            nonces.insert(serde_json::from_str::<Sealed>(&text).unwrap().nonce);
        }
        assert_eq!(nonces.len(), 20);
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            assert_eq!(fs::metadata(folder.0.join(FILE)).unwrap().permissions().mode() & 0o777, 0o600);
        }
    }

    #[test]
    fn a_changed_file_is_refused() {
        let folder = Folder::new();
        let vault = folder.vault();
        vault.unlock("master").unwrap();
        vault.set("a", "x").unwrap();
        let mut sealed: Sealed = serde_json::from_str(&folder.text()).unwrap();
        let mut data = STANDARD.decode(&sealed.data).unwrap();
        data[0] ^= 1;
        sealed.data = STANDARD.encode(data);
        vault.write(&sealed).unwrap();
        assert!(matches!(vault.get("a"), Err(Error::Message(_))));
        assert!(matches!(vault.set("b", "y"), Err(Error::Message(_))), "never written over");
        sealed.cost.memory = u32::MAX;
        vault.write(&sealed).unwrap();
        assert!(matches!(folder.vault().unlock("master"), Err(Error::Message(_))));
    }

    #[test]
    fn forgetting_does_not_need_the_password() {
        let folder = Folder::new();
        let vault = folder.vault();
        vault.forget("a").unwrap();
        vault.unlock("master").unwrap();
        vault.set("a", "x").unwrap();
        vault.set("b", "y").unwrap();

        let vault = folder.vault();
        vault.forget("a").unwrap();
        assert_eq!(vault.unlock("master"), Ok(true));
        assert_eq!((vault.get("a"), vault.get("b")), (Ok(None), Ok(Some("y".into()))));
        assert!(!folder.text().contains("forget"));
        vault.set("a", "again").unwrap();
        assert_eq!(vault.get("a"), Ok(Some("again".into())));
    }

    #[test]
    fn keys_that_travel_open_with_their_password_on_another_computer() {
        let (here, there) = (Ring(Mutex::default()), Ring(Mutex::default()));
        assert_eq!(here.seal("x", &[]), Err(Error::Locked { exists: false }));
        assert_eq!(here.unlock_with("one", &[], 64, 1), Ok(true));
        let first = here.seal("x", &[]).unwrap();
        assert!(!first.to_string().contains("\"x\""));
        let second = here.seal("y", std::slice::from_ref(&first)).unwrap();
        assert_ne!(first["nonce"], second["nonce"]);

        let all = [first, second];
        assert_eq!(there.open(&all[0]), Err(Error::Locked { exists: true }));
        assert_eq!(there.seal("z", &all), Err(Error::Locked { exists: true }));
        assert_eq!(there.unlock_with("two", &all, 64, 1), Ok(false));
        assert_eq!(there.unlock_with("one", &all, 64, 1), Ok(true));
        assert_eq!((there.open(&all[0]), there.open(&all[1])), (Ok("x".into()), Ok("y".into())));
        let mut changed = all[0].clone();
        changed["cipher"] = "none".into();
        assert!(matches!(there.open(&changed), Err(Error::Message(_))));
    }

    #[test]
    fn two_windows_do_not_undo_each_other() {
        let folder = Folder::new();
        let (one, two) = (folder.vault(), folder.vault());
        one.unlock("master").unwrap();
        two.unlock("master").unwrap();
        one.set("a", "x").unwrap();
        two.set("b", "y").unwrap();
        assert_eq!((one.get("b"), two.get("a")), (Ok(Some("y".into())), Ok(Some("x".into()))));
    }
}

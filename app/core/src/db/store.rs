//! The connections of each project, in `databases.json` next to the user's settings and never in the project: a
//! repository cannot bring one along. Passwords are never there: `Keep` says where they are.

use super::{Failure, Result};
use crate::vault::{self, VAULT};
use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;

const FILE: &str = "databases.json";
const SERVICE: &str = "Brisa databases";

#[derive(Clone, Copy, Debug, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Kind {
    #[default]
    MySql,
}

#[derive(Clone, Copy, Debug, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Tls {
    Off,
    /// Encrypted, but anyone could be at the other end.
    #[default]
    On,
    /// The certificate must be valid for the host.
    Verify,
}

/// Where the passwords of a connection are kept.
#[derive(Clone, Copy, Debug, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Keep {
    /// Nowhere: they are asked for.
    None,
    /// The system's.
    #[default]
    Keychain,
    /// Brisa's encrypted file.
    File,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Ssh {
    /// Also a name of `~/.ssh/config`, which then gives what is not set here.
    pub host: String,
    pub port: Option<u16>,
    #[serde(default)]
    pub user: String,
    /// A private key file. Empty uses the agent and the usual files.
    #[serde(default)]
    pub key: String,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Connection {
    pub id: String,
    pub name: String,
    #[serde(default)]
    pub kind: Kind,
    pub host: String,
    pub port: u16,
    pub user: String,
    #[serde(default)]
    pub database: String,
    #[serde(default)]
    pub tls: Tls,
    /// A certificate authority for `Tls::Verify`, besides the well-known ones.
    #[serde(default)]
    pub ca: String,
    pub ssh: Option<Ssh>,
    #[serde(default)]
    pub keep: Keep,
    /// Databases that show though the server made them for itself, and others that do not.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub shown: Vec<String>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub hidden: Vec<String>,
}

type All = BTreeMap<String, Vec<Connection>>;

fn all() -> Result<All> {
    match crate::settings::read(FILE)?.text {
        Some(text) => serde_json::from_str(&text).map_err(|e| format!("{FILE}: {e}").into()),
        None => Ok(All::new()),
    }
}

fn write(all: &All) -> Result<()> {
    let text = serde_json::to_string_pretty(all).map_err(|e| e.to_string())?;
    Ok(crate::settings::replace(FILE, &text)?)
}

pub fn list(root: &str) -> Result<Vec<Connection>> {
    Ok(all()?.remove(root).unwrap_or_default())
}

pub fn find(root: &str, id: &str) -> Result<Connection> {
    let found = list(root)?.into_iter().find(|c| c.id == id);
    found.ok_or_else(|| Failure::from("This connection was removed."))
}

/// Any project's, with the project it is of.
pub fn owner(id: &str) -> Result<(String, Connection)> {
    let found = all()?.into_iter().find_map(|(root, list)| list.into_iter().find(|c| c.id == id).map(|c| (root, c)));
    found.ok_or_else(|| Failure::from("This connection was removed."))
}

/// Every window is a program of its own: only one at a time reads and writes back.
pub fn alone() -> Result<std::fs::File> {
    let folder = crate::settings::folder()?;
    std::fs::create_dir_all(&folder).map_err(|e| e.to_string())?;
    let file = std::fs::File::create(folder.join("databases.lock")).map_err(|e| e.to_string())?;
    file.lock().map_err(|e| e.to_string())?;
    Ok(file)
}

fn save(root: &str, connection: Connection) -> Result<()> {
    let _alone = alone()?;
    let mut all = all()?;
    let list = all.entry(root.to_owned()).or_default();
    match list.iter_mut().find(|c| c.id == connection.id) {
        Some(old) => *old = connection,
        None => list.push(connection),
    }
    write(&all)
}

/// Shows or hides a database of a connection.
pub fn show(root: &str, id: &str, schema: &str, visible: bool) -> Result<()> {
    let _alone = alone()?;
    let mut all = all()?;
    let c = all.get_mut(root).and_then(|list| list.iter_mut().find(|c| c.id == id)).ok_or("This connection was removed.")?;
    c.shown.retain(|s| s != schema);
    c.hidden.retain(|s| s != schema);
    if visible { &mut c.shown } else { &mut c.hidden }.push(schema.into());
    write(&all)
}

pub fn remove(root: &str, id: &str) -> Result<()> {
    let _alone = alone()?;
    let mut all = all()?;
    if let Some(list) = all.get_mut(root) {
        list.retain(|c| c.id != id);
    }
    all.retain(|_, list| !list.is_empty());
    write(&all)
}

#[derive(Clone, Copy, Debug, PartialEq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum Secret {
    Database,
    Ssh,
}

fn entry(id: &str, secret: Secret) -> Result<keyring::Entry> {
    let name = match secret {
        Secret::Database => id.to_owned(),
        Secret::Ssh => format!("{id} ssh"),
    };
    keyring::Entry::new(SERVICE, &name).map_err(explain)
}

fn explain(e: keyring::Error) -> Failure {
    match e {
        keyring::Error::NoDefaultStore => {
            let why = keyring::Entry::store_status().as_ref().err().map(|e| format!(" ({e})"));
            format!(
                "The system's keychain is not available{}. Passwords can be typed, but not saved.",
                why.unwrap_or_default()
            )
        }
        // Its text could have the bytes of the password.
        keyring::Error::BadEncoding(_) | keyring::Error::BadDataFormat(..) => {
            "The keychain has something that is not a password for this connection.".into()
        }
        e => format!("The system's keychain said: {e}"),
    }
    .into()
}

impl From<vault::Error> for Failure {
    fn from(e: vault::Error) -> Self {
        match e {
            vault::Error::Locked { exists } => Self::Vault { exists },
            vault::Error::Message(message) => message.into(),
        }
    }
}

/// The name in the encrypted file, which is for all of Brisa.
fn name(id: &str, secret: Secret) -> String {
    match secret {
        Secret::Database => format!("database {id}"),
        Secret::Ssh => format!("database {id} ssh"),
    }
}

/// Why the system's keychain cannot be used, if so.
pub fn no_keychain() -> Option<Failure> {
    keyring::Entry::store_status().is_err().then(|| explain(keyring::Error::NoDefaultStore))
}

/// `None` when none is saved, or there is no keychain: then it is asked for.
pub fn secret(id: &str, secret: Secret, keep: Keep) -> Result<Option<String>> {
    match keep {
        Keep::None => Ok(None),
        Keep::File => Ok(VAULT.get(&name(id, secret))?),
        Keep::Keychain if no_keychain().is_some() => Ok(None),
        Keep::Keychain => match entry(id, secret)?.get_password() {
            Ok(text) => Ok(Some(text)),
            Err(keyring::Error::NoEntry) => Ok(None),
            Err(e) => Err(explain(e)),
        },
    }
}

pub fn keep(id: &str, secret: Secret, keep: Keep, text: &str) -> Result<()> {
    match keep {
        Keep::None => Ok(()),
        Keep::File => Ok(VAULT.set(&name(id, secret), text)?),
        Keep::Keychain => entry(id, secret)?.set_password(text).map_err(explain),
    }
}

pub fn forget(id: &str, secret: Secret, keep: Keep) -> Result<()> {
    match keep {
        Keep::None => Ok(()),
        Keep::File => Ok(VAULT.forget(&name(id, secret))?),
        Keep::Keychain if no_keychain().is_some() => Ok(()),
        Keep::Keychain => match entry(id, secret)?.delete_credential() {
            Ok(()) | Err(keyring::Error::NoEntry) => Ok(()),
            Err(e) => Err(explain(e)),
        },
    }
}

/// Saves a connection and its secrets. A secret that is `None` stays as it was, also when it moves to another place; an
/// empty one is forgotten. Answers why a secret could not be saved: the connection is, all the same.
pub fn put(root: &str, connection: Connection, secrets: [(Secret, Option<String>); 2]) -> Result<Option<Failure>> {
    let (id, to) = (connection.id.clone(), connection.keep);
    let from = list(root)?.into_iter().find(|c| c.id == id).map(|c| c.keep);
    let moves = from.filter(|from| *from != to);
    let mut gone = Vec::new();
    let mut unsaved = None;
    for (which, typed) in secrets {
        let text = match (typed, moves) {
            (Some(text), _) => text,
            (None, Some(from)) if to != Keep::None => secret(&id, which, from)?.unwrap_or_default(),
            (None, _) => continue,
        };
        if text.is_empty() {
            gone.push(which);
        } else if let Err(e) = keep(&id, which, to, &text) {
            // Nothing is lost while it can still be answered: the old place has what it had.
            if moves.is_some() || matches!(e, Failure::Vault { .. }) {
                return Err(e);
            }
            unsaved = Some(e);
        }
    }
    save(root, connection)?;
    if let Some(from) = moves {
        for which in [Secret::Database, Secret::Ssh] {
            forget(&id, which, from)?;
        }
    } else {
        for which in gone {
            forget(&id, which, to)?;
        }
    }
    Ok(unsaved)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_what_it_wrote_and_fills_in_the_rest() {
        let text = r#"{"id":"a","name":"x","host":"h","port":3306,"user":"u","ssh":{"host":"jump"}}"#;
        let c: Connection = serde_json::from_str(text).unwrap();
        assert_eq!((c.kind, c.tls, c.keep), (Kind::MySql, Tls::On, Keep::Keychain));
        assert_eq!(c.ssh.as_ref().unwrap().port, None);
        let again: Connection = serde_json::from_str(&serde_json::to_string(&c).unwrap()).unwrap();
        assert_eq!(c, again);
    }
}

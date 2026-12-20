//! The connections of each project, in `databases.json` next to the user's settings and never in the project: a
//! repository cannot bring one along. Passwords are in the system's keychain.

use super::{Failure, Result};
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

pub fn save(root: &str, connection: Connection) -> Result<()> {
    let mut all = all()?;
    let list = all.entry(root.to_owned()).or_default();
    match list.iter_mut().find(|c| c.id == connection.id) {
        Some(old) => *old = connection,
        None => list.push(connection),
    }
    write(&all)
}

pub fn remove(root: &str, id: &str) -> Result<()> {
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

/// `None` when none is saved, or there is no keychain: then it is asked for.
pub fn secret(id: &str, secret: Secret) -> Result<Option<String>> {
    if keyring::Entry::store_status().is_err() {
        return Ok(None);
    }
    match entry(id, secret)?.get_password() {
        Ok(text) => Ok(Some(text)),
        Err(keyring::Error::NoEntry) => Ok(None),
        Err(e) => Err(explain(e)),
    }
}

/// `None` forgets it.
pub fn keep(id: &str, secret: Secret, text: Option<&str>) -> Result<()> {
    if let Some(text) = text {
        return entry(id, secret)?.set_password(text).map_err(explain);
    }
    if keyring::Entry::store_status().is_err() {
        return Ok(());
    }
    match entry(id, secret)?.delete_credential() {
        Ok(()) | Err(keyring::Error::NoEntry) => Ok(()),
        Err(e) => Err(explain(e)),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_what_it_wrote_and_fills_in_the_rest() {
        let text = r#"{"id":"a","name":"x","host":"h","port":3306,"user":"u","ssh":{"host":"jump"}}"#;
        let c: Connection = serde_json::from_str(text).unwrap();
        assert_eq!((c.kind, c.tls), (Kind::MySql, Tls::On));
        assert_eq!(c.ssh.as_ref().unwrap().port, None);
        let again: Connection = serde_json::from_str(&serde_json::to_string(&c).unwrap()).unwrap();
        assert_eq!(c, again);
    }
}

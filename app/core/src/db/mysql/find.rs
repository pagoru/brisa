//! Servers that the project itself names, in a Compose file or `.env`, and that are not in the list yet.

use super::super::{Result, store::{self, Connection, Keep, Kind, Tls}};
use super::place;
use serde::Serialize;
use serde_json::Value;
use std::{collections::BTreeMap, path::Path};

#[derive(Debug, Serialize)]
pub struct Found {
    pub id: String,
    pub name: String,
    pub from: String,
    pub detail: String,
    /// What the button says.
    pub act: String,
    #[serde(skip)]
    pub connection: Connection,
    #[serde(skip)]
    pub password: String,
    /// The Compose file and service to start first.
    #[serde(skip)]
    pub service: Option<(String, String)>,
}

fn connection(name: &str, host: &str, port: u16, user: &str, database: &str) -> Connection {
    Connection {
        id: String::new(),
        name: name.into(),
        kind: Kind::MySql,
        host: host.into(),
        port,
        user: user.into(),
        database: database.into(),
        tls: Tls::On,
        ca: String::new(),
        ssh: None,
        keep: Keep::Keychain,
        shown: vec![],
        hidden: vec![],
    }
}

/// `${NAME:-other}` with the variables of `.env`.
fn filled(text: &str, variables: &BTreeMap<String, String>) -> String {
    let mut out = String::new();
    let mut rest = text;
    while let Some(at) = rest.find("${") {
        out += &rest[..at];
        let Some(end) = rest[at..].find('}') else { break };
        let inner = &rest[at + 2..at + end];
        let (name, other) = inner.split_once(":-").or_else(|| inner.split_once('-')).unwrap_or((inner.split([':', '?']).next().unwrap_or_default(), ""));
        out += variables.get(name).filter(|v| !v.is_empty()).map_or(other, String::as_str);
        rest = &rest[at + end + 1..];
    }
    out + rest
}

fn said(v: &Value) -> String {
    match v {
        Value::String(s) => s.clone(),
        Value::Null => String::new(),
        v => v.to_string(),
    }
}

/// The variables of a service, which are a list or a map.
fn environment(service: &Value, variables: &BTreeMap<String, String>) -> BTreeMap<String, String> {
    let all: Vec<(String, String)> = match service.get("environment") {
        Some(Value::Array(all)) => all.iter().filter_map(|v| v.as_str()?.split_once('=')).map(|(k, v)| (k.into(), v.into())).collect(),
        Some(Value::Object(all)) => all.iter().map(|(k, v)| (k.clone(), said(v))).collect(),
        _ => Vec::new(),
    };
    all.into_iter().map(|(k, v)| (k, filled(&v, variables))).collect()
}

/// The port of this computer that leads to 3306 of a service.
fn port(service: &Value, variables: &BTreeMap<String, String>) -> Option<u16> {
    service.get("ports")?.as_array()?.iter().find_map(|p| {
        if let Some(target) = p.get("target") {
            return (said(target) == "3306").then(|| said(p.get("published").unwrap_or(&Value::Null)).parse().ok())?;
        }
        let text = filled(&said(p), variables);
        let text = text.split('/').next()?;
        let (outside, inside) = text.rsplit_once(':')?;
        (inside == "3306").then(|| outside.rsplit(':').next()?.parse().ok())?
    })
}

fn composed(root: &str, variables: &BTreeMap<String, String>) -> Vec<Found> {
    let mut out = Vec::new();
    for file in crate::docker::compose_files(root.into()).into_iter().take(20) {
        let path = Path::new(root).join(&file);
        let Some(text) = std::fs::read_to_string(&path).ok().filter(|t| t.len() < 1 << 20) else { continue };
        let Ok(all) = serde_saphyr::from_str::<Value>(&text) else { continue };
        for (service, v) in all.get("services").and_then(Value::as_object).into_iter().flatten() {
            let image = filled(&said(v.get("image").unwrap_or(&Value::Null)), variables);
            let plain = image.split('@').next().unwrap_or_default().rsplit('/').next().unwrap_or_default();
            let (kind, tag) = plain.split_once(':').unwrap_or((plain, ""));
            let title = match kind {
                "mysql" | "mysql-server" => "MySQL",
                "mariadb" => "MariaDB",
                _ => continue,
            };
            let Some(port) = port(v, variables) else { continue };
            let env = environment(v, variables);
            let get = |name: &str| env.get(&format!("MYSQL_{name}")).or_else(|| env.get(&format!("MARIADB_{name}"))).cloned().unwrap_or_default();
            let user = get("USER");
            let (user, password) = if user.is_empty() { ("root".to_owned(), get("ROOT_PASSWORD")) } else { (user, get("PASSWORD")) };
            let shown = Path::new(&file).strip_prefix(root).map_or(file.clone(), |p| p.to_string_lossy().into_owned());
            out.push(Found {
                id: format!("compose {file} {service}"),
                name: format!("{service} in {shown}"),
                from: shown,
                detail: format!("{title}{}{tag} on port {port}", if tag.is_empty() { "" } else { " " }),
                act: "Start and Set Up".into(),
                connection: connection("Local", "localhost", port, &user, &get("DATABASE")),
                password,
                service: Some((path.to_string_lossy().into_owned(), service.clone())),
            });
        }
    }
    out
}

fn named(root: &str) -> Option<Found> {
    let url = place::app_url(root)?;
    let host = url.host_str()?.trim_matches(['[', ']']);
    let (user, database) = (place::decode(url.username()), place::decode(url.path().trim_start_matches('/')));
    let local = matches!(host, "localhost" | "127.0.0.1" | "::1");
    let c = connection(if local { "Local" } else { host }, host, url.port().unwrap_or(3306), &user, &database);
    Some(Found {
        id: "env".into(),
        name: "DATABASE_URL in .env".into(),
        from: ".env".into(),
        detail: format!("{user}@{host}:{}{}", c.port, if database.is_empty() { String::new() } else { format!("/{database}") }),
        act: "Set Up".into(),
        connection: c,
        password: place::decode(url.password().unwrap_or_default()),
        service: None,
    })
}

/// Reads files only: nothing is started or connected to.
pub fn find(root: &str) -> Result<Vec<Found>> {
    let known = store::list(root)?;
    let variables = place::variables(root);
    let mut all: Vec<Found> = Vec::new();
    for one in composed(root, &variables).into_iter().chain(named(root)) {
        let c = &one.connection;
        let same = |o: &Connection| o.port == c.port && (o.host == c.host || (place::is_here(o) && place::is_here(c)));
        if !known.iter().any(same) && !all.iter().any(|f| same(&f.connection)) {
            all.push(one);
        }
    }
    Ok(all)
}

/// Where the project may have its code for a database, by what is there.
#[derive(Debug, Default, Serialize)]
pub struct Code {
    pub migrations: Vec<String>,
    pub app: Vec<String>,
    /// The folders with the code of an SQLite database, whose migrations are not for MySQL.
    #[serde(skip)]
    sqlite: Vec<String>,
}

fn parent(path: &str) -> &str {
    path.rsplit_once('/').map_or("", |(folder, _)| folder)
}

pub fn code(root: &str) -> Code {
    let mut out = Code::default();
    let mut left = 4000;
    walk(Path::new(root), "", 6, &mut left, &mut out);
    let Code { migrations, app, sqlite } = &mut out;
    migrations.retain(|m| !sqlite.iter().any(|s| s == parent(m)) || app.iter().any(|a| parent(a) == parent(m)));
    out.migrations.sort();
    out.app.sort();
    out
}

fn walk(folder: &Path, own: &str, depth: u8, left: &mut usize, out: &mut Code) {
    let mut has = false;
    for entry in std::fs::read_dir(folder).into_iter().flatten().flatten() {
        if *left == 0 {
            return;
        }
        *left -= 1;
        let (Ok(kind), Ok(name)) = (entry.file_type(), entry.file_name().into_string()) else { continue };
        let path = if own.is_empty() { name.clone() } else { format!("{own}/{name}") };
        if kind.is_dir() {
            let skip = name.starts_with('.') || matches!(name.as_str(), "node_modules" | "target" | "vendor" | "dist" | "build" | "backups");
            if depth > 0 && !skip {
                walk(&entry.path(), &path, depth - 1, left, out);
            }
        } else if name.ends_with(".sql") {
            has = true;
        } else if [".ts", ".js", ".mts", ".mjs"].iter().any(|e| name.ends_with(e)) && entry.metadata().is_ok_and(|m| m.len() < 100_000) {
            let text = std::fs::read_to_string(entry.path()).unwrap_or_default();
            if ["\"mysql2", "'mysql2", "npm:mysql2"].iter().any(|w| text.contains(w)) && out.app.len() < 20 {
                out.app.push(path);
            } else if ["node:sqlite", "bun:sqlite", "better-sqlite3", "@db/sqlite"].iter().any(|w| text.contains(w)) {
                out.sqlite.push(own.into());
            }
        }
    }
    if has && own.rsplit('/').next().is_some_and(|n| n.contains("migration")) && place::inside(own) && out.migrations.len() < 20 {
        out.migrations.push(own.into());
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn finds_servers_in_compose_files_and_env() {
        let folder = std::env::temp_dir().join(format!("brisa-find-{}", std::process::id()));
        std::fs::create_dir_all(&folder).unwrap();
        let text = "services:\n  db:\n    image: mysql:8.4\n    ports: [\"127.0.0.1:${PORT:-3307}:3306\"]\n    environment:\n      MYSQL_DATABASE: shop\n      MYSQL_USER: dev\n      MYSQL_PASSWORD: ${SECRET}\n  web:\n    image: nginx\n  other:\n    image: docker.io/library/mariadb\n    ports:\n      - target: 3306\n        published: 3308\n    environment: [MARIADB_ROOT_PASSWORD=r]\n";
        std::fs::write(folder.join("compose.yml"), text).unwrap();
        std::fs::write(folder.join(".env"), "SECRET=s3\nDATABASE_URL=\"mysql://a:p%40@db.example:3300/x\"\n").unwrap();
        let root = folder.to_string_lossy();
        let variables = place::variables(&root);
        let all = composed(&root, &variables);
        let seen: Vec<_> = all.iter().map(|f| (f.connection.port, f.connection.user.as_str(), f.connection.database.as_str(), f.password.as_str())).collect();
        assert_eq!(seen, [(3307, "dev", "shop", "s3"), (3308, "root", "", "r")]);
        let env = named(&root).unwrap();
        assert_eq!((env.connection.host.as_str(), env.connection.port, env.password.as_str(), env.detail.as_str()), ("db.example", 3300, "p@", "a@db.example:3300/x"));
        std::fs::create_dir_all(folder.join("src/migrations")).unwrap();
        std::fs::write(folder.join("src/migrations/1.sql"), "").unwrap();
        std::fs::write(folder.join("src/db.ts"), "import mysql from \"npm:mysql2@3/promise\"").unwrap();
        let code = code(&root);
        assert_eq!((code.migrations, code.app), (vec!["src/migrations".to_owned()], vec!["src/db.ts".to_owned()]));
        // Those next to the code of an SQLite one are its own.
        std::fs::create_dir_all(folder.join("db/migrations")).unwrap();
        std::fs::write(folder.join("db/migrations/1.sql"), "").unwrap();
        std::fs::write(folder.join("db/mod.ts"), "import { DatabaseSync } from \"node:sqlite\"").unwrap();
        assert_eq!(super::code(&root).migrations, ["src/migrations"]);
        std::fs::remove_dir_all(&folder).unwrap();
    }
}

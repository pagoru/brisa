//! What the project and the computer have already: variables of `.env`, storage in Compose files and profiles of AWS.

use super::{
    Failure, Result,
    client::Creds,
    store::{Connection, Keep, Kind, SignIn, Stage, Where, same_keys},
};
use crate::files::{read_to_change, with_lines, write_synced};
use serde_json::Value;
use std::{
    collections::BTreeMap,
    fs,
    io::Read,
    path::{Path, PathBuf},
    process::{Command, Stdio},
    time::{Duration, Instant},
};

/// `.env`, and `.env.local` over it.
pub fn env(root: &Path) -> BTreeMap<String, String> {
    let mut all = BTreeMap::new();
    for file in [".env", ".env.local"] {
        parse(&fs::read_to_string(root.join(file)).unwrap_or_default(), &mut all);
    }
    all
}

/// Adds variables to `.env`. What is there with another value is never replaced.
pub fn put_env(root: &str, values: &[(String, String)]) -> Result<()> {
    let has = env(Path::new(root));
    if let Some((name, _)) = values.iter().find(|(name, value)| has.get(name).is_some_and(|v| !v.is_empty() && v != value)) {
        return Err(format!(".env has another {name} already. Copy the variables and choose what to keep.").into());
    }
    if !crate::db::mysql::env_is_private(root).unwrap_or(false) {
        return Err("Git keeps the .env of this project, so Brisa does not write a secret there. Copy the variables instead.".into());
    }
    let file = Path::new(root).join(".env");
    let old = read_to_change(&file)?.unwrap_or_default();
    let new = with_lines(&old, |lines| {
        for (name, value) in values {
            let line = format!("{name}={value}");
            let is = |l: &String| l.trim().trim_start_matches("export ").split_once('=').is_some_and(|(key, _)| key.trim() == name);
            match lines.iter().position(is) {
                Some(i) => lines[i] = line,
                None => lines.push(line),
            }
        }
    });
    write_synced(&file, &new).map_err(|e| format!(".env: {e}").into())
}

fn parse(text: &str, all: &mut BTreeMap<String, String>) {
    for line in text.lines() {
        let line = line.trim();
        let Some((name, value)) = line.strip_prefix("export ").unwrap_or(line).split_once('=') else { continue };
        if name.trim_start().starts_with('#') {
            continue;
        }
        let value = value.trim();
        let quoted = ['"', '\'', '`'].into_iter().find_map(|q| value.strip_prefix(q)?.split_once(q).map(|(v, _)| v));
        // After a space, a # starts a comment.
        let value = quoted.unwrap_or_else(|| value.find(" #").map_or(value, |at| value[..at].trim_end()));
        all.insert(name.trim().to_owned(), value.to_owned());
    }
}

pub fn is_local(endpoint: &str) -> bool {
    let host = endpoint.split_once("://").map_or(endpoint, |(_, h)| h);
    let host = host.split(['/', ':']).next().unwrap_or_default();
    host == "localhost" || host.starts_with("127.") || host.ends_with(".localhost") || endpoint.contains("[::1]")
}

/// Words that say that a variable is about storage.
const STORAGE: [&str; 5] = ["S3", "AWS", "R2", "MINIO", "SPACES"];
const ENDPOINTS: [&str; 5] = ["ENDPOINT", "END_POINT", "ENDPOINT_URL", "ENDPOINT_URL_S3", "HOST"];
const REGIONS: [&str; 2] = ["REGION", "DEFAULT_REGION"];
const BUCKETS: [&str; 2] = ["BUCKET", "BUCKET_NAME"];

/// What an address is of.
fn kind_of(endpoint: &str) -> Kind {
    if endpoint.is_empty() || endpoint.contains(".amazonaws.com") {
        Kind::Aws
    } else if endpoint.contains(".r2.cloudflarestorage.com") {
        Kind::R2
    } else if endpoint.contains(".digitaloceanspaces.com") {
        Kind::Spaces
    } else if endpoint.contains(".backblazeb2.com") {
        Kind::B2
    } else {
        Kind::Other
    }
}

/// `S3_BACKUPS` for its key and secret, whatever they end with.
fn pair(vars: &BTreeMap<String, String>, key: &str) -> Option<(String, String)> {
    let ends = ["_ACCESS_KEY_ID", "_ACCESS_KEY", "_KEY_ID", "_KEY"];
    let start = ends.iter().find_map(|end| key.strip_suffix(end))?;
    if !start.split('_').any(|word| STORAGE.contains(&word)) || start.ends_with("_SECRET") {
        return None;
    }
    let secret = ["SECRET_ACCESS_KEY", "SECRET_KEY", "ACCESS_KEY_SECRET", "SECRET"].iter().map(|end| format!("{start}_{end}")).find(|s| s != key && vars.contains_key(s))?;
    Some((start.to_owned(), secret))
}

/// One for each pair of keys. An app can have several, such as `S3_ACCESS_KEY` and `S3_BACKUPS_ACCESS_KEY`.
fn from_env(root: &Path) -> Vec<Connection> {
    let vars = env(root);
    let mut found: Vec<(String, Connection)> = Vec::new();
    for key_name in vars.keys() {
        let Some((start, secret_name)) = pair(&vars, key_name) else { continue };
        if found.iter().any(|(s, _)| *s == start) {
            continue;
        }
        let value = |start: &str, ends: &[&str]| ends.iter().find_map(|end| vars.get(&format!("{start}_{end}")).filter(|v| !v.is_empty()).cloned());
        // What it does not say itself is what the shorter names say, and then the ones of the others.
        let shorter = || std::iter::successors(Some(start.as_str()), |s| s.rsplit_once('_').map(|(s, _)| s));
        let any = |ends: &[&str]| shorter().chain(STORAGE).find_map(|s| value(s, ends));
        let mut endpoint = any(&ENDPOINTS).unwrap_or_default().trim_end_matches('/').to_owned();
        if !endpoint.is_empty() && !endpoint.contains("://") {
            endpoint = format!("{}://{endpoint}", if is_local(&endpoint) { "http" } else { "https" });
        }
        let kind = kind_of(&endpoint);
        if kind == Kind::Aws {
            endpoint.clear();
        }
        let local = is_local(&endpoint);
        let own: Vec<_> = start.split('_').filter(|word| !STORAGE.contains(word)).map(|word| format!("{}{}", &word[..1.min(word.len())], word.get(1..).unwrap_or_default().to_lowercase())).collect();
        let bucket = if own.is_empty() { any(&BUCKETS) } else { value(&start, &BUCKETS) };
        let service = match kind { _ if local => "Local", Kind::Aws => "Amazon S3", Kind::R2 => "Cloudflare R2", Kind::Spaces => "Spaces", Kind::B2 => "Backblaze B2", Kind::Other => "Storage" };
        found.push((start.clone(), Connection {
            id: format!("env {start}"),
            name: if own.is_empty() { service.into() } else { own.join(" ") },
            path_style: kind == Kind::Other,
            region: any(&REGIONS).unwrap_or_else(|| if kind == Kind::R2 { "auto" } else { "us-east-1" }.into()),
            kind, endpoint,
            sign_in: SignIn::Env,
            key_name: key_name.clone(),
            secret_name,
            // Keys with a name of their own are often for that bucket alone.
            buckets: bucket.filter(|_| !local || !own.is_empty()).into_iter().collect(),
            stage: if local { Stage::Local } else { Stage::Staging },
            place: Where::Project,
            found: ".env".into(),
            ..Connection::default()
        }));
    }
    found.into_iter().map(|(_, c)| c).collect()
}

/// Programs in a Compose file that speak S3, with the port they do it on.
const SERVERS: [(&str, u16, &str); 6] = [
    ("minio/minio", 9000, "MinIO"),
    ("seaweedfs", 8333, "SeaweedFS"),
    ("garage", 3900, "Garage"),
    ("rustfs", 9000, "RustFS"),
    ("localstack", 4566, "LocalStack"),
    ("adobe/s3mock", 9090, "S3Mock"),
];

fn from_compose(root: &Path) -> Vec<Connection> {
    let mut found = Vec::new();
    for file in ["compose.yaml", "compose.yml", "docker-compose.yml", "docker-compose.yaml"] {
        let Ok(text) = fs::read_to_string(root.join(file)) else { continue };
        let Ok(all) = serde_saphyr::from_str::<Value>(&text) else { continue };
        for service in all["services"].as_object().into_iter().flat_map(|s| s.values()) {
            let image = service["image"].as_str().unwrap_or_default();
            let Some((_, port, name)) = SERVERS.iter().find(|(i, ..)| image.contains(i)) else { continue };
            let Some(outside) = published(&service["ports"], *port) else { continue };
            found.push(Connection {
                id: format!("compose {name}"),
                name: (*name).into(),
                kind: Kind::Other,
                endpoint: format!("http://localhost:{outside}"),
                region: "us-east-1".into(),
                path_style: true,
                sign_in: SignIn::Typed,
                keep: Keep::Keychain,
                stage: Stage::Local,
                place: Where::Project,
                found: file.into(),
                ..Connection::default()
            });
        }
        break;
    }
    found
}

/// The port of this computer that leads to `inside`: `9000:9000`, `127.0.0.1:9000:9000/tcp` or `{ target, published }`.
fn published(ports: &Value, inside: u16) -> Option<u16> {
    ports.as_array()?.iter().find_map(|p| {
        if p["target"].as_u64() == Some(inside.into()) {
            return p["published"].as_u64().map(|n| n as u16).or_else(|| p["published"].as_str()?.parse().ok());
        }
        let text = p.as_str()?.split('/').next()?;
        let mut parts = text.rsplit(':');
        (parts.next()?.parse::<u16>().ok()? == inside).then_some(())?;
        parts.next()?.parse().ok()
    })
}

fn aws_file(variable: &str, name: &str) -> Option<PathBuf> {
    let home = std::env::var_os(if cfg!(windows) { "USERPROFILE" } else { "HOME" }).map(PathBuf::from);
    std::env::var_os(variable).map(PathBuf::from).or_else(|| Some(home?.join(".aws").join(name)))
}

type Sections = BTreeMap<String, BTreeMap<String, String>>;
fn sections(text: &str) -> Sections {
    let mut all = Sections::new();
    let mut now = None;
    for line in text.lines() {
        // What is further in belongs to the line above, as `s3 =`.
        let nested = line.starts_with([' ', '\t']);
        let line = line.trim();
        if line.starts_with(['#', ';']) || nested {
            continue;
        }
        if let Some(name) = line.strip_prefix('[').and_then(|l| l.split(']').next()) {
            let name = name.trim();
            now = match name.strip_prefix("profile ") {
                Some(name) => Some(name.trim().to_owned()),
                // Such as `[sso-session x]` and `[services x]`.
                None if name.contains(' ') => None,
                None => Some(name.to_owned()),
            };
            if let Some(name) = &now {
                all.entry(name.clone()).or_default();
            }
        } else if let (Some(name), Some((key, value))) = (&now, line.split_once('=')) {
            all.get_mut(name).unwrap().insert(key.trim().into(), value.trim().into());
        }
    }
    all
}

/// Settings of each profile, from both files.
fn profiles() -> Sections {
    let read = |variable, name| aws_file(variable, name).and_then(|p| fs::read_to_string(p).ok()).unwrap_or_default();
    let mut all = sections(&read("AWS_CONFIG_FILE", "config"));
    for (name, values) in sections(&read("AWS_SHARED_CREDENTIALS_FILE", "credentials")) {
        all.entry(name).or_default().extend(values);
    }
    all
}

fn from_aws() -> Vec<Connection> {
    let all = profiles().into_iter().filter(|(_, values)| !values.is_empty());
    all.map(|(name, values)| Connection {
        id: format!("profile {name}"),
        name: if name == "default" { "Amazon S3".into() } else { name.clone() },
        kind: Kind::Aws,
        region: values.get("region").cloned().unwrap_or_else(|| "us-east-1".into()),
        sign_in: SignIn::Profile,
        profile: name,
        place: Where::All,
        found: "Profile of ~/.aws".into(),
        ..Connection::default()
    })
    .collect()
}

/// Without those that `have` already.
pub fn all(root: &Path, have: &[Connection]) -> Vec<Connection> {
    let own = from_env(root);
    let mut found = own.clone();
    // The keys of a service are often in `.env` too.
    found.extend(from_compose(root).into_iter().filter(|c| own.iter().all(|o| o.endpoint != c.endpoint)));
    found.extend(from_aws());
    let same = |a: &Connection, b: &Connection| a.kind == b.kind && a.endpoint.trim_end_matches('/') == b.endpoint.trim_end_matches('/') && (a.kind != Kind::Aws || (a.sign_in == b.sign_in && a.profile == b.profile))
        && (a.sign_in != SignIn::Env || b.sign_in != SignIn::Env || a.key_name == b.key_name);
    // Those that have the keys of a `.env`: of this one? Others of the same server do not count.
    let at = root.to_string_lossy();
    let taken = |f: &Connection, h: &Connection| if f.sign_in == SignIn::Env && (!h.mark.is_empty() || !h.folder.is_empty() && h.folder != at) { same_keys(f, &at, h, &at) == Some(true) } else { same(f, h) };
    found.retain(|f| !have.iter().any(|h| taken(f, h)));
    found
}

/// Apps started from a menu have a short PATH, so also look in the usual install folders.
fn aws() -> Option<PathBuf> {
    let home = std::env::var("HOME").unwrap_or_default();
    std::env::split_paths(&crate::spawn::var("PATH").unwrap_or_default())
        .chain(["/usr/local/bin".into(), "/opt/homebrew/bin".into(), PathBuf::from(home).join(".local/bin"), "C:\\Program Files\\Amazon\\AWSCLIV2".into()])
        .map(|dir| dir.join(format!("aws{}", std::env::consts::EXE_SUFFIX)))
        .find(|file| file.is_file())
}

/// Its output, or what it said went wrong.
fn run(mut command: Command, most: Duration) -> std::result::Result<Vec<u8>, String> {
    let mut child = command.stdin(Stdio::null()).stdout(Stdio::piped()).stderr(Stdio::piped()).spawn().map_err(|e| e.to_string())?;
    // Read while it runs: with its pipe full, it would wait forever.
    fn all(from: Option<impl Read + Send + 'static>) -> std::thread::JoinHandle<Vec<u8>> {
        std::thread::spawn(move || {
            let mut bytes = Vec::new();
            let _ = from.map(|mut from| from.read_to_end(&mut bytes));
            bytes
        })
    }
    let (out, error) = (all(child.stdout.take()), all(child.stderr.take()));
    let started = Instant::now();
    while child.try_wait().map_err(|e| e.to_string())?.is_none() {
        if started.elapsed() > most {
            let _ = child.kill();
            let _ = child.wait();
            return Err("It took too long.".into());
        }
        std::thread::sleep(Duration::from_millis(30));
    }
    let status = child.wait().map_err(|e| e.to_string())?;
    let (out, error) = (out.join().unwrap_or_default(), error.join().unwrap_or_default());
    if status.success() { Ok(out) } else { Err(String::from_utf8_lossy(&error).trim().to_owned()) }
}

/// The keys of a profile now. With the AWS command, which knows every way to sign in, or those of the file.
pub fn profile(name: &str) -> Result<Creds> {
    let name = if name.is_empty() { "default" } else { name };
    let all = profiles();
    let Some(values) = all.get(name) else { return Err(format!("~/.aws has no profile {name}.").into()) };
    if let (Some(key), Some(secret)) = (values.get("aws_access_key_id"), values.get("aws_secret_access_key"))
        && !values.contains_key("role_arn")
    {
        return Ok(Creds { key: key.clone(), secret: secret.clone(), token: values.get("aws_session_token").cloned(), until: None });
    }
    let program = aws().ok_or("This profile needs the AWS command line, version 2, which is not installed.")?;
    let mut command = crate::spawn::command(program);
    command.args(["configure", "export-credentials", "--format", "process"]).arg(format!("--profile={name}"));
    match run(command, Duration::from_secs(30)) {
        Ok(out) => {
            let v: Value = serde_json::from_slice(&out).map_err(|e| format!("The AWS command line answered something else: {e}"))?;
            let text = |k: &str| v[k].as_str().map(str::to_owned);
            let keys = text("AccessKeyId").zip(text("SecretAccessKey"));
            let (key, secret) = keys.ok_or("The AWS command line gave no keys.")?;
            Ok(Creds { key, secret, token: text("SessionToken"), until: text("Expiration").and_then(|t| super::client::time_of(&t)) })
        }
        Err(said) if signs_in(values) => Err(Failure::Secrets { message: format!("The sign-in of the profile {name} is over. {}", said.lines().last().unwrap_or_default()).trim().into() }),
        Err(said) => Err(said.into()),
    }
}

fn signs_in(values: &BTreeMap<String, String>) -> bool {
    values.keys().any(|k| k.starts_with("sso_") || k == "login_session")
}

/// Opens the browser, and waits until the user is done there.
pub fn sign_in(name: &str) -> Result<()> {
    let name = if name.is_empty() { "default" } else { name };
    let program = aws().ok_or("This profile needs the AWS command line, version 2, which is not installed.")?;
    let mut command = crate::spawn::command(program);
    match profiles().get(name) {
        Some(values) if values.contains_key("login_session") => command.arg("login"),
        _ => command.args(["sso", "login"]),
    };
    command.arg(format!("--profile={name}"));
    run(command, Duration::from_secs(600)).map(drop).map_err(Failure::from)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn vars(text: &str) -> BTreeMap<String, String> {
        let mut all = BTreeMap::new();
        parse(text, &mut all);
        all
    }

    #[test]
    fn reads_env_files() {
        let v = vars("# A=1\nexport B = \"two # 2\"\nC=three # note\nD='it=x'\nE=\nF=a#b\n");
        assert_eq!(v.into_iter().collect::<Vec<_>>(), [("B", "two # 2"), ("C", "three"), ("D", "it=x"), ("E", ""), ("F", "a#b")].map(|(a, b)| (a.to_owned(), b.to_owned())));
    }

    #[test]
    fn finds_what_the_project_uses() {
        let root = std::env::temp_dir().join(format!("brisa-s3-find-{}", std::process::id()));
        fs::create_dir_all(&root).unwrap();
        fs::write(root.join(".env"), "S3_ENDPOINT=localhost:9000\nS3_ACCESS_KEY=a\nS3_SECRET_KEY=b\n").unwrap();
        fs::write(root.join("compose.yml"), "services:\n  a:\n    image: quay.io/minio/minio:latest\n    ports: ['9000:9000', '9001:9001']\n  b:\n    image: chrislusf/seaweedfs\n    ports:\n      - target: 8333\n        published: 18333\n").unwrap();
        let c = from_env(&root).remove(0);
        assert_eq!((c.endpoint.as_str(), c.secret_name.as_str(), c.stage, c.path_style), ("http://localhost:9000", "S3_SECRET_KEY", Stage::Local, true));
        let found: Vec<_> = from_compose(&root).into_iter().map(|c| c.endpoint).collect();
        assert_eq!(found, ["http://localhost:9000", "http://localhost:18333"]);
        // The first one is the same place.
        assert_eq!(all(&root, &[]).iter().filter(|c| c.kind == Kind::Other).count(), 2);
        assert_eq!(all(&root, &[c]).iter().filter(|c| c.endpoint.contains(":9000")).count(), 0);
        fs::remove_dir_all(&root).unwrap();
    }

    #[test]
    fn finds_every_pair_of_keys() {
        let root = std::env::temp_dir().join(format!("brisa-s3-pairs-{}", std::process::id()));
        fs::create_dir_all(&root).unwrap();
        let of = |text: &str| {
            fs::write(root.join(".env"), text).unwrap();
            from_env(&root).into_iter().map(|c| (c.name, c.endpoint, c.region, c.key_name, c.secret_name, c.buckets.join(" "))).collect::<Vec<_>>()
        };
        let line = |all: [&str; 6]| { let [a, b, c, d, e, f] = all.map(str::to_owned); (a, b, c, d, e, f) };
        // The variables do not have to be filled in yet.
        let own = "S3_END_POINT=s3.shop.example\nS3_REGION=ca-east-1\nS3_BACKUPS_BUCKET=dev-backups\nS3_BACKUPS_ACCESS_KEY=\nS3_BACKUPS_SECRET_KEY=\n";
        let backups = line(["Backups", "https://s3.shop.example", "ca-east-1", "S3_BACKUPS_ACCESS_KEY", "S3_BACKUPS_SECRET_KEY", "dev-backups"]);
        assert_eq!(of(own), [backups.clone()]);
        let two = of(&format!("{own}S3_ACCESS_KEY_ID=a\nS3_SECRET_ACCESS_KEY=b\n"));
        assert_eq!(two, [line(["Storage", "https://s3.shop.example", "ca-east-1", "S3_ACCESS_KEY_ID", "S3_SECRET_ACCESS_KEY", ""]), backups]);
        assert_eq!(of("AWS_ACCESS_KEY_ID=a\nAWS_SECRET_ACCESS_KEY=b\nS3_BUCKET=shop\n"), [line(["Amazon S3", "", "us-east-1", "AWS_ACCESS_KEY_ID", "AWS_SECRET_ACCESS_KEY", "shop"])]);
        assert_eq!(of("SPACES_KEY=a\nSPACES_SECRET=b\nSPACES_ENDPOINT=https://ams3.digitaloceanspaces.com\n")[0].0, "Spaces");
        assert!(of("STRIPE_KEY=a\nSTRIPE_SECRET=b\nS3_SECRET_KEY=c\n").is_empty());
        // Keys that were taken to every project are not offered again, others of the same server are.
        fs::write(root.join(".env"), "S3_ENDPOINT=https://s3.shop.example\nS3_BACKUPS_ACCESS_KEY=a\nS3_BACKUPS_SECRET_KEY=b\nS3_STATIC_ACCESS_KEY=c\nS3_STATIC_SECRET_KEY=d\n").unwrap();
        let taken = Connection { sign_in: SignIn::Typed, mark: super::super::store::mark("a"), ..from_env(&root).remove(0) };
        assert_eq!(all(&root, &[taken]).into_iter().filter(|c| c.kind == Kind::Other).map(|c| c.name).collect::<Vec<_>>(), ["Static"]);
        fs::remove_dir_all(&root).unwrap();
    }

    #[test]
    fn reads_profiles() {
        let all = sections("[default]\nregion = eu-west-1\ns3 =\n  max = 1\n[profile shop]\nsso_session = x\n[sso-session x]\nsso_region = us-east-1\n");
        assert_eq!(all.keys().collect::<Vec<_>>(), ["default", "shop"]);
        assert_eq!(all["default"]["region"], "eu-west-1");
        assert!(signs_in(&all["shop"]) && !signs_in(&all["default"]) && !all["default"].contains_key("max"));
    }
}

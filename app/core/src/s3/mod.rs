//! The S3 Buckets panel: storage that speaks S3. See docs/s3.md. Every command that changes a bucket looks at `read_only`
//! here too, not only in the page.

mod admin;
mod bucket;
mod client;
mod files;
mod find;
mod sealed;
mod store;
#[cfg(test)]
mod tests;
mod transfer;
mod types;
mod xml;

use bucket::{Bucket, Details};
use client::{Client, Creds};
use files::{Entry, Head, Listing, Preview, Total};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::{
    collections::HashMap,
    path::{Path, PathBuf},
    sync::{Arc, Mutex, atomic::Ordering::Relaxed},
    time::Duration,
};
use store::{Connection, Where};
use tauri::{AppHandle, Emitter, State};
use transfer::{Change, Folder, Job, Sent};

/// Synced, with its keys only as they were sealed. See sync.rs.
pub use store::FILE;

/// What went wrong, so that the panel can offer what to do about it.
#[derive(Clone, Debug, PartialEq, Serialize)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum Failure {
    Message { message: String },
    /// What the server said.
    Answer { status: u16, code: String, message: String },
    Lost { message: String },
    /// The keys are not on this computer.
    Keys { message: String },
    /// The sign-in of a profile is over.
    Secrets { message: String },
    /// The encrypted file is closed, or does not exist yet.
    Vault { exists: bool },
    /// So are the keys that travel with settings sync.
    #[serde(rename = "syncedKeys")]
    Synced { exists: bool },
    /// `brisa.json` names a place that this computer never sent keys to.
    Untrusted { message: String },
    /// Somebody else changed the file.
    Changed { message: String },
    Cancelled,
}

impl Failure {
    /// Says which file it is about.
    fn about(mut self, name: &str) -> Self {
        if let Self::Message { message } | Self::Answer { message, .. } | Self::Lost { message } = &mut self {
            *message = format!("{name}: {message}");
        }
        self
    }

    fn said(&self) -> &str {
        match self {
            Self::Message { message } | Self::Answer { message, .. } | Self::Lost { message } | Self::Keys { message } | Self::Secrets { message } | Self::Untrusted { message } | Self::Changed { message } => message,
            Self::Vault { .. } | Self::Synced { .. } => "The keys are locked. Open the bucket again to unlock them.",
            Self::Cancelled => "Cancelled.",
        }
    }
}

impl From<String> for Failure {
    fn from(message: String) -> Self {
        Self::Message { message }
    }
}

impl From<&str> for Failure {
    fn from(message: &str) -> Self {
        message.to_owned().into()
    }
}

pub type Result<T> = std::result::Result<T, Failure>;

pub async fn blocking<T: Send + 'static>(work: impl FnOnce() -> Result<T> + Send + 'static) -> Result<T> {
    let done = tauri::async_runtime::spawn_blocking(work).await;
    done.map_err(|e| Failure::from(e.to_string()))?
}

#[derive(Default)]
pub struct S3 {
    open: Mutex<HashMap<String, Arc<Client>>>,
    jobs: Mutex<HashMap<String, Arc<Job>>>,
}

/// The same connection of a team can be in two folders, with other keys in each. The page gets a name for each.
fn full(root: &str, c: &Connection) -> String {
    if c.place == Where::Team { format!("{}@{root}", c.id) } else { c.id.clone() }
}

fn plain(id: &str) -> &str {
    id.split('@').next().unwrap_or_default()
}

impl S3 {
    /// The connection, once the user agreed to where it sends their keys.
    async fn get(&self, id: &str) -> Result<Arc<Client>> {
        let client = self.open.lock().unwrap().get(id).cloned().ok_or("This connection is not there any more.")?;
        if client.connection.place == Where::Team {
            let asked = client.clone();
            if !blocking(move || store::trusted(&asked.root, &asked.connection)).await? {
                return Err(Failure::Untrusted { message: format!("The project’s brisa.json has this connection to {}. Your keys go there when you connect.", client.host()) });
            }
        }
        Ok(client)
    }

    /// The same, for what changes something there.
    async fn change(&self, id: &str) -> Result<Arc<Client>> {
        let client = self.get(id).await?;
        if client.connection.read_only { Err(format!("{} is read only. Its Settings change that.", client.connection.name).into()) } else { Ok(client) }
    }

    /// Runs a transfer and tells the page how it goes. How it ended is told too, so it never fails itself.
    async fn run<F: Future<Output = Result<()>>>(&self, app: &AppHandle, name: String, work: impl FnOnce(Arc<Job>) -> F) {
        let job = Arc::new(Job::default());
        self.jobs.lock().unwrap().insert(name.clone(), job.clone());
        let tell = |state: &str, error: Option<&str>| {
            let now = job.now.lock().unwrap().clone();
            let _ = app.emit("s3-transfer", serde_json::json!({ "job": name, "doneFiles": job.files.load(Relaxed), "bytes": job.flow.bytes.load(Relaxed), "now": now, "state": state, "error": error }));
        };
        let work = work(job.clone());
        tokio::pin!(work);
        let done = loop {
            tokio::select! {
                done = &mut work => break done,
                _ = tokio::time::sleep(Duration::from_millis(200)) => tell("running", None),
            }
        };
        self.jobs.lock().unwrap().remove(&name);
        match done {
            Ok(()) => tell("done", None),
            Err(Failure::Cancelled) => tell("cancelled", None),
            Err(e) => tell("failed", Some(e.said())),
        }
    }
}

#[derive(Deserialize)]
pub struct Place {
    id: String,
    bucket: String,
    prefix: String,
}

#[derive(Deserialize)]
pub struct Typed {
    key: String,
    secret: String,
}

impl From<Typed> for Creds {
    fn from(typed: Typed) -> Self {
        Creds { key: typed.key, secret: typed.secret, token: None, until: None }
    }
}

type Taken<'a> = State<'a, S3>;

#[tauri::command]
pub async fn s3_connections(root: String, s3: Taken<'_>) -> Result<Vec<Connection>> {
    let of = root.clone();
    let mut all = blocking(move || store::list(&of)).await?;
    let mut open = s3.open.lock().unwrap();
    for c in &mut all {
        c.id = full(&root, c);
        let typed = match open.get(&c.id) {
            Some(client) if client.connection == *c && client.root == root => continue,
            Some(client) if client.connection.endpoint == c.endpoint && client.connection.kind == c.kind && client.connection.mark == c.mark => client.typed(),
            _ => None,
        };
        let own = Connection { id: plain(&c.id).into(), ..c.clone() };
        let client = Client::new(&root, own, typed);
        open.insert(c.id.clone(), Arc::new(client));
    }
    Ok(all)
}

#[tauri::command]
pub async fn s3_find(root: String) -> Result<Vec<Connection>> {
    blocking(move || Ok(find::all(Path::new(&root), &store::list(&root)?))).await
}

#[tauri::command]
pub async fn s3_save(root: String, mut connection: Connection, typed: Option<Typed>, s3: Taken<'_>) -> Result<String> {
    let was = connection.id.clone();
    connection.id = plain(&was).into();
    // Those that are not saved anywhere are only here.
    let unsaved = s3.open.lock().unwrap().get(&was).filter(|c| c.connection.keep == store::Keep::None && connection.sign_in == store::SignIn::Typed).and_then(|c| c.typed());
    let typed: Option<Creds> = typed.map(Into::into).or(unsaved);
    let of = root.clone();
    let (saved, typed) = blocking(move || {
        let typed = match typed {
            None => store::take_env(&of, &mut connection)?,
            typed => typed,
        };
        Ok((store::save(&of, connection, typed.clone())?, typed))
    })
    .await?;
    let id = full(&root, &saved);
    let mut open = s3.open.lock().unwrap();
    let old = open.remove(&was).and_then(|c| c.typed());
    open.insert(id.clone(), Arc::new(Client::new(&root, saved, typed.or(old))));
    Ok(id)
}

#[tauri::command]
pub async fn s3_remove(root: String, id: String, s3: Taken<'_>) -> Result<()> {
    s3.open.lock().unwrap().remove(&id);
    blocking(move || store::remove(&root, plain(&id))).await
}

/// The user agrees to send their keys to where `brisa.json` says.
#[tauri::command]
pub async fn s3_trust(root: String, id: String) -> Result<()> {
    blocking(move || store::trust(&root, plain(&id))).await
}

/// The password of the keys that travel with settings sync.
#[tauri::command]
pub async fn s3_unlock(password: String) -> std::result::Result<bool, String> {
    blocking(move || store::unlock(&password)).await.map_err(|e| e.said().to_owned())
}

#[tauri::command]
pub async fn s3_test(root: String, mut connection: Connection, typed: Option<Typed>, s3: Taken<'_>) -> Result<Vec<String>> {
    // Those that are not saved anywhere are only here.
    let known = s3.open.lock().unwrap().get(&connection.id).and_then(|c| c.typed());
    let id = plain(&connection.id).to_owned();
    if typed.is_none() && known.is_none() && connection.sign_in == store::SignIn::Typed {
        // Where they are kept now, not where they will be.
        let of = root.clone();
        let old = id.clone();
        if let Some(old) = blocking(move || Ok(store::list(&of)?.into_iter().find(|c| c.id == old))).await? {
            connection.keep = old.keep;
        }
    }
    connection.id = id;
    let client = Client::new(&root, connection, typed.map(Into::into).or(known));
    Ok(bucket::all(&client).await?.into_iter().map(|b| b.name).collect())
}

#[tauri::command]
pub async fn s3_sign_in(id: String, s3: Taken<'_>) -> Result<()> {
    let client = s3.get(&id).await?;
    blocking(move || find::sign_in(&client.connection.profile)).await
}

#[tauri::command]
pub async fn s3_buckets(id: String, s3: Taken<'_>) -> Result<Vec<Bucket>> {
    bucket::all(&*s3.get(&id).await?).await
}

#[tauri::command]
pub async fn s3_bucket_create(id: String, name: String, region: String, versions: bool, s3: Taken<'_>) -> Result<()> {
    bucket::create(&*s3.change(&id).await?, &name, &region, versions).await
}

#[tauri::command]
pub async fn s3_bucket_remove(id: String, bucket: String, s3: Taken<'_>) -> Result<()> {
    bucket::remove(&*s3.change(&id).await?, &bucket).await
}

#[tauri::command]
pub async fn s3_bucket(id: String, bucket: String, s3: Taken<'_>) -> Result<Details> {
    bucket::details(&*s3.get(&id).await?, &bucket).await
}

#[tauri::command]
pub async fn s3_bucket_set(id: String, bucket: String, part: bucket::Part, s3: Taken<'_>) -> Result<()> {
    bucket::set(&*s3.change(&id).await?, &bucket, part).await
}

#[tauri::command]
pub async fn s3_count(id: String, bucket: String, s3: Taken<'_>) -> Result<Total> {
    files::count(&*s3.get(&id).await?, &bucket).await
}

#[tauri::command]
pub async fn s3_abort(id: String, bucket: String, uploads: Vec<String>, s3: Taken<'_>) -> Result<()> {
    bucket::abort(&*s3.change(&id).await?, &bucket, &uploads).await
}

#[tauri::command]
pub async fn s3_list(id: String, bucket: String, prefix: String, gone: bool, next: Option<String>, s3: Taken<'_>) -> Result<Listing> {
    files::list(&*s3.get(&id).await?, &bucket, &prefix, gone, next).await
}

#[derive(Serialize)]
pub struct Search {
    files: Vec<Entry>,
    looked: u64,
}

#[tauri::command]
pub async fn s3_search(id: String, bucket: String, prefix: String, text: String, s3: Taken<'_>) -> Result<Search> {
    let (files, looked) = files::search(&*s3.get(&id).await?, &bucket, &prefix, &text).await?;
    Ok(Search { files, looked })
}

#[tauri::command]
pub async fn s3_head(id: String, bucket: String, key: String, s3: Taken<'_>) -> Result<Head> {
    files::head(&*s3.get(&id).await?, &bucket, &key).await
}

#[tauri::command]
pub async fn s3_head_set(id: String, bucket: String, keys: Vec<String>, part: files::Change, s3: Taken<'_>) -> Result<()> {
    let client = s3.change(&id).await?;
    for key in keys {
        files::set_head(&client, &bucket, &key, &part).await?;
    }
    Ok(())
}

#[tauri::command]
pub async fn s3_preview(id: String, bucket: String, key: String, version: Option<String>, s3: Taken<'_>) -> Result<Preview> {
    files::preview(&*s3.get(&id).await?, &bucket, &key, version.as_deref()).await
}

#[tauri::command]
pub async fn s3_write(id: String, bucket: String, key: String, text: String, etag: Option<String>, s3: Taken<'_>) -> Result<()> {
    files::write(&*s3.change(&id).await?, &bucket, &key, text, etag).await
}

#[tauri::command]
pub async fn s3_restore(id: String, bucket: String, key: String, version: Option<String>, s3: Taken<'_>) -> Result<()> {
    files::restore(&*s3.change(&id).await?, &bucket, &key, version).await
}

#[tauri::command]
pub async fn s3_folder(id: String, bucket: String, prefix: String, s3: Taken<'_>) -> Result<()> {
    files::make_folder(&*s3.change(&id).await?, &bucket, &prefix).await
}

#[tauri::command(rename_all = "camelCase")]
pub async fn s3_copy(from: Place, names: Vec<String>, to: Place, r#move: bool, s3: Taken<'_>) -> Result<()> {
    let source = if r#move { s3.change(&from.id).await? } else { s3.get(&from.id).await? };
    let target = s3.change(&to.id).await?;
    let from = files::Side { client: &source, bucket: &from.bucket };
    files::copy(from, &names, files::Side { client: &target, bucket: &to.bucket }, &to.prefix, r#move).await
}

#[tauri::command]
pub async fn s3_rename(id: String, bucket: String, from: String, to: String, s3: Taken<'_>) -> Result<()> {
    files::rename(&*s3.change(&id).await?, &bucket, &from, &to).await
}

#[tauri::command]
pub async fn s3_measure(id: String, bucket: String, keys: Vec<String>, s3: Taken<'_>) -> Result<Total> {
    files::measure(&*s3.get(&id).await?, &bucket, &keys).await
}

#[tauri::command]
pub async fn s3_delete(id: String, bucket: String, keys: Vec<String>, s3: Taken<'_>) -> Result<()> {
    files::delete_all(&*s3.change(&id).await?, &bucket, &keys).await
}

#[derive(Serialize)]
pub struct Link {
    url: String,
    until: u64,
    early: bool,
}

#[tauri::command]
#[allow(clippy::too_many_arguments)]
pub async fn s3_share(id: String, bucket: String, key: String, seconds: u64, upload: bool, download: bool, s3: Taken<'_>) -> Result<Link> {
    let client = if upload { s3.change(&id).await? } else { s3.get(&id).await? };
    // Finds the region of the bucket, which the link has to say.
    if client.kind() == store::Kind::Aws {
        let _ = client.send(client::Ask::new(reqwest::Method::HEAD, &bucket, ""), &client::Flow::default()).await;
    }
    let more = if download { vec![("response-content-disposition", "attachment".to_owned())] } else { Vec::new() };
    let (url, until, early) = client.link(if upload { "PUT" } else { "GET" }, &bucket, &key, seconds, more).await?;
    Ok(Link { url, until, early })
}

#[tauri::command]
pub async fn s3_plan(id: String, bucket: String, prefix: String, paths: Vec<String>, s3: Taken<'_>) -> Result<Vec<Sent>> {
    transfer::plan(&*s3.change(&id).await?, &bucket, &prefix, paths).await
}

#[tauri::command]
#[allow(clippy::too_many_arguments)]
pub async fn s3_upload(job: String, id: String, bucket: String, files: Vec<Sent>, at_once: usize, app: AppHandle, s3: Taken<'_>) -> Result<()> {
    let client = s3.change(&id).await?;
    s3.run(&app, job, |job| async move { transfer::upload(&client, &bucket, files, at_once, &job).await }).await;
    Ok(())
}

#[tauri::command]
#[allow(clippy::too_many_arguments)]
pub async fn s3_download(job: String, id: String, bucket: String, keys: Vec<String>, folder: PathBuf, at_once: usize, app: AppHandle, s3: Taken<'_>) -> Result<()> {
    let client = s3.get(&id).await?;
    s3.run(&app, job, |job| async move { transfer::download(&client, &bucket, keys, &folder, at_once, &job).await }).await;
    Ok(())
}

#[tauri::command]
pub fn s3_cancel(job: String, s3: Taken<'_>) {
    if let Some(job) = s3.jobs.lock().unwrap().get(&job) {
        job.flow.stop.store(true, Relaxed);
    }
}

#[tauri::command]
pub async fn s3_sync_jobs(root: String, id: String) -> Result<Value> {
    blocking(move || Ok(store::jobs(&root, plain(&id)))).await
}

#[tauri::command]
pub async fn s3_sync_save(root: String, id: String, jobs: Value) -> Result<()> {
    blocking(move || store::save_jobs(&root, plain(&id), jobs)).await
}

#[derive(Serialize)]
pub struct Compared {
    changes: Vec<Change>,
    same: u64,
}

#[tauri::command]
pub async fn s3_sync_compare(root: String, id: String, bucket: String, job: Folder, s3: Taken<'_>) -> Result<Compared> {
    let (changes, same) = transfer::compare(&*s3.get(&id).await?, &bucket, &root, &job).await?;
    Ok(Compared { changes, same })
}

#[tauri::command]
#[allow(clippy::too_many_arguments)]
pub async fn s3_sync(run: String, root: String, id: String, bucket: String, job: Folder, changes: Vec<Change>, at_once: usize, app: AppHandle, s3: Taken<'_>) -> Result<()> {
    let client = s3.change(&id).await?;
    s3.run(&app, run, |running| async move { transfer::sync(&client, &bucket, &root, &job, changes, at_once, &running).await }).await;
    Ok(())
}

// Managing a server, for the keys of an admin of MinIO.

macro_rules! admin {
    ($($(#[$about:meta])* $how:ident $name:ident($($arg:ident: $type:ty),*) -> $out:ty = $does:ident($($pass:expr),*);)*) => {$(
        $(#[$about])*
        #[tauri::command]
        pub async fn $name(id: String, $($arg: $type,)* s3: Taken<'_>) -> Result<$out> {
            admin::$does(&*s3.$how(&id).await?, $($pass),*).await
        }
    )*};
}

admin! {
    /// Who the keys of this connection are, and what they may do.
    get s3_admin_me() -> admin::Me = me();
    get s3_admin_info() -> admin::Info = info();
    get s3_admin_buckets() -> Vec<admin::Use> = uses();
    change s3_admin_quota(bucket: String, quota: Option<u64>) -> () = set_quota(&bucket, quota);
    get s3_admin_users() -> Vec<admin::User> = users();
    change s3_admin_user_add(name: String, secret: String, policies: Vec<String>) -> () = add_user(&name, &secret, &policies);
    change s3_admin_user_set(name: String, part: admin::UserPart) -> () = set_user(&name, part);
    change s3_admin_user_remove(name: String) -> () = remove_user(&name);
    get s3_admin_groups() -> Vec<admin::Group> = groups();
    change s3_admin_group_set(name: String, part: admin::GroupPart) -> () = set_group(&name, part);
    change s3_admin_group_remove(name: String) -> () = remove_group(&name);
    get s3_admin_keys() -> Vec<admin::Key> = keys();
    change s3_admin_key_add(key: admin::NewKey) -> admin::Made = add_key(key);
    change s3_admin_key_set(key: String, part: admin::KeyPart) -> () = set_key(&key, part);
    change s3_admin_key_remove(key: String) -> () = remove_key(&key);
    get s3_admin_policies() -> Vec<admin::Policy> = policies();
    change s3_admin_policy_set(name: String, text: String) -> () = set_policy(&name, &text);
    change s3_admin_policy_remove(name: String) -> () = remove_policy(&name);
    get s3_admin_config() -> Vec<admin::Section> = config();
    change s3_admin_config_set(section: String, values: std::collections::BTreeMap<String, String>) -> bool = set_config(&section, &values);
    change s3_admin_restart() -> () = restart();
    get s3_admin_tiers() -> Vec<admin::Tier> = tiers();
    change s3_admin_tier_add(tier: admin::Tier, key: String, secret: String) -> () = add_tier(tier, &key, &secret);
    change s3_admin_tier_remove(name: String) -> () = remove_tier(&name);
    change s3_admin_heal() -> admin::Healed = heal(&client::Flow::default());
}

/// Users, groups, keys and permissions in a file, with their secrets.
#[tauri::command]
pub async fn s3_admin_export(id: String, path: PathBuf, s3: Taken<'_>) -> Result<()> {
    let zip = admin::export(&*s3.get(&id).await?).await?;
    blocking(move || store::write_private(&path, &zip)).await
}

#[tauri::command]
pub async fn s3_admin_import(id: String, path: PathBuf, s3: Taken<'_>) -> Result<()> {
    let client = s3.change(&id).await?;
    let zip = blocking(move || std::fs::read(&path).map_err(|e| format!("{}: {e}", path.display()).into())).await?;
    admin::import(&client, zip).await
}

/// Tells the requests that others make to the server with `s3-call`, until `s3_cancel` with the name of this job.
#[tauri::command]
pub async fn s3_admin_watch(id: String, job: String, app: AppHandle, s3: Taken<'_>) -> Result<()> {
    let client = s3.get(&id).await?;
    let work = Arc::new(Job::default());
    s3.jobs.lock().unwrap().insert(job.clone(), work.clone());
    let done = admin::watch(&client, &work.flow, |calls| {
        let _ = app.emit("s3-call", serde_json::json!({ "job": job, "calls": calls }));
    });
    let done = done.await;
    s3.jobs.lock().unwrap().remove(&job);
    if done == Err(Failure::Cancelled) { Ok(()) } else { done }
}

/// Writes variables to the project's `.env`. Those that are there with another value stay, and nothing is written.
#[tauri::command]
pub async fn s3_env_put(root: String, values: Vec<(String, String)>) -> Result<()> {
    blocking(move || find::put_env(&root, &values)).await
}

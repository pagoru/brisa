//! What can be done with the files of a bucket. S3 has only names: a folder is what they have before a slash, and moving
//! is a copy and a delete.

use super::{
    Failure, Result,
    client::{Answer, Ask, Body, Client, Flow, decode, encode, time_of},
    store::Kind,
    types,
    xml::{Node, tag},
};
use futures_util::{StreamExt, TryStreamExt, stream};
use reqwest::Method;
use serde::{Deserialize, Serialize};
use std::collections::HashSet;

/// Requests at the same time.
pub const MANY: usize = 12;
/// More than this is copied in parts. S3 takes 5 GB at once, but then says nothing for long.
const BIG_COPY: u64 = 1 << 30;
const COPY_PART: u64 = 256 << 20;
/// Larger files are not shown as text.
const TEXT: u64 = 20_000_000;

#[derive(Clone, Debug, Default, PartialEq, Serialize)]
pub struct Entry {
    pub key: String,
    pub size: u64,
    pub modified: u64,
    pub storage: String,
    #[serde(skip_serializing_if = "std::ops::Not::not")]
    pub gone: bool,
    #[serde(skip)]
    pub etag: String,
}

#[derive(Debug, Default, Serialize)]
pub struct Listing {
    folders: Vec<String>,
    files: Vec<Entry>,
    #[serde(skip_serializing_if = "Option::is_none")]
    next: Option<String>,
}

#[derive(Clone, Debug, Serialize)]
pub struct Version {
    pub id: String,
    pub size: u64,
    pub modified: u64,
    pub latest: bool,
    pub gone: bool,
}

#[derive(Debug, Default, Serialize)]
pub struct Head {
    #[serde(flatten)]
    entry: Entry,
    #[serde(rename = "type")]
    kind: String,
    cache: String,
    attachment: bool,
    meta: Vec<(String, String)>,
    #[serde(rename = "etag")]
    tag: String,
    versions: Option<Vec<Version>>,
}

#[derive(Debug, Default, Deserialize)]
#[serde(default)]
pub struct Change {
    #[serde(rename = "type")]
    kind: Option<String>,
    cache: Option<String>,
    attachment: Option<bool>,
    meta: Option<Vec<(String, String)>>,
}

#[derive(Debug, Serialize)]
#[serde(tag = "kind", rename_all = "lowercase")]
pub enum Preview {
    Image { url: String },
    Text { text: String, etag: String },
    None,
}

#[derive(Clone, Debug, Default, PartialEq, Serialize)]
pub struct Total {
    pub files: u64,
    pub size: u64,
}

fn entry(node: &Node, url: bool) -> Entry {
    let key = node.text("Key");
    Entry {
        key: if url { decode(key) } else { key.into() },
        size: node.text("Size").parse().unwrap_or_default(),
        modified: time_of(node.text("LastModified")).unwrap_or_default(),
        storage: Some(node.text("StorageClass")).filter(|s| !s.is_empty()).unwrap_or("STANDARD").into(),
        gone: false,
        etag: node.text("ETag").trim_matches('"').into(),
    }
}

/// A part of a list, and what asks for the next.
async fn names(client: &Client, bucket: &str, prefix: &str, delimiter: bool, most: u32, next: Option<&str>, flow: &Flow) -> Result<Listing> {
    let mut ask = Ask::get(bucket, "").query("list-type", 2).query("encoding-type", "url").query("max-keys", most).query("prefix", prefix);
    if delimiter {
        ask = ask.query("delimiter", "/");
    }
    if let Some(next) = next {
        ask = ask.query("continuation-token", next);
    }
    let answer = client.send(ask, flow).await?.xml()?;
    let url = answer.text("EncodingType") == "url";
    let text = |text: &str| if url { decode(text) } else { text.to_owned() };
    Ok(Listing {
        folders: answer.all("CommonPrefixes").map(|p| text(p.text("Prefix"))).collect(),
        files: answer.all("Contents").map(|c| entry(c, url)).collect(),
        next: Some(answer.text("NextContinuationToken")).filter(|n| !n.is_empty() && answer.text("IsTruncated") == "true").map(str::to_owned),
    })
}

/// Every file below a prefix, a part at a time.
pub async fn each(client: &Client, bucket: &str, prefix: &str, flow: &Flow, mut take: impl FnMut(Vec<Entry>)) -> Result<()> {
    let mut next: Option<String> = None;
    loop {
        let part = names(client, bucket, prefix, false, 1000, next.as_deref(), flow).await?;
        take(part.files);
        next = part.next;
        if next.is_none() {
            return Ok(());
        }
    }
}

pub async fn below(client: &Client, bucket: &str, prefix: &str, flow: &Flow) -> Result<Vec<Entry>> {
    let mut all = Vec::new();
    each(client, bucket, prefix, flow, |part| all.extend(part)).await?;
    Ok(all)
}

struct Raw {
    key: String,
    version: Version,
}

struct Versions {
    all: Vec<Raw>,
    folders: Vec<String>,
    next: Option<(String, String)>,
}

async fn versions_part(client: &Client, bucket: &str, prefix: &str, delimiter: bool, next: Option<&(String, String)>, flow: &Flow) -> Result<Versions> {
    let mut ask = Ask::get(bucket, "").query("versions", "").query("encoding-type", "url").query("prefix", prefix);
    if delimiter {
        ask = ask.query("delimiter", "/");
    }
    if let Some((key, id)) = next {
        ask = ask.query("key-marker", key);
        if !id.is_empty() {
            ask = ask.query("version-id-marker", id);
        }
    }
    let answer = client.send(ask, flow).await?.xml()?;
    let url = answer.text("EncodingType") == "url";
    let text = |text: &str| if url { decode(text) } else { text.to_owned() };
    let all = answer.inside.iter().filter(|n| n.name == "Version" || n.name == "DeleteMarker").map(|n| Raw {
        key: text(n.text("Key")),
        version: Version {
            id: n.text("VersionId").into(),
            size: n.text("Size").parse().unwrap_or_default(),
            modified: time_of(n.text("LastModified")).unwrap_or_default(),
            latest: n.text("IsLatest") == "true",
            gone: n.name == "DeleteMarker",
        },
    });
    Ok(Versions {
        all: all.collect(),
        folders: answer.all("CommonPrefixes").map(|p| text(p.text("Prefix"))).collect(),
        next: (answer.text("IsTruncated") == "true").then(|| (text(answer.text("NextKeyMarker")), answer.text("NextVersionIdMarker").to_owned())),
    })
}

/// Every version of one file, the newest first.
async fn versions_of(client: &Client, bucket: &str, key: &str, flow: &Flow) -> Result<Vec<Version>> {
    let (mut all, mut next) = (Vec::new(), None);
    loop {
        let part = versions_part(client, bucket, key, false, next.as_ref(), flow).await?;
        // The names that start with this one come after it.
        let done = part.all.last().is_none_or(|r| r.key != key);
        all.extend(part.all.into_iter().filter(|r| r.key == key).map(|r| r.version));
        next = part.next;
        if done || next.is_none() {
            return Ok(all);
        }
    }
}

pub async fn list(client: &Client, bucket: &str, prefix: &str, gone: bool, next: Option<String>) -> Result<Listing> {
    let flow = Flow::default();
    let mut found = Listing::default();
    if gone {
        let mut at: Option<(String, String)> = next.and_then(|n| serde_json::from_str(&n).ok());
        // A file with many versions can fill a part by itself.
        for _ in 0..20 {
            let part = versions_part(client, bucket, prefix, true, at.as_ref(), &flow).await?;
            found.folders.extend(part.folders);
            found.files.extend(part.all.into_iter().filter(|r| r.version.latest).map(|r| Entry {
                key: r.key,
                size: r.version.size,
                modified: r.version.modified,
                storage: "STANDARD".into(),
                gone: r.version.gone,
                etag: String::new(),
            }));
            at = part.next;
            if at.is_none() || found.files.len() + found.folders.len() >= 500 {
                break;
            }
        }
        found.next = at.map(|at| serde_json::to_string(&at).unwrap());
    } else {
        found = names(client, bucket, prefix, true, 1000, next.as_deref(), &flow).await?;
    }
    // What stands for the folder itself.
    found.files.retain(|f| f.key != prefix);
    Ok(found)
}

pub async fn search(client: &Client, bucket: &str, prefix: &str, text: &str) -> Result<(Vec<Entry>, u64)> {
    let (text, mut files, mut looked) = (text.to_lowercase(), Vec::new(), 0);
    each(client, bucket, prefix, &Flow::default(), |part| {
        for f in part.into_iter().filter(|f| !f.key.ends_with('/')) {
            looked += 1;
            if files.len() < 5000 && f.key[prefix.len()..].to_lowercase().contains(&text) {
                files.push(f);
            }
        }
    })
    .await?;
    Ok((files, looked))
}

pub async fn ask_head(client: &Client, bucket: &str, key: &str, version: Option<&str>, flow: &Flow) -> Result<Answer> {
    let mut ask = Ask::new(Method::HEAD, bucket, key);
    if let Some(version) = version {
        ask = ask.query("versionId", version);
    }
    client.send(ask, flow).await
}

pub fn is_missing(e: &Failure) -> bool {
    matches!(e, Failure::Answer { status: 404, .. })
}

async fn exists(client: &Client, bucket: &str, key: &str) -> Result<bool> {
    if key.ends_with('/') {
        let part = names(client, bucket, key, false, 1, None, &Flow::default()).await?;
        return Ok(!part.files.is_empty());
    }
    match ask_head(client, bucket, key, None, &Flow::default()).await {
        Ok(_) => Ok(true),
        Err(e) if is_missing(&e) => Ok(false),
        Err(e) => Err(e),
    }
}

/// Whether the bucket keeps old versions, now or before.
pub async fn versioning(client: &Client, bucket: &str) -> Result<&'static str> {
    if client.kind() == Kind::R2 {
        return Ok("none");
    }
    let answer = client.send(Ask::get(bucket, "").query("versioning", ""), &Flow::default()).await?.xml()?;
    Ok(match answer.text("Status") {
        "Enabled" => "on",
        "Suspended" => "suspended",
        _ => "off",
    })
}

pub async fn head(client: &Client, bucket: &str, key: &str) -> Result<Head> {
    let flow = Flow::default();
    let history = async {
        match versioning(client, bucket).await {
            Ok("on" | "suspended") => versions_of(client, bucket, key, &flow).await.ok(),
            _ => None,
        }
    };
    let (answer, versions) = futures_util::join!(ask_head(client, bucket, key, None, &flow), history);
    let answer = match answer {
        Ok(answer) => answer,
        Err(e) if is_missing(&e) && versions.as_ref().is_some_and(|v| !v.is_empty()) => {
            let entry = Entry { key: key.into(), gone: true, storage: "STANDARD".into(), modified: versions.as_ref().unwrap()[0].modified, ..Entry::default() };
            return Ok(Head { entry, versions, ..Head::default() });
        }
        Err(e) => return Err(e),
    };
    let meta = answer.headers.iter().filter_map(|(name, value)| Some((name.as_str().strip_prefix("x-amz-meta-")?.to_owned(), String::from_utf8_lossy(value.as_bytes()).into_owned())));
    Ok(Head {
        entry: Entry {
            key: key.into(),
            size: size_of(&answer),
            modified: time_of(answer.header("last-modified")).unwrap_or_default(),
            storage: Some(answer.header("x-amz-storage-class")).filter(|s| !s.is_empty()).unwrap_or("STANDARD").into(),
            ..Entry::default()
        },
        kind: answer.header("content-type").into(),
        cache: answer.header("cache-control").into(),
        attachment: answer.header("content-disposition").trim_start().to_ascii_lowercase().starts_with("attachment"),
        meta: meta.collect(),
        tag: answer.header("etag").into(),
        versions,
    })
}

fn size_of(answer: &Answer) -> u64 {
    answer.header("content-length").parse().unwrap_or_default()
}

/// What a file is served with, to say it again when it is written anew.
fn served(answer: &Answer) -> Vec<(String, String)> {
    let kept = |name: &str| ["content-type", "cache-control", "content-disposition", "content-encoding", "content-language", "expires", "x-amz-storage-class", "x-amz-website-redirect-location"].contains(&name) || name.starts_with("x-amz-meta-");
    let all = answer.headers.iter().filter(|(name, _)| kept(name.as_str()));
    all.map(|(name, value)| (name.as_str().to_owned(), String::from_utf8_lossy(value.as_bytes()).into_owned())).collect()
}

/// Files can be public one by one in these, which a new copy forgets.
async fn is_public(client: &Client, bucket: &str, key: &str, version: Option<&str>) -> bool {
    if ![Kind::Aws, Kind::Spaces].contains(&client.kind()) || !client.connection.endpoint.is_empty() && client.kind() == Kind::Aws {
        return false;
    }
    let mut ask = Ask::get(bucket, key).query("acl", "");
    if let Some(version) = version {
        ask = ask.query("versionId", version);
    }
    let answer = client.send(ask, &Flow::default()).await.and_then(|a| a.xml());
    let Ok(answer) = answer else { return false };
    let grants = answer.get("AccessControlList").into_iter().flat_map(|l| l.all("Grant"));
    grants.into_iter().any(|g| g.get("Grantee").is_some_and(|w| w.text("URI").ends_with("/global/AllUsers")) && ["READ", "FULL_CONTROL"].contains(&g.text("Permission")))
}

pub struct From<'a> {
    pub bucket: &'a str,
    pub key: &'a str,
    pub version: Option<&'a str>,
}

/// Copies inside a server. `headers` replace those of the file.
async fn copy_one(client: &Client, from: From<'_>, bucket: &str, key: &str, headers: Option<Vec<(String, String)>>, flow: &Flow) -> Result<()> {
    let old = ask_head(client, from.bucket, from.key, from.version, flow).await?;
    let size = size_of(&old);
    let version = from.version.map_or(String::new(), |v| format!("?versionId={}", encode(v, false)));
    let source = format!("/{}/{}{version}", encode(from.bucket, false), encode(from.key, true));
    let mut sent = headers.clone().unwrap_or_default();
    if is_public(client, from.bucket, from.key, from.version).await {
        sent.push(("x-amz-acl".into(), "public-read".into()));
    }
    fn same<'a>(ask: Ask<'a>, source: &str, old: &Answer) -> Ask<'a> {
        ask.header("x-amz-copy-source", source).header("x-amz-copy-source-if-match", old.header("etag"))
    }
    if size <= BIG_COPY {
        if headers.is_some() {
            sent.push(("x-amz-metadata-directive".into(), "REPLACE".into()));
        } else if !old.header("x-amz-storage-class").is_empty() {
            // A copy starts in the standard one.
            sent.push(("x-amz-storage-class".into(), old.header("x-amz-storage-class").into()));
        }
        let mut ask = same(Ask::new(Method::PUT, bucket, key), &source, &old);
        ask.headers.extend(sent);
        client.send(ask, flow).await?.xml()?;
        return Ok(());
    }
    if headers.is_none() {
        sent.extend(served(&old));
    }
    let parts = size.div_ceil(COPY_PART);
    in_parts(client, bucket, key, sent, parts, 6, flow, |id, n| {
        let from = (n - 1) * COPY_PART;
        let range = format!("bytes={from}-{}", (from + COPY_PART).min(size) - 1);
        let ask = same(Ask::new(Method::PUT, bucket, key).query("partNumber", n).query("uploadId", id), &source, &old).header("x-amz-copy-source-range", range);
        async move { Ok(client.send(ask, flow).await?.xml()?.text("ETag").to_owned()) }
    })
    .await
}

/// A file made of parts. Nothing of it stays behind when it fails.
#[allow(clippy::too_many_arguments)]
pub async fn in_parts<F: Future<Output = Result<String>>>(client: &Client, bucket: &str, key: &str, headers: Vec<(String, String)>, parts: u64, at_once: usize, flow: &Flow, send: impl Fn(String, u64) -> F) -> Result<()> {
    let mut ask = Ask::new(Method::POST, bucket, key).query("uploads", "");
    ask.headers = headers;
    let id = client.send(ask, flow).await?.xml()?.text("UploadId").to_owned();
    let work = async {
        let mut tags: Vec<(u64, String)> = stream::iter(1..=parts).map(|n| { let work = send(id.clone(), n); async move { Ok::<_, Failure>((n, work.await?)) } }).buffer_unordered(at_once).try_collect().await?;
        tags.sort();
        let list: String = tags.iter().map(|(n, etag)| format!("<Part>{}{}</Part>", tag("PartNumber", n), tag("ETag", etag))).collect();
        let done = Ask::new(Method::POST, bucket, key).query("uploadId", &id).body(Body::Bytes(format!("<CompleteMultipartUpload>{list}</CompleteMultipartUpload>").into_bytes()));
        client.send(done, flow).await?.xml().map(drop)
    };
    let done = work.await;
    if done.is_err() {
        // `flow` may be stopped, and this has to run anyway.
        let _ = client.send(Ask::new(Method::DELETE, bucket, key).query("uploadId", &id), &Flow::default()).await;
    }
    done
}

pub async fn set_head(client: &Client, bucket: &str, key: &str, change: &Change) -> Result<()> {
    let flow = Flow::default();
    let old = ask_head(client, bucket, key, None, &flow).await?;
    let mut headers = served(&old);
    let mut set = |name: &str, value: Option<&str>| {
        headers.retain(|(n, _)| n != name);
        if let Some(value) = value.filter(|v| !v.is_empty()) {
            headers.push((name.into(), value.into()));
        }
    };
    if let Some(kind) = &change.kind {
        set("content-type", Some(kind));
    }
    if let Some(cache) = &change.cache {
        set("cache-control", Some(cache));
    }
    if let Some(attachment) = change.attachment {
        set("content-disposition", attachment.then_some("attachment"));
    }
    if let Some(meta) = &change.meta {
        headers.retain(|(n, _)| !n.starts_with("x-amz-meta-"));
        headers.extend(meta.iter().map(|(name, value)| (format!("x-amz-meta-{name}"), value.clone())));
    }
    copy_one(client, From { bucket, key, version: None }, bucket, key, Some(headers), &flow).await
}

pub async fn preview(client: &Client, bucket: &str, key: &str, version: Option<&str>) -> Result<Preview> {
    use base64::{Engine, engine::general_purpose::STANDARD};
    let flow = Flow::default();
    let head = ask_head(client, bucket, key, version, &flow).await?;
    let image = types::image(key, head.header("content-type"));
    if size_of(&head) > if image.is_some() { 200_000_000 } else { TEXT } || !["", "identity", "aws-chunked"].contains(&head.header("content-encoding")) {
        return Ok(Preview::None);
    }
    let mut ask = Ask::get(bucket, key);
    if let Some(version) = version {
        ask = ask.query("versionId", version);
    }
    let answer = client.send(ask, &flow).await?;
    if let Some(kind) = image {
        return Ok(Preview::Image { url: format!("data:{kind};base64,{}", STANDARD.encode(&answer.body)) });
    }
    let etag = answer.header("etag").to_owned();
    Ok(match String::from_utf8(answer.body) {
        Ok(text) if !text.contains('\0') => Preview::Text { text, etag },
        _ => Preview::None,
    })
}

/// Saves a text. With an `etag`, only while the file is the one that was read.
pub async fn write(client: &Client, bucket: &str, key: &str, text: String, etag: Option<String>) -> Result<()> {
    let flow = Flow::default();
    let changed = || Failure::Changed { message: "The file changed in the bucket.".into() };
    let headers = match ask_head(client, bucket, key, None, &flow).await {
        Ok(old) if etag.as_ref().is_some_and(|e| e != old.header("etag")) => return Err(changed()),
        Ok(old) => {
            let mut headers = served(&old);
            if is_public(client, bucket, key, None).await {
                headers.push(("x-amz-acl".into(), "public-read".into()));
            }
            headers
        }
        Err(e) if is_missing(&e) && etag.is_some() => return Err(changed()),
        Err(e) if is_missing(&e) => vec![("content-type".into(), types::of(key).into())],
        Err(e) => return Err(e),
    };
    let put = |matches: Option<&String>| {
        let mut ask = Ask::new(Method::PUT, bucket, key).body(Body::Bytes(text.clone().into_bytes()));
        ask.headers = headers.clone();
        if let Some(etag) = matches {
            ask = ask.header("if-match", etag);
        }
        ask
    };
    match client.send(put(etag.as_ref()), &flow).await {
        // Not every server knows the condition. It was looked at above.
        Err(Failure::Answer { status: 501 | 400, .. }) if etag.is_some() => client.send(put(None), &flow).await?,
        Err(Failure::Answer { status: 412 | 409, .. }) => return Err(changed()),
        other => other?,
    };
    Ok(())
}

pub async fn restore(client: &Client, bucket: &str, key: &str, version: Option<String>) -> Result<()> {
    let flow = Flow::default();
    if let Some(version) = version {
        return copy_one(client, From { bucket, key, version: Some(&version) }, bucket, key, None, &flow).await;
    }
    // Without the marks that delete it, the last file is there again.
    let marks: Vec<_> = versions_of(client, bucket, key, &flow).await?.into_iter().take_while(|v| v.gone).collect();
    for mark in marks {
        client.send(Ask::new(Method::DELETE, bucket, key).query("versionId", mark.id), &flow).await?;
    }
    Ok(())
}

pub async fn make_folder(client: &Client, bucket: &str, key: &str) -> Result<()> {
    if exists(client, bucket, key).await? {
        return Err(format!("There is a folder {} already.", key.trim_end_matches('/')).into());
    }
    client.send(Ask::new(Method::PUT, bucket, key), &Flow::default()).await.map(drop)
}

/// The files behind names, where a slash at the end is a folder with all in it.
pub async fn expand(client: &Client, bucket: &str, keys: &[String], flow: &Flow) -> Result<Vec<Entry>> {
    let all: Vec<Vec<Entry>> = stream::iter(keys.to_vec()).map(|key| async move {
        if key.ends_with('/') {
            return below(client, bucket, &key, flow).await;
        }
        let head = ask_head(client, bucket, &key, None, flow).await?;
        Ok(vec![Entry { key, size: size_of(&head), ..Entry::default() }])
    }).buffered(MANY).try_collect().await?;
    // A file can be named by itself and by its folder.
    let mut seen = HashSet::new();
    Ok(all.into_iter().flatten().filter(|e| seen.insert(e.key.clone())).collect())
}

pub async fn measure(client: &Client, bucket: &str, keys: &[String]) -> Result<Total> {
    let all = expand(client, bucket, keys, &Flow::default()).await?;
    let files = all.iter().filter(|e| !e.key.ends_with('/'));
    Ok(Total { files: files.count() as u64, size: all.iter().map(|e| e.size).sum() })
}

pub async fn count(client: &Client, bucket: &str) -> Result<Total> {
    let mut total = Total::default();
    each(client, bucket, "", &Flow::default(), |part| {
        total.files += part.iter().filter(|e| !e.key.ends_with('/')).count() as u64;
        total.size += part.iter().map(|e| e.size).sum::<u64>();
    })
    .await?;
    Ok(total)
}

/// By name, or by name and version.
pub async fn delete(client: &Client, bucket: &str, keys: &[(String, String)], flow: &Flow) -> Result<()> {
    // XML has no way to write these.
    let (odd, plain): (Vec<_>, Vec<_>) = keys.iter().cloned().partition(|(key, _)| key.chars().any(|c| c.is_control()));
    // Owned, as the compiler cannot tell that borrowed ones may go to another thread.
    let parts: Vec<_> = plain.chunks(1000).map(<[_]>::to_vec).collect();
    stream::iter(parts).map(|part| async move {
        let list: String = part.iter().map(|(key, version)| format!("<Object>{}{}</Object>", tag("Key", key), if version.is_empty() { String::new() } else { tag("VersionId", version) })).collect();
        let ask = Ask::new(Method::POST, bucket, "").query("delete", "").xml(format!("<Delete><Quiet>true</Quiet>{list}</Delete>"));
        let answer = client.send(ask, flow).await?.xml()?;
        let failed: Vec<_> = answer.all("Error").collect();
        match failed.first() {
            Some(first) => Err(Failure::from(format!("{} of {} were not deleted. {}: {}", failed.len(), part.len(), first.text("Key"), first.text("Message")))),
            None => Ok(()),
        }
    }).buffer_unordered(4).try_collect::<Vec<_>>().await?;
    for (key, version) in odd {
        let ask = Ask::new(Method::DELETE, bucket, &key);
        client.send(if version.is_empty() { ask } else { ask.query("versionId", version) }, flow).await?;
    }
    Ok(())
}

pub async fn delete_all(client: &Client, bucket: &str, keys: &[String]) -> Result<()> {
    let flow = Flow::default();
    let mut all = Vec::new();
    for key in keys {
        if key.ends_with('/') {
            all.extend(below(client, bucket, key, &flow).await?.into_iter().map(|e| (e.key, String::new())));
        } else {
            all.push((key.clone(), String::new()));
        }
    }
    delete(client, bucket, &all, &flow).await
}

/// Every file with all its versions.
pub async fn empty(client: &Client, bucket: &str) -> Result<()> {
    let flow = Flow::default();
    if client.kind() != Kind::R2 {
        // Always from the start, as what was there is gone.
        loop {
            let part = match versions_part(client, bucket, "", false, None, &flow).await {
                Ok(part) => part,
                // A server without versions.
                Err(Failure::Answer { status: 405 | 501, .. }) => break,
                Err(e) => return Err(e),
            };
            if part.all.is_empty() {
                break;
            }
            let all: Vec<_> = part.all.into_iter().map(|r| (r.key, r.version.id)).collect();
            delete(client, bucket, &all, &flow).await?;
        }
    }
    let rest: Vec<_> = below(client, bucket, "", &flow).await?.into_iter().map(|e| (e.key, String::new())).collect();
    delete(client, bucket, &rest, &flow).await
}

fn parent(key: &str) -> &str {
    let end = key.trim_end_matches('/');
    &key[..end.rfind('/').map_or(0, |at| at + 1)]
}

/// `photo.png` becomes `photo-2.png`, and `photos/` becomes `photos-2/`.
fn numbered(key: &str, n: u32) -> String {
    let (name, slash) = key.strip_suffix('/').map_or((key, ""), |k| (k, "/"));
    let start = name.rfind('/').map_or(0, |at| at + 1);
    let dot = name[start..].rfind('.').filter(|at| *at > 0 && slash.is_empty()).map_or(name.len(), |at| start + at);
    format!("{}-{n}{}{slash}", &name[..dot], &name[dot..])
}

/// Names below `from` with what they will be called.
async fn pairs(source: &Client, bucket: &str, from: &str, to: &str, flow: &Flow) -> Result<Vec<(Entry, String)>> {
    let all = expand(source, bucket, &[from.to_owned()], flow).await?;
    if all.is_empty() {
        return Err(format!("{from} is not there any more.").into());
    }
    Ok(all.into_iter().map(|e| { let to = format!("{to}{}", &e.key[from.len()..]); (e, to) }).collect())
}

pub struct Side<'a> {
    pub client: &'a Client,
    pub bucket: &'a str,
}

async fn carry(from: &Side<'_>, to: &Side<'_>, all: Vec<(Entry, String)>, moves: bool, flow: &Flow) -> Result<()> {
    let same = std::ptr::eq(from.client, to.client);
    let done: Vec<(String, String)> = stream::iter(all).map(|(entry, key)| async move {
        if same {
            copy_one(to.client, From { bucket: from.bucket, key: &entry.key, version: None }, to.bucket, &key, None, flow).await?;
        } else {
            through(from, &entry, to, &key, flow).await?;
        }
        Ok::<_, Failure>((entry.key, String::new()))
    }).buffer_unordered(if same { MANY } else { 4 }).try_collect().await?;
    // Only once everything is there.
    if moves { delete(from.client, from.bucket, &done, flow).await } else { Ok(()) }
}

/// From one server to another, by a file on this computer.
async fn through(from: &Side<'_>, entry: &Entry, to: &Side<'_>, key: &str, flow: &Flow) -> Result<()> {
    let head = ask_head(from.client, from.bucket, &entry.key, None, flow).await?;
    let mut headers = served(&head);
    // Classes of storage are of each service.
    headers.retain(|(name, _)| name != "x-amz-storage-class");
    let file = super::transfer::Temp::new()?;
    super::transfer::fetch(from.client, from.bucket, &entry.key, &file.0, flow).await?;
    super::transfer::put(to.client, to.bucket, key, &file.0, headers, flow).await
}

pub async fn copy(from: Side<'_>, names: &[String], to: Side<'_>, prefix: &str, moves: bool) -> Result<()> {
    let flow = Flow::default();
    let same = std::ptr::eq(from.client, to.client) && from.bucket == to.bucket;
    let (mut all, mut made) = (Vec::new(), HashSet::new());
    for name in names {
        if same && name.ends_with('/') && prefix.starts_with(name.as_str()) {
            return Err("A folder cannot go inside itself.".into());
        }
        let wanted = format!("{prefix}{}", &name[parent(name).len()..]);
        if moves && same && wanted == *name {
            continue;
        }
        let (mut key, mut n) = (wanted.clone(), 2);
        while made.contains(&key) || exists(to.client, to.bucket, &key).await? {
            if moves {
                return Err(format!("{key} is there already. Nothing was moved.").into());
            }
            key = numbered(&wanted, n);
            n += 1;
        }
        all.extend(pairs(from.client, from.bucket, name, &key, &flow).await?);
        made.insert(key);
    }
    carry(&from, &to, all, moves, &flow).await
}

pub async fn rename(client: &Client, bucket: &str, from: &str, to: &str) -> Result<()> {
    let flow = Flow::default();
    if from.ends_with('/') != to.ends_with('/') || to.trim_matches('/').is_empty() {
        return Err("That is not a name.".into());
    }
    if from.ends_with('/') && to.starts_with(from) {
        return Err("A folder cannot go inside itself.".into());
    }
    if exists(client, bucket, to).await? {
        return Err(format!("{} is there already.", to.trim_end_matches('/')).into());
    }
    let all = pairs(client, bucket, from, to, &flow).await?;
    carry(&Side { client, bucket }, &Side { client, bucket }, all, true, &flow).await
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn finds_names() {
        assert_eq!([parent("a/b/c.txt"), parent("a/b/"), parent("a")], ["a/b/", "a/", ""]);
        assert_eq!(numbered("a.b/photo.tar.gz", 2), "a.b/photo.tar-2.gz");
        assert_eq!([numbered("a.b/x/", 3), numbered(".env", 2), numbered("v1.0/", 2)], ["a.b/x-3/", ".env-2", "v1.0-2/"]);
    }
}

//! The admin API of MinIO, and of RustFS, which copies it: users, groups, access keys, permissions, and the server itself. It is
//! apart from S3, signed the same way. RustFS answers MinIO's addresses too, but seals its answers in another way there. Its own
//! are the same without seals.
//! See docs/s3-server.md.

use super::{
    Failure, Result, bucket,
    files::versioning,
    client::{Answer, Ask, Body, Client, Flow, Server, now, stamp, time_of},
    sealed,
};
use futures_util::{StreamExt, stream};
use reqwest::Method;
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use std::{
    collections::{BTreeMap, HashMap},
    sync::atomic::Ordering::Relaxed,
    time::{Duration, Instant},
};

/// They come with the server.
const BUILT_IN: [&str; 9] = ["consoleAdmin", "consolereadonly", "diagnostics", "KMSAuditor", "KMSKeyAdministrator", "KMSKeyUser", "readonly", "readwrite", "writeonly"];
/// Each of them takes the server and Brisa 64 MB for a moment.
const AT_ONCE: usize = 4;

const OTHER: &str = "Only MinIO and RustFS servers can be managed, and this one does not answer as they do. If it is one of them, a proxy in front of it may hide its admin API.";

/// What runs there. Any key may ask who it is.
pub async fn server(client: &Client) -> Result<Server> {
    if let Some(known) = *client.server.lock().unwrap() {
        return Ok(known);
    }
    for (server, name) in [(Server::Minio, "AccountName"), (Server::Rustfs, "account_name")] {
        match ask_of(server, client, Method::GET, "accountinfo", &[], Vec::new()).await {
            Ok(answer) if json_of(&answer.body).is_ok_and(|a| a[name].is_string()) => {
                *client.server.lock().unwrap() = Some(server);
                return Ok(server);
            }
            // Others take the address for a bucket, or do not know it.
            Ok(_) | Err(Failure::Answer { status: 400..=499 | 501, .. }) => {}
            Err(e) => return Err(e),
        }
    }
    Err(OTHER.into())
}

async fn ask(client: &Client, method: Method, what: &str, query: &[(&str, &str)], body: Vec<u8>) -> Result<Answer> {
    ask_of(server(client).await?, client, method, what, query, body).await
}

async fn ask_of(server: Server, client: &Client, method: Method, what: &str, query: &[(&str, &str)], body: Vec<u8>) -> Result<Answer> {
    let path = format!("{}/admin/v3/{what}", if server == Server::Minio { "minio" } else { "rustfs" });
    let mut ask = Ask::new(method, "", &path);
    for (name, value) in query {
        ask = ask.query(name, value);
    }
    if !body.is_empty() {
        // It refuses some with another type.
        ask = ask.header("content-type", "application/octet-stream").body(Body::Bytes(body));
    }
    client.send(ask, &Flow::default()).await
}

fn json_of(bytes: &[u8]) -> Result<Value> {
    serde_json::from_slice(bytes).map_err(|_| "The server did not answer as expected.".into())
}

async fn get(client: &Client, what: &str, query: &[(&str, &str)]) -> Result<Value> {
    json_of(&ask(client, Method::GET, what, query, Vec::new()).await?.body)
}

/// Answers with secrets in them are sealed with the secret of who asks.
async fn get_sealed(client: &Client, what: &str, query: &[(&str, &str)]) -> Result<Vec<u8>> {
    unseal(client, ask(client, Method::GET, what, query, Vec::new()).await?).await
}

async fn unseal(client: &Client, answer: Answer) -> Result<Vec<u8>> {
    if server(client).await? == Server::Rustfs {
        return Ok(answer.body);
    }
    let secret = client.creds().await?.secret;
    super::blocking(move || sealed::open(&secret, &answer.body)).await
}

async fn put_sealed(client: &Client, method: Method, what: &str, query: &[(&str, &str)], text: Vec<u8>) -> Result<Answer> {
    if server(client).await? == Server::Rustfs {
        return ask(client, method, what, query, text).await;
    }
    let secret = client.creds().await?.secret;
    let body = super::blocking(move || sealed::seal(&secret, &text)).await?;
    ask(client, method, what, query, body).await
}

fn text(value: &Value) -> String {
    value.as_str().unwrap_or_default().to_owned()
}

/// Policies come as JSON or as a text with it.
fn policy_text(value: &Value) -> String {
    let value = value.as_str().and_then(|t| serde_json::from_str(t).ok()).unwrap_or_else(|| value.clone());
    serde_json::to_string_pretty(&value).unwrap_or_default() + "\n"
}

fn is_admin(policy: &str) -> bool {
    let policy: Value = serde_json::from_str(policy).unwrap_or_default();
    let rules = policy["Statement"].as_array().cloned().unwrap_or_default();
    let has = |effect: &str| rules.iter().any(|r| r["Effect"] == effect && (r["Action"] == "admin:*" || r["Action"].as_array().is_some_and(|a| a.iter().any(|a| a == "admin:*"))));
    has("Allow") && !has("Deny")
}

fn names(value: &Value) -> Vec<String> {
    let mut all: Vec<_> = value.as_str().unwrap_or_default().split(',').map(str::trim).filter(|n| !n.is_empty()).map(str::to_owned).collect();
    all.sort();
    all
}

fn list(value: &Value) -> Vec<String> {
    let mut all: Vec<_> = value.as_array().into_iter().flatten().filter_map(Value::as_str).map(str::to_owned).collect();
    all.sort();
    all
}

/// The year 9999. RustFS cannot take the end of a key away, only move it.
const NEVER: u64 = 253_370_764_800_000;

/// A server says "never" with no time, or with one long ago.
fn until(value: &Value) -> Option<u64> {
    value.as_str().and_then(time_of).filter(|at| (1..NEVER).contains(at))
}

fn time(at: u64) -> String {
    let t = stamp(at);
    format!("{}-{}-{}T{}:{}:{}Z", &t[..4], &t[4..6], &t[6..8], &t[9..11], &t[11..13], &t[13..15])
}

/// Who these keys are for the server, and what they may do.
#[derive(Clone, Debug, Serialize)]
pub struct Me {
    pub server: Server,
    /// May manage the server.
    pub admin: bool,
    /// The user, also when the key is one that it made.
    pub name: String,
    /// Each one takes away from the others: what the user may, and what its key may. None when the server does not tell the key.
    pub policies: Vec<String>,
}

pub async fn me(client: &Client) -> Result<Me> {
    let server = server(client).await?;
    let account = get(client, "accountinfo", &[]).await?;
    let name = text(either(&account, "AccountName", "account_name"));
    let mut policies = vec![policy_text(either(&account, "Policy", "policy"))];
    let key = client.creds().await?.key;
    if key != name {
        // The account is the one of its user. A key may do less.
        match get_sealed(client, "info-service-account", &[("accessKey", &key)]).await {
            Ok(own) => {
                let own = json_of(&own)?;
                if own["impliedPolicy"] != true {
                    policies.push(policy_text(&own["policy"]));
                }
            }
            // RustFS only tells it to keys that may do all that their user may.
            Err(Failure::Answer { status: 403, .. }) if server == Server::Rustfs => return Ok(Me { server, admin: false, name, policies: Vec::new() }),
            Err(e) => return Err(e),
        }
    }
    Ok(Me { server, admin: policies.iter().all(|p| is_admin(p)), name, policies })
}

#[derive(Debug, Serialize)]
pub struct Info {
    server: Server,
    pub version: String,
    region: String,
    pub admin: String,
    nodes: Vec<Node>,
    /// Drives of a set that may fail without losing files.
    spare: u64,
    files: u64,
    versions: u64,
    counted: Option<u64>,
}

#[derive(Debug, Serialize)]
struct Node {
    address: String,
    on: bool,
    uptime: u64,
    drives: Vec<Drive>,
}

#[derive(Debug, Serialize)]
struct Drive {
    path: String,
    state: &'static str,
    used: u64,
    total: u64,
}

fn number(value: &Value) -> u64 {
    value.as_u64().unwrap_or_default()
}

pub async fn info(client: &Client) -> Result<Info> {
    let server = server(client).await?;
    let usage = async { get(client, "datausageinfo", &[]).await.unwrap_or_default() };
    // In `info` RustFS says when it was built.
    let version = async { if server == Server::Rustfs { get(client, "version-check", &[]).await.unwrap_or_default() } else { Value::Null } };
    let (info, usage, version, me) = futures_util::join!(get(client, "info", &[]), usage, version, me(client));
    let info = info?;
    // RustFS has it all one step deeper.
    let info = info.get("info").unwrap_or(&info);
    let nodes: Vec<Node> = info["servers"].as_array().into_iter().flatten().map(|n| Node {
        address: text(&n["endpoint"]),
        on: n["state"] == "online",
        uptime: number(&n["uptime"]),
        drives: n["drives"].as_array().into_iter().flatten().map(|d| Drive {
            path: text(if d["path"].is_string() { &d["path"] } else { &d["endpoint"] }),
            state: if d["healing"] == true { "healing" } else if d["state"] == "ok" { "ok" } else { "offline" },
            used: number(&d["usedspace"]),
            total: number(&d["totalspace"]),
        }).collect(),
    }).collect();
    Ok(Info {
        server,
        version: text(version.get("current_version").unwrap_or(&info["servers"][0]["version"])),
        region: text(&info["region"]),
        admin: me?.name,
        nodes,
        spare: number(&info["backend"]["standardSCParity"]),
        files: number(either(&usage, "objectsCount", "objects_total_count")),
        versions: usage["bucketsUsageInfo"].as_object().into_iter().flatten().map(|(_, b)| number(&b["versionsCount"])).sum::<u64>() + number(&usage["versions_total_count"]),
        counted: until(&usage["lastUpdate"]).or_else(|| usage["last_update"]["secs_since_epoch"].as_u64().map(|at| at * 1000)),
    })
}

#[derive(Debug, Serialize)]
pub struct Use {
    pub name: String,
    files: u64,
    size: u64,
    pub quota: Option<u64>,
    versions: bool,
    public: bool,
}

pub async fn uses(client: &Client) -> Result<Vec<Use>> {
    let (all, account) = futures_util::join!(bucket::all(client), get(client, "accountinfo", &[]));
    let account = account?;
    let known: HashMap<_, _> = either(&account, "Buckets", "buckets").as_array().into_iter().flatten().map(|b| (text(&b["name"]), b.clone())).collect();
    let all = all?.into_iter().map(|b| {
        let known = known.get(&b.name).cloned();
        async move {
            // The server tells of a new bucket there only after some seconds.
            let (sizes, quota, versions) = match known {
                Some(b) => (b.clone(), b["details"]["quota"].clone(), b["details"]["versioning"] == true),
                None => (Value::Null, get(client, "get-bucket-quota", &[("bucket", &b.name)]).await.unwrap_or_default(), versioning(client, &b.name).await.is_ok_and(|v| v == "on")),
            };
            Use {
                public: bucket::public(client, &b.name).await == "public",
                files: number(&sizes["objects"]),
                size: number(&sizes["size"]),
                // RustFS says only the number.
                quota: Some(number(&quota).max(number(&quota["size"])).max(number(&quota["quota"]))).filter(|q| *q > 0),
                versions,
                name: b.name,
            }
        }
    });
    Ok(stream::iter(all.collect::<Vec<_>>()).buffered(8).collect().await)
}

pub async fn set_quota(client: &Client, bucket: &str, quota: Option<u64>) -> Result<()> {
    let size = quota.unwrap_or_default();
    let body = json!({ "quota": size, "size": size, "rate": 0, "requests": 0, "quotatype": if size > 0 || server(client).await? == Server::Rustfs { "hard" } else { "" } });
    ask(client, Method::PUT, "set-bucket-quota", &[("bucket", bucket)], body.to_string().into_bytes()).await.map(drop)
}

#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct User {
    pub name: String,
    pub on: bool,
    pub policies: Vec<String>,
    pub groups: Vec<String>,
}

pub async fn users(client: &Client) -> Result<Vec<User>> {
    let all = json_of(&get_sealed(client, "list-users", &[]).await?)?;
    let user = |(name, u): (&String, &Value)| User { name: name.clone(), on: u["status"] == "enabled", policies: names(&u["policyName"]), groups: list(&u["memberOf"]) };
    let mut all: Vec<_> = all.as_object().into_iter().flatten().map(user).collect();
    all.sort_by(|a, b| a.name.cmp(&b.name));
    Ok(all)
}

async fn user(client: &Client, name: &str) -> Result<User> {
    users(client).await?.into_iter().find(|u| u.name == name).ok_or_else(|| format!("There is no user {name} any more.").into())
}

/// Before anything is taken away, what is new is given.
async fn set_policies(client: &Client, who: &str, name: &str, had: &[String], want: &[String]) -> Result<()> {
    let differ = |a: &[String], b: &[String]| a.iter().filter(|p| !b.contains(p)).cloned().collect::<Vec<_>>();
    for (what, policies) in [("attach", differ(want, had)), ("detach", differ(had, want))] {
        if !policies.is_empty() {
            let body = json!({ "policies": policies, who: name }).to_string().into_bytes();
            put_sealed(client, Method::POST, &format!("idp/builtin/policy/{what}"), &[], body).await?;
        }
    }
    Ok(())
}

async fn members(client: &Client, group: &str, members: &[String], remove: bool) -> Result<()> {
    let body = json!({ "group": group, "members": members, "groupStatus": "enabled", "isRemove": remove });
    ask(client, Method::PUT, "update-group-members", &[], body.to_string().into_bytes()).await.map(drop)
}

fn status(on: bool) -> &'static str {
    if on { "enabled" } else { "disabled" }
}

async fn set_secret(client: &Client, name: &str, secret: &str, on: bool) -> Result<()> {
    let body = json!({ "secretKey": secret, "status": status(on) }).to_string().into_bytes();
    put_sealed(client, Method::PUT, "add-user", &[("accessKey", name)], body).await.map(drop)
}

pub async fn add_user(client: &Client, name: &str, secret: &str, policies: &[String]) -> Result<()> {
    // The server would give the one that is there another password.
    if users(client).await?.iter().any(|u| u.name == name) || me(client).await?.name == name {
        return Err(format!("There is a user {name} already.").into());
    }
    set_secret(client, name, secret, true).await?;
    set_policies(client, "user", name, &[], policies).await.map_err(|e| e.about("The user is there, but may do nothing yet"))
}

#[derive(Default, Deserialize)]
#[serde(default)]
pub struct UserPart {
    pub on: Option<bool>,
    pub secret: Option<String>,
    pub policies: Option<Vec<String>>,
    pub groups: Option<Vec<String>>,
}

pub async fn set_user(client: &Client, name: &str, part: UserPart) -> Result<()> {
    let old = user(client, name).await?;
    if let Some(on) = part.on {
        ask(client, Method::PUT, "set-user-status", &[("accessKey", name), ("status", status(on))], Vec::new()).await?;
    }
    if let Some(secret) = part.secret {
        set_secret(client, name, &secret, part.on.unwrap_or(old.on)).await?;
    }
    if let Some(policies) = part.policies {
        set_policies(client, "user", name, &old.policies, &policies).await?;
    }
    if let Some(groups) = part.groups {
        let me = [name.to_owned()];
        for group in groups.iter().filter(|g| !old.groups.contains(g)) {
            members(client, group, &me, false).await?;
        }
        for group in old.groups.iter().filter(|g| !groups.contains(g)) {
            members(client, group, &me, true).await?;
        }
    }
    Ok(())
}

pub async fn remove_user(client: &Client, name: &str) -> Result<()> {
    ask(client, Method::DELETE, "remove-user", &[("accessKey", name)], Vec::new()).await.map(drop)
}

#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct Group {
    pub name: String,
    pub on: bool,
    pub policies: Vec<String>,
    pub members: Vec<String>,
}

async fn group(client: &Client, name: String) -> Result<Group> {
    let g = get(client, "group", &[("group", &name)]).await?;
    Ok(Group { on: g["status"] == "enabled", policies: names(&g["policy"]), members: list(&g["members"]), name })
}

pub async fn groups(client: &Client) -> Result<Vec<Group>> {
    let all = list(&get(client, "groups", &[]).await?);
    let all = all.into_iter().map(|name| group(client, name)).collect::<Vec<_>>();
    stream::iter(all).buffered(8).collect::<Vec<_>>().await.into_iter().collect()
}

#[derive(Default, Deserialize)]
#[serde(default)]
pub struct GroupPart {
    pub on: Option<bool>,
    pub policies: Option<Vec<String>>,
    pub members: Option<Vec<String>>,
}

/// Makes it when there is none.
pub async fn set_group(client: &Client, name: &str, part: GroupPart) -> Result<()> {
    if !list(&get(client, "groups", &[]).await?).iter().any(|g| g == name) {
        members(client, name, &[], false).await?;
    }
    let old = group(client, name.to_owned()).await?;
    if let Some(want) = part.members {
        for (all, other, remove) in [(&want, &old.members, false), (&old.members, &want, true)] {
            let some: Vec<_> = all.iter().filter(|m| !other.contains(m)).cloned().collect();
            if !some.is_empty() {
                members(client, name, &some, remove).await?;
            }
        }
    }
    if let Some(policies) = part.policies {
        set_policies(client, "group", name, &old.policies, &policies).await?;
    }
    if let Some(on) = part.on.filter(|on| *on != old.on) {
        ask(client, Method::PUT, "set-group-status", &[("group", name), ("status", status(on))], Vec::new()).await?;
    }
    Ok(())
}

pub async fn remove_group(client: &Client, name: &str) -> Result<()> {
    let old = group(client, name.to_owned()).await?;
    if !old.members.is_empty() {
        members(client, name, &old.members, true).await?;
    }
    // One without members goes when nobody is taken out of it.
    members(client, name, &[], true).await
}

/// An access key. It does what its user does, or less.
#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct Key {
    pub id: String,
    pub user: String,
    pub name: String,
    pub about: String,
    pub on: bool,
    pub until: Option<u64>,
    /// Its own policy. None is all that its user may.
    pub policy: Option<String>,
}

async fn key(client: &Client, id: String) -> Result<Key> {
    let k = json_of(&get_sealed(client, "info-service-account", &[("accessKey", &id)]).await?)?;
    Ok(Key {
        id,
        user: text(&k["parentUser"]),
        name: text(&k["name"]).trim().to_owned(),
        about: text(&k["description"]).trim().to_owned(),
        on: k["accountStatus"] == "on" || k["accountStatus"] == "enabled",
        until: until(&k["expiration"]),
        policy: (k["impliedPolicy"] != true).then(|| policy_text(&k["policy"])),
    })
}

pub async fn keys(client: &Client) -> Result<Vec<Key>> {
    let ids = |of: &Value, name: &str| of[name].as_array().into_iter().flatten().map(|k| text(&k["accessKey"])).collect::<Vec<_>>();
    let mut all = Vec::new();
    match get_sealed(client, "list-access-keys-bulk", &[("listType", "svcacc-only"), ("all", "true")]).await {
        Ok(bytes) => all.extend(json_of(&bytes)?.as_object().into_iter().flatten().flat_map(|(_, of)| ids(of, "serviceAccounts"))),
        // Servers from before 2024 tell those of one user at a time.
        Err(Failure::Answer { code, .. }) if code != "AccessDenied" => {
            let mut people: Vec<_> = users(client).await?.into_iter().map(|u| u.name).collect();
            people.push(me(client).await?.name);
            for user in people {
                all.extend(ids(&json_of(&get_sealed(client, "list-service-accounts", &[("user", &user)]).await?)?, "accounts"));
            }
        }
        Err(e) => return Err(e),
    }
    let all = all.into_iter().map(|id| key(client, id)).collect::<Vec<_>>();
    let mut all: Vec<Key> = stream::iter(all).buffered(AT_ONCE).collect::<Vec<_>>().await.into_iter().collect::<Result<_>>()?;
    all.sort_by_key(|k| (k.name.to_lowercase(), k.id.clone()));
    Ok(all)
}

#[derive(Deserialize)]
pub struct NewKey {
    pub user: String,
    pub name: String,
    pub about: String,
    pub until: Option<u64>,
    pub policy: Option<String>,
}

#[derive(Debug, Serialize)]
pub struct Made {
    pub id: String,
    pub secret: String,
}

fn parsed(policy: &str) -> Result<Value> {
    serde_json::from_str(policy).map_err(|e| format!("The permission is not JSON. {e}").into())
}

pub async fn add_key(client: &Client, new: NewKey) -> Result<Made> {
    let mut body = json!({ "targetUser": new.user, "name": new.name, "description": new.about });
    if let Some(policy) = &new.policy {
        body["policy"] = parsed(policy)?;
    }
    if let Some(at) = new.until {
        body["expiration"] = time(at).into();
    }
    let answer = put_sealed(client, Method::PUT, "add-service-account", &[], body.to_string().into_bytes()).await?;
    let made = json_of(&unseal(client, answer).await?)?;
    Ok(Made { id: text(&made["credentials"]["accessKey"]), secret: text(&made["credentials"]["secretKey"]) })
}

/// Of `until` and `policy`, null means none, and what is not there stays.
#[derive(Default, Deserialize)]
#[serde(default)]
pub struct KeyPart {
    pub on: Option<bool>,
    #[serde(deserialize_with = "some")]
    pub until: Option<Option<u64>>,
    #[serde(deserialize_with = "some")]
    pub policy: Option<Option<String>>,
    pub about: Option<String>,
}

fn some<'de, D: serde::Deserializer<'de>, T: Deserialize<'de>>(from: D) -> std::result::Result<Option<Option<T>>, D::Error> {
    Option::deserialize(from).map(Some)
}

pub async fn set_key(client: &Client, id: &str, part: KeyPart) -> Result<()> {
    let old = key(client, id.to_owned()).await?;
    let rustfs = server(client).await? == Server::Rustfs;
    let mut body = json!({});
    // A change without the policy takes it away, and then the key may do all that its user may. So it always goes along.
    if let Some(policy) = part.policy.unwrap_or(old.policy) {
        body["newPolicy"] = parsed(&policy)?;
    } else if rustfs {
        // There the old one stays until an empty one comes.
        body["newPolicy"] = json!({});
    }
    if let Some(on) = part.on {
        body["newStatus"] = if on { "on" } else { "off" }.into();
    }
    if let Some(until) = part.until {
        body["newExpiration"] = time(until.unwrap_or(if rustfs { NEVER } else { 0 })).into();
    }
    if let Some(about) = part.about {
        // An empty one would leave the old one.
        body["newDescription"] = if about.is_empty() { " ".into() } else { about.into() };
    }
    put_sealed(client, Method::POST, "update-service-account", &[("accessKey", id)], body.to_string().into_bytes()).await.map(drop)
}

pub async fn remove_key(client: &Client, id: &str) -> Result<()> {
    ask(client, Method::DELETE, "delete-service-account", &[("accessKey", id)], Vec::new()).await.map(drop)
}

#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct Policy {
    pub name: String,
    pub text: String,
    /// It comes with the server.
    pub own: bool,
}

pub async fn policies(client: &Client) -> Result<Vec<Policy>> {
    let all = get(client, "list-canned-policies", &[]).await?;
    let mut all: Vec<_> = all.as_object().into_iter().flatten().map(|(name, p)| Policy { name: name.clone(), text: policy_text(p), own: BUILT_IN.contains(&name.as_str()) }).collect();
    all.sort_by_key(|p| (p.own, p.name.to_lowercase()));
    Ok(all)
}

pub async fn set_policy(client: &Client, name: &str, policy: &str) -> Result<()> {
    ask(client, Method::PUT, "add-canned-policy", &[("name", name)], parsed(policy)?.to_string().into_bytes()).await.map(drop)
}

pub async fn remove_policy(client: &Client, name: &str) -> Result<()> {
    ask(client, Method::DELETE, "remove-canned-policy", &[("name", name)], Vec::new()).await.map(drop)
}

#[derive(Debug, Serialize)]
pub struct Section {
    /// With the name of its target, as `notify_webhook:shop`.
    pub id: String,
    about: String,
    pub settings: Vec<Setting>,
}

#[derive(Debug, Serialize)]
pub struct Setting {
    pub key: String,
    pub value: String,
    about: String,
    /// The variable of the server that sets it, so it cannot change here.
    env: Option<String>,
    secret: bool,
}

/// `name="a value" other=1`, as the server writes its settings. Quotes inside a value come as they are.
fn pairs(line: &str) -> Vec<(String, String)> {
    let (mut all, mut rest) = (Vec::new(), line.trim());
    while let Some((name, after)) = rest.split_once('=') {
        let (value, left) = match after.strip_prefix('"') {
            // The last quote before the next name.
            Some(quoted) => {
                let end = quoted.match_indices('"').map(|(i, _)| i).find(|i| quoted[i + 1..].trim_start().is_empty() || (quoted[i + 1..].starts_with(' ') && quoted[i + 1..].trim_start().split_once('=').is_some_and(|(n, _)| !n.contains([' ', '"']))));
                let end = end.unwrap_or(quoted.len());
                (&quoted[..end], quoted.get(end + 1..).unwrap_or_default())
            }
            None => after.split_once(' ').unwrap_or((after, "")),
        };
        all.push((name.trim().to_owned(), value.to_owned()));
        rest = left.trim_start();
    }
    all
}

/// Lines of `section name=value`. Those that are off come as comments, and so do the variables, before their section.
fn sections(text: &str) -> Vec<(String, Vec<(String, String)>, HashMap<String, String>)> {
    let (mut all, mut vars) = (Vec::new(), HashMap::new());
    for line in text.lines() {
        let line = line.trim_start_matches(['#', ' ']).trim();
        if let Some((name, value)) = line.split_once('=').filter(|(name, _)| name.starts_with("MINIO_") && !name.contains(' ')) {
            vars.insert(name.to_owned(), value.to_owned());
        } else if let Some((id, rest)) = line.split_once(' ') {
            all.push((id.to_owned(), pairs(rest), std::mem::take(&mut vars)));
        } else if !line.is_empty() {
            all.push((line.to_owned(), Vec::new(), std::mem::take(&mut vars)));
        }
    }
    all
}

pub async fn config(client: &Client) -> Result<Vec<Section>> {
    let (all, about) = futures_util::join!(get_sealed(client, "config", &[]), get(client, "help-config-kv", &[("subSys", ""), ("key", "")]));
    let texts = |help: &Value| help["keysHelp"].as_array().into_iter().flatten().map(|h| (text(&h["key"]), text(&h["description"]))).collect::<BTreeMap<_, _>>();
    let about = texts(&about?);
    let found = sections(&String::from_utf8_lossy(&all?));
    let one = |(id, values, vars): (String, Vec<(String, String)>, HashMap<String, String>)| {
        let of = id.split(':').next().unwrap_or_default().to_owned();
        let line = about.get(&of).cloned().unwrap_or_default();
        async move {
            let help = texts(&get(client, "help-config-kv", &[("subSys", &of), ("key", "")]).await.unwrap_or_default());
            let mut names: Vec<_> = values.iter().map(|(k, _)| k.clone()).collect();
            names.extend(help.keys().filter(|k| !values.iter().any(|(name, _)| name == *k)).cloned());
            let settings = names.into_iter().filter(|k| k != "comment").map(|key| {
                let var = format!("MINIO_{}_{}", of, key).to_uppercase();
                let env = vars.iter().find(|(name, _)| **name == var || name.starts_with(&format!("{var}_")));
                let value = env.map(|(_, v)| v.clone()).or_else(|| values.iter().find(|(k, _)| *k == key).map(|(_, v)| v.clone())).unwrap_or_default();
                Setting { secret: ["secret", "password", "token", "license", "api_key"].iter().any(|s| key.contains(s)), about: help.get(&key).cloned().unwrap_or_default(), env: env.map(|(name, _)| name.clone()), key, value }
            }).collect();
            Section { id, about: line, settings }
        }
    };
    Ok(stream::iter(found.into_iter().map(one).collect::<Vec<_>>()).buffered(8).collect().await)
}

/// True when the server has to start again to use them.
pub async fn set_config(client: &Client, section: &str, values: &BTreeMap<String, String>) -> Result<bool> {
    let mut line = section.to_owned();
    for (name, value) in values {
        if value.contains(['\n', '\r']) {
            return Err(format!("{name} has to be one line.").into());
        }
        // The server has no way to write one inside a value: it would end there.
        if value.contains('"') {
            return Err(format!("{name} cannot have a double quote.").into());
        }
        line += &format!(" {name}=\"{value}\"");
    }
    let answer = put_sealed(client, Method::PUT, "set-config-kv", &[], line.into_bytes()).await?;
    Ok(answer.header("x-minio-config-applied") != "true")
}

pub async fn restart(client: &Client) -> Result<()> {
    if server(client).await? == Server::Rustfs {
        // It would stop, and wait for whatever started it.
        return Err("RustFS cannot start itself again. Restart it where it runs.".into());
    }
    ask(client, Method::POST, "service", &[("action", "restart"), ("type", "2")], Vec::new()).await?;
    let began = Instant::now();
    while began.elapsed() < Duration::from_secs(90) {
        tokio::time::sleep(Duration::from_millis(700)).await;
        let flow = Flow::default();
        let look = tokio::time::timeout(Duration::from_secs(3), client.send(Ask::get("", "minio/admin/v3/info"), &flow)).await;
        let Ok(Ok(answer)) = look else { continue };
        let info = json_of(&answer.body)?;
        if info["servers"].as_array().is_some_and(|all| all.iter().all(|n| number(&n["uptime"]) <= began.elapsed().as_secs() + 1)) {
            return Ok(());
        }
    }
    Err("The server was told to restart, and has not answered in 90 seconds.".into())
}

/// Servers write these names in one way or the other.
fn either<'a>(value: &'a Value, one: &str, other: &str) -> &'a Value {
    value.get(one).unwrap_or(&value[other])
}

#[derive(Debug, Default, Serialize)]
pub struct Healed {
    pub looked: u64,
    pub healed: u64,
}

pub async fn heal(client: &Client, flow: &Flow) -> Result<Healed> {
    // 1 looks whether each part is there.
    let how = json!({ "recursive": true, "dryRun": false, "remove": false, "recreate": false, "scanMode": 1, "updateParity": false, "nolock": false });
    let start = match ask(client, Method::POST, "heal/", &[], how.to_string().into_bytes()).await {
        Err(Failure::Answer { status: 501, .. }) => return Err("This server has one drive, so there is nothing to repair files from.".into()),
        start => json_of(&start?.body)?,
    };
    let token = text(&start["clientToken"]);
    let mut done = Healed::default();
    loop {
        let now = json_of(&ask(client, Method::POST, "heal/", &[("clientToken", &token)], Vec::new()).await?.body)?;
        for item in either(&now, "Items", "items").as_array().into_iter().flatten().filter(|i| i["type"] == "object") {
            done.looked += 1;
            let bad = |when: &str| item[when]["drives"].as_array().into_iter().flatten().filter(|d| d["state"] != "ok").count();
            done.healed += u64::from(bad("after") < bad("before"));
        }
        match either(&now, "Summary", "summary").as_str().unwrap_or_default() {
            "finished" => return Ok(done),
            "stopped" => return Err(format!("The server stopped looking. {}", text(either(&now, "FailureDetail", "detail"))).into()),
            "" => return Err("The server did not say how it goes.".into()),
            _ if flow.stop.load(Relaxed) => return Err(Failure::Cancelled),
            _ => tokio::time::sleep(Duration::from_millis(500)).await,
        }
    }
}

pub async fn export(client: &Client) -> Result<Vec<u8>> {
    Ok(ask(client, Method::GET, "export-iam", &[], Vec::new()).await?.body)
}

pub async fn import(client: &Client, zip: Vec<u8>) -> Result<()> {
    ask(client, Method::PUT, "import-iam", &[], zip).await.map(drop)
}

/// Other storage where the server puts files that are rarely used.
#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct Tier {
    pub name: String,
    pub kind: String,
    pub address: String,
    pub bucket: String,
    #[serde(default)]
    files: u64,
    #[serde(default)]
    size: u64,
}

pub async fn tiers(client: &Client) -> Result<Vec<Tier>> {
    let (all, stats) = futures_util::join!(get(client, "tier", &[]), get(client, "tier-stats", &[]));
    let stats = stats.unwrap_or_default();
    let tier = |t: &Value| {
        let kind = text(&t["Type"]);
        let own = t.as_object().and_then(|t| t.iter().find(|(name, _)| name.eq_ignore_ascii_case(&kind))).map(|(_, v)| v.clone()).unwrap_or_default();
        let used = stats.as_array().into_iter().flatten().find(|s| s["Name"] == t["Name"]).map(|s| s["Stats"].clone()).unwrap_or_default();
        Tier { name: text(&t["Name"]), kind, address: text(&own["Endpoint"]), bucket: text(&own["Bucket"]), files: number(&used["numObjects"]), size: number(&used["totalSize"]) }
    };
    Ok(all?.as_array().into_iter().flatten().map(tier).collect())
}

pub async fn add_tier(client: &Client, tier: Tier, key: &str, secret: &str) -> Result<()> {
    let own = json!({ "Endpoint": tier.address, "AccessKey": key, "SecretKey": secret, "Bucket": tier.bucket });
    let (kind, field) = if tier.kind == "minio" { ("minio", "MinIO") } else { ("s3", "S3") };
    let body = json!({ "Version": "v1", "Type": kind, "Name": tier.name, field: own });
    put_sealed(client, Method::PUT, "tier", &[], body.to_string().into_bytes()).await.map(drop)
}

pub async fn remove_tier(client: &Client, name: &str) -> Result<()> {
    ask(client, Method::DELETE, &format!("tier/{name}"), &[], Vec::new()).await.map(drop)
}

/// A request that somebody made to the server.
#[derive(Clone, Debug, Serialize)]
pub struct Call {
    at: u64,
    pub what: String,
    pub path: String,
    pub status: u64,
    ms: f64,
    bytes: u64,
    from: String,
}

fn call(t: &Value) -> Call {
    let http = &t["http"];
    let count = &http["stats"];
    Call {
        at: t["time"].as_str().and_then(time_of).unwrap_or_else(now),
        what: text(&t["funcname"]).trim_start_matches("s3.").to_owned(),
        path: text(&t["path"]),
        status: number(&http["response"]["statuscode"]),
        ms: t["dur"].as_f64().unwrap_or_default() / 1e6,
        bytes: number(&count["inputBytes"]).max(number(&count["outputBytes"])),
        from: text(&http["request"]["client"]),
    }
}

/// Tells the requests of the server as they come, some at a time, until it is stopped. A server that restarts or drops the
/// line is asked again.
pub async fn watch(client: &Client, flow: &Flow, tell: impl Fn(Vec<Call>)) -> Result<()> {
    let ask = || Ask::get("", "minio/admin/v3/trace").query("s3", true);
    let mut answer = client.open(ask(), flow).await?;
    let mut tries = 0;
    while !flow.stop.load(Relaxed) {
        if listen(&mut answer, flow, &tell).await {
            tries = 0;
        }
        while !flow.stop.load(Relaxed) {
            tokio::time::sleep(Duration::from_millis(500)).await;
            match client.open(ask(), flow).await {
                Ok(again) => {
                    answer = again;
                    break;
                }
                Err(e) if tries >= 20 => return Err(e),
                Err(_) => tries += 1,
            }
        }
    }
    Ok(())
}

/// Until the line drops, or it is stopped. Whether anything came.
async fn listen(answer: &mut reqwest::Response, flow: &Flow, tell: impl Fn(Vec<Call>)) -> bool {
    let (mut left, mut calls, mut told, mut came) = (Vec::new(), Vec::new(), Instant::now(), false);
    while !flow.stop.load(Relaxed) {
        // A space comes each second, when nothing else does.
        if let Ok(piece) = tokio::time::timeout(Duration::from_millis(200), answer.chunk()).await {
            let Ok(Some(piece)) = piece else { break };
            came = true;
            left.extend_from_slice(&piece);
            let mut read = serde_json::Deserializer::from_slice(&left).into_iter::<Value>();
            while let Some(Ok(t)) = read.next() {
                calls.push(call(&t));
            }
            let end = read.byte_offset();
            left.drain(..end);
        }
        if !calls.is_empty() && told.elapsed() > Duration::from_millis(250) {
            tell(std::mem::take(&mut calls));
            told = Instant::now();
        }
    }
    if !calls.is_empty() {
        tell(calls);
    }
    came
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_settings() {
        let text = "# MINIO_API_ROOT_ACCESS=on\n# api requests_max=0 cors_allow_origin=*\nnotify_webhook:shop endpoint=\"http://a/b?c=d\" comment=\"say \"hi\" to a=b\" queue_limit=0\n# region name=\n";
        let all = sections(text);
        assert_eq!(all.iter().map(|(id, ..)| id.as_str()).collect::<Vec<_>>(), ["api", "notify_webhook:shop", "region"]);
        assert_eq!(all[0].2["MINIO_API_ROOT_ACCESS"], "on");
        assert_eq!(all[1].1[0], ("endpoint".into(), "http://a/b?c=d".into()));
        assert_eq!(all[1].1.last().unwrap(), &("queue_limit".into(), "0".into()));
        assert_eq!(all[2].1, [("name".to_owned(), String::new())]);
    }

    #[test]
    fn knows_an_admin() {
        assert!(is_admin(r#"{"Statement":[{"Effect":"Allow","Action":["admin:*"]},{"Effect":"Allow","Action":["s3:*"]}]}"#));
        assert!(!is_admin(r#"{"Statement":[{"Effect":"Allow","Action":["s3:*"]}]}"#) && !is_admin(""));
        assert_eq!(time(0), "1970-01-01T00:00:00Z");
        assert_eq!([time(0), time(NEVER), time(1000)].map(|t| until(&t.into())), [None, None, Some(1000)]);
    }
}

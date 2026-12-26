//! What a bucket is set to: who reads it, which sites may use it, what it keeps. Rules that Brisa does not show stay as
//! they are when the others change.

use super::{
    Failure, Result,
    client::{Ask, Client, Flow, time_of},
    files::{empty, versioning},
    store::Kind,
    xml::{Node, tag},
};
use futures_util::{StreamExt, stream};
use reqwest::Method;
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};

/// The rule of ours in a policy.
const SID: &str = "BrisaPublicRead";

#[derive(Clone, Debug, Serialize)]
pub struct Bucket {
    pub name: String,
    pub region: String,
    pub created: u64,
}

/// What Brisa does not show travels along, and comes back when the rules are saved.
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
#[serde(default)]
pub struct Cors {
    origins: Vec<String>,
    methods: Vec<String>,
    headers: Option<Vec<String>>,
    expose: Vec<String>,
    age: String,
    id: String,
}

#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
#[serde(default)]
pub struct Expiry {
    prefix: String,
    days: u32,
    old: bool,
    id: String,
}

#[derive(Clone, Debug, Serialize)]
pub struct Unfinished {
    key: String,
    id: String,
    started: u64,
    size: u64,
}

/// A part that is `None` is one that this server does not have, or that these keys may not see.
#[derive(Debug, Serialize)]
pub struct Details {
    region: String,
    created: u64,
    versions: &'static str,
    public: &'static str,
    cors: Option<Vec<Cors>>,
    expiry: Option<Vec<Expiry>>,
    unfinished: Vec<Unfinished>,
}

#[derive(Debug, Default, Deserialize)]
#[serde(default)]
pub struct Part {
    versions: Option<String>,
    public: Option<String>,
    cors: Option<Vec<Cors>>,
    expiry: Option<Vec<Expiry>>,
}

pub async fn all(client: &Client) -> Result<Vec<Bucket>> {
    let flow = Flow::default();
    if !client.connection.buckets.is_empty() {
        // The keys may not list them.
        let all = client.connection.buckets.iter().map(|b| b.trim().to_owned()).filter(|b| !b.is_empty());
        let one = |name: String| {
            let flow = &flow;
            async move {
                match client.send(Ask::get(&name, "").query("list-type", 2).query("max-keys", 1), flow).await {
                    Ok(_) => Ok(Bucket { region: client.region(&name), name, created: 0 }),
                    // It may write and not list.
                    Err(Failure::Answer { code, .. }) if code == "AccessDenied" => Ok(Bucket { region: client.region(&name), name, created: 0 }),
                    Err(e) => Err(e.about(&name)),
                }
            }
        };
        return stream::iter(all.map(one).collect::<Vec<_>>()).buffered(8).collect::<Vec<_>>().await.into_iter().collect();
    }
    let (mut found, mut next) = (Vec::new(), String::new());
    loop {
        let mut ask = Ask::get("", "");
        if client.kind() == Kind::Aws {
            // Only with this does it say their regions.
            ask = ask.query("max-buckets", 1000);
        }
        if !next.is_empty() {
            ask = ask.query("continuation-token", &next);
        }
        let answer = client.send(ask, &flow).await.map_err(|e| match e {
            Failure::Answer { status, code, .. } if code == "AccessDenied" => Failure::Answer { status, code, message: "These keys may not list the buckets. If they are for some of them, name those in the settings of the connection.".into() },
            e => e,
        })?.xml()?;
        for b in answer.get("Buckets").into_iter().flat_map(|b| b.all("Bucket")) {
            let name = b.text("Name").to_owned();
            client.set_region(&name, b.text("BucketRegion"));
            let created = time_of(b.text("CreationDate")).unwrap_or_default();
            client.created.lock().unwrap().insert(name.clone(), created);
            found.push(Bucket { region: client.region(&name), name, created });
        }
        next = answer.text("ContinuationToken").to_owned();
        if next.is_empty() {
            return Ok(found);
        }
    }
}

pub async fn create(client: &Client, name: &str, region: &str, versions: bool) -> Result<()> {
    let flow = Flow::default();
    let mut ask = Ask::new(Method::PUT, name, "");
    if client.kind() == Kind::Aws {
        client.set_region(name, region);
        if region != "us-east-1" {
            ask = ask.xml(format!("<CreateBucketConfiguration>{}</CreateBucketConfiguration>", tag("LocationConstraint", region)));
        }
    }
    client.send(ask, &flow).await.map_err(|e| match e {
        Failure::Answer { status, code, .. } if code == "AccessDenied" => Failure::Answer { status, code, message: "These keys may not make buckets. Use those of the server’s admin, or ask them to allow it.".into() },
        e => e,
    })?;
    if versions {
        set_versions(client, name, true).await.map_err(|e| e.about("The bucket is there, but keeps no old versions"))?;
    }
    Ok(())
}

async fn set_versions(client: &Client, bucket: &str, on: bool) -> Result<()> {
    let text = format!("<VersioningConfiguration xmlns=\"http://s3.amazonaws.com/doc/2006-03-01/\">{}</VersioningConfiguration>", tag("Status", if on { "Enabled" } else { "Suspended" }));
    client.send(Ask::new(Method::PUT, bucket, "").query("versioning", "").xml(text), &Flow::default()).await.map(drop)
}

pub async fn remove(client: &Client, bucket: &str) -> Result<()> {
    empty(client, bucket).await?;
    let left: Vec<_> = unfinished(client, bucket, false).await.unwrap_or_default().into_iter().map(|u| u.id).collect();
    abort(client, bucket, &left).await?;
    client.send(Ask::new(Method::DELETE, bucket, ""), &Flow::default()).await.map(drop)
}

/// A setting that a bucket may not have. `None` when there is none.
async fn setting(client: &Client, bucket: &str, what: &str) -> Result<Option<Vec<u8>>> {
    match client.send(Ask::get(bucket, "").query(what, ""), &Flow::default()).await {
        Ok(answer) => Ok(Some(answer.body)),
        Err(Failure::Answer { status: 404, code, .. }) if code != "NoSuchBucket" => Ok(None),
        Err(e) => Err(e),
    }
}

async fn setting_xml(client: &Client, bucket: &str, what: &str) -> Result<Option<Node>> {
    let Some(body) = setting(client, bucket, what).await? else { return Ok(None) };
    Ok(Some(Node::parse(&String::from_utf8_lossy(&body)).map_err(|e| format!("The server did not answer as S3 does. {e}"))?))
}

async fn policy(client: &Client, bucket: &str) -> Result<Value> {
    let text = setting(client, bucket, "policy").await?.unwrap_or_default();
    Ok(serde_json::from_slice(&text).unwrap_or_else(|_| json!({ "Version": "2012-10-17", "Statement": [] })))
}

fn texts(value: &Value) -> Vec<&str> {
    match value {
        Value::Array(all) => all.iter().filter_map(Value::as_str).collect(),
        one => one.as_str().into_iter().collect(),
    }
}

/// Lets anyone read, and nothing else.
fn only_reads(rule: &Value) -> bool {
    let anyone = texts(&rule["Principal"]).contains(&"*") || texts(&rule["Principal"]["AWS"]).contains(&"*");
    let actions = texts(&rule["Action"]);
    let reads = ["s3:GetObject", "s3:GetObjectVersion", "s3:GetBucketLocation", "s3:ListBucket"];
    rule["Effect"] == "Allow" && anyone && rule.get("Condition").is_none() && !actions.is_empty() && actions.iter().all(|a| reads.contains(a))
}

/// Lets anyone read all files, whatever else it lets them do.
fn is_open(rule: &Value, bucket: &str) -> bool {
    let anyone = texts(&rule["Principal"]).contains(&"*") || texts(&rule["Principal"]["AWS"]).contains(&"*");
    let whole = format!("arn:aws:s3:::{bucket}/*");
    let covers = texts(&rule["Resource"]).iter().any(|r| *r == whole || *r == "*" || *r == "arn:aws:s3:::*" || *r == format!("arn:aws:s3:::{bucket}*"));
    rule["Effect"] == "Allow" && anyone && rule.get("Condition").is_none() && covers && texts(&rule["Action"]).iter().any(|a| ["*", "s3:*", "s3:Get*", "s3:GetObject"].contains(a))
}

fn rules(policy: &Value) -> Vec<Value> {
    match &policy["Statement"] {
        Value::Array(all) => all.clone(),
        Value::Null => Vec::new(),
        one => vec![one.clone()],
    }
}

pub async fn public(client: &Client, bucket: &str) -> &'static str {
    if client.kind() == Kind::R2 {
        return "elsewhere";
    }
    let Ok(policy) = policy(client, bucket).await else { return "elsewhere" };
    if !rules(&policy).iter().any(|r| is_open(r, bucket)) {
        return "private";
    }
    // On AWS this wins over the policy.
    let blocked = client.kind() == Kind::Aws && setting_xml(client, bucket, "publicAccessBlock").await.ok().flatten().is_some_and(|b| b.text("RestrictPublicBuckets") == "true");
    if blocked { "private" } else { "public" }
}

async fn set_public(client: &Client, bucket: &str, on: bool) -> Result<()> {
    let flow = Flow::default();
    let mut policy = policy(client, bucket).await?;
    let mut all = rules(&policy);
    all.retain(|r| r["Sid"] != SID && (on || !only_reads(r)));
    if let Some(other) = all.iter().find(|r| !on && is_open(r, bucket)) {
        let name = other["Sid"].as_str().filter(|s| !s.is_empty()).unwrap_or("a rule without a name");
        return Err(format!("The policy of the bucket lets anyone do more than read, in {name}. Change it where it was made.").into());
    }
    if on {
        if client.kind() == Kind::Aws && let Some(block) = setting_xml(client, bucket, "publicAccessBlock").await? {
            // The two about policies. The ones about single files stay.
            let flags: String = ["BlockPublicAcls", "IgnorePublicAcls"].map(|f| tag(f, block.text(f) == "true")).concat() + &["BlockPublicPolicy", "RestrictPublicBuckets"].map(|f| tag(f, false)).concat();
            let ask = Ask::new(Method::PUT, bucket, "").query("publicAccessBlock", "").xml(format!("<PublicAccessBlockConfiguration>{flags}</PublicAccessBlockConfiguration>"));
            client.send(ask, &flow).await?;
        }
        all.push(json!({ "Sid": SID, "Effect": "Allow", "Principal": "*", "Action": "s3:GetObject", "Resource": format!("arn:aws:s3:::{bucket}/*") }));
    }
    if all.is_empty() {
        return client.send(Ask::new(Method::DELETE, bucket, "").query("policy", ""), &flow).await.map(drop);
    }
    policy["Statement"] = all.into();
    let ask = Ask::new(Method::PUT, bucket, "").query("policy", "").header("content-type", "application/json");
    client.send(ask.body(super::client::Body::Bytes(policy.to_string().into_bytes())), &flow).await.map(drop)
}

fn cors_of(node: &Node) -> Vec<Cors> {
    node.all("CORSRule").map(|r| Cors { origins: r.texts("AllowedOrigin"), methods: r.texts("AllowedMethod"), headers: Some(r.texts("AllowedHeader")), expose: r.texts("ExposeHeader"), age: r.text("MaxAgeSeconds").into(), id: r.text("ID").into() }).collect()
}

fn cors_text(rules: &[Cors]) -> String {
    let some = |name: &str, all: &[String]| all.iter().map(|t| tag(name, t)).collect::<String>();
    let one = |name: &str, text: &str| if text.is_empty() { String::new() } else { tag(name, text) };
    let any = ["*".to_owned()];
    let all: String = rules.iter().map(|r| format!("<CORSRule>{}{}{}{}{}{}</CORSRule>", one("ID", &r.id), some("AllowedOrigin", &r.origins), some("AllowedMethod", &r.methods), some("AllowedHeader", r.headers.as_deref().unwrap_or(&any)), some("ExposeHeader", &r.expose), one("MaxAgeSeconds", &r.age))).collect();
    format!("<CORSConfiguration>{all}</CORSConfiguration>")
}

/// A rule that Brisa shows whole: files, or old versions, go after some days.
fn expiry_of(rule: &Node) -> Option<Expiry> {
    if rule.text("Status") != "Enabled" || rule.inside.iter().any(|n| !["ID", "Status", "Filter", "Prefix", "Expiration", "NoncurrentVersionExpiration"].contains(&n.name.as_str())) {
        return None;
    }
    let filter = rule.get("Filter");
    if filter.is_some_and(|f| f.inside.iter().any(|n| n.name != "Prefix")) {
        return None;
    }
    let prefix = filter.and_then(|f| f.get("Prefix")).or(rule.get("Prefix")).map_or(String::new(), |p| p.text.clone());
    let (old, action, name) = match (rule.get("Expiration"), rule.get("NoncurrentVersionExpiration")) {
        (Some(action), None) => (false, action, "Days"),
        (None, Some(action)) => (true, action, "NoncurrentDays"),
        _ => return None,
    };
    if action.inside.iter().any(|n| n.name != name && !(n.name == "ExpiredObjectDeleteMarker" && n.text == "false") && !n.text.is_empty()) {
        return None;
    }
    Some(Expiry { prefix, days: action.text(name).parse().ok()?, old, id: rule.text("ID").into() })
}

fn expiry_text(rule: &Expiry, n: usize) -> String {
    let id = if rule.id.is_empty() { format!("brisa-{:x}-{n}", super::client::now()) } else { rule.id.clone() };
    let action = if rule.old { format!("<NoncurrentVersionExpiration>{}</NoncurrentVersionExpiration>", tag("NoncurrentDays", rule.days)) } else { format!("<Expiration>{}</Expiration>", tag("Days", rule.days)) };
    format!("<Rule>{}<Filter>{}</Filter>{}{action}</Rule>", tag("ID", id), tag("Prefix", &rule.prefix), tag("Status", "Enabled"))
}

async fn unfinished(client: &Client, bucket: &str, sizes: bool) -> Result<Vec<Unfinished>> {
    let flow = Flow::default();
    let (mut found, mut next) = (Vec::new(), None::<(String, String)>);
    loop {
        let mut ask = Ask::get(bucket, "").query("uploads", "");
        if let Some((key, id)) = &next {
            ask = ask.query("key-marker", key).query("upload-id-marker", id);
        }
        let answer = client.send(ask, &flow).await?.xml()?;
        found.extend(answer.all("Upload").map(|u| Unfinished { key: u.text("Key").into(), id: u.text("UploadId").into(), started: time_of(u.text("Initiated")).unwrap_or_default(), size: 0 }));
        next = (answer.text("IsTruncated") == "true").then(|| (answer.text("NextKeyMarker").into(), answer.text("NextUploadIdMarker").into()));
        if next.is_none() || found.len() >= 5000 {
            break;
        }
    }
    if sizes {
        let flow = &flow;
        // A request for each: enough to tell whether they matter.
        let known: Vec<u64> = stream::iter(found.iter().take(200).cloned().collect::<Vec<_>>()).map(|u| async move {
            let parts = client.send(Ask::get(bucket, &u.key).query("uploadId", &u.id), flow).await.and_then(|a| a.xml());
            parts.map_or(0, |p| p.all("Part").filter_map(|p| p.text("Size").parse::<u64>().ok()).sum())
        }).buffered(8).collect().await;
        found.iter_mut().zip(known).for_each(|(u, size)| u.size = size);
    }
    Ok(found)
}

pub async fn abort(client: &Client, bucket: &str, ids: &[String]) -> Result<()> {
    if ids.is_empty() {
        return Ok(());
    }
    let flow = Flow::default();
    for one in unfinished(client, bucket, false).await?.into_iter().filter(|u| ids.contains(&u.id)) {
        match client.send(Ask::new(Method::DELETE, bucket, &one.key).query("uploadId", &one.id), &flow).await {
            Err(Failure::Answer { status: 404, .. }) => {}
            other => _ = other?,
        }
    }
    Ok(())
}

pub async fn details(client: &Client, bucket: &str) -> Result<Details> {
    // The one that says whether it is there at all.
    client.send(Ask::get(bucket, "").query("list-type", 2).query("max-keys", 1), &Flow::default()).await.map(drop).or_else(|e| if matches!(&e, Failure::Answer { code, .. } if code == "AccessDenied") { Ok(()) } else { Err(e) })?;
    let (versions, public, cors, rules, unfinished) = futures_util::join!(versioning(client, bucket), public(client, bucket), setting_xml(client, bucket, "cors"), setting_xml(client, bucket, "lifecycle"), unfinished(client, bucket, true));
    Ok(Details {
        region: client.region(bucket),
        created: client.created.lock().unwrap().get(bucket).copied().unwrap_or_default(),
        versions: match versions { Ok("suspended") => "off", Ok(versions) => versions, Err(_) => "none" },
        public,
        cors: cors.ok().map(|c| c.as_ref().map(cors_of).unwrap_or_default()),
        expiry: rules.ok().map(|r| r.iter().flat_map(|r| r.all("Rule")).filter_map(expiry_of).collect()),
        unfinished: unfinished.unwrap_or_default(),
    })
}

pub async fn set(client: &Client, bucket: &str, part: Part) -> Result<()> {
    let flow = Flow::default();
    let write = async |what: &str, text: Option<String>| {
        let ask = Ask::new(if text.is_some() { Method::PUT } else { Method::DELETE }, bucket, "").query(what, "");
        client.send(if let Some(text) = text { ask.xml(text) } else { ask }, &flow).await.map(drop)
    };
    if let Some(versions) = part.versions {
        set_versions(client, bucket, versions == "on").await?;
    }
    if let Some(to) = part.public {
        set_public(client, bucket, to == "public").await?;
    }
    if let Some(cors) = part.cors {
        write("cors", (!cors.is_empty()).then(|| cors_text(&cors))).await?;
    }
    if let Some(expiry) = part.expiry {
        let now = setting_xml(client, bucket, "lifecycle").await?;
        let mut all: String = now.iter().flat_map(|r| r.all("Rule")).filter(|r| expiry_of(r).is_none()).map(Node::write).collect();
        all.extend(expiry.iter().enumerate().map(|(n, r)| expiry_text(r, n)));
        write("lifecycle", (!all.is_empty()).then(|| format!("<LifecycleConfiguration>{all}</LifecycleConfiguration>"))).await?;
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn knows_who_reads() {
        let rule = |action: &str| json!({ "Effect": "Allow", "Principal": { "AWS": ["*"] }, "Action": [action], "Resource": ["arn:aws:s3:::shop/*"] });
        assert!(is_open(&rule("s3:GetObject"), "shop") && !is_open(&rule("s3:GetObject"), "other") && !is_open(&rule("s3:PutObject"), "shop"));
        assert!(only_reads(&rule("s3:GetObject")) && !only_reads(&rule("s3:*")) && is_open(&rule("s3:*"), "shop"));
        let mut some = rule("s3:GetObject");
        some["Condition"] = json!({ "IpAddress": {} });
        assert!(!is_open(&some, "shop") && !only_reads(&some));
    }

    #[test]
    fn rules_keep_what_does_not_show() {
        let text = "<C><CORSRule><ID>x</ID><AllowedOrigin>https://a</AllowedOrigin><AllowedMethod>GET</AllowedMethod><AllowedHeader>X-A</AllowedHeader><ExposeHeader>ETag</ExposeHeader><MaxAgeSeconds>60</MaxAgeSeconds></CORSRule></C>";
        let rules = cors_of(&Node::parse(text).unwrap());
        assert_eq!(cors_of(&Node::parse(&cors_text(&rules)).unwrap()), rules);
        // From the page, one of ours has no headers yet.
        let new: Cors = serde_json::from_value(json!({ "origins": ["*"], "methods": ["GET"] })).unwrap();
        assert!(cors_text(&[new]).contains("<AllowedHeader>*</AllowedHeader>"));

        let rule = |inside: &str| Node::parse(&format!("<Rule><ID>x</ID><Status>Enabled</Status>{inside}</Rule>")).unwrap();
        let ours = expiry_of(&rule("<Filter><Prefix>tmp/</Prefix></Filter><Expiration><Days>7</Days></Expiration>")).unwrap();
        assert_eq!(ours, Expiry { prefix: "tmp/".into(), days: 7, old: false, id: "x".into() });
        assert_eq!(expiry_of(&Node::parse(&expiry_text(&ours, 0)).unwrap()), Some(ours));
        assert!(expiry_of(&rule("<Prefix/><NoncurrentVersionExpiration><NoncurrentDays>30</NoncurrentDays></NoncurrentVersionExpiration>")).is_some_and(|r| r.old));
        for other in ["<Filter><Tag/></Filter><Expiration><Days>7</Days></Expiration>", "<Transition/><Expiration><Days>7</Days></Expiration>", "<Expiration><Date>2030-01-01</Date></Expiration>", "<AbortIncompleteMultipartUpload/>"] {
            assert_eq!(expiry_of(&rule(other)), None);
        }
    }
}

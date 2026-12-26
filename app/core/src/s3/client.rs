//! Requests to a server that speaks S3: signed, sent again when it is busy, and to the region where the bucket is.

use super::{
    Failure, Result,
    store::{Connection, Kind, SignIn},
    xml::Node,
};
use aws_lc_rs::hmac;
use reqwest::{Method, Response, header::HeaderMap};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::{
    collections::HashMap,
    path::PathBuf,
    sync::{
        Arc, LazyLock, Mutex,
        atomic::{AtomicBool, AtomicU64, Ordering::Relaxed},
    },
    time::{Duration, Instant, SystemTime, UNIX_EPOCH},
};
use tokio::io::{AsyncReadExt, AsyncSeekExt};

/// Without a byte in this time, the server is not there any more.
const STUCK: Duration = Duration::from_secs(120);
const TRIES: u32 = 5;
const PIECE: usize = 128 * 1024;
const UNSIGNED: &str = "UNSIGNED-PAYLOAD";

/// Signed by itself: no redirect may take a signature elsewhere. Bodies stay as they are stored, also packed ones.
static HTTP: LazyLock<reqwest::Client> = LazyLock::new(|| {
    let client = reqwest::Client::builder().user_agent(concat!("Brisa/", env!("CARGO_PKG_VERSION")));
    let client = client.redirect(reqwest::redirect::Policy::none()).connect_timeout(Duration::from_secs(10));
    client.no_gzip().no_brotli().no_deflate().build().expect("an HTTP client")
});

#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct Creds {
    pub key: String,
    pub secret: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub token: Option<String>,
    /// Milliseconds since 1970, for those of a sign-in.
    #[serde(skip)]
    pub until: Option<u64>,
}

/// What a job has done, and whether it was stopped.
#[derive(Default)]
pub struct Flow {
    pub stop: AtomicBool,
    pub bytes: AtomicU64,
}

#[derive(Clone, Default)]
pub enum Body {
    #[default]
    None,
    Bytes(Vec<u8>),
    /// A part of a file, read while it is sent.
    File { path: PathBuf, from: u64, size: u64 },
}

pub struct Ask<'a> {
    pub method: Method,
    /// Empty asks the server itself.
    pub bucket: &'a str,
    pub key: &'a str,
    pub query: Vec<(&'a str, String)>,
    pub headers: Vec<(String, String)>,
    pub body: Body,
}

impl<'a> Ask<'a> {
    pub fn new(method: Method, bucket: &'a str, key: &'a str) -> Self {
        Self { method, bucket, key, query: Vec::new(), headers: Vec::new(), body: Body::None }
    }

    pub fn get(bucket: &'a str, key: &'a str) -> Self {
        Self::new(Method::GET, bucket, key)
    }

    pub fn query(mut self, name: &'a str, value: impl ToString) -> Self {
        self.query.push((name, value.to_string()));
        self
    }

    pub fn header(mut self, name: &str, value: impl Into<String>) -> Self {
        self.headers.push((name.to_owned(), value.into()));
        self
    }

    pub fn body(mut self, body: Body) -> Self {
        self.body = body;
        self
    }

    /// XML, with the checksum that some requests must have.
    pub fn xml(self, text: String) -> Self {
        use base64::{Engine, engine::general_purpose::STANDARD};
        let sum = STANDARD.encode(md5::Md5::digest(text.as_bytes()));
        self.header("content-type", "application/xml").header("content-md5", sum).body(Body::Bytes(text.into_bytes()))
    }
}

pub struct Answer {
    pub headers: HeaderMap,
    pub body: Vec<u8>,
}

impl Answer {
    pub fn header(&self, name: &str) -> &str {
        header(&self.headers, name)
    }

    pub fn xml(&self) -> Result<Node> {
        let node = Node::parse(&String::from_utf8_lossy(&self.body)).map_err(|e| format!("The server did not answer as S3 does. {e}"))?;
        // Long copies answer 200 before they are done.
        if node.name == "Error" { Err(fault(200, &node, "")) } else { Ok(node) }
    }
}

pub fn header<'a>(headers: &'a HeaderMap, name: &str) -> &'a str {
    headers.get(name).and_then(|v| std::str::from_utf8(v.as_bytes()).ok()).unwrap_or_default()
}

fn fault(status: u16, node: &Node, host: &str) -> Failure {
    let (code, message) = (node.text("Code"), node.text("Message"));
    let code = match (code, status) {
        ("", 403) => "AccessDenied",
        ("", 404) => "NotFound",
        ("", 412) => "PreconditionFailed",
        ("", 501) => "NotImplemented",
        (code, _) => code,
    };
    let message = match code {
        "AccessDenied" | "AllAccessDisabled" => "These keys may not do that.".into(),
        "InvalidAccessKeyId" => "The server does not know this access key.".into(),
        "SignatureDoesNotMatch" => "The secret is not the one of this access key.".into(),
        "RequestTimeTooSkewed" => "The clock of this computer is wrong by more than 15 minutes, so the server refuses its requests.".into(),
        "NoSuchBucket" => "There is no such bucket.".into(),
        "NoSuchKey" | "NotFound" => "It is not there any more.".into(),
        "BucketAlreadyExists" => "Somebody has a bucket with that name.".into(),
        "BucketAlreadyOwnedByYou" => "You have a bucket with that name.".into(),
        "InvalidObjectState" => "The file is archived. It has to be restored in the storage first.".into(),
        "NotImplemented" => "This server cannot do that.".into(),
        "" => format!("{host} answered {status}, and not as S3 does."),
        _ if message.is_empty() => format!("The server said {code}."),
        _ => message.to_owned(),
    };
    Failure::Answer { status, code: code.into(), message }
}

/// Servers that can be told what to do. Their admin APIs are alike.
#[derive(Clone, Copy, Debug, PartialEq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum Server {
    Minio,
    Rustfs,
}

pub struct Client {
    pub root: String,
    pub connection: Connection,
    creds: Mutex<Option<Creds>>,
    /// Where each bucket is, once a server said it. The empty name is the server.
    regions: Mutex<HashMap<String, String>>,
    /// When each bucket was made, as the last list said.
    pub created: Mutex<HashMap<String, u64>>,
    /// What runs there, once it was asked.
    pub server: Mutex<Option<Server>>,
}

impl Client {
    pub fn new(root: &str, connection: Connection, typed: Option<Creds>) -> Self {
        Self { root: root.into(), connection, creds: Mutex::new(typed), regions: Mutex::default(), created: Mutex::default(), server: Mutex::default() }
    }

    pub fn kind(&self) -> Kind {
        self.connection.kind
    }

    pub fn typed(&self) -> Option<Creds> {
        if self.connection.sign_in == SignIn::Typed { self.creds.lock().unwrap().clone() } else { None }
    }

    pub async fn creds(&self) -> Result<Creds> {
        if let Some(creds) = self.creds.lock().unwrap().clone()
            && creds.until.is_none_or(|until| until > now() + 300_000)
        {
            return Ok(creds);
        }
        let (root, connection) = (self.root.clone(), self.connection.clone());
        let creds = super::blocking(move || super::store::creds(&root, &connection)).await?;
        if creds.key.is_empty() || creds.secret.is_empty() {
            return Err("An access key and its secret are needed.".into());
        }
        // The others are read again each time: the file may change.
        if self.connection.sign_in == SignIn::Typed || creds.until.is_some() {
            *self.creds.lock().unwrap() = Some(creds.clone());
        }
        Ok(creds)
    }

    pub fn region(&self, bucket: &str) -> String {
        let known = self.regions.lock().unwrap();
        known.get(bucket).or_else(|| known.get("")).cloned().unwrap_or_else(|| match self.connection.region.as_str() {
            "" if self.kind() == Kind::R2 => "auto".into(),
            "" => "us-east-1".into(),
            region => region.into(),
        })
    }

    pub fn set_region(&self, bucket: &str, region: &str) {
        if !region.is_empty() {
            self.regions.lock().unwrap().insert(bucket.into(), region.into());
        }
    }

    /// The scheme with the host, and the path. Both as they are sent and signed.
    fn address(&self, bucket: &str, key: &str) -> Result<(String, String)> {
        if key.split('/').any(|part| part == "." || part == "..") {
            return Err(format!("Brisa cannot reach {key}, because of the dots between its slashes.").into());
        }
        let aws = self.connection.endpoint.is_empty();
        let base = if aws {
            let region = self.region(bucket);
            format!("https://s3.{region}.amazonaws.com{}", if region.starts_with("cn-") { ".cn" } else { "" })
        } else {
            self.connection.endpoint.trim_end_matches('/').to_owned()
        };
        let url = reqwest::Url::parse(&base).map_err(|_| "The address of the server is not a web address.")?;
        if !["http", "https"].contains(&url.scheme()) || !url.username().is_empty() || url.password().is_some() || url.query().is_some() {
            return Err("The address of the server starts with http:// or https://, and has no name or password in it.".into());
        }
        let host = url.host_str().unwrap_or_default();
        let port = url.port().map_or(String::new(), |p| format!(":{p}"));
        // The certificate of a host with one more dot would not fit.
        let in_path = self.connection.path_style || (bucket.contains('.') && url.scheme() == "https");
        let mut path = url.path().trim_end_matches('/').to_owned();
        let host = if bucket.is_empty() || in_path { format!("{host}{port}") } else { format!("{bucket}.{host}{port}") };
        if !bucket.is_empty() && in_path {
            path += &format!("/{}", encode(bucket, false));
        }
        if !key.is_empty() || path.is_empty() || !in_path {
            path += &format!("/{}", encode(key, true));
        }
        Ok((format!("{}://{host}", url.scheme()), path))
    }

    pub fn host(&self) -> String {
        self.address("", "").map(|(host, _)| host.split_once("://").map_or(host.clone(), |(_, h)| h.to_owned())).unwrap_or_default()
    }

    pub async fn send(&self, ask: Ask<'_>, flow: &Flow) -> Result<Answer> {
        let (headers, body, _) = self.go(ask, flow, true).await?;
        Ok(Answer { headers, body })
    }

    /// The body is for the caller to read.
    pub async fn open(&self, ask: Ask<'_>, flow: &Flow) -> Result<Response> {
        Ok(self.go(ask, flow, false).await?.2.unwrap())
    }

    async fn go(&self, ask: Ask<'_>, flow: &Flow, whole: bool) -> Result<(HeaderMap, Vec<u8>, Option<Response>)> {
        let (mut tries, mut moved, mut renewed) = (0, false, false);
        loop {
            if flow.stop.load(Relaxed) {
                return Err(Failure::Cancelled);
            }
            tries += 1;
            let sent = Arc::new(AtomicU64::new(0));
            let region = self.region(ask.bucket);
            let failed = match self.once(&ask, &sent, flow, whole).await {
                Ok(done) => return Ok(done),
                Err(failed) => failed,
            };
            // What was sent for nothing does not count.
            flow.bytes.fetch_sub(if matches!(ask.body, Body::File { .. }) { sent.load(Relaxed) } else { 0 }, Relaxed);
            if !moved && self.region(ask.bucket) != region {
                moved = true;
                continue;
            }
            let wait = match &failed {
                Failure::Answer { code, .. } if matches!(code.as_str(), "ExpiredToken" | "InvalidToken" | "TokenRefreshRequired" | "ExpiredTokenException") => {
                    if self.connection.sign_in != SignIn::Profile || renewed {
                        return Err(Failure::Secrets { message: "The sign-in is over.".into() });
                    }
                    renewed = true;
                    *self.creds.lock().unwrap() = None;
                    false
                }
                Failure::Answer { status: 500 | 502 | 503 | 504 | 429, .. } => true,
                Failure::Answer { code, .. } if matches!(code.as_str(), "SlowDown" | "RequestTimeout" | "InternalError" | "ServiceUnavailable") => true,
                Failure::Lost { .. } => true,
                _ => return Err(failed),
            };
            if tries >= TRIES {
                return Err(failed);
            }
            if wait {
                tokio::time::sleep(Duration::from_millis(250 << tries)).await;
            }
        }
    }

    async fn once(&self, ask: &Ask<'_>, sent: &Arc<AtomicU64>, flow: &Flow, whole: bool) -> Result<(HeaderMap, Vec<u8>, Option<Response>)> {
        let creds = self.creds().await?;
        let region = self.region(ask.bucket);
        let (base, path) = self.address(ask.bucket, ask.key)?;
        let query = query_of(&ask.query);
        let hash = match &ask.body {
            Body::File { .. } => UNSIGNED.to_owned(),
            Body::Bytes(bytes) => hex(&Sha256::digest(bytes)),
            Body::None => hex(&Sha256::digest(b"")),
        };
        let time = stamp(now());
        let mut headers = ask.headers.clone();
        headers.push(("x-amz-content-sha256".into(), hash.clone()));
        headers.push(("x-amz-date".into(), time.clone()));
        if let Some(token) = &creds.token {
            headers.push(("x-amz-security-token".into(), token.clone()));
        }
        let host = base.split_once("://").unwrap().1;
        let signed = sign(&creds, &region, &time, ask.method.as_str(), host, &path, &query, &headers, &hash);
        let mut request = HTTP.request(ask.method.clone(), format!("{base}{path}{}{query}", if query.is_empty() { "" } else { "?" }));
        for (name, value) in &headers {
            // Not as `&str`: names from people have more than ASCII.
            let value = reqwest::header::HeaderValue::from_bytes(value.as_bytes()).map_err(|_| format!("“{value}” cannot be sent as {name}."))?;
            request = request.header(name.as_str(), value);
        }
        request = request.header("authorization", signed);
        let total = Arc::new(AtomicU64::new(0));
        request = match &ask.body {
            Body::None if [Method::PUT, Method::POST].contains(&ask.method) => request.header("content-length", "0"),
            Body::None => request,
            Body::Bytes(bytes) => request.body(bytes.clone()),
            Body::File { path, from, size } => request.header("content-length", size.to_string()).body(read(path.clone(), *from, *size, sent.clone(), total.clone()).await?),
        };
        let work = async {
            let mut response = request.send().await.map_err(|e| self.lost(e))?;
            total.fetch_add(1, Relaxed);
            let (status, headers) = (response.status(), response.headers().clone());
            if status.is_success() && !whole {
                return Ok((headers, Vec::new(), Some(response)));
            }
            let mut body = Vec::new();
            while let Some(piece) = response.chunk().await.map_err(|e| self.lost(e))? {
                total.fetch_add(piece.len() as u64, Relaxed);
                body.extend_from_slice(&piece);
            }
            if status.is_success() {
                return Ok((headers, body, None));
            }
            let node = Node::parse(&String::from_utf8_lossy(&body)).ok().filter(|n| n.name == "Error").or_else(|| Node::from_json(&body)).unwrap_or_default();
            // The bucket is elsewhere: `go` tries again there.
            if matches!(status.as_u16(), 301 | 307 | 400) {
                let right = [header(&headers, "x-amz-bucket-region"), node.text("Region")].into_iter().find(|r| !r.is_empty());
                if let Some(right) = right.filter(|r| **r != region) {
                    self.set_region(if self.kind() == Kind::Aws { ask.bucket } else { "" }, right);
                }
            }
            Err(fault(status.as_u16(), &node, host))
        };
        watch(work, &total, sent, flow).await
    }

    fn lost(&self, e: reqwest::Error) -> Failure {
        let host = self.host();
        if e.is_connect() {
            let why = crate::http::explain(e);
            let refused = why.contains("refused");
            return if refused { format!("Nothing answers at {host}. Is the server running?").into() } else { format!("{host} was not reached. {why}").into() };
        }
        Failure::Lost { message: format!("The connection to {host} was lost. {}", crate::http::explain(e)) }
    }

    /// A link that works without keys, and until when it does.
    pub async fn link(&self, method: &str, bucket: &str, key: &str, seconds: u64, more: Vec<(&str, String)>) -> Result<(String, u64, bool)> {
        let creds = self.creds().await?;
        let at = now();
        let most = creds.until.map_or(u64::MAX, |until| until.saturating_sub(at) / 1000);
        let early = most < seconds;
        let seconds = seconds.min(most).clamp(1, 604_800);
        let (base, path) = self.address(bucket, key)?;
        let host = base.split_once("://").unwrap().1;
        Ok((presign(&creds, &self.region(bucket), at, method, &base, host, &path, seconds, more), at + seconds * 1000, early))
    }
}

/// Stops the work when the job is stopped, or when nothing moves any more.
async fn watch<T>(work: impl Future<Output = Result<T>>, total: &AtomicU64, sent: &AtomicU64, flow: &Flow) -> Result<T> {
    tokio::pin!(work);
    let (mut last, mut since, mut told) = (0, Instant::now(), 0);
    loop {
        let done = tokio::select! { done = &mut work => Some(done), _ = tokio::time::sleep(Duration::from_millis(200)) => None };
        let now = sent.load(Relaxed);
        flow.bytes.fetch_add(now - told, Relaxed);
        told = now;
        if let Some(done) = done {
            return done;
        }
        if flow.stop.load(Relaxed) {
            return Err(Failure::Cancelled);
        }
        let now = total.load(Relaxed);
        if now != last {
            (last, since) = (now, Instant::now());
        } else if since.elapsed() > STUCK {
            return Err(Failure::Lost { message: "The server stopped answering.".into() });
        }
    }
}

async fn read(path: PathBuf, from: u64, size: u64, sent: Arc<AtomicU64>, total: Arc<AtomicU64>) -> Result<reqwest::Body> {
    let said = |e: std::io::Error| format!("{}: {e}", path.display());
    let mut file = tokio::fs::File::open(&path).await.map_err(said)?;
    if from > 0 {
        file.seek(std::io::SeekFrom::Start(from)).await.map_err(said)?;
    }
    let stream = futures_util::stream::try_unfold((file, size), move |(mut file, left)| {
        let (sent, total) = (sent.clone(), total.clone());
        async move {
            if left == 0 {
                return Ok(None);
            }
            let mut piece = vec![0; PIECE.min(left as usize)];
            let n = file.read(&mut piece).await?;
            if n == 0 {
                return Err(std::io::Error::other("the file got shorter while it was sent"));
            }
            piece.truncate(n);
            sent.fetch_add(n as u64, Relaxed);
            total.fetch_add(n as u64, Relaxed);
            Ok(Some((piece, (file, left - n as u64))))
        }
    });
    Ok(reqwest::Body::wrap_stream(stream))
}

pub fn now() -> u64 {
    SystemTime::now().duration_since(UNIX_EPOCH).unwrap_or_default().as_millis() as u64
}

pub fn hex(bytes: &[u8]) -> String {
    bytes.iter().map(|b| format!("{b:02x}")).collect()
}

/// As S3 signs names: everything but letters, digits and `-._~`.
pub fn encode(text: &str, slashes: bool) -> String {
    let mut out = String::with_capacity(text.len());
    for b in text.bytes() {
        if b.is_ascii_alphanumeric() || b"-._~".contains(&b) || (slashes && b == b'/') {
            out.push(b as char);
        } else {
            out += &format!("%{b:02X}");
        }
    }
    out
}

/// Names in lists that were asked for with `encoding-type=url`.
pub fn decode(text: &str) -> String {
    let (bytes, mut out, mut i) = (text.as_bytes(), Vec::with_capacity(text.len()), 0);
    while i < bytes.len() {
        let two = bytes.get(i + 1..i + 3).and_then(|two| std::str::from_utf8(two).ok()).and_then(|two| u8::from_str_radix(two, 16).ok());
        match (bytes[i], two) {
            (b'%', Some(byte)) => (out.push(byte), i += 3).1,
            (b'+', _) => (out.push(b' '), i += 1).1,
            (byte, _) => (out.push(byte), i += 1).1,
        }
    }
    String::from_utf8_lossy(&out).into_owned()
}

fn query_of(pairs: &[(&str, String)]) -> String {
    let mut all: Vec<_> = pairs.iter().map(|(name, value)| (encode(name, false), encode(value, false))).collect();
    all.sort();
    all.iter().map(|(name, value)| format!("{name}={value}")).collect::<Vec<_>>().join("&")
}

fn hmac(key: &[u8], text: &str) -> Vec<u8> {
    hmac::sign(&hmac::Key::new(hmac::HMAC_SHA256, key), text.as_bytes()).as_ref().to_vec()
}

fn signature(creds: &Creds, region: &str, time: &str, canonical: &str) -> String {
    let scope = format!("{}/{region}/s3/aws4_request", &time[..8]);
    let text = format!("AWS4-HMAC-SHA256\n{time}\n{scope}\n{}", hex(&Sha256::digest(canonical.as_bytes())));
    let key = [region, "s3", "aws4_request"].iter().fold(hmac(format!("AWS4{}", creds.secret).as_bytes(), &time[..8]), |key, part| hmac(&key, part));
    hex(&hmac(&key, &text))
}

#[allow(clippy::too_many_arguments)]
fn sign(creds: &Creds, region: &str, time: &str, method: &str, host: &str, path: &str, query: &str, headers: &[(String, String)], hash: &str) -> String {
    let mut all: Vec<_> = headers.iter().map(|(name, value)| (name.to_ascii_lowercase(), value.split(' ').filter(|w| !w.is_empty()).collect::<Vec<_>>().join(" "))).collect();
    all.push(("host".into(), host.into()));
    all.sort();
    let names = all.iter().map(|(name, _)| name.as_str()).collect::<Vec<_>>().join(";");
    let lines: String = all.iter().map(|(name, value)| format!("{name}:{value}\n")).collect();
    let signature = signature(creds, region, time, &format!("{method}\n{path}\n{query}\n{lines}\n{names}\n{hash}"));
    format!("AWS4-HMAC-SHA256 Credential={}/{}/{region}/s3/aws4_request,SignedHeaders={names},Signature={signature}", creds.key, &time[..8])
}

#[allow(clippy::too_many_arguments)]
fn presign(creds: &Creds, region: &str, at: u64, method: &str, base: &str, host: &str, path: &str, seconds: u64, mut query: Vec<(&str, String)>) -> String {
    let time = stamp(at);
    query.push(("X-Amz-Algorithm", "AWS4-HMAC-SHA256".into()));
    query.push(("X-Amz-Credential", format!("{}/{}/{region}/s3/aws4_request", creds.key, &time[..8])));
    query.push(("X-Amz-Date", time.clone()));
    query.push(("X-Amz-Expires", seconds.to_string()));
    query.push(("X-Amz-SignedHeaders", "host".into()));
    if let Some(token) = &creds.token {
        query.push(("X-Amz-Security-Token", token.clone()));
    }
    let query = query_of(&query);
    let signature = signature(creds, region, &time, &format!("{method}\n{path}\n{query}\nhost:{host}\n\nhost\n{UNSIGNED}"));
    format!("{base}{path}?{query}&X-Amz-Signature={signature}")
}

/// `20130524T000000Z`
pub fn stamp(at: u64) -> String {
    let (seconds, mut days) = (at / 1000, (at / 86_400_000) as i64);
    // Days to a date, as in http://howardhinnant.github.io/date_algorithms.html
    days += 719_468;
    let era = days / 146_097;
    let doe = days - era * 146_097;
    let yoe = (doe - doe / 1460 + doe / 36_524 - doe / 146_096) / 365;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let (day, month) = (doy - (153 * mp + 2) / 5 + 1, if mp < 10 { mp + 3 } else { mp - 9 });
    let year = yoe + era * 400 + i64::from(month <= 2);
    format!("{year:04}{month:02}{day:02}T{:02}{:02}{:02}Z", seconds / 3600 % 24, seconds / 60 % 60, seconds % 60)
}

fn millis(year: i64, month: i64, day: i64, h: i64, m: i64, s: i64) -> Option<u64> {
    let year = if month <= 2 { year - 1 } else { year };
    let era = year.div_euclid(400);
    let yoe = year - era * 400;
    let doy = (153 * (if month > 2 { month - 3 } else { month + 9 }) + 2) / 5 + day - 1;
    let days = era * 146_097 + yoe * 365 + yoe / 4 - yoe / 100 + doy - 719_468;
    u64::try_from((days * 86_400 + h * 3600 + m * 60 + s) * 1000).ok()
}

/// Milliseconds since 1970 of `2026-12-23T18:05:00.000Z`, or of a header's `Wed, 23 Dec 2026 18:05:00 GMT`.
pub fn time_of(text: &str) -> Option<u64> {
    if let Some((_, date)) = text.split_once(", ") {
        let mut words = date.split(' ');
        let day = words.next()?.parse().ok()?;
        let month = "JanFebMarAprMayJunJulAugSepOctNovDec".find(words.next()?)? as i64 / 3 + 1;
        let year = words.next()?.parse().ok()?;
        let time: Vec<i64> = words.next()?.split(':').filter_map(|n| n.parse().ok()).collect();
        return millis(year, month, day, *time.first()?, *time.get(1)?, *time.get(2)?);
    }
    let n = |range: std::ops::Range<usize>| text.get(range)?.parse::<i64>().ok();
    let at = millis(n(0..4)?, n(5..7)?, n(8..10)?, n(11..13)?, n(14..16)?, n(17..19)?)?;
    let rest = &text[19..];
    let Some(sign) = rest.find(['+', '-']) else { return Some(at) };
    let mut zone = rest[sign + 1..].split(':').map(|n| n.parse::<i64>().unwrap_or_default());
    let minutes = zone.next()? * 60 + zone.next().unwrap_or_default();
    at.checked_add_signed(if rest[sign..].starts_with('+') { -minutes } else { minutes } * 60_000)
}

#[cfg(test)]
mod tests {
    use super::*;

    /// The examples of AWS's own documentation.
    fn creds() -> Creds {
        Creds { key: "AKIAIOSFODNN7EXAMPLE".into(), secret: "wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY".into(), token: None, until: None }
    }
    const AT: u64 = 1_369_353_600_000;

    #[test]
    fn signs_as_aws_does() {
        assert_eq!(stamp(AT), "20130524T000000Z");
        let hash = hex(&Sha256::digest(b""));
        let headers = [("range", "bytes=0-9"), ("x-amz-content-sha256", hash.as_str()), ("x-amz-date", "20130524T000000Z")].map(|(a, b)| (a.to_owned(), b.to_owned()));
        let signed = sign(&creds(), "us-east-1", &stamp(AT), "GET", "examplebucket.s3.amazonaws.com", "/test.txt", "", &headers, &hash);
        assert!(signed.ends_with("Signature=f0e8bdb87c964420e857bd35b5d6ed310bd44f0170aba48dd91039c6036bdb41"), "{signed}");
        let base = "https://examplebucket.s3.amazonaws.com";
        let link = presign(&creds(), "us-east-1", AT, "GET", base, &base[8..], "/test.txt", 86400, Vec::new());
        assert!(link.ends_with("X-Amz-Signature=aeeed9bbccd4d02ee5c0109b86d86835f995330da4c265957d157751f604d404"), "{link}");
    }

    #[test]
    fn reads_times() {
        assert_eq!(time_of("2013-05-24T00:00:00.000Z"), Some(AT));
        assert_eq!(time_of("2013-05-24T02:00:00+02:00"), Some(AT));
        assert_eq!(time_of("Fri, 24 May 2013 00:00:00 GMT"), Some(AT));
        assert_eq!(time_of("2024-02-29T12:00:00Z").map(stamp).as_deref(), Some("20240229T120000Z"));
        assert_eq!(time_of("soon"), None);
    }

    #[test]
    fn names_survive() {
        let name = "a b+c/ñ%2F&=.txt";
        assert_eq!(encode(name, true), "a%20b%2Bc/%C3%B1%252F%26%3D.txt");
        assert_eq!(decode(&encode(name, true)), name);
        assert_eq!((decode("a+b"), decode("100%")), ("a b".into(), "100%".into()));
    }

    #[test]
    fn knows_where_a_bucket_is() {
        let at = |c: Connection, bucket: &str, key: &str| Client::new("", c, None).address(bucket, key).map(|(a, b)| a + &b).ok();
        let aws = Connection { region: "eu-west-1".into(), ..Connection::default() };
        assert_eq!(at(aws.clone(), "shop", "a b").as_deref(), Some("https://shop.s3.eu-west-1.amazonaws.com/a%20b"));
        assert_eq!(at(aws.clone(), "my.shop", "a").as_deref(), Some("https://s3.eu-west-1.amazonaws.com/my.shop/a"));
        assert_eq!(at(aws.clone(), "", "").as_deref(), Some("https://s3.eu-west-1.amazonaws.com/"));
        let own = Connection { kind: Kind::Other, endpoint: "http://localhost:9000/s3/".into(), path_style: true, ..Connection::default() };
        assert_eq!(at(own.clone(), "shop", "").as_deref(), Some("http://localhost:9000/s3/shop"));
        assert_eq!(at(own.clone(), "shop", "a//b").as_deref(), Some("http://localhost:9000/s3/shop/a//b"));
        assert_eq!(at(own, "shop", "a/../b"), None);
        for wrong in ["file:///etc", "http://a:b@host", "nothing"] {
            assert_eq!(at(Connection { endpoint: wrong.into(), ..aws.clone() }, "", ""), None);
        }
    }
}

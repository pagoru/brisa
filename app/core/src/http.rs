//! Sends the requests of `.http` files, here and not in the web view, where CORS would apply, and
//! keeps their responses in `<project>/.brisa/http/`, which ignores itself in git.

use reqwest::{Client, Method, header, redirect};
use serde::{Deserialize, Serialize};
use std::{
    collections::HashMap,
    fs,
    path::{Path, PathBuf},
    sync::Mutex,
    time::{Duration, Instant, SystemTime, UNIX_EPOCH},
};
use tauri::{State, ipc::Response};
use tokio::sync::oneshot;

type Result<T> = std::result::Result<T, String>;

/// How much of a response body is read.
const BODY_LIMIT: usize = 20_000_000;
/// The history keeps this many responses, and this many bytes of their bodies.
const HISTORY: usize = 100;
const HISTORY_BYTES: u64 = 100_000_000;
const TIMEOUT: Duration = Duration::from_secs(120);

#[derive(Serialize, Deserialize, Clone)]
#[serde(rename_all = "lowercase")]
pub enum Part {
    Text(String),
    /// A file's contents, from its absolute path.
    File(String),
}

#[derive(Serialize, Deserialize, Clone)]
pub struct Request {
    method: String,
    url: String,
    headers: Vec<(String, String)>,
    body: Vec<Part>,
    redirect: bool,
}

#[derive(Serialize, Deserialize)]
pub struct Answer {
    status: u16,
    reason: String,
    version: String,
    /// Where the redirects ended.
    url: String,
    headers: Vec<(String, String)>,
    size: u64,
    /// Why the body is not all there.
    cut: Option<String>,
}

#[derive(Serialize, Deserialize)]
pub struct Entry {
    /// Empty when the response is not kept.
    id: String,
    /// Milliseconds since 1970.
    at: u64,
    /// Milliseconds until the whole response was in.
    took: u64,
    /// The `.http` file it came from, and the request's `# @name`.
    file: String,
    name: String,
    request: Request,
    response: Option<Answer>,
    error: Option<String>,
}

/// What can still be cancelled, by the key the UI gave it.
#[derive(Default)]
pub struct Running(Mutex<HashMap<String, oneshot::Sender<()>>>);

fn err(e: impl std::fmt::Display) -> String {
    e.to_string()
}

/// reqwest's own message hides the cause: "error sending request".
pub fn explain(e: reqwest::Error) -> String {
    let mut text = e.to_string();
    let mut cause = std::error::Error::source(&e);
    while let Some(next) = cause {
        text = format!("{text}: {next}");
        cause = next.source();
    }
    text
}

fn body_of(parts: &[Part]) -> Result<Vec<u8>> {
    let mut body = Vec::new();
    for part in parts {
        match part {
            Part::Text(text) => body.extend_from_slice(text.as_bytes()),
            Part::File(path) => body.extend(fs::read(path).map_err(|e| format!("{path}: {e}"))?),
        }
    }
    Ok(body)
}

async fn send(request: &Request) -> Result<(Answer, Vec<u8>)> {
    let client = Client::builder()
        .user_agent(concat!("Brisa/", env!("CARGO_PKG_VERSION")))
        .timeout(TIMEOUT)
        .redirect(if request.redirect {
            redirect::Policy::limited(10)
        } else {
            redirect::Policy::none()
        })
        .build()
        .map_err(explain)?;
    let method = Method::from_bytes(request.method.as_bytes()).map_err(err)?;
    let mut headers = header::HeaderMap::new();
    for (name, value) in &request.headers {
        let key = header::HeaderName::from_bytes(name.as_bytes())
            .map_err(|_| format!("\"{name}\" is not a header name"))?;
        let value = header::HeaderValue::from_bytes(value.as_bytes())
            .map_err(|_| format!("The value of {name} is not allowed in a header"))?;
        headers.append(key, value);
    }
    let mut builder = client.request(method, &request.url).headers(headers);
    if !request.body.is_empty() {
        builder = builder.body(body_of(&request.body)?);
    }
    let mut response = builder.send().await.map_err(explain)?;

    let mut answer = Answer {
        status: response.status().as_u16(),
        reason: response
            .status()
            .canonical_reason()
            .unwrap_or_default()
            .into(),
        version: format!("{:?}", response.version()),
        url: response.url().to_string(),
        headers: response
            .headers()
            .iter()
            .map(|(k, v)| {
                (
                    k.to_string(),
                    String::from_utf8_lossy(v.as_bytes()).into_owned(),
                )
            })
            .collect(),
        size: 0,
        cut: None,
    };
    let mut body = Vec::new();
    loop {
        match response.chunk().await {
            Ok(Some(chunk)) => {
                let room = BODY_LIMIT - body.len();
                body.extend_from_slice(&chunk[..chunk.len().min(room)]);
                if chunk.len() > room {
                    answer.cut = Some("Only the first 20 MB were read".into());
                    break;
                }
            }
            Ok(None) => break,
            // A stream that never ends still shows what it sent.
            Err(e) if !body.is_empty() => {
                answer.cut = Some(explain(e));
                break;
            }
            Err(e) => return Err(explain(e)),
        }
    }
    answer.size = body.len() as u64;
    Ok((answer, body))
}

/// The entry's length (4 bytes), the entry as JSON, then the body as it arrived.
fn frame(entry: &Entry, body: &[u8]) -> Result<Response> {
    let json = serde_json::to_vec(entry).map_err(err)?;
    let mut out = Vec::with_capacity(4 + json.len() + body.len());
    out.extend_from_slice(&(json.len() as u32).to_be_bytes());
    out.extend_from_slice(&json);
    out.extend_from_slice(body);
    Ok(Response::new(out))
}

fn folder(root: &str) -> PathBuf {
    Path::new(root).join(".brisa/http")
}

fn now() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_or(0, |d| d.as_millis() as u64)
}

/// An id made here, never a path.
fn file_of(root: &str, id: &str, extension: &str) -> Result<PathBuf> {
    if id.is_empty() || !id.bytes().all(|b| b.is_ascii_digit() || b == b'-') {
        return Err(format!("\"{id}\" is not a response"));
    }
    Ok(folder(root).join(format!("{id}.{extension}")))
}

fn keep(root: &str, entry: &Entry, body: &[u8]) -> Result<()> {
    if !Path::new(root).is_dir() {
        return Ok(());
    }
    let dir = folder(root);
    fs::create_dir_all(&dir).map_err(err)?;
    let ignore = Path::new(root).join(".brisa/.gitignore");
    if !ignore.exists() {
        fs::write(ignore, "*\n").map_err(err)?;
    }
    fs::write(file_of(root, &entry.id, "body")?, body).map_err(err)?;
    let json = serde_json::to_vec(entry).map_err(err)?;
    fs::write(file_of(root, &entry.id, "json")?, json).map_err(err)?;
    prune(root);
    Ok(())
}

/// Newest first. A file that cannot be read is left out.
fn list(root: &str) -> Vec<Entry> {
    let Ok(files) = fs::read_dir(folder(root)) else {
        return Vec::new();
    };
    let mut entries: Vec<Entry> = files
        .flatten()
        .filter(|f| f.path().extension().is_some_and(|e| e == "json"))
        .filter_map(|f| serde_json::from_slice(&fs::read(f.path()).ok()?).ok())
        .collect();
    entries.sort_by(|a, b| (b.at, &b.id).cmp(&(a.at, &a.id)));
    entries
}

fn prune(root: &str) {
    let mut bytes = 0;
    for (i, entry) in list(root).iter().enumerate() {
        bytes += entry.response.as_ref().map_or(0, |r| r.size);
        // The newest stays, whatever its size.
        if i > 0 && (i >= HISTORY || bytes > HISTORY_BYTES) {
            for extension in ["json", "body"] {
                if let Ok(path) = file_of(root, &entry.id, extension) {
                    let _ = fs::remove_file(path);
                }
            }
        }
    }
}

#[tauri::command]
pub async fn http_send(
    root: String,
    key: String,
    file: String,
    name: String,
    log: bool,
    request: Request,
    running: State<'_, Running>,
) -> Result<Response> {
    static COUNT: std::sync::atomic::AtomicU32 = std::sync::atomic::AtomicU32::new(0);
    let (cancel, cancelled) = oneshot::channel();
    running.0.lock().unwrap().insert(key.clone(), cancel);
    let at = now();
    let started = Instant::now();
    let outcome = tokio::select! {
        outcome = send(&request) => Some(outcome),
        Ok(()) = cancelled => None,
    };
    {
        // Its own only: another request may have the same key by now, and has to stay possible to cancel.
        let mut all = running.0.lock().unwrap();
        if all.get(&key).is_some_and(oneshot::Sender::is_closed) {
            all.remove(&key);
        }
    }
    let outcome = outcome.ok_or("Cancelled")?;

    let (response, error, body) = match outcome {
        Ok((answer, body)) => (Some(answer), None, body),
        Err(error) => (None, Some(error), Vec::new()),
    };
    let count = COUNT.fetch_add(1, std::sync::atomic::Ordering::Relaxed);
    let entry = Entry {
        id: if log {
            format!("{at}-{count}")
        } else {
            String::new()
        },
        at,
        took: started.elapsed().as_millis() as u64,
        file,
        name,
        request,
        response,
        error,
    };
    if log {
        keep(&root, &entry, &body)?;
    }
    frame(&entry, &body)
}

#[tauri::command(async)]
pub fn http_cancel(key: String, running: State<'_, Running>) {
    if let Some(cancel) = running.0.lock().unwrap().remove(&key) {
        let _ = cancel.send(());
    }
}

#[tauri::command]
pub async fn http_history(root: String) -> Vec<Entry> {
    list(&root)
}

#[tauri::command]
pub async fn http_load(root: String, id: String) -> Result<Response> {
    let json = fs::read(file_of(&root, &id, "json")?).map_err(err)?;
    let entry: Entry = serde_json::from_slice(&json).map_err(err)?;
    frame(
        &entry,
        &fs::read(file_of(&root, &id, "body")?).map_err(err)?,
    )
}

/// Copies a kept response body to a file the user picked.
#[tauri::command]
pub async fn http_save_body(root: String, id: String, destination: String) -> Result<()> {
    fs::copy(file_of(&root, &id, "body")?, destination).map_err(err)?;
    Ok(())
}

#[tauri::command]
pub async fn http_clear(root: String) -> Result<()> {
    match fs::remove_dir_all(folder(&root)) {
        Err(e) if e.kind() != std::io::ErrorKind::NotFound => Err(err(e)),
        _ => Ok(()),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::{
        io::{Read, Write},
        net::TcpListener,
    };

    /// Answers one connection with `reply`, and returns what it was sent.
    fn serve(reply: &'static str) -> (String, std::thread::JoinHandle<String>) {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let url = format!("http://{}/a?b=1", listener.local_addr().unwrap());
        let server = std::thread::spawn(move || {
            let (mut socket, _) = listener.accept().unwrap();
            let mut got = Vec::new();
            let mut buffer = [0; 1024];
            while !got.ends_with(b"hello file") {
                let n = socket.read(&mut buffer).unwrap();
                if n == 0 {
                    break;
                }
                got.extend_from_slice(&buffer[..n]);
            }
            socket.write_all(reply.as_bytes()).unwrap();
            String::from_utf8(got).unwrap()
        });
        (url, server)
    }

    #[test]
    fn sends_headers_and_body_and_reads_the_answer() {
        let (url, server) = serve(
            "HTTP/1.1 201 Created\r\nContent-Type: text/plain\r\nContent-Length: 2\r\nConnection: close\r\n\r\nok",
        );
        let file = std::env::temp_dir().join(format!("brisa-http-{}", std::process::id()));
        fs::write(&file, "file").unwrap();
        let request = Request {
            method: "POST".into(),
            url,
            headers: vec![("X-One".into(), "1".into())],
            body: vec![
                Part::Text("hello ".into()),
                Part::File(file.to_string_lossy().into_owned()),
            ],
            redirect: true,
        };
        let (answer, body) = tauri::async_runtime::block_on(send(&request)).unwrap();
        fs::remove_file(file).unwrap();
        assert_eq!((answer.status, body.as_slice()), (201, b"ok".as_slice()));
        let got = server.join().unwrap();
        assert!(got.starts_with("POST /a?b=1 HTTP/1.1"), "{got}");
        assert!(
            got.contains("x-one: 1") && got.ends_with("hello file"),
            "{got}"
        );
    }

    #[test]
    fn keeps_a_limited_history_that_git_ignores() {
        let root = std::env::temp_dir().join(format!("brisa-history-{}", std::process::id()));
        fs::create_dir_all(&root).unwrap();
        let root = root.to_string_lossy().into_owned();
        let entry = |at: u64| Entry {
            id: format!("{at}-0"),
            at,
            took: 1,
            file: "a.http".into(),
            name: String::new(),
            request: Request {
                method: "GET".into(),
                url: "http://localhost".into(),
                headers: Vec::new(),
                body: Vec::new(),
                redirect: true,
            },
            response: None,
            error: Some("refused".into()),
        };
        for at in 0..HISTORY as u64 + 3 {
            keep(&root, &entry(at), b"x").unwrap();
        }
        let kept = list(&root);
        assert_eq!((kept.len(), kept[0].at), (HISTORY, HISTORY as u64 + 2));
        assert!(!file_of(&root, "0-0", "body").unwrap().exists());
        assert_eq!(
            fs::read_to_string(Path::new(&root).join(".brisa/.gitignore")).unwrap(),
            "*\n"
        );
        assert!(file_of(&root, "../x", "body").is_err());
        fs::remove_dir_all(root).unwrap();
    }
}

//! Serves a project's own files to its Web Preview, so a plain HTML page works without a dev server.
//!
//! One server per preview card, on a free loopback port, only while the card shows such a page. Only the
//! preview may read it: requests from other sites, or under another host name, are refused.

use std::{
    collections::HashMap,
    fs::File,
    io::{BufRead, BufReader, Read, Seek, SeekFrom, Write},
    net::{Ipv4Addr, TcpListener, TcpStream},
    path::{Component, Path, PathBuf},
    sync::{
        Arc, Mutex,
        atomic::{AtomicBool, AtomicU64, AtomicUsize, Ordering},
    },
    time::{Duration, SystemTime},
};
use tauri::State;

const MAX_HEAD: u64 = 32 * 1024;
const MAX_CONNECTIONS: usize = 128;
const TIMEOUT: Duration = Duration::from_secs(10);

/// What tells one state of a file from another. `None` when it is not there.
type Stamp = Option<(SystemTime, u64)>;

struct Shared {
    root: PathBuf,
    port: u16,
    stop: AtomicBool,
    connections: AtomicUsize,
    /// The files asked for, as they were then: a change to one reloads the page.
    served: Mutex<HashMap<PathBuf, Stamp>>,
}

/// Stops when dropped.
struct Server(Arc<Shared>);

impl Drop for Server {
    fn drop(&mut self) {
        self.0.stop.store(true, Ordering::SeqCst);
        // Wakes the thread that waits for a connection.
        let _ = TcpStream::connect((Ipv4Addr::LOCALHOST, self.0.port));
    }
}

#[derive(Default)]
pub struct Pages {
    next: AtomicU64,
    open: Mutex<HashMap<u64, Server>>,
}

#[derive(serde::Serialize)]
pub struct Opened {
    id: u64,
    origin: String,
}

/// Starts serving the files of `root`.
#[tauri::command(async)]
pub fn pages_open(root: String, pages: State<Pages>) -> Result<Opened, String> {
    let server = serve(Path::new(&root)).map_err(|e| format!("Could not serve this page: {e}"))?;
    let origin = format!("http://127.0.0.1:{}", server.0.port);
    let id = pages.next.fetch_add(1, Ordering::SeqCst);
    pages.open.lock().unwrap().insert(id, server);
    Ok(Opened { id, origin })
}

#[tauri::command(async)]
pub fn pages_close(id: u64, pages: State<Pages>) {
    let server = pages.open.lock().unwrap().remove(&id);
    drop(server);
}

/// Whether a file the preview loaded is no longer as it was. Says so once per change.
#[tauri::command(async)]
pub fn pages_changed(id: u64, pages: State<Pages>) -> bool {
    let shared = pages.open.lock().unwrap().get(&id).map(|s| s.0.clone());
    shared.is_some_and(|shared| changed(&shared))
}

fn changed(shared: &Shared) -> bool {
    let mut served = shared.served.lock().unwrap();
    let changed = served.iter().any(|(path, stamp)| stamp_of(path) != *stamp);
    if changed {
        // The reload asks again for what the page still uses.
        served.clear();
    }
    changed
}

fn stamp_of(path: &Path) -> Stamp {
    let meta = path.metadata().ok()?;
    Some((meta.modified().ok()?, meta.len()))
}

fn serve(root: &Path) -> std::io::Result<Server> {
    let listener = TcpListener::bind((Ipv4Addr::LOCALHOST, 0))?;
    let shared = Arc::new(Shared {
        root: root.canonicalize()?,
        port: listener.local_addr()?.port(),
        stop: AtomicBool::new(false),
        connections: AtomicUsize::new(0),
        served: Mutex::default(),
    });
    let server = Server(shared.clone());
    std::thread::spawn(move || {
        for stream in listener.incoming() {
            if shared.stop.load(Ordering::SeqCst) {
                return;
            }
            let Ok(stream) = stream else { continue };
            if shared.connections.fetch_add(1, Ordering::SeqCst) >= MAX_CONNECTIONS {
                shared.connections.fetch_sub(1, Ordering::SeqCst);
                continue;
            }
            let shared = shared.clone();
            std::thread::spawn(move || {
                let _ = answer(stream, &shared);
                shared.connections.fetch_sub(1, Ordering::SeqCst);
            });
        }
    });
    Ok(server)
}

pub struct Request {
    pub method: String,
    pub target: String,
    /// Names in lower case.
    pub headers: Vec<(String, String)>,
}

impl Request {
    pub fn header(&self, name: &str) -> Option<&str> {
        let mut found = self.headers.iter().filter(|(key, _)| key == name);
        found.next().map(|(_, value)| value.as_str())
    }
}

pub fn read_request(stream: &TcpStream) -> Option<Request> {
    let mut reader = BufReader::new(stream.take(MAX_HEAD));
    let mut line = String::new();
    reader.read_line(&mut line).ok()?;
    let mut parts = line.split_whitespace();
    let (method, target) = (parts.next()?.to_owned(), parts.next()?.to_owned());
    let mut headers = Vec::new();
    loop {
        let mut line = String::new();
        // Cut short, or over the limit.
        if reader.read_line(&mut line).ok()? == 0 {
            return None;
        }
        let line = line.trim_end();
        if line.is_empty() {
            break;
        }
        let (name, value) = line.split_once(':')?;
        headers.push((name.to_ascii_lowercase(), value.trim().to_owned()));
    }
    Some(Request {
        method,
        target,
        headers,
    })
}

/// Only the preview's own pages may ask. A foreign `Host` is a name that was pointed at this computer
/// (DNS rebinding); a foreign `Origin` or `Sec-Fetch-Site` is another site's page.
fn allowed(request: &Request, port: u16) -> bool {
    let hosts = [format!("127.0.0.1:{port}"), format!("localhost:{port}")];
    let host = request.header("host").unwrap_or_default();
    if !hosts.iter().any(|own| own == host) {
        return false;
    }
    let own = format!("http://{host}");
    request.header("origin").is_none_or(|origin| origin == own)
        && request
            .header("sec-fetch-site")
            .is_none_or(|site| site == "same-origin" || site == "none")
}

fn decode(text: &str) -> Option<String> {
    let mut bytes = Vec::with_capacity(text.len());
    let mut rest = text.bytes();
    while let Some(byte) = rest.next() {
        if byte != b'%' {
            bytes.push(byte);
            continue;
        }
        let digit = |b: Option<u8>| (b? as char).to_digit(16);
        bytes.push((digit(rest.next())? * 16 + digit(rest.next())?) as u8);
    }
    String::from_utf8(bytes).ok()
}

/// Secrets, the repository and Brisa's own state.
fn private(path: &Path) -> bool {
    path.components().any(|part| {
        let name = part.as_os_str().to_string_lossy().to_lowercase();
        name == ".git" || name == ".brisa" || name.starts_with(".env")
    })
}

/// The file an address stands for, without following links yet. `None`: not one to serve.
fn wanted(target: &str) -> Option<PathBuf> {
    let path = decode(target.split(['?', '#']).next()?.strip_prefix('/')?)?;
    if path.contains(['\0', '\\']) || (cfg!(windows) && path.contains(':')) {
        return None;
    }
    let path = PathBuf::from(path);
    let plain = path
        .components()
        .all(|part| matches!(part, Component::Normal(_) | Component::CurDir));
    (plain && !private(&path)).then_some(path)
}

/// Where a path really is, if that is inside the project and not private: links are followed first.
fn inside(root: &Path, path: &Path) -> Option<PathBuf> {
    let real = path.canonicalize().ok()?;
    let relative = real.strip_prefix(root).ok()?;
    (!private(relative)).then_some(real)
}

fn mime(path: &Path) -> &'static str {
    let extension = path.extension().unwrap_or_default().to_string_lossy();
    match extension.to_lowercase().as_str() {
        "html" | "htm" => "text/html; charset=utf-8",
        "css" => "text/css; charset=utf-8",
        "js" | "mjs" => "text/javascript; charset=utf-8",
        "json" | "map" => "application/json; charset=utf-8",
        "webmanifest" => "application/manifest+json",
        "xml" => "text/xml; charset=utf-8",
        "txt" | "md" => "text/plain; charset=utf-8",
        "csv" => "text/csv; charset=utf-8",
        "svg" => "image/svg+xml",
        "png" => "image/png",
        "jpg" | "jpeg" => "image/jpeg",
        "gif" => "image/gif",
        "webp" => "image/webp",
        "avif" => "image/avif",
        "ico" => "image/x-icon",
        "bmp" => "image/bmp",
        "woff" => "font/woff",
        "woff2" => "font/woff2",
        "ttf" => "font/ttf",
        "otf" => "font/otf",
        "wasm" => "application/wasm",
        "pdf" => "application/pdf",
        "mp3" => "audio/mpeg",
        "wav" => "audio/wav",
        "ogg" => "audio/ogg",
        "m4a" => "audio/mp4",
        "mp4" => "video/mp4",
        "webm" => "video/webm",
        _ => "application/octet-stream",
    }
}

/// The first and last byte of a `Range` header, which players need to seek. `None`: send it whole.
fn range(header: &str, length: u64) -> Option<(u64, u64)> {
    let (from, to) = header.strip_prefix("bytes=")?.split_once('-')?;
    let last = length.checked_sub(1)?;
    let (from, to) = if from.is_empty() {
        (length.saturating_sub(to.parse().ok()?), last)
    } else {
        let to = if to.is_empty() { last } else { to.parse().ok()? };
        (from.parse().ok()?, last.min(to))
    };
    (from <= to).then_some((from, to))
}

fn say(mut stream: &TcpStream, status: &str, more: &str, text: &str) -> std::io::Result<()> {
    write!(
        stream,
        "HTTP/1.1 {status}\r\nContent-Type: text/plain; charset=utf-8\r\nContent-Length: {}\r\n{more}Cache-Control: no-store\r\nConnection: close\r\n\r\n{text}",
        text.len()
    )
}

fn answer(stream: TcpStream, shared: &Shared) -> std::io::Result<()> {
    stream.set_read_timeout(Some(TIMEOUT))?;
    stream.set_write_timeout(Some(TIMEOUT))?;
    let Some(request) = read_request(&stream) else {
        return say(&stream, "400 Bad Request", "", "Bad request");
    };
    if !allowed(&request, shared.port) {
        return say(&stream, "403 Forbidden", "", "Only Brisa's preview can read this");
    }
    if request.method != "GET" && request.method != "HEAD" {
        return say(&stream, "405 Method Not Allowed", "Allow: GET, HEAD\r\n", "Files can only be read");
    }
    let missing = || say(&stream, "404 Not Found", "", "Not found in this project");
    let Some(path) = wanted(&request.target) else {
        return missing();
    };
    let mut path = shared.root.join(path);
    if path.is_dir() {
        let address = request.target.split(['?', '#']).next().unwrap_or_default();
        if !address.ends_with('/') {
            // Relative links of the page need the slash. One leading slash only, or it names a host.
            let to = format!("Location: /{}/\r\n", address.trim_start_matches('/'));
            return say(&stream, "302 Found", &to, "");
        }
        path.push("index.html");
    }
    let real = inside(&shared.root, &path);
    // A missing file counts too: making it reloads the page.
    let noted = real.clone().unwrap_or(path);
    shared.served.lock().unwrap().insert(noted.clone(), stamp_of(&noted));
    let Some(mut file) = real.filter(|p| p.is_file()).and_then(|p| File::open(p).ok()) else {
        return missing();
    };
    let length = file.metadata()?.len();
    let part = request.header("range").and_then(|header| range(header, length));
    let (status, size, more) = match part {
        Some((from, to)) => {
            file.seek(SeekFrom::Start(from))?;
            let more = format!("Content-Range: bytes {from}-{to}/{length}\r\n");
            ("206 Partial Content", to - from + 1, more)
        }
        None => ("200 OK", length, String::new()),
    };
    write!(
        &stream,
        "HTTP/1.1 {status}\r\nContent-Type: {}\r\nContent-Length: {size}\r\n{more}Accept-Ranges: bytes\r\nCache-Control: no-store\r\nX-Content-Type-Options: nosniff\r\nCross-Origin-Resource-Policy: same-origin\r\nConnection: close\r\n\r\n",
        mime(&noted)
    )?;
    if request.method == "GET" {
        std::io::copy(&mut file.take(size), &mut &stream)?;
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;

    struct Project(PathBuf);

    impl Drop for Project {
        fn drop(&mut self) {
            let _ = fs::remove_dir_all(&self.0);
        }
    }

    fn project(name: &str) -> Project {
        let base = std::env::temp_dir().join(format!("brisa-pages-{name}-{}", std::process::id()));
        let _ = fs::remove_dir_all(&base);
        for folder in ["p/css", "p/sub", "p/.git"] {
            fs::create_dir_all(base.join(folder)).unwrap();
        }
        for (file, text) in [
            ("secret.txt", "outside"),
            ("p/index.html", "<h1>home</h1>"),
            ("p/a b.html", "space"),
            ("p/css/site.css", "a{}"),
            ("p/mod.mjs", "export {}"),
            ("p/sub/index.html", "sub"),
            ("p/.env", "KEY=1"),
            ("p/.env.local", "KEY=2"),
            ("p/.git/config", "git"),
        ] {
            fs::write(base.join(file), text).unwrap();
        }
        Project(base)
    }

    fn raw(port: u16, request: &str) -> String {
        let mut stream = TcpStream::connect((Ipv4Addr::LOCALHOST, port)).unwrap();
        stream.write_all(request.as_bytes()).unwrap();
        let mut text = String::new();
        stream.read_to_string(&mut text).unwrap();
        text
    }

    fn get(port: u16, path: &str, more: &str) -> String {
        raw(port, &format!("GET {path} HTTP/1.1\r\nHost: 127.0.0.1:{port}\r\n{more}\r\n"))
    }

    fn status(answer: &str) -> &str {
        &answer[9..12]
    }

    #[test]
    fn serves_pages_and_what_they_load() {
        let project = project("serves");
        let server = serve(&project.0.join("p")).unwrap();
        let port = server.0.port;
        let page = get(port, "/", "");
        assert!(page.starts_with("HTTP/1.1 200 OK") && page.ends_with("<h1>home</h1>"), "{page}");
        assert!(page.contains("Content-Type: text/html"));
        assert!(get(port, "/css/site.css?v=1", "").contains("Content-Type: text/css"));
        assert!(get(port, "/mod.mjs", "").contains("Content-Type: text/javascript"));
        assert!(get(port, "/a%20b.html", "").ends_with("space"));
        assert!(get(port, "/sub", "").contains("Location: /sub/\r\n"));
        assert!(get(port, "/sub/", "").ends_with("sub"));
        let part = get(port, "/index.html", "Range: bytes=4-7\r\n");
        assert!(part.contains("Content-Range: bytes 4-7/13") && part.ends_with("\r\n\r\nhome"), "{part}");
        assert_eq!(status(&get(port, "/none.html", "")), "404");
        let head = raw(port, &format!("HEAD / HTTP/1.1\r\nHost: localhost:{port}\r\n\r\n"));
        assert!(head.contains("Content-Length: 13") && head.ends_with("\r\n\r\n"));
        assert_eq!(status(&raw(port, &format!("POST / HTTP/1.1\r\nHost: localhost:{port}\r\n\r\n"))), "405");
    }

    #[test]
    fn never_serves_secrets_or_files_outside() {
        let project = project("secrets");
        let root = project.0.join("p");
        #[cfg(unix)]
        for (to, link) in [("../secret.txt", "out.txt"), (".env", "env.txt"), ("..", "up")] {
            std::os::unix::fs::symlink(to, root.join(link)).unwrap();
        }
        let server = serve(&root).unwrap();
        for path in [
            "/../secret.txt", "/%2e%2e/secret.txt", "/css/..%2f..%2fsecret.txt", "/..%5csecret.txt", "//etc/passwd", "/%2Fetc/passwd",
            "/.env", "/.env.local", "/%2eenv", "/.ENV", "/css/../.env", "/.git/config", "/.git", "/.GIT/config", "/index.html%00",
            "/out.txt", "/env.txt", "/up/secret.txt", "/up/p/.env", "/%zz",
        ] {
            assert_eq!(status(&get(server.0.port, path, "")), "404", "{path}");
        }
    }

    #[test]
    fn refuses_other_sites() {
        let project = project("sites");
        let server = serve(&project.0.join("p")).unwrap();
        let port = server.0.port;
        for host in ["evil.test".into(), format!("evil.test:{port}"), "127.0.0.1".into(), "127.0.0.1:1".into()] {
            assert_eq!(status(&raw(port, &format!("GET / HTTP/1.1\r\nHost: {host}\r\n\r\n"))), "403", "{host}");
        }
        assert_eq!(status(&raw(port, "GET / HTTP/1.1\r\n\r\n")), "403");
        for header in ["Origin: http://evil.test", "Origin: null", "Origin: http://127.0.0.1:1", "Sec-Fetch-Site: cross-site", "Sec-Fetch-Site: same-site"] {
            assert_eq!(status(&get(port, "/", &format!("{header}\r\n"))), "403", "{header}");
        }
        for header in [format!("Origin: http://127.0.0.1:{port}"), "Sec-Fetch-Site: same-origin".into(), "Sec-Fetch-Site: none".into()] {
            assert_eq!(status(&get(port, "/", &format!("{header}\r\n"))), "200", "{header}");
        }
    }

    #[test]
    fn notices_changes_to_loaded_files_only() {
        let project = project("changes");
        let root = project.0.join("p");
        let server = serve(&root).unwrap();
        get(server.0.port, "/", "");
        get(server.0.port, "/new.css", "");
        assert!(!changed(&server.0));
        fs::write(root.join("css/site.css"), "b{color:red}").unwrap();
        assert!(!changed(&server.0));
        fs::write(root.join("index.html"), "<h1>changed</h1>").unwrap();
        assert!(changed(&server.0));
        assert!(!changed(&server.0));
        get(server.0.port, "/new.css", "");
        fs::write(root.join("new.css"), "a{}").unwrap();
        assert!(changed(&server.0));
    }

    #[test]
    fn stops_when_closed() {
        let project = project("stops");
        let server = serve(&project.0.join("p")).unwrap();
        let port = server.0.port;
        let shared = Arc::downgrade(&server.0);
        drop(server);
        let until = std::time::Instant::now() + Duration::from_secs(5);
        while shared.strong_count() > 0 && std::time::Instant::now() < until {
            std::thread::yield_now();
        }
        assert_eq!(shared.strong_count(), 0, "the thread on port {port} is still there");
    }
}

//! Chrome's own Devtools page, passed on to the system's web view with what keeps it from working there
//! taken out. See docs/preview-devtools.md.

use crate::pages::{Request, read_request};
use std::{
    borrow::Cow,
    collections::HashMap,
    io::{self, BufRead, BufReader, Read, Write},
    net::{Ipv4Addr, Shutdown, TcpListener, TcpStream},
    sync::{Arc, Mutex, PoisonError},
    thread,
    time::Duration,
};

const TIMEOUT: Duration = Duration::from_secs(10);
/// The tools ask for a few files at once and keep one socket.
const MAX_CONNECTIONS: usize = 64;

/// The connections that are open, to close them with the tools.
#[derive(Default)]
struct Open {
    stopped: bool,
    next: u64,
    streams: HashMap<u64, TcpStream>,
}

/// One of them, until it is dropped.
struct Connection(Arc<Mutex<Open>>, u64);

impl Connection {
    /// Nothing when the tools are closed or have too many.
    fn new(open: &Arc<Mutex<Open>>, stream: &TcpStream) -> Option<Connection> {
        let mut all = open.lock().unwrap_or_else(PoisonError::into_inner);
        if all.stopped || all.streams.len() >= MAX_CONNECTIONS {
            return None;
        }
        all.next += 1;
        let id = all.next;
        all.streams.insert(id, stream.try_clone().ok()?);
        Some(Connection(open.clone(), id))
    }
}

impl Drop for Connection {
    fn drop(&mut self) {
        self.0.lock().unwrap_or_else(PoisonError::into_inner).streams.remove(&self.1);
    }
}

/// Passes the Devtools page of one browser on, until it is dropped.
pub struct Tools {
    port: u16,
    open: Arc<Mutex<Open>>,
}

impl Drop for Tools {
    fn drop(&mut self) {
        let mut open = self.open.lock().unwrap_or_else(PoisonError::into_inner);
        open.stopped = true;
        for stream in open.streams.values() {
            let _ = stream.shutdown(Shutdown::Both);
        }
        drop(open);
        // Wakes the thread that waits for a connection.
        let _ = TcpStream::connect((Ipv4Addr::LOCALHOST, self.port));
    }
}

impl Tools {
    /// `browser` is where Chrome answers, as in `127.0.0.1:9222`.
    pub fn start(browser: &str) -> io::Result<Tools> {
        let listener = TcpListener::bind((Ipv4Addr::LOCALHOST, 0))?;
        let port = listener.local_addr()?.port();
        let open = Arc::new(Mutex::new(Open::default()));
        let (all, browser) = (open.clone(), browser.to_owned());
        thread::Builder::new().spawn(move || {
            for stream in listener.incoming() {
                if all.lock().unwrap_or_else(PoisonError::into_inner).stopped {
                    return;
                }
                let Ok(stream) = stream else { continue };
                let Some(connection) = Connection::new(&all, &stream) else { continue };
                let browser = browser.clone();
                // Without a thread for it the connection closes.
                let _ = thread::Builder::new().spawn(move || {
                    let _connection = connection;
                    answer(stream, port, &browser)
                });
            }
        })?;
        Ok(Tools { port, open })
    }

    /// The address of the tools for one page.
    pub fn url(&self, page: &str) -> String {
        let own = format!("127.0.0.1:{}", self.port);
        format!("http://{own}/devtools/devtools_app.html?ws={own}/devtools/page/{page}")
    }
}

enum Wanted {
    File,
    Socket,
}

/// Only the files of the page and its socket: the rest of what Chrome answers there opens and closes pages.
/// The socket controls a page, so only the tools themselves may open it: Chrome does not see who asks.
fn wanted(request: &Request, port: u16) -> Option<Wanted> {
    let own = format!("127.0.0.1:{port}");
    let path = request.target.split('?').next()?;
    // Another name is one that was pointed at this computer.
    if request.method != "GET" || request.header("host") != Some(&own) || !path.starts_with("/devtools/") || path.contains("..") {
        return None;
    }
    let socket = request.header("upgrade").is_some_and(|it| it.eq_ignore_ascii_case("websocket"));
    let page = path.starts_with("/devtools/page/");
    match (page, socket) {
        (true, true) => (request.header("origin") == Some(&format!("http://{own}"))).then_some(Wanted::Socket),
        (false, false) => Some(Wanted::File),
        _ => None,
    }
}

fn answer(mut stream: TcpStream, port: u16, browser: &str) -> Option<()> {
    stream.set_read_timeout(Some(TIMEOUT)).ok()?;
    stream.set_write_timeout(Some(TIMEOUT)).ok()?;
    let request = read_request(&stream)?;
    let done = match wanted(&request, port) {
        Some(Wanted::Socket) => join(&stream, &request, browser),
        Some(Wanted::File) => file(&mut stream, &request.target, browser),
        None => refuse(&mut stream, "403 Forbidden"),
    };
    done.or_else(|_| refuse(&mut stream, "502 Bad Gateway")).ok()
}

fn refuse(stream: &mut TcpStream, status: &str) -> io::Result<()> {
    write!(stream, "HTTP/1.1 {status}\r\nContent-Length: 0\r\nConnection: close\r\n\r\n")
}

fn file(stream: &mut TcpStream, target: &str, browser: &str) -> io::Result<()> {
    let mut chrome = TcpStream::connect(browser)?;
    chrome.set_read_timeout(Some(TIMEOUT))?;
    write!(chrome, "GET {target} HTTP/1.1\r\nHost: {browser}\r\nConnection: close\r\n\r\n")?;
    let mut reader = BufReader::new(chrome);
    let mut status = String::new();
    reader.read_line(&mut status)?;
    let (mut kind, mut length) = (String::new(), None);
    loop {
        let mut line = String::new();
        if reader.read_line(&mut line)? == 0 || line.trim_end().is_empty() {
            break;
        }
        let Some((name, value)) = line.split_once(':') else { continue };
        match name.to_ascii_lowercase().as_str() {
            "content-type" => kind = value.trim().to_owned(),
            "content-length" => length = value.trim().parse().ok(),
            // From version 159 the others say that no other page may show this one.
            _ => {}
        }
    }
    let mut body = Vec::new();
    match length {
        Some(length) => {
            reader.take(length).read_to_end(&mut body)?;
            if body.len() as u64 != length {
                return Err(io::ErrorKind::UnexpectedEof.into());
            }
        }
        None => {
            reader.read_to_end(&mut body)?;
        }
    }
    let path = target.split('?').next().unwrap_or_default();
    let body = if path.ends_with("/core/platform/platform.js") { without_await(&body) } else { Cow::Owned(body) };
    write!(
        stream,
        "{}\r\nContent-Type: {kind}\r\nContent-Length: {}\r\nCache-Control: no-store\r\nConnection: close\r\n\r\n",
        status.trim_end(),
        body.len()
    )?;
    stream.write_all(&body)
}

/// Every module of the tools needs this one, which waits for another with an `await` outside a function. In WebKit before
/// 2.52.6, when two places load a module like that at once, the second gets it before it has run: from version 158 that
/// happens as the tools start, which leaves them empty. Without the `await` there is nothing to wait for.
fn without_await(code: &[u8]) -> Cow<'_, [u8]> {
    const START: &str = "await(async()=>{";
    const END: &str = "})()";
    const BROWSER: &str = "import(\"./browser/browser.js\")).HostRuntime.HOST_RUNTIME";
    let changed = std::str::from_utf8(code).ok().and_then(|text| {
        let start = text.find(START)?;
        let end = start + text[start..].find(END)? + END.len();
        // A version that does it another way is left as it is. Without another brace inside, that end is the function's own.
        let inside = &text[start + START.len()..end - END.len()];
        (inside.contains(BROWSER) && !inside.contains(['{', '}'])).then(|| {
            let (before, after) = (&text[..start], &text[end..]);
            format!("import*as brisaHost from\"./browser/browser.js\";{before}brisaHost.HostRuntime.HOST_RUNTIME{after}")
        })
    });
    changed.map_or(Cow::Borrowed(code), |text| Cow::Owned(text.into_bytes()))
}

/// Joins the socket of the tools with Chrome's. Chrome takes one without an `Origin`.
fn join(stream: &TcpStream, request: &Request, browser: &str) -> io::Result<()> {
    let mut chrome = TcpStream::connect(browser)?;
    let mut head = format!("GET {} HTTP/1.1\r\nHost: {browser}\r\n", request.target);
    for (name, value) in &request.headers {
        if name == "upgrade" || name == "connection" || name.starts_with("sec-websocket-") {
            head += &format!("{name}: {value}\r\n");
        }
    }
    write!(chrome, "{head}\r\n")?;
    // The tools can be quiet for as long as they are open.
    stream.set_read_timeout(None)?;
    stream.set_write_timeout(None)?;
    let (from, to) = (stream.try_clone()?, chrome.try_clone()?);
    thread::Builder::new().spawn(move || pass(from, to))?;
    pass(chrome, stream.try_clone()?);
    Ok(())
}

fn pass(mut from: TcpStream, mut to: TcpStream) {
    let _ = io::copy(&mut from, &mut to);
    // Either end closes both.
    let _ = to.shutdown(Shutdown::Both);
    let _ = from.shutdown(Shutdown::Both);
}

#[cfg(test)]
mod tests {
    use super::*;

    /// A browser that answers each connection with `reply`, and tells what it was asked.
    fn browser(reply: &'static str) -> (String, std::sync::mpsc::Receiver<String>) {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let address = listener.local_addr().unwrap().to_string();
        let (send, asked) = std::sync::mpsc::channel();
        thread::spawn(move || {
            for stream in listener.incoming() {
                let mut stream = stream.unwrap();
                let request = read_request(&stream).unwrap();
                let origin = request.header("origin").is_some();
                send.send(format!("{} {} origin:{origin}", request.target, request.header("host").unwrap())).unwrap();
                stream.write_all(reply.as_bytes()).unwrap();
                if request.header("upgrade").is_some() {
                    let _ = io::copy(&mut stream.try_clone().unwrap(), &mut stream);
                }
            }
        });
        (address, asked)
    }

    fn ask(port: u16, target: &str, headers: &str) -> TcpStream {
        let mut stream = TcpStream::connect(("127.0.0.1", port)).unwrap();
        stream.set_read_timeout(Some(TIMEOUT)).unwrap();
        write!(stream, "GET {target} HTTP/1.1\r\n{headers}\r\n").unwrap();
        stream
    }

    fn read(mut stream: TcpStream) -> String {
        let mut text = String::new();
        stream.read_to_string(&mut text).unwrap();
        text
    }

    /// Closed by the other end, and not only quiet.
    fn closed(mut stream: TcpStream) -> bool {
        use io::ErrorKind::{BrokenPipe, ConnectionAborted, ConnectionReset};
        match stream.read(&mut [0; 1]) {
            Ok(read) => read == 0,
            Err(e) => matches!(e.kind(), BrokenPipe | ConnectionAborted | ConnectionReset),
        }
    }

    #[test]
    fn passes_the_page_on_without_what_forbids_a_frame() {
        let (address, asked) = browser(
            "HTTP/1.1 200 OK\r\nContent-Length:5\r\nContent-Type:text/html\r\nX-Frame-Options:DENY\r\nContent-Security-Policy:frame-ancestors 'none'\r\n\r\nhello",
        );
        let tools = Tools::start(&address).unwrap();
        let own = format!("Host: 127.0.0.1:{}\r\n", tools.port);
        let page = read(ask(tools.port, "/devtools/devtools_app.html?ws=x", &own));
        assert!(page.starts_with("HTTP/1.1 200 OK\r\nContent-Type: text/html\r\n") && page.ends_with("\r\n\r\nhello"), "{page}");
        assert!(!page.to_lowercase().contains("frame"), "{page}");
        assert_eq!(asked.recv().unwrap(), format!("/devtools/devtools_app.html?ws=x {address} origin:false"));

        // Nothing else of the browser, and not by another name.
        for (target, host) in [("/json/list", &own), ("/devtools/../json", &own), ("/devtools/browser/a", &"Host: evil.test\r\n".to_owned())] {
            assert!(read(ask(tools.port, target, host)).starts_with("HTTP/1.1 403"), "{target}");
        }
        assert!(asked.try_recv().is_err());
    }

    #[test]
    fn only_the_tools_open_the_socket() {
        let (address, asked) = browser("HTTP/1.1 101 Switching Protocols\r\n\r\n");
        let tools = Tools::start(&address).unwrap();
        let own = format!("127.0.0.1:{}", tools.port);
        let headers = |origin: &str| format!("Host: {own}\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n{origin}");
        for origin in ["", "Origin: https://evil.test\r\n", "Origin: null\r\n"] {
            assert!(read(ask(tools.port, "/devtools/page/A", &headers(origin))).starts_with("HTTP/1.1 403"), "{origin}");
        }
        let origin = format!("Origin: http://{own}\r\n");
        assert!(read(ask(tools.port, "/devtools/browser/A", &headers(&origin))).starts_with("HTTP/1.1 403"));
        assert!(asked.try_recv().is_err());

        let mut socket = ask(tools.port, "/devtools/page/A", &headers(&origin));
        let mut head = [0; 36];
        socket.read_exact(&mut head).unwrap();
        assert!(head.starts_with(b"HTTP/1.1 101"));
        assert_eq!(asked.recv().unwrap(), format!("/devtools/page/A {address} origin:false"));
        socket.write_all(b"ping").unwrap();
        let mut back = [0; 4];
        socket.read_exact(&mut back).unwrap();
        assert_eq!(&back, b"ping");

        // It does not outlive the tools.
        drop(tools);
        assert!(closed(socket));
    }

    #[test]
    fn takes_the_await_out_of_the_module_all_need() {
        // As in versions 157 to 159.
        let code = br#"var a=1,Fe=await(async()=>{if(P)return(await import("./browser/browser.js")).HostRuntime.HOST_RUNTIME;if(M)return 1;throw new Error("x")})();var k={};"#;
        let new = r#"import*as brisaHost from"./browser/browser.js";var a=1,Fe=brisaHost.HostRuntime.HOST_RUNTIME;var k={};"#;
        assert_eq!(std::str::from_utf8(&without_await(code)).unwrap(), new);
        let nested = br#"var a=await(async()=>{let r=(await import("./browser/browser.js")).HostRuntime.HOST_RUNTIME;(()=>{r.b()})();return r})();"#;
        for other in [&b"var a=1;"[..], b"await(async()=>{return 1})()", b"\xff", nested] {
            assert_eq!(&*without_await(other), other);
        }
    }

    #[test]
    fn takes_so_many_connections_and_no_more() {
        let (address, _asked) = browser("HTTP/1.1 200 OK\r\nContent-Length:0\r\n\r\n");
        let tools = Tools::start(&address).unwrap();
        let connect = || TcpStream::connect(("127.0.0.1", tools.port)).unwrap();
        // They say nothing yet.
        let waiting: Vec<_> = (0..MAX_CONNECTIONS).map(|_| connect()).collect();
        let one = connect();
        one.set_read_timeout(Some(TIMEOUT)).unwrap();
        assert!(closed(one));
        drop(waiting);
        let own = format!("Host: 127.0.0.1:{}\r\n", tools.port);
        let again = (0..50).any(|_| {
            thread::sleep(Duration::from_millis(20));
            let mut stream = connect();
            let mut text = String::new();
            let _ = write!(stream, "GET /devtools/a.js HTTP/1.1\r\n{own}\r\n");
            let _ = stream.read_to_string(&mut text);
            text.starts_with("HTTP/1.1 200")
        });
        assert!(again);
    }

    #[test]
    fn stops_when_dropped() {
        let tools = Tools::start("127.0.0.1:1").unwrap();
        let port = tools.port;
        assert!(read(ask(port, "/devtools/a.js", &format!("Host: 127.0.0.1:{port}\r\n"))).starts_with("HTTP/1.1 502"));
        drop(tools);
        let gone = (0..50).any(|_| {
            thread::sleep(Duration::from_millis(20));
            TcpStream::connect(("127.0.0.1", port)).is_err()
        });
        assert!(gone);
    }
}

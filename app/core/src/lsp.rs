//! Runs language servers (one per project and language) and passes their messages to the UI. The
//! protocol itself is the UI's job (app/client/lsp); here is only its framing: a `Content-Length` header.

use crate::languages;
use std::{
    collections::HashMap,
    io::{BufRead, BufReader, Read, Write},
    path::Path,
    process::{Child, Command, Stdio},
    sync::{Mutex, mpsc},
    time::{Duration, Instant},
};
use tauri::{State, ipc::Channel};

type Result<T> = std::result::Result<T, String>;

/// How long a server has to end by itself.
const GRACE: Duration = Duration::from_secs(2);
/// No real message comes near this; a broken header must not take all the memory.
const LIMIT: usize = 256 << 20;

/// A running server, and the queue its writer thread drains, so a busy server never holds up the window.
pub struct Running {
    child: Child,
    input: mpsc::Sender<String>,
}

/// By project and server.
#[derive(Default)]
pub struct Servers(Mutex<HashMap<(String, String), Running>>);

#[derive(Clone, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub enum Event {
    Message(String),
    /// The process ended. With what it wrote to standard error.
    Ended(String),
}

fn write_message(to: &mut impl Write, message: &str) -> std::io::Result<()> {
    write!(to, "Content-Length: {}\r\n\r\n{message}", message.len())?;
    to.flush()
}

/// The next message, or `None` when the server closed its output or broke the protocol.
fn read_message(from: &mut impl BufRead) -> Option<String> {
    let mut length = None;
    loop {
        let mut line = String::new();
        if from.read_line(&mut line).ok()? == 0 {
            return None;
        }
        let line = line.trim_end();
        if line.is_empty() {
            break;
        }
        if let Some((name, value)) = line.split_once(':')
            && name.eq_ignore_ascii_case("content-length")
        {
            length = value.trim().parse().ok();
        }
    }
    let mut body = vec![0; length.filter(|&n: &usize| n <= LIMIT)?];
    from.read_exact(&mut body).ok()?;
    String::from_utf8(body).ok()
}

/// Each running server: its process, project and name.
pub fn processes(servers: &Servers) -> Vec<(u32, String, String)> {
    let servers = servers.0.lock().unwrap();
    servers.iter().map(|((root, server), it)| (it.child.id(), root.clone(), server.clone())).collect()
}

/// How much of each end of the standard error is kept.
const KEPT: usize = 8000;

/// What a server wrote to standard error: its start, which tends to say what failed, and its end.
#[derive(Default)]
struct Said {
    first: Vec<u8>,
    last: Vec<u8>,
    cut: bool,
}

impl Said {
    fn add(&mut self, more: &[u8]) {
        let (start, rest) = more.split_at(more.len().min(KEPT - self.first.len()));
        self.first.extend_from_slice(start);
        self.last.extend_from_slice(rest);
        let extra = self.last.len().saturating_sub(KEPT);
        self.cut |= extra > 0;
        self.last.drain(..extra);
    }

    fn text(&self) -> String {
        let gap: &[u8] = if self.cut { "\n…\n".as_bytes() } else { b"" };
        let all = [&self.first, gap, &self.last].concat();
        String::from_utf8_lossy(&all).trim().to_owned()
    }
}

fn launch(mut command: Command, send: impl Fn(Event) -> bool + Send + 'static) -> Result<Running> {
    let mut child = command
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .map_err(|e| e.to_string())?;
    // Indexing a project takes every core: a little lower than the window, as terminals are.
    #[cfg(unix)]
    // SAFETY: plain system call; failure is ignored.
    unsafe {
        libc::setpriority(libc::PRIO_PROCESS, child.id() as libc::id_t, 6);
    }
    let mut stdin = child.stdin.take().ok_or("No input")?;
    let stdout = child.stdout.take().ok_or("No output")?;
    let mut stderr = child.stderr.take().ok_or("No error output")?;
    let (input, queue) = mpsc::channel::<String>();
    std::thread::spawn(move || {
        for message in queue {
            if write_message(&mut stdin, &message).is_err() {
                break;
            }
        }
    });
    let errors = std::thread::spawn(move || {
        let mut said = Said::default();
        let mut buffer = [0; 4096];
        while let Ok(n @ 1..) = stderr.read(&mut buffer) {
            said.add(&buffer[..n]);
        }
        said.text()
    });
    std::thread::spawn(move || {
        let mut stdout = BufReader::new(stdout);
        while let Some(message) = read_message(&mut stdout) {
            if !send(Event::Message(message)) {
                return;
            }
        }
        let said = errors.join().unwrap_or_default();
        send(Event::Ended(if said.is_empty() {
            "It ended without saying why.".into()
        } else {
            said
        }));
    });
    Ok(Running { child, input })
}

/// Asks the server to end, so it stops what it started (such as `cargo check`), and insists if it does not.
fn stop(Running { mut child, input }: Running) {
    let _ = input.send(r#"{"jsonrpc":"2.0","id":"stop","method":"shutdown"}"#.into());
    let _ = input.send(r#"{"jsonrpc":"2.0","method":"exit"}"#.into());
    drop(input);
    let start = Instant::now();
    while start.elapsed() < GRACE {
        if !matches!(child.try_wait(), Ok(None)) {
            return;
        }
        std::thread::sleep(Duration::from_millis(20));
    }
    let _ = child.kill();
    let _ = child.wait();
}

/// `path` is the program chosen in Settings, if any. Off the main thread: it starts a process.
#[tauri::command(async)]
pub fn lsp_start(
    root: String,
    server: String,
    path: String,
    output: Channel<Event>,
    state: State<Servers>,
) -> Result<()> {
    let command = languages::serve(&server, &path, Path::new(&root))?;
    let running = launch(command, move |event| output.send(event).is_ok())?;
    let old = state.0.lock().unwrap().insert((root, server), running);
    if let Some(old) = old {
        stop(old);
    }
    Ok(())
}

#[tauri::command]
pub fn lsp_send(
    root: String,
    server: String,
    message: String,
    state: State<Servers>,
) -> Result<()> {
    let gone = || "The language server is not running".to_owned();
    // Only queues the message: never waits for the server.
    let servers = state.0.lock().unwrap();
    let running = servers.get(&(root, server)).ok_or_else(gone)?;
    running.input.send(message).map_err(|_| gone())
}

/// Stops one server of a project, or all of them.
#[tauri::command(async)]
pub fn lsp_stop(root: String, server: Option<String>, state: State<Servers>) {
    let stopped: Vec<_> = {
        let mut servers = state.0.lock().unwrap();
        let mine =
            |of: &String, name: &String| *of == root && server.as_ref().is_none_or(|s| s == name);
        servers.extract_if(|(of, name), _| mine(of, name)).collect()
    };
    for (_, running) in stopped {
        stop(running);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn messages_are_framed_by_bytes() {
        let mut wire = Vec::new();
        write_message(&mut wire, r#"{"a":"ñ"}"#).unwrap();
        write_message(&mut wire, "{}").unwrap();
        let mut from = &wire[..];
        assert_eq!(read_message(&mut from).unwrap(), r#"{"a":"ñ"}"#);
        assert_eq!(read_message(&mut from).unwrap(), "{}");
        assert_eq!(read_message(&mut from), None);
        let other = "Content-Type: x\r\ncontent-length: 2\r\n\r\n{}";
        assert_eq!(read_message(&mut other.as_bytes()).unwrap(), "{}");
        assert_eq!(read_message(&mut "Nonsense: 2\r\n\r\n{}".as_bytes()), None);
    }

    #[test]
    fn keeps_both_ends_of_a_long_complaint() {
        let mut said = Said::default();
        said.add(b" TypeError: x\n");
        assert_eq!(said.text(), "TypeError: x");
        for _ in 0..100 {
            said.add(&[b'a'; 1000]);
        }
        said.add(b"the end\n");
        let text = said.text();
        assert!(text.starts_with("TypeError: x\n") && text.ends_with("the end"));
        assert!(text.contains("\n…\n") && text.len() < 2 * KEPT + 10);
    }

    #[cfg(unix)]
    fn shell(script: &str) -> (Running, mpsc::Receiver<Event>) {
        let (send, events) = mpsc::channel();
        let mut command = Command::new("/bin/sh");
        command.args(["-c", script]);
        let running = launch(command, move |event| send.send(event).is_ok()).unwrap();
        (running, events)
    }

    #[cfg(unix)]
    #[test]
    fn passes_messages_and_says_why_a_server_ended() {
        let wait = Duration::from_secs(10);
        let (running, events) = shell("exec cat");
        running.input.send("{\"id\":1}".into()).unwrap();
        assert!(matches!(events.recv_timeout(wait), Ok(Event::Message(m)) if m == "{\"id\":1}"));
        stop(running);

        let (mut running, events) = shell("echo 'no such component' >&2; exit 1");
        assert!(
            matches!(events.recv_timeout(wait), Ok(Event::Ended(m)) if m == "no such component")
        );
        running.child.wait().unwrap();
    }

    #[cfg(unix)]
    #[test]
    fn stopping_ends_a_server_that_does_not_listen() {
        let (running, _events) = shell("exec sleep 60");
        let pid = running.child.id() as libc::pid_t;
        stop(running);
        // SAFETY: signal 0 only asks whether the process exists.
        assert_ne!(unsafe { libc::kill(pid, 0) }, 0);
    }
}

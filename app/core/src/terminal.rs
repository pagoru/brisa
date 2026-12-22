use crate::output::Output;
use portable_pty::{Child, MasterPty, PtySize, native_pty_system};
#[cfg(unix)]
use std::time::{Duration, Instant};
use std::{
    collections::HashMap,
    io::{Read, Write},
    path::Path,
    sync::{Arc, Mutex, mpsc},
};
use tauri::{
    State,
    ipc::{Channel, InvokeResponseBody},
};

struct Pty {
    master: Box<dyn MasterPty + Send>,
    /// Keystrokes and pastes for the writer thread: the window never waits on a shell that is slow to read.
    input: mpsc::Sender<Vec<u8>>,
    child: Box<dyn Child + Send + Sync>,
    output: Arc<Output>,
}

#[derive(Default)]
pub struct Terminals(Mutex<HashMap<String, Pty>>);

type Result<T> = std::result::Result<T, String>;

/// How long a job has to stop by itself.
#[cfg(unix)]
const GRACE: Duration = Duration::from_secs(1);

fn err(e: impl std::fmt::Display) -> String {
    e.to_string()
}

fn size(cols: u16, rows: u16) -> PtySize {
    PtySize {
        cols,
        rows,
        pixel_width: 0,
        pixel_height: 0,
    }
}

/// Starts the user's login shell with the project's pinned versions. Output is streamed as raw bytes, the next piece after `pty_ready`; an empty one means it exited.
/// Off the main thread: it starts a process.
#[tauri::command(async)]
pub fn pty_spawn(
    id: String,
    cwd: String,
    cols: u16,
    rows: u16,
    output: Channel<InvokeResponseBody>,
    state: State<Terminals>,
) -> Result<()> {
    let pair = native_pty_system().openpty(size(cols, rows)).map_err(err)?;

    let environment = crate::toolchain::environment(Path::new(&cwd));
    let mut command = crate::toolchain::shell::command(&environment);
    command.cwd(cwd);
    command.env("TERM", "xterm-256color");
    command.env("COLORTERM", "truecolor");
    // Apps started from Finder have no locale, which breaks non-ASCII input.
    if std::env::var_os("LANG").is_none() {
        command.env("LANG", "en_US.UTF-8");
    }

    let child = pair.slave.spawn_command(command).map_err(err)?;
    // What the user starts (a Deno task, a build) must never starve the window of CPU: a little lower than
    // the app. The shell passes this on to everything it starts.
    #[cfg(unix)]
    if let Some(pid) = child.process_id() {
        // SAFETY: plain system call; failure (for example a pid that already ended) is ignored.
        unsafe {
            libc::setpriority(libc::PRIO_PROCESS, pid as libc::id_t, 6);
        }
    }
    let mut reader = pair.master.try_clone_reader().map_err(err)?;
    let mut writer = pair.master.take_writer().map_err(err)?;
    let printed = Arc::new(Output::default());
    let (input, queue) = mpsc::channel::<Vec<u8>>();
    std::thread::spawn(move || {
        for data in queue {
            if writer.write_all(&data).and_then(|_| writer.flush()).is_err() {
                break;
            }
        }
    });

    state.0.lock().unwrap().insert(
        id,
        Pty {
            master: pair.master,
            input,
            child,
            output: printed.clone(),
        },
    );

    // Both start once the terminal is known, or the window's first `pty_ready` would find nothing.
    let from = printed.clone();
    std::thread::spawn(move || {
        let mut buffer = [0u8; 16 * 1024];
        loop {
            let n = reader.read(&mut buffer).unwrap_or(0);
            if n == 0 || !from.push(&buffer[..n]) {
                break;
            }
        }
        from.end();
    });
    std::thread::spawn(move || {
        while let Some(piece) = printed.next() {
            let last = piece.is_empty();
            if output.send(InvokeResponseBody::Raw(piece)).is_err() || last {
                break;
            }
        }
        // Nobody listens any more: the reader must not wait for room.
        printed.close();
    });
    Ok(())
}

/// The window has handled the last piece of output and takes the next one.
#[tauri::command]
pub fn pty_ready(id: String, state: State<Terminals>) {
    if let Some(pty) = state.0.lock().unwrap().get(&id) {
        pty.output.ready();
    }
}

#[tauri::command]
pub fn pty_write(id: String, data: String, state: State<Terminals>) -> Result<()> {
    match state.0.lock().unwrap().get(&id) {
        Some(pty) => pty.input.send(data.into_bytes()).map_err(err),
        None => Ok(()),
    }
}

#[tauri::command]
pub fn pty_resize(id: String, cols: u16, rows: u16, state: State<Terminals>) -> Result<()> {
    match state.0.lock().unwrap().get(&id) {
        Some(pty) => pty.master.resize(size(cols, rows)).map_err(err),
        None => Ok(()),
    }
}

/// What each busy terminal is running, by terminal id. An idle shell is left out.
/// Async so that `ps` does not hold up the window.
#[tauri::command]
pub async fn pty_jobs(state: State<'_, Terminals>) -> Result<HashMap<String, String>> {
    Ok(jobs(&state))
}

/// The ports that each terminal's processes listen on, by terminal id.
/// Async so that `ps` and `lsof` do not hold up the window.
#[tauri::command]
pub async fn pty_ports(state: State<'_, Terminals>) -> Result<HashMap<String, Vec<u16>>> {
    #[cfg(unix)]
    {
        let shells: Vec<(String, u32)> = state
            .0
            .lock()
            .unwrap()
            .iter()
            .filter_map(|(id, pty)| Some((id.clone(), pty.child.process_id()?)))
            .collect();
        Ok(crate::ports::by_shell(&shells))
    }
    #[cfg(not(unix))]
    {
        let _ = state;
        Ok(HashMap::new())
    }
}

/// The process group of what was typed into the shell, while it has the terminal.
#[cfg(unix)]
fn foreground(pty: &Pty) -> Option<i32> {
    let group = pty.master.process_group_leader()?;
    let shell = pty.child.process_id()? as i32;
    (group > 0 && group != shell).then_some(group)
}

/// A shell is busy while it has a foreground job.
/// Jobs sent to the background with `&` are not seen.
#[cfg(unix)]
fn jobs(terminals: &Terminals) -> HashMap<String, String> {
    let busy: Vec<(String, i32)> = terminals
        .0
        .lock()
        .unwrap()
        .iter()
        .filter_map(|(id, pty)| Some((id.clone(), foreground(pty)?)))
        .collect();
    if busy.is_empty() {
        return HashMap::new();
    }
    let commands = crate::spawn::command("ps")
        .args(["-A", "-ww", "-o", "pgid=,pid=,command="])
        .output()
        .map(|out| String::from_utf8_lossy(&out.stdout).into_owned())
        .unwrap_or_default();
    busy.into_iter()
        .filter_map(|(id, group)| Some((id, short(command_of(&commands, group)?))))
        .collect()
}

/// Windows has no foreground process group to ask for.
#[cfg(not(unix))]
fn jobs(_: &Terminals) -> HashMap<String, String> {
    HashMap::new()
}

/// The command of the group's leader, or of another member if the leader of a pipeline is gone.
#[cfg(unix)]
fn command_of(ps: &str, group: i32) -> Option<&str> {
    let members = ps.lines().filter_map(|line| {
        let (pgid, rest) = line.trim_start().split_once(' ')?;
        let (pid, command) = rest.trim_start().split_once(' ')?;
        (pgid.parse() == Ok(group)).then(|| (pid.parse() == Ok(group), command.trim()))
    });
    members.max_by_key(|(leader, _)| *leader).map(|(_, c)| c)
}

/// Without folders (`/usr/local/bin/node /a/b/vite` is `node vite`) and not too long.
#[cfg(unix)]
fn short(command: &str) -> String {
    let words: Vec<&str> = command
        .split_whitespace()
        .map(|word| match word.starts_with('/') {
            true => word
                .rsplit('/')
                .find(|part| !part.is_empty())
                .unwrap_or(word),
            false => word,
        })
        .collect();
    let text = words.join(" ");
    match text.char_indices().nth(60) {
        Some((end, _)) => format!("{}…", &text[..end]),
        None => text,
    }
}

/// Async so that a job that takes a while to stop does not hold up the window.
#[tauri::command]
pub async fn pty_kill(id: String, state: State<'_, Terminals>) -> Result<()> {
    let pty = state.0.lock().unwrap().remove(&id);
    end(pty.into_iter().collect());
    Ok(())
}

/// Ends every terminal, before the app exits.
pub fn close_all(terminals: &Terminals) {
    let all = terminals
        .0
        .lock()
        .unwrap()
        .drain()
        .map(|(_, pty)| pty)
        .collect();
    end(all);
}

fn end(ptys: Vec<Pty>) {
    ptys.iter().for_each(|pty| pty.output.close());
    #[cfg(unix)]
    stop_jobs(&ptys);
    for mut pty in ptys {
        let _ = pty.child.kill();
        let _ = pty.child.wait();
    }
}

/// Hanging up is not enough: `deno task`, for one, can outlive its terminal, with nothing left
/// to stop it from. What is still there after a moment is killed. Background jobs are left alone.
#[cfg(unix)]
fn stop_jobs(ptys: &[Pty]) {
    let mut groups: Vec<i32> = ptys.iter().filter_map(foreground).collect();
    // SAFETY: `killpg` only takes numbers.
    let signal = |group: i32, signal: i32| unsafe { libc::killpg(group, signal) } == 0;
    for &group in &groups {
        signal(group, libc::SIGHUP);
    }
    let start = Instant::now();
    while !groups.is_empty() && start.elapsed() < GRACE {
        std::thread::sleep(Duration::from_millis(20));
        groups.retain(|&group| signal(group, 0));
    }
    for group in groups {
        signal(group, libc::SIGKILL);
    }
}

#[cfg(all(test, unix))]
mod tests {
    use super::*;

    fn wait_for(terminals: &Terminals, expected: Option<&str>) -> bool {
        let start = Instant::now();
        while start.elapsed() < Duration::from_secs(10) {
            if jobs(terminals).get("t").map(String::as_str) == expected {
                return true;
            }
            std::thread::sleep(Duration::from_millis(50));
        }
        false
    }

    fn shell() -> Terminals {
        let pair = native_pty_system().openpty(size(80, 24)).unwrap();
        let mut command = portable_pty::CommandBuilder::new("/bin/sh");
        command.arg("-i");
        let child = pair.slave.spawn_command(command).unwrap();
        let mut reader = pair.master.try_clone_reader().unwrap();
        std::thread::spawn(move || std::io::copy(&mut reader, &mut std::io::sink()));
        let mut writer = pair.master.take_writer().unwrap();
        let (input, queue) = mpsc::channel::<Vec<u8>>();
        std::thread::spawn(move || {
            for data in queue {
                if writer.write_all(&data).is_err() {
                    break;
                }
            }
        });
        let terminals = Terminals::default();
        let pty = Pty {
            master: pair.master,
            input,
            child,
            output: Arc::default(),
        };
        terminals.0.lock().unwrap().insert("t".into(), pty);
        assert!(wait_for(&terminals, None));
        terminals
    }

    fn write(terminals: &Terminals, text: &[u8]) {
        let all = terminals.0.lock().unwrap();
        all["t"].input.send(text.to_vec()).unwrap();
    }

    #[test]
    fn reports_what_a_shell_is_running() {
        let terminals = shell();
        write(&terminals, b"/bin/sleep 30\r");
        assert!(wait_for(&terminals, Some("sleep 30")));
        write(&terminals, b"\x03");
        assert!(wait_for(&terminals, None));
        close_all(&terminals);
    }

    #[test]
    fn closing_ends_a_job_that_ignores_the_hang_up() {
        let terminals = shell();
        write(
            &terminals,
            b"/bin/sh -c 'trap \"\" HUP; exec /bin/sleep 31'\r",
        );
        assert!(wait_for(&terminals, Some("sleep 31")));
        let group = foreground(&terminals.0.lock().unwrap()["t"]).unwrap();
        close_all(&terminals);
        let start = Instant::now();
        // SAFETY: signal 0 only asks whether the group exists.
        while unsafe { libc::killpg(group, 0) } == 0 {
            assert!(
                start.elapsed() < Duration::from_secs(5),
                "the job is still running"
            );
            std::thread::sleep(Duration::from_millis(20));
        }
    }

    #[test]
    fn finds_and_shortens_commands() {
        let ps = "  7     9 grep x\n  7     7 /usr/bin/node /a/b/vite --port 1\n  8    10 cat\n";
        assert_eq!(command_of(ps, 7).map(short).unwrap(), "node vite --port 1");
        assert_eq!(command_of(ps, 8), Some("cat"));
        assert_eq!(command_of(ps, 9), None);
    }
}

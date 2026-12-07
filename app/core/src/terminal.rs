use portable_pty::{Child, CommandBuilder, MasterPty, PtySize, native_pty_system};
use std::{
    collections::HashMap,
    io::{Read, Write},
    sync::Mutex,
};
use tauri::{
    State,
    ipc::{Channel, InvokeResponseBody},
};

struct Pty {
    master: Box<dyn MasterPty + Send>,
    writer: Box<dyn Write + Send>,
    child: Box<dyn Child + Send + Sync>,
}

#[derive(Default)]
pub struct Terminals(Mutex<HashMap<String, Pty>>);

type Result<T> = std::result::Result<T, String>;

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

/// Starts the user's login shell. Output is streamed as raw bytes; an empty chunk means it exited.
#[tauri::command]
pub fn pty_spawn(
    id: String,
    cwd: String,
    cols: u16,
    rows: u16,
    output: Channel<InvokeResponseBody>,
    state: State<Terminals>,
) -> Result<()> {
    let pair = native_pty_system().openpty(size(cols, rows)).map_err(err)?;

    let mut command = if cfg!(windows) {
        CommandBuilder::new("powershell.exe")
    } else {
        let shell = std::env::var("SHELL").unwrap_or_else(|_| "/bin/sh".into());
        let mut command = CommandBuilder::new(shell);
        command.arg("-l");
        command
    };
    command.cwd(cwd);
    command.env("TERM", "xterm-256color");
    command.env("COLORTERM", "truecolor");
    // Apps started from Finder have no locale, which breaks non-ASCII input.
    if std::env::var_os("LANG").is_none() {
        command.env("LANG", "en_US.UTF-8");
    }

    let child = pair.slave.spawn_command(command).map_err(err)?;
    let mut reader = pair.master.try_clone_reader().map_err(err)?;
    let writer = pair.master.take_writer().map_err(err)?;

    std::thread::spawn(move || {
        let mut buffer = [0u8; 16 * 1024];
        loop {
            let n = reader.read(&mut buffer).unwrap_or(0);
            let sent = output.send(InvokeResponseBody::Raw(buffer[..n].to_vec()));
            if n == 0 || sent.is_err() {
                break;
            }
        }
    });

    state.0.lock().unwrap().insert(
        id,
        Pty {
            master: pair.master,
            writer,
            child,
        },
    );
    Ok(())
}

#[tauri::command]
pub fn pty_write(id: String, data: String, state: State<Terminals>) -> Result<()> {
    match state.0.lock().unwrap().get_mut(&id) {
        Some(pty) => pty.writer.write_all(data.as_bytes()).map_err(err),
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

#[tauri::command]
pub fn pty_kill(id: String, state: State<Terminals>) {
    if let Some(mut pty) = state.0.lock().unwrap().remove(&id) {
        let _ = pty.child.kill();
        let _ = pty.child.wait();
    }
}

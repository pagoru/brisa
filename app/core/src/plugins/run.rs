//! Programs that plugins run, with the toolchain of the project. The UI checks the permissions.

use super::{Result, err};
use serde::{Deserialize, Serialize};
use std::{collections::HashMap, path::Path, process::Stdio, sync::Mutex, time::Duration};
use tauri::{State, ipc::Channel};
use tokio::{
    io::{AsyncRead, AsyncReadExt, AsyncWriteExt},
    process::Command,
    sync::{mpsc, oneshot},
};

#[derive(Deserialize)]
pub struct Program {
    root: String,
    program: String,
    args: Vec<String>,
    cwd: String,
    env: HashMap<String, String>,
}

#[derive(Serialize)]
pub struct Output {
    code: i32,
    out: String,
    error: String,
}

/// Never runs a program of a project that is not trusted.
fn command(it: &Program) -> Result<Command> {
    crate::git::trust::check(&it.root)?;
    let cwd = Path::new(&it.cwd);
    let mut command = crate::spawn::command(&it.program);
    crate::toolchain::apply(&mut command, cwd);
    command.args(&it.args).current_dir(cwd).envs(&it.env);
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        // No console window.
        command.creation_flags(0x0800_0000);
    }
    let mut command = Command::from(command);
    command.stdin(Stdio::piped()).stdout(Stdio::piped()).stderr(Stdio::piped()).kill_on_drop(true);
    Ok(command)
}

fn missing(program: &str, e: &std::io::Error) -> String {
    if e.kind() == std::io::ErrorKind::NotFound { format!("{program} is not installed") } else { format!("{program}: {e}") }
}

/// Waits for the end, at most `timeout` seconds.
#[tauri::command]
pub async fn plugin_run(it: Program, input: Option<String>, timeout: Option<f64>) -> Result<Output> {
    let mut child = command(&it)?.spawn().map_err(|e| missing(&it.program, &e))?;
    let mut stdin = child.stdin.take().ok_or("No input")?;
    let feed = async move {
        // A program that does not read its input is not an error.
        let _ = stdin.write_all(input.unwrap_or_default().as_bytes()).await;
    };
    let both = async { tokio::join!(feed, child.wait_with_output()).1 };
    let output = match timeout {
        Some(seconds) => tokio::time::timeout(Duration::from_secs_f64(seconds.clamp(0.0, 1e6)), both)
            .await
            .map_err(|_| format!("{} took longer than {seconds} s", it.program))?,
        None => both.await,
    }
    .map_err(err)?;
    Ok(Output {
        code: output.status.code().unwrap_or(-1),
        out: String::from_utf8_lossy(&output.stdout).into_owned(),
        error: String::from_utf8_lossy(&output.stderr).into_owned(),
    })
}

struct Child {
    input: mpsc::UnboundedSender<String>,
    /// Dropped or used, it ends the program.
    stop: oneshot::Sender<()>,
}

#[derive(Default)]
pub struct Children(Mutex<HashMap<String, Child>>);

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum Event {
    Out(String),
    Error(String),
    Ended(i32),
}

/// Sends the text as it comes. A character cut in two waits for its other half.
async fn pass(mut from: impl AsyncRead + Unpin, output: Channel<Event>, wrap: fn(String) -> Event) {
    let (mut held, mut buffer) = (Vec::new(), [0; 8192]);
    while let Ok(n @ 1..) = from.read(&mut buffer).await {
        held.extend_from_slice(&buffer[..n]);
        let whole = match std::str::from_utf8(&held) {
            Err(e) if e.error_len().is_none() => e.valid_up_to(),
            _ => held.len(),
        };
        let text: Vec<u8> = held.drain(..whole).collect();
        let _ = output.send(wrap(String::from_utf8_lossy(&text).into_owned()));
    }
}

#[tauri::command]
pub async fn plugin_start(key: String, it: Program, output: Channel<Event>, children: State<'_, Children>) -> Result<()> {
    let mut child = command(&it)?.spawn().map_err(|e| missing(&it.program, &e))?;
    let mut stdin = child.stdin.take().ok_or("No input")?;
    let (stdout, stderr) = (child.stdout.take().ok_or("No output")?, child.stderr.take().ok_or("No output")?);
    let (input, mut queue) = mpsc::unbounded_channel::<String>();
    let (stop, stopped) = oneshot::channel();
    children.0.lock().unwrap().insert(key, Child { input, stop });
    tokio::spawn(async move {
        while let Some(text) = queue.recv().await {
            if stdin.write_all(text.as_bytes()).await.is_err() || stdin.flush().await.is_err() {
                break;
            }
        }
    });
    tokio::spawn(async move {
        let texts = [
            tokio::spawn(pass(stdout, output.clone(), Event::Out)),
            tokio::spawn(pass(stderr, output.clone(), Event::Error)),
        ];
        let code = tokio::select! {
            status = child.wait() => status.ok().and_then(|status| status.code()).unwrap_or(-1),
            _ = stopped => {
                let _ = child.kill().await;
                -1
            }
        };
        for text in texts {
            // What it started may keep its output open.
            let _ = tokio::time::timeout(Duration::from_secs(1), text).await;
        }
        let _ = output.send(Event::Ended(code));
    });
    Ok(())
}

#[tauri::command]
pub fn plugin_write(key: String, text: String, children: State<Children>) -> Result<()> {
    let children = children.0.lock().unwrap();
    children.get(&key).and_then(|child| child.input.send(text).ok()).ok_or_else(|| "The program has ended".into())
}

#[tauri::command]
pub fn plugin_stop(key: String, children: State<Children>) {
    if let Some(child) = children.0.lock().unwrap().remove(&key) {
        let _ = child.stop.send(());
    }
}

/// Where a program is, in the toolchain of the project or the system's.
#[tauri::command]
pub async fn plugin_find(root: String, program: String) -> Option<String> {
    let environment = crate::toolchain::environment(Path::new(&root));
    let own = environment.variables().into_iter().find(|(name, _)| *name == "PATH").map(|(_, value)| value);
    let paths = own.or_else(|| crate::spawn::var("PATH"))?;
    let names = if cfg!(windows) { vec![format!("{program}.exe"), format!("{program}.cmd")] } else { vec![program] };
    std::env::split_paths(&paths)
        .flat_map(|folder| names.iter().map(move |name| folder.join(name)).collect::<Vec<_>>())
        .find(|path| path.is_file())
        .map(|path| path.to_string_lossy().into_owned())
}

/// Any git command, for a plugin that may change the repository.
#[tauri::command]
pub async fn plugin_git(root: String, args: Vec<String>) -> Result<String> {
    crate::git::run::blocking(move || {
        crate::git::trust::check(&root)?;
        let args: Vec<_> = args.iter().map(String::as_str).collect();
        crate::git::run::read(&root, &args)
    })
    .await
}

#[cfg(all(test, unix))]
mod tests {
    use super::*;

    fn program(args: &[&str]) -> Program {
        let folder = std::env::temp_dir().to_string_lossy().into_owned();
        Program { root: folder.clone(), program: args[0].into(), args: args[1..].iter().map(|&it| it.into()).collect(), cwd: folder, env: HashMap::new() }
    }

    #[tokio::test]
    async fn gives_what_a_program_says() {
        let output = plugin_run(program(&["sh", "-c", "cat; echo bad >&2; exit 3"]), Some("in".into()), None).await.unwrap();
        assert_eq!((output.code, &*output.out, &*output.error), (3, "in", "bad\n"));
    }

    #[tokio::test]
    async fn stops_at_the_time_limit() {
        assert!(plugin_run(program(&["sleep", "5"]), None, Some(0.1)).await.is_err());
        assert!(plugin_run(program(&["no-such-program"]), None, None).await.is_err_and(|e| e.contains("not installed")));
    }
}

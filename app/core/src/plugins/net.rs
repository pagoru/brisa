//! Requests of plugins. The window's own rules let it reach nothing, so they go through here, after the
//! UI has checked the permission.

use super::{Result, err};
use base64::{Engine, engine::general_purpose::STANDARD};
use serde::Serialize;
use sha2::{Digest, Sha256};
use std::{
    collections::BTreeMap,
    path::Path,
    sync::{LazyLock, Mutex},
    time::Duration,
};
use tauri::ipc::Channel;
use tokio::{io::AsyncWriteExt, sync::oneshot};

static CLIENT: LazyLock<reqwest::Result<reqwest::Client>> = LazyLock::new(|| {
    reqwest::Client::builder()
        .user_agent(concat!("brisa/", env!("CARGO_PKG_VERSION")))
        .connect_timeout(Duration::from_secs(20))
        .read_timeout(QUIET)
        // Another address may not be allowed: the UI follows them, one by one.
        .redirect(reqwest::redirect::Policy::none())
        .build()
});

/// The longest that a request may take, and the most that it may bring. A download goes to a file, and has neither.
const LONGEST: Duration = Duration::from_secs(600);
const LARGEST: usize = 100 << 20;
/// A server that says nothing for this long is gone.
const QUIET: Duration = Duration::from_secs(300);

/// The requests that wait, to stop them.
static WAITING: Mutex<BTreeMap<String, oneshot::Sender<()>>> = Mutex::new(BTreeMap::new());

fn client() -> Result<&'static reqwest::Client> {
    CLIENT.as_ref().map_err(err)
}

#[derive(Serialize)]
pub struct Answer {
    status: u16,
    headers: Vec<(String, String)>,
    /// Base64.
    body: String,
}

/// With its causes, which say what went wrong.
fn why(e: reqwest::Error) -> String {
    let mut text = e.to_string();
    let mut cause = std::error::Error::source(&e);
    while let Some(e) = cause {
        text += &format!(": {e}");
        cause = e.source();
    }
    text
}

#[tauri::command]
pub async fn plugin_fetch(key: String, url: String, method: String, headers: Vec<(String, String)>, body: Option<String>) -> Result<Answer> {
    let (stop, stopped) = oneshot::channel();
    WAITING.lock().unwrap().insert(key.clone(), stop);
    let answer = tokio::select! {
        answer = tokio::time::timeout(LONGEST, fetch(url, method, headers, body)) => answer.unwrap_or_else(|_| Err("It took longer than 10 minutes".into())),
        _ = stopped => Err("It was stopped".into()),
    };
    WAITING.lock().unwrap().remove(&key);
    answer
}

/// Ends a request that nobody waits for anymore.
#[tauri::command]
pub fn plugin_fetch_stop(key: String) {
    WAITING.lock().unwrap().remove(&key);
}

async fn fetch(url: String, method: String, headers: Vec<(String, String)>, body: Option<String>) -> Result<Answer> {
    let method = reqwest::Method::from_bytes(method.as_bytes()).map_err(err)?;
    let mut request = client()?.request(method, &url);
    for (name, value) in headers {
        request = request.header(name, value);
    }
    if let Some(body) = body {
        request = request.body(STANDARD.decode(body).map_err(err)?);
    }
    let mut answer = request.send().await.map_err(why)?;
    let headers = answer.headers().iter().map(|(name, value)| (name.to_string(), String::from_utf8_lossy(value.as_bytes()).into_owned())).collect();
    let mut body = Vec::new();
    while let Some(part) = answer.chunk().await.map_err(why)? {
        body.extend_from_slice(&part);
        if body.len() > LARGEST {
            return Err("What came is larger than 100 MB: download it to a file".into());
        }
    }
    Ok(Answer { status: answer.status().as_u16(), headers, body: STANDARD.encode(body) })
}

/// Saves what is at an address. The file is there only when it is whole, and has the checksum that was given.
#[tauri::command]
pub async fn plugin_download(url: String, path: String, sha256: Option<String>, progress: Channel<(u64, Option<u64>)>) -> Result<Option<String>> {
    let mut answer = client()?.get(&url).send().await.map_err(why)?;
    if answer.status().is_redirection() {
        let next = answer.headers().get("location").and_then(|to| to.to_str().ok()).ok_or("It leads nowhere")?;
        return Ok(Some(answer.url().join(next).map_err(err)?.into()));
    }
    answer.error_for_status_ref().map_err(why)?;
    let path = Path::new(&path);
    if let Some(folder) = path.parent() {
        tokio::fs::create_dir_all(folder).await.map_err(err)?;
    }
    let mut name = path.as_os_str().to_owned();
    name.push(".download");
    let partial = Path::new(&name);
    let whole = answer.content_length();
    let (mut file, mut hash, mut done) = (tokio::fs::File::create(partial).await.map_err(err)?, Sha256::new(), 0);
    let result: Result<()> = async {
        while let Some(part) = answer.chunk().await.map_err(why)? {
            file.write_all(&part).await.map_err(err)?;
            hash.update(&part);
            done += part.len() as u64;
            let _ = progress.send((done, whole));
        }
        file.flush().await.map_err(err)?;
        let found: String = hash.finalize().iter().map(|byte| format!("{byte:02x}")).collect();
        match sha256 {
            Some(expected) if !expected.eq_ignore_ascii_case(&found) => Err("What came is not what was expected: its checksum is another one".into()),
            _ => tokio::fs::rename(partial, path).await.map_err(err),
        }
    }
    .await;
    if result.is_err() {
        let _ = tokio::fs::remove_file(partial).await;
    }
    result.map(|()| None)
}

/// GitHub's REST API with the account of `gh`, whose token the plugin never gets. The UI checks the permission.
#[tauri::command]
pub async fn plugin_github(method: String, path: String, body: Option<String>) -> Result<String> {
    let plain = path.starts_with('/') && !path.contains("..") && !path.contains("://");
    if !plain || !method.chars().all(|c| c.is_ascii_alphabetic()) {
        return Err(format!("“{path}” is no path of GitHub's API: write one such as /user/repos"));
    }
    let mut child = crate::spawn::command("gh")
        .args(["api", "--hostname", "github.com", "--method", &method.to_uppercase(), &path])
        .args(if body.is_some() { &["--input", "-"][..] } else { &[] })
        .env("GH_PROMPT_DISABLED", "1")
        .stdin(std::process::Stdio::piped())
        .stdout(std::process::Stdio::piped())
        .stderr(std::process::Stdio::piped())
        .spawn()
        .map_err(|_| "The GitHub CLI (gh) is not installed")?;
    if let (Some(mut input), Some(body)) = (child.stdin.take(), body) {
        std::io::Write::write_all(&mut input, body.as_bytes()).map_err(super::err)?;
    }
    let output = child.wait_with_output().map_err(super::err)?;
    if output.status.success() { Ok(String::from_utf8_lossy(&output.stdout).trim().to_owned()) } else { Err(String::from_utf8_lossy(&output.stderr).trim().to_owned()) }
}

#[cfg(test)]
mod tests {
    use super::*;
    use tokio::io::AsyncReadExt;

    /// A server that answers with `head`, and then zeros until nobody listens.
    async fn endless(head: &'static str) -> String {
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let url = format!("http://{}/", listener.local_addr().unwrap());
        tokio::spawn(async move {
            while let Ok((mut socket, _)) = listener.accept().await {
                let _ = socket.read(&mut [0; 4096]).await;
                let _ = socket.write_all(head.as_bytes()).await;
                while !head.is_empty() && socket.write_all(&[0; 65536]).await.is_ok() {}
                // Says nothing, and stays.
                tokio::time::sleep(Duration::from_secs(60)).await;
            }
        });
        url
    }
    fn ask(key: &str, url: String) -> impl Future<Output = Result<Answer>> {
        plugin_fetch(key.into(), url, "GET".into(), Vec::new(), None)
    }

    #[tokio::test]
    async fn an_answer_without_an_end_is_refused() {
        let url = endless("HTTP/1.1 200 OK\r\nConnection: close\r\n\r\n").await;
        assert!(ask("large", url).await.is_err_and(|e| e.contains("100 MB")));
    }

    #[tokio::test]
    async fn a_request_can_be_stopped() {
        let going = tokio::spawn(ask("quiet", endless("").await));
        while !WAITING.lock().unwrap().contains_key("quiet") {
            tokio::time::sleep(Duration::from_millis(5)).await;
        }
        plugin_fetch_stop("quiet".into());
        assert!(going.await.unwrap().is_err_and(|e| e.contains("stopped")));
        assert!(!WAITING.lock().unwrap().contains_key("quiet"));
    }
}

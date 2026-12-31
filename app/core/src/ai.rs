//! Inline completion from a local Ollama server. The window may not reach other addresses itself.

use reqwest::{Client, Response, StatusCode};
use serde_json::{Value, json};
use std::{
    collections::HashMap,
    sync::{
        Mutex,
        atomic::{AtomicU64, Ordering},
    },
    time::Duration,
};
use tauri::State;
use tokio::sync::oneshot;

type Result<T> = std::result::Result<T, String>;

/// Loading a model into memory can take most of a minute.
const TIMEOUT: Duration = Duration::from_secs(60);
/// Nobody waits for this one, and a big model on a slow disk takes its time.
const LOADING: Duration = Duration::from_secs(300);
/// How long Ollama keeps the model after each `ai_keep`. Short, so that a crash of Brisa frees the memory too.
const KEEP: &str = "10m";
/// Where a short suggestion ends, at the first end of a word after this many characters.
const SHORT: usize = 20;

/// How much is suggested at once.
#[derive(Clone, Copy, PartialEq, serde::Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Length {
    /// Some words, at most the rest of the line.
    Short,
    Line,
    /// Several lines, up to an empty one.
    Long,
}

impl Length {
    /// The most the model may write. The shorter ones are ended before, by `enough`.
    fn tokens(self) -> u32 {
        if self == Length::Long { 128 } else { 64 }
    }
}

/// The question each editor waits for, by the key the UI gave it. A newer one replaces it.
#[derive(Default)]
pub struct Asked(Mutex<HashMap<String, (u64, oneshot::Sender<()>)>>);

/// What Ollama is sent to fill the gap between `prefix` and `suffix`.
fn question(model: &str, prefix: &str, suffix: &str, length: Length) -> Value {
    let options = json!({ "num_predict": length.tokens(), "temperature": 0, "stop": ["\n\n"] });
    let mut body = json!({ "model": model, "stream": true, "options": options });
    // Ollama's StarCoder has no template for a gap, so it is written with the model's own marks.
    if model.contains("starcoder") {
        body["raw"] = true.into();
        body["prompt"] = format!("<fim_prefix>{prefix}<fim_suffix>{suffix}<fim_middle>").into();
        body["options"]["stop"] = json!(["\n\n", "<|endoftext|>", "<file_sep>", "<fim_prefix>"]);
    } else {
        body["prompt"] = prefix.into();
        // With an empty one, as at the end of a file, Ollama takes the text for a question in a chat.
        body["suffix"] = if suffix.is_empty() { "\n" } else { suffix }.into();
    }
    body
}

fn client(patience: Duration) -> Result<Client> {
    Client::builder()
        .no_proxy()
        .connect_timeout(Duration::from_secs(2))
        .timeout(patience)
        .build()
        .map_err(|e| e.to_string())
}

/// Why there is no answer, and what to do about it.
fn unreachable(endpoint: &str, e: reqwest::Error) -> String {
    if e.is_connect() {
        format!("Ollama is not running at {endpoint}. Start it with `ollama serve`.")
    } else {
        format!("Ollama did not answer: {e}")
    }
}

async fn generate(endpoint: &str, model: &str, body: Value, patience: Duration) -> Result<Response> {
    let endpoint = endpoint.trim_end_matches('/');
    let answer = client(patience)?
        .post(format!("{endpoint}/api/generate"))
        .header("content-type", "application/json")
        .body(body.to_string())
        .send()
        .await
        .map_err(|e| unreachable(endpoint, e))?;
    let status = answer.status();
    if status.is_success() {
        return Ok(answer);
    }
    if status == StatusCode::NOT_FOUND {
        return Err(format!(
            "Ollama does not have the model {model}. Get it with `ollama pull {model}`."
        ));
    }
    let text = answer.text().await.map_err(|e| e.to_string())?;
    let json: Value = serde_json::from_str(&text).unwrap_or_default();
    let why = json["error"].as_str().unwrap_or("no reason given");
    Err(format!("Ollama answered {status}: {why}"))
}

/// Reads the answer as it is written, a JSON object in each line, and leaves when it is long enough.
async fn ask(endpoint: &str, model: &str, prefix: &str, suffix: &str, length: Length) -> Result<String> {
    let body = question(model, prefix, suffix, length);
    let mut answer = generate(endpoint, model, body, TIMEOUT).await?;
    let (mut unread, mut text, mut ran_out) = (Vec::new(), String::new(), false);
    loop {
        let part = answer.chunk().await.map_err(|e| format!("Ollama did not answer: {e}"))?;
        let ended = part.is_none();
        unread.extend_from_slice(&part.unwrap_or_default());
        // The last line may come without its end.
        while let Some(end) = unread.iter().position(|b| *b == b'\n').or(ended.then_some(unread.len())) {
            let line: Vec<u8> = unread.drain(..(end + 1).min(unread.len())).collect();
            let json: Value = serde_json::from_slice(&line).unwrap_or_default();
            if let Some(why) = json["error"].as_str() {
                return Err(format!("Ollama stopped: {why}"));
            }
            text += json["response"].as_str().unwrap_or_default();
            ran_out |= json["done_reason"] == "length";
            if let Some(found) = enough(&text, length) {
                return Ok(found.to_owned());
            }
            if unread.is_empty() {
                break;
            }
        }
        if ended {
            return Ok(whole_lines(&text, ran_out).to_owned());
        }
    }
}

/// What of `text` is suggested, once there is as much as `length` asks for.
fn enough(text: &str, length: Length) -> Option<&str> {
    if length == Length::Long {
        return None;
    }
    // At the end of a line the answer starts with the next one.
    let start = text.len() - text.trim_start().len();
    let line = &text[start..];
    let word = |c: char| c.is_alphanumeric() || c == '_' || c == '$';
    let mut before = ' ';
    for (count, (at, c)) in line.char_indices().enumerate() {
        let short = length == Length::Short && count >= SHORT && !(word(before) && word(c));
        if c == '\n' || short {
            return Some(text[..start + at].trim_end());
        }
        before = c;
    }
    None
}

/// Without a prompt Ollama only loads the model. Completions leave the time it is given here as it is.
async fn keep(endpoint: &str, model: &str) -> Result<()> {
    let body = json!({ "model": model, "stream": false, "keep_alive": KEEP });
    generate(endpoint, model, body, LOADING).await.map(|_| ())
}

/// Without the last line when the model ran out of tokens in it: half a line only breaks the code.
fn whole_lines(text: &str, ran_out: bool) -> &str {
    if ran_out { text.rsplit_once('\n').map_or("", |(whole, _)| whole) } else { text }
}

#[derive(Debug, PartialEq, serde::Serialize)]
pub struct Status {
    version: String,
    /// Ollama has downloaded the model.
    installed: bool,
    /// The model is in memory, so it answers at once.
    loaded: bool,
}

/// Whether one of Ollama's `models` is `model`. Without a tag it means `latest`.
fn has(models: &Value, model: &str) -> bool {
    let full = if model.contains(':') {
        model.to_owned()
    } else {
        format!("{model}:latest")
    };
    let mut names = models["models"].as_array().into_iter().flatten();
    names.any(|m| {
        m["name"]
            .as_str()
            .is_some_and(|name| name.eq_ignore_ascii_case(&full))
    })
}

async fn status(endpoint: &str, model: &str) -> Result<Status> {
    let endpoint = endpoint.trim_end_matches('/');
    let client = client(Duration::from_secs(5))?;
    let get = async |path: &str| -> Result<Value> {
        let answer = client.get(format!("{endpoint}/api/{path}")).send().await;
        let answer = answer.map_err(|e| unreachable(endpoint, e))?;
        if !answer.status().is_success() {
            return Err(format!(
                "{endpoint} answered {}. Is it Ollama?",
                answer.status()
            ));
        }
        let text = answer.text().await.map_err(|e| e.to_string())?;
        serde_json::from_str(&text)
            .map_err(|_| format!("{endpoint} does not answer as Ollama does."))
    };
    let version = get("version").await?;
    Ok(Status {
        version: version["version"]
            .as_str()
            .unwrap_or("of an unknown version")
            .to_owned(),
        installed: has(&get("tags").await?, model),
        loaded: has(&get("ps").await?, model),
    })
}

/// How Ollama is, for the AI card. It loads no model.
#[tauri::command]
pub async fn ai_status(endpoint: String, model: String) -> Result<Status> {
    status(&endpoint, &model).await
}

/// Loads the model, or gives it more time in memory. The UI repeats it while the model has to stay.
#[tauri::command]
pub async fn ai_keep(endpoint: String, model: String) -> Result<()> {
    keep(&endpoint, &model).await
}

/// Text for the gap between `prefix` and `suffix`, or `None` when a newer question or `ai_cancel` ended this one.
#[tauri::command]
pub async fn ai_complete(
    key: String,
    endpoint: String,
    model: String,
    prefix: String,
    suffix: String,
    length: Length,
    asked: State<'_, Asked>,
) -> Result<Option<String>> {
    static COUNT: AtomicU64 = AtomicU64::new(0);
    let turn = COUNT.fetch_add(1, Ordering::Relaxed);
    let (cancel, cancelled) = oneshot::channel();
    // The one it replaces ends here, as its sender is dropped. Ollama stops when the connection closes.
    asked.0.lock().unwrap().insert(key.clone(), (turn, cancel));
    let outcome = tokio::select! {
        outcome = ask(&endpoint, &model, &prefix, &suffix, length) => outcome.map(Some),
        _ = cancelled => Ok(None),
    };
    let mut asked = asked.0.lock().unwrap();
    if asked.get(&key).is_some_and(|(of, _)| *of == turn) {
        asked.remove(&key);
    }
    outcome
}

#[tauri::command]
pub fn ai_cancel(key: String, asked: State<'_, Asked>) {
    asked.0.lock().unwrap().remove(&key);
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::{
        io::{BufRead, BufReader, Read, Write},
        net::TcpListener,
    };

    /// Answers one request with `status` and `body`, and returns what it was sent.
    fn serve(status: &str, body: &str) -> (String, std::thread::JoinHandle<Value>) {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let address = format!("http://{}/", listener.local_addr().unwrap());
        let answer = format!(
            "HTTP/1.1 {status}\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}",
            body.len()
        );
        let served = std::thread::spawn(move || {
            let (stream, _) = listener.accept().unwrap();
            let mut from = BufReader::new(stream);
            let mut length = 0;
            loop {
                let mut line = String::new();
                from.read_line(&mut line).unwrap();
                if let Some(value) = line.to_lowercase().strip_prefix("content-length:") {
                    length = value.trim().parse().unwrap();
                }
                if line.trim().is_empty() {
                    break;
                }
            }
            let mut sent = vec![0; length];
            from.read_exact(&mut sent).unwrap();
            from.get_mut().write_all(answer.as_bytes()).unwrap();
            serde_json::from_slice(&sent).unwrap()
        });
        (address, served)
    }

    #[tokio::test]
    async fn asks_to_fill_the_gap() {
        let (address, served) = serve("200 OK", r#"{"response":"a + b"}"#);
        let found = ask(&address, "qwen2.5-coder", "fn f() {", "}", Length::Long).await;
        assert_eq!(found.unwrap(), "a + b");
        let sent = served.join().unwrap();
        assert_eq!(
            (&sent["prompt"], &sent["suffix"]),
            (&json!("fn f() {"), &json!("}"))
        );
        assert_eq!(sent["options"]["num_predict"], json!(128));
    }

    #[tokio::test]
    async fn tells_whether_the_model_is_there_and_in_memory() {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let address = format!("http://{}", listener.local_addr().unwrap());
        let served = std::thread::spawn(move || {
            for _ in 0..3 {
                let (mut stream, _) = listener.accept().unwrap();
                let mut from = BufReader::new(stream.try_clone().unwrap());
                let mut first = String::new();
                from.read_line(&mut first).unwrap();
                let mut line = String::from("x");
                while !line.trim().is_empty() {
                    line.clear();
                    from.read_line(&mut line).unwrap();
                }
                let body = match first.split(' ').nth(1).unwrap() {
                    "/api/version" => r#"{"version":"0.9.1"}"#,
                    "/api/tags" => {
                        r#"{"models":[{"name":"starcoder2:3b"},{"name":"qwen:latest"}]}"#
                    }
                    _ => r#"{"models":[]}"#,
                };
                let head = format!(
                    "HTTP/1.1 200 OK\r\nContent-Length: {}\r\nConnection: close\r\n\r\n",
                    body.len()
                );
                stream.write_all((head + body).as_bytes()).unwrap();
            }
        });
        let found = status(&address, "starcoder2:3b").await.unwrap();
        assert_eq!(
            found,
            Status {
                version: "0.9.1".into(),
                installed: true,
                loaded: false
            }
        );
        served.join().unwrap();
        let tags = json!({ "models": [{ "name": "qwen:latest" }] });
        assert!(has(&tags, "qwen") && !has(&tags, "qwen:7b"));
    }

    #[test]
    fn starcoder_gets_its_own_marks() {
        let sent = question("starcoder2:3b", "a", "b", Length::Long);
        assert_eq!(
            sent["prompt"],
            json!("<fim_prefix>a<fim_suffix>b<fim_middle>")
        );
        assert_eq!(sent["raw"], json!(true));
        assert!(sent.get("suffix").is_none());
    }

    #[test]
    fn the_end_of_a_file_is_a_gap_too() {
        let sent = question("qwen2.5-coder:7b", "return ", "", Length::Long);
        assert_eq!((&sent["prompt"], &sent["suffix"]), (&json!("return "), &json!("\n")));
        assert_eq!(question("qwen2.5-coder:7b", "f(", ")", Length::Long)["suffix"], json!(")"));
    }

    #[tokio::test]
    async fn leaves_out_a_line_cut_short() {
        let (address, served) = serve("200 OK", r#"{"response":"a();\nif (b.c","done_reason":"length"}"#);
        assert_eq!(ask(&address, "qwen", "x", "", Length::Long).await.unwrap(), "a();");
        served.join().unwrap();
        assert_eq!(whole_lines("a, b, c", true), "");
        assert_eq!(whole_lines("a();\nb();", false), "a();\nb();");
    }

    #[tokio::test]
    async fn stops_when_it_is_long_enough() {
        let parts = ["\\n  ret", "urn a", ";\\n", "}\\nmore"].map(|it| format!(r#"{{"response":"{it}"}}"#));
        let body = parts.join("\n");
        for (length, expected) in [(Length::Line, "\n  return a;"), (Length::Long, "\n  return a;\n}\nmore")] {
            let (address, served) = serve("200 OK", &body);
            assert_eq!(ask(&address, "qwen", "f() {", "", length).await.unwrap(), expected);
            served.join().unwrap();
        }
        let (address, served) = serve("200 OK", r#"{"error":"out of memory"}"#);
        assert!(ask(&address, "qwen", "", "", Length::Line).await.unwrap_err().contains("out of memory"));
        served.join().unwrap();
    }

    #[test]
    fn a_short_one_ends_with_a_word() {
        let short = |text| enough(text, Length::Short);
        assert_eq!(short("list.sort((first, second) => 1)"), Some("list.sort((first, second"));
        assert_eq!(short("  const total = quantity * price;"), Some("  const total = quantity"));
        // The word may go on, and the line may end before.
        assert_eq!(short("const total = quantity"), None);
        assert_eq!(short("a();\nb();"), Some("a();"));
        assert_eq!(short("\u{e1}\u{e9}\n"), Some("\u{e1}\u{e9}"));
        assert_eq!(enough("a();\nb();", Length::Long), None);
    }

    #[tokio::test]
    async fn keeps_the_model_without_asking_it_anything() {
        let (address, served) = serve("200 OK", r#"{"response":"","done_reason":"load"}"#);
        keep(&address, "qwen").await.unwrap();
        let sent = served.join().unwrap();
        assert_eq!(sent, json!({ "model": "qwen", "stream": false, "keep_alive": "10m" }));
    }

    #[tokio::test]
    async fn says_what_is_missing() {
        let (address, served) = serve("404 Not Found", r#"{"error":"model not found"}"#);
        let error = ask(&address, "tiny", "", "", Length::Long).await.unwrap_err();
        assert!(error.contains("ollama pull tiny"));
        served.join().unwrap();
        // Bound and let go, so nothing listens there.
        let free = TcpListener::bind("127.0.0.1:0")
            .unwrap()
            .local_addr()
            .unwrap();
        let error = ask(&format!("http://{free}"), "tiny", "", "", Length::Long)
            .await
            .unwrap_err();
        assert!(error.contains("ollama serve"), "{error}");
    }
}

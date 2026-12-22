//! The issues of a GitHub repository, through the user's `gh` login. Pull requests are not among them.

use crate::{git::run::blocking, sync_github::gh};
use serde_json::{Value, json};

type Result<T> = std::result::Result<T, String>;

const PAGE: usize = 100;
const CHANGED: &str = "Someone else changed this issue meanwhile. Nothing was saved.";

const FIELDS: &str = "pageInfo{hasNextPage endCursor} nodes{number title body state stateReason createdAt url \
    author{login} assignees(first:10){nodes{login}} labels(first:20){nodes{name color}} comments{totalCount}}";

/// One request for both lists, each from its own cursor. A list that has ended is left out.
fn query(repo: &str, open: Option<&str>, closed: Option<&str>) -> Result<String> {
    let (owner, name) = repo.split_once('/').ok_or("Not a repository")?;
    let list = |alias: &str, state: &str, after: Option<&str>| {
        let Some(after) = after else { return String::new() };
        let after = if after.is_empty() { String::new() } else { format!(",after:{}", Value::from(after)) };
        format!("{alias}:issues(states:{state},first:{PAGE},orderBy:{{field:CREATED_AT,direction:DESC}}{after}){{{FIELDS}}}")
    };
    Ok(format!(
        "query{{repository(owner:{},name:{}){{hasIssuesEnabled labels(first:100,orderBy:{{field:NAME,direction:ASC}}){{nodes{{name color}}}} {} {}}}}}",
        Value::from(owner),
        Value::from(name),
        list("open", "OPEN", open),
        list("closed", "CLOSED", closed),
    ))
}

fn issue(v: &Value) -> Value {
    let names = |list: &Value| -> Vec<Value> { list["nodes"].as_array().into_iter().flatten().map(|a| a["login"].clone()).collect() };
    let open = v["state"] == "OPEN";
    json!({
        "number": v["number"],
        "title": v["title"],
        "body": v["body"],
        "state": if open { "open" } else { "closed" },
        "reason": if open { Value::Null } else if v["stateReason"] == "NOT_PLANNED" || v["stateReason"] == "DUPLICATE" { "not_planned".into() } else { "completed".into() },
        // Accounts that were deleted have none.
        "author": v["author"]["login"].as_str().unwrap_or("ghost"),
        "assignees": names(&v["assignees"]),
        "labels": v["labels"]["nodes"],
        "comments": v["comments"]["totalCount"],
        "created": v["createdAt"],
        "url": v["url"],
    })
}

fn checked(repo: &str) -> Result<()> {
    let fine = |part: &str| !part.is_empty() && !part.starts_with(['-', '.']) && part.chars().all(|c| c.is_ascii_alphanumeric() || "-_.".contains(c));
    match repo.split_once('/') {
        Some((owner, name)) if fine(owner) && fine(name) => Ok(()),
        _ => Err(format!("Not a GitHub repository: {repo}")),
    }
}

fn api(args: &[&str]) -> Result<String> {
    gh(&[&["api", "--hostname", "github.com"], args].concat())
}

/// `gh` is missing, or has no account.
fn signed_out(error: &str) -> bool {
    ["gh auth login", "not installed", "HTTP 401", "GH_TOKEN"].iter().any(|part| error.contains(part))
}

fn answer(state: &str) -> Value {
    json!({ "state": state, "issues": [], "labels": [], "more": false })
}

fn list(repo: &str, limit: usize, ask: impl Fn(&str) -> Result<String>) -> Result<Value> {
    checked(repo)?;
    let mut issues: Vec<Value> = Vec::new();
    let mut cursors = [Some(String::new()), Some(String::new())];
    let mut labels = json!([]);
    for _ in 0..limit.div_ceil(PAGE).max(1) {
        let text = match ask(&query(repo, cursors[0].as_deref(), cursors[1].as_deref())?) {
            Ok(text) => text,
            Err(e) if signed_out(&e) => return Ok(answer("signin")),
            Err(e) => return Err(e),
        };
        let found: Value = serde_json::from_str(&text).map_err(|e| format!("GitHub's answer could not be read: {e}"))?;
        let found = &found["data"]["repository"];
        if found["hasIssuesEnabled"] == false {
            return Ok(answer("off"));
        }
        labels = found["labels"]["nodes"].clone();
        for (cursor, name) in cursors.iter_mut().zip(["open", "closed"]) {
            let page = &found[name];
            issues.extend(page["nodes"].as_array().into_iter().flatten().map(issue));
            *cursor = (page["pageInfo"]["hasNextPage"] == true)
                .then(|| page["pageInfo"]["endCursor"].as_str().map(str::to_owned))
                .flatten();
        }
        if cursors.iter().all(Option::is_none) {
            break;
        }
    }
    Ok(json!({ "state": "ready", "issues": issues, "labels": labels, "more": cursors.iter().any(Option::is_some) }))
}

#[tauri::command]
pub async fn github_issues(repo: String, limit: usize) -> Result<Value> {
    blocking(move || list(&repo, limit.min(2000), |query| api(&["graphql", "-f", &format!("query={query}")]))).await
}

#[tauri::command]
pub async fn github_issue_create(repo: String, title: String, body: String, labels: Vec<String>) -> Result<u64> {
    blocking(move || {
        checked(&repo)?;
        let mut args = vec![format!("repos/{repo}/issues"), "-f".into(), format!("title={title}"), "-f".into(), format!("body={body}")];
        for label in labels {
            args.extend(["-f".into(), format!("labels[]={label}")]);
        }
        args.extend(["--jq".into(), ".number".into()]);
        let args: Vec<&str> = args.iter().map(String::as_str).collect();
        api(&args)?.parse().map_err(|_| "GitHub gave no number".to_owned())
    })
    .await
}

#[derive(serde::Deserialize)]
pub struct Text {
    title: String,
    body: String,
}

/// What to change; the rest stays.
#[derive(serde::Deserialize, Default)]
#[serde(default, rename_all = "camelCase")]
pub struct Edit {
    text: Option<Text>,
    /// The text the edit was made on.
    before: Option<Text>,
    state: Option<String>,
    reason: Option<String>,
    add_label: Option<String>,
    remove_label: Option<String>,
}

/// A piece of an address.
fn encoded(text: &str) -> String {
    text.bytes()
        .map(|b| if b.is_ascii_alphanumeric() || b"-_.~".contains(&b) { char::from(b).to_string() } else { format!("%{b:02X}") })
        .collect()
}

fn edit(repo: &str, number: u64, edit: Edit, api: impl Fn(&[&str]) -> Result<String>) -> Result<()> {
    checked(repo)?;
    let path = format!("repos/{repo}/issues/{number}");
    if let Some(label) = &edit.add_label {
        api(&[&format!("{path}/labels"), "-f", &format!("labels[]={label}")])?;
    }
    if let Some(label) = &edit.remove_label {
        api(&["-X", "DELETE", &format!("{path}/labels/{}", encoded(label))])?;
    }
    let mut fields = Vec::new();
    if let Some(text) = &edit.text {
        let now: Value = serde_json::from_str(&api(&[&path, "--jq", "{title, body}"])?).map_err(|e| e.to_string())?;
        let before = edit.before.as_ref().ok_or("The text before the edit is missing")?;
        if now["title"] != before.title.as_str() || now["body"].as_str().unwrap_or_default() != before.body {
            return Err(CHANGED.into());
        }
        fields.extend([format!("title={}", text.title), format!("body={}", text.body)]);
    }
    if let Some(state) = &edit.state {
        fields.push(format!("state={state}"));
        fields.push(format!("state_reason={}", edit.reason.as_deref().unwrap_or("reopened")));
    }
    if fields.is_empty() {
        return Ok(());
    }
    let mut args = vec!["-X", "PATCH", &path];
    for field in &fields {
        args.extend(["-f", field]);
    }
    api(&args).map(|_| ())
}

#[tauri::command]
pub async fn github_issue_edit(repo: String, number: u64, edit: Edit) -> Result<()> {
    blocking(move || self::edit(&repo, number, edit, api)).await
}

#[tauri::command]
pub async fn github_issue_comments(repo: String, number: u64) -> Result<Vec<Value>> {
    blocking(move || {
        checked(&repo)?;
        let path = format!("repos/{repo}/issues/{number}/comments?per_page=100");
        // One line each, so that pages can follow one another.
        let fields = r#".[] | {author: (.user.login // "ghost"), created: .created_at, body: (.body // "")} | @json"#;
        let text = api(&[&path, "--paginate", "--jq", fields])?;
        text.lines().map(|line| serde_json::from_str(line).map_err(|e| e.to_string())).collect()
    })
    .await
}

#[tauri::command]
pub async fn github_issue_comment(repo: String, number: u64, body: String) -> Result<()> {
    blocking(move || {
        checked(&repo)?;
        api(&[&format!("repos/{repo}/issues/{number}/comments"), "-f", &format!("body={body}")]).map(|_| ())
    })
    .await
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::cell::RefCell;

    fn page(number: u64, state: &str, next: bool) -> Value {
        json!({ "pageInfo": { "hasNextPage": next, "endCursor": format!("c{number}") }, "nodes": [{
            "number": number, "title": "T", "body": "", "state": state, "stateReason": "NOT_PLANNED", "createdAt": "2026-12-01T10:00:00Z",
            "url": "https://github.com/a/b/issues/1", "author": null, "assignees": { "nodes": [{ "login": "me" }] },
            "labels": { "nodes": [{ "name": "bug", "color": "d73a4a" }] }, "comments": { "totalCount": 2 }
        }] })
    }

    #[test]
    fn lists_both_states_and_follows_only_the_list_that_goes_on() {
        let asked = RefCell::new(Vec::new());
        let ask = |query: &str| {
            asked.borrow_mut().push(query.to_owned());
            let first = asked.borrow().len() == 1;
            let mut repository = json!({ "hasIssuesEnabled": true, "labels": { "nodes": [] }, "closed": page(if first { 2 } else { 1 }, "CLOSED", true) });
            if first {
                repository["open"] = page(3, "OPEN", false);
            }
            Ok(json!({ "data": { "repository": repository } }).to_string())
        };
        let found = list("a/b", 200, ask).unwrap();
        let numbers: Vec<_> = found["issues"].as_array().unwrap().iter().map(|i| i["number"].as_u64().unwrap()).collect();
        assert_eq!(numbers, [3, 2, 1]);
        assert_eq!(found["more"], true);
        assert_eq!(found["issues"][0]["reason"], Value::Null);
        assert_eq!(found["issues"][0]["author"], "ghost");
        assert_eq!(found["issues"][1]["reason"], "not_planned");
        assert_eq!(found["issues"][1]["assignees"], json!(["me"]));
        let asked = asked.borrow();
        assert_eq!(asked.len(), 2);
        assert!(asked[1].contains("after:\"c2\"") && !asked[1].contains("states:OPEN"));
    }

    #[test]
    fn tells_a_sign_in_and_issues_turned_off_from_a_failure() {
        let state = |answer: Result<String>| list("a/b", 100, |_| answer.clone()).map(|v| v["state"].clone());
        assert_eq!(state(Err("To get started with GitHub CLI, please run:  gh auth login".into())).unwrap(), "signin");
        assert_eq!(state(Err("The GitHub CLI (gh) is not installed.".into())).unwrap(), "signin");
        assert_eq!(state(Ok(json!({ "data": { "repository": { "hasIssuesEnabled": false } } }).to_string())).unwrap(), "off");
        assert!(state(Err("error connecting to api.github.com".into())).is_err());
        assert!(list("a/b?x", 100, |_| unreachable!()).is_err());
        assert!(list("--flag/b", 100, |_| unreachable!()).is_err());
    }

    #[test]
    fn edits_only_what_was_asked_and_never_over_someone_elses_text() {
        let calls = RefCell::new(Vec::new());
        let api = |args: &[&str]| {
            calls.borrow_mut().push(args.join(" "));
            Ok(json!({ "title": "Old", "body": null }).to_string())
        };
        let text = |title: &str| Some(Text { title: title.into(), body: String::new() });
        edit("a/b", 7, Edit { text: text("@new"), before: text("Old"), ..Default::default() }, api).unwrap();
        assert_eq!(calls.take(), ["repos/a/b/issues/7 --jq {title, body}", "-X PATCH repos/a/b/issues/7 -f title=@new -f body="]);
        assert_eq!(edit("a/b", 7, Edit { text: text("New"), before: text("Older"), ..Default::default() }, api).unwrap_err(), CHANGED);
        assert_eq!(calls.take().len(), 1);
        edit("a/b", 7, Edit { remove_label: Some("help wanted/ñ".into()), ..Default::default() }, api).unwrap();
        assert_eq!(calls.take(), ["-X DELETE repos/a/b/issues/7/labels/help%20wanted%2F%C3%B1"]);
        edit("a/b", 7, Edit { state: Some("open".into()), ..Default::default() }, api).unwrap();
        assert_eq!(calls.take(), ["-X PATCH repos/a/b/issues/7 -f state=open -f state_reason=reopened"]);
    }
}

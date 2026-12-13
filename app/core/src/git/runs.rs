//! GitHub Actions runs of the latest commits, for the history's runs column, through the user's `gh`
//! login. One request lists the recent runs of every branch; the history matches them to its
//! commits by hash. Without `gh`, a sign-in or a GitHub remote the list is empty, never an error.

use super::run::blocking;
use crate::sync_github::gh_in;

#[derive(serde::Serialize, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Run {
    /// The commit it ran for.
    sha: String,
    /// The workflow's name.
    name: String,
    /// `queued`, `in_progress`, `completed`, ...
    status: String,
    /// Empty until it completes: `success`, `failure`, `cancelled`, ...
    conclusion: String,
    url: String,
    /// ISO time it was created.
    at: String,
}

fn parse(text: &str) -> Vec<Run> {
    let Ok(rows) = serde_json::from_str::<Vec<serde_json::Value>>(text) else {
        return Vec::new();
    };
    let field = |v: &serde_json::Value, key: &str| v[key].as_str().unwrap_or_default().to_owned();
    rows.iter()
        .map(|v| Run {
            sha: field(v, "headSha"),
            name: field(v, "workflowName"),
            status: field(v, "status"),
            conclusion: field(v, "conclusion"),
            url: field(v, "url"),
            at: field(v, "createdAt"),
        })
        .filter(|run| !run.sha.is_empty() && run.url.starts_with("https://"))
        .collect()
}

#[tauri::command]
pub async fn git_runs(root: String, limit: u32) -> Vec<Run> {
    let limit = limit.clamp(1, 300).to_string();
    blocking(move || {
        let fields = "headSha,workflowName,status,conclusion,url,createdAt";
        Ok(gh_in(
            Some(root.as_str()),
            &["run", "list", "--limit", &limit, "--json", fields],
        )
        .map(|text| parse(&text))
        .unwrap_or_default())
    })
    .await
    .unwrap_or_default()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_runs_and_skips_rows_without_a_commit_or_link() {
        let text = r#"[
            {"headSha":"abc","workflowName":"CI","status":"completed","conclusion":"success","url":"https://github.com/a/b/actions/runs/1","createdAt":"2026-12-01T10:00:00Z"},
            {"headSha":"","workflowName":"X","status":"queued","conclusion":"","url":"https://github.com/a/b/actions/runs/2","createdAt":""},
            {"headSha":"def","workflowName":"Y","status":"queued","conclusion":"","url":"javascript:1","createdAt":""}
        ]"#;
        let runs = parse(text);
        assert_eq!(runs.len(), 1);
        assert_eq!(runs[0].name, "CI");
        assert!(parse("not json").is_empty());
    }
}

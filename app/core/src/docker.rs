//! What the Docker card asks of `docker`: the project's Compose services, their containers, and to start or stop them.

use std::{
    path::{Path, PathBuf},
    process::Stdio,
};

type Result<T> = std::result::Result<T, String>;

/// As Compose looks for them: the first one in a folder counts.
const FILES: [&str; 4] = [
    "compose.yaml",
    "compose.yml",
    "docker-compose.yml",
    "docker-compose.yaml",
];
const SKIP: [&str; 5] = ["node_modules", "dist", "build", "target", "vendor"];
/// Folders below the project that are looked in.
const DEPTH: u8 = 3;

fn walk(dir: &Path, depth: u8, found: &mut Vec<String>) {
    if let Some(file) = FILES.iter().map(|f| dir.join(f)).find(|f| f.is_file()) {
        found.push(file.to_string_lossy().into_owned());
    }
    let Ok(entries) = std::fs::read_dir(dir) else {
        return;
    };
    for entry in entries.filter_map(|e| e.ok()) {
        let name = entry.file_name().to_string_lossy().into_owned();
        // `file_type` does not follow links, so a link cannot make the walk loop.
        let is_dir = entry.file_type().is_ok_and(|t| t.is_dir());
        if is_dir && depth > 0 && !name.starts_with('.') && !SKIP.contains(&name.as_str()) {
            walk(&entry.path(), depth - 1, found);
        }
    }
}

/// Apps started from a menu have a short PATH, so also look in the usual install folders.
fn docker() -> Option<PathBuf> {
    let home = std::env::var("HOME").unwrap_or_default();
    let path = crate::spawn::var("PATH").unwrap_or_default();
    std::env::split_paths(&path)
        .chain([
            "/usr/local/bin".into(),
            "/opt/homebrew/bin".into(),
            PathBuf::from(home).join(".docker/bin"),
        ])
        .map(|dir| dir.join(format!("docker{}", std::env::consts::EXE_SUFFIX)))
        .find(|file| file.is_file())
}

/// What went wrong and how to fix it, from what `docker` wrote to standard error.
fn explain(said: &str, os: &str) -> String {
    let lower = said.to_lowercase();
    if lower.contains("permission denied") {
        return "Your user may not use Docker. Run `sudo usermod -aG docker $USER`, then log out and in.".into();
    }
    if lower.contains("cannot connect to the docker daemon")
        || lower.contains("failed to connect to the docker")
        || lower.contains("is the docker daemon running")
    {
        return match os {
            "linux" => "Docker is not running. Start it with `sudo systemctl enable --now docker`.",
            _ => "Docker is not running. Open Docker Desktop or OrbStack.",
        }
        .into();
    }
    if lower.contains("'compose' is not a docker command")
        || lower.contains("unknown command: docker compose")
        || lower.contains("unknown shorthand flag: 'f'")
    {
        return "Docker Compose v2 is missing. Install it from https://docs.docker.com/compose/install/.".into();
    }
    // The last lines say what failed; before them is progress.
    let lines: Vec<_> = said.lines().filter(|l| !l.trim().is_empty()).collect();
    match lines.len() {
        0 => "Docker failed without saying why.".into(),
        n => lines[n.saturating_sub(5)..].join("\n"),
    }
}

/// Runs `docker`, off the runtime's own threads: starting containers can take minutes.
async fn run(args: Vec<String>, dir: Option<PathBuf>) -> Result<String> {
    let work = move || {
        let program =
            docker().ok_or("Docker is not installed. See https://docs.docker.com/get-docker/.")?;
        let mut command = crate::spawn::command(program);
        command.args(args).stdin(Stdio::null());
        if let Some(dir) = dir {
            command.current_dir(dir);
        }
        let out = command.output().map_err(|e| e.to_string())?;
        if out.status.success() {
            Ok(String::from_utf8_lossy(&out.stdout).into_owned())
        } else {
            Err(explain(
                &String::from_utf8_lossy(&out.stderr),
                std::env::consts::OS,
            ))
        }
    };
    tauri::async_runtime::spawn_blocking(work)
        .await
        .map_err(|e| e.to_string())?
}

async fn compose(file: &str, args: &[&str]) -> Result<String> {
    let path = Path::new(file);
    if !path
        .file_name()
        .is_some_and(|name| FILES.iter().any(|f| name == *f))
    {
        return Err(format!("{file} is not a Compose file"));
    }
    let start = ["compose", "-f", file];
    let all = start.iter().chain(args);
    run(
        all.map(|a| (*a).to_owned()).collect(),
        path.parent().map(Path::to_owned),
    )
    .await
}

/// What Compose is told for a button. Only these, and only for names Compose itself allows.
fn arguments<'a>(action: &str, service: Option<&'a str>) -> Result<Vec<&'a str>> {
    let mut args = match action {
        "up" => vec!["up", "-d"],
        "stop" => vec!["stop"],
        "restart" => vec!["restart"],
        "remove" if service.is_some() => vec!["rm", "--stop", "--force"],
        "down" if service.is_none() => vec!["down"],
        _ => return Err(format!("Unknown action {action}")),
    };
    if let Some(name) = service {
        args.push(checked(name)?);
    }
    Ok(args)
}

/// Docker's own rule for names, so none is taken for an option.
fn checked(name: &str) -> Result<&str> {
    let good = |c: char| c.is_ascii_alphanumeric() || "._-".contains(c);
    if name.starts_with(|c: char| c.is_ascii_alphanumeric()) && name.chars().all(good) {
        Ok(name)
    } else {
        Err(format!("{name} is not a name Docker allows"))
    }
}

/// The commands for a button of one container. Removing stops it first, so it can end in order.
fn container_steps<'a>(action: &'a str, name: &'a str) -> Result<Vec<[&'a str; 2]>> {
    let name = checked(name)?;
    match action {
        "start" | "stop" | "restart" => Ok(vec![[action, name]]),
        "remove" => Ok(vec![["stop", name], ["rm", name]]),
        _ => Err(format!("Unknown action {action}")),
    }
}

/// The Compose files of a project, its own first.
#[tauri::command(async)]
pub fn compose_files(root: String) -> Vec<String> {
    let mut found = Vec::new();
    walk(Path::new(&root), DEPTH, &mut found);
    found.sort_by_key(|f| (f.matches(['/', '\\']).count(), f.clone()));
    found
}

/// The names of the services a file declares, one per line. It needs no running Docker.
#[tauri::command]
pub async fn compose_services(file: String) -> Result<String> {
    compose(&file, &["config", "--services"]).await
}

/// The containers of a file's services, as Compose's JSON.
#[tauri::command]
pub async fn compose_containers(file: String) -> Result<String> {
    compose(&file, &["ps", "--all", "--format", "json"]).await
}

/// Starts, stops or restarts one service, or all of them.
#[tauri::command]
pub async fn compose_action(file: String, action: String, service: Option<String>) -> Result<()> {
    let args = arguments(&action, service.as_deref())?;
    compose(&file, &args).await.map(|_| ())
}

/// Starts, stops, restarts or removes one container, whoever made it. Named volumes are kept.
#[tauri::command]
pub async fn container_action(name: String, action: String) -> Result<()> {
    for step in container_steps(&action, &name)? {
        let done = run(step.map(str::to_owned).to_vec(), None).await;
        // One started with `--rm` is gone as soon as it stops.
        let gone = |e: &String| {
            let e = e.to_lowercase();
            e.contains("no such container") || e.contains("is already in progress")
        };
        match done {
            Err(e) if step[0] == "rm" && gone(&e) => {}
            other => {
                other?;
            }
        }
    }
    Ok(())
}

/// Every container of this computer, as Docker's JSON.
#[tauri::command]
pub async fn docker_containers() -> Result<String> {
    let args = ["ps", "--all", "--format", "{{json .}}"];
    run(args.map(str::to_owned).to_vec(), None).await
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn finds_one_file_per_folder_the_projects_own_first() {
        let root = std::env::temp_dir().join(format!("brisa docker {}", std::process::id()));
        let _ = std::fs::remove_dir_all(&root);
        for path in [
            "a/docker-compose.yml",
            "compose.yaml",
            "docker-compose.yml",
            "node_modules/x/compose.yaml",
            "other.yml",
        ] {
            let path = root.join(path);
            std::fs::create_dir_all(path.parent().unwrap()).unwrap();
            std::fs::write(path, "").unwrap();
        }
        let found = compose_files(root.to_string_lossy().into_owned());
        let expected = ["compose.yaml", "a/docker-compose.yml"].map(|f| root.join(f));
        assert_eq!(
            found.iter().map(PathBuf::from).collect::<Vec<_>>(),
            expected
        );
        std::fs::remove_dir_all(&root).unwrap();
    }

    #[test]
    fn says_how_to_fix_what_is_missing() {
        let stopped = "Cannot connect to the Docker daemon at unix:///var/run/docker.sock. Is the docker daemon running?";
        assert!(explain(stopped, "linux").contains("systemctl"));
        assert!(explain(stopped, "macos").contains("Docker Desktop"));
        let newer = "failed to connect to the docker API at unix:///var/run/docker.sock; check if the path is correct and if the daemon is running";
        assert!(explain(newer, "linux").contains("systemctl"));
        let denied = "permission denied while trying to connect to the Docker daemon socket";
        assert!(explain(denied, "linux").contains("usermod -aG docker"));
        let old = "docker: 'compose' is not a docker command.";
        assert!(explain(old, "linux").contains("compose/install"));
        assert_eq!(
            explain("pulling\n\nno such image\n", "linux"),
            "pulling\nno such image"
        );
    }

    #[test]
    fn only_known_actions_and_service_names_reach_docker() {
        assert_eq!(
            arguments("up", Some("web-1")).unwrap(),
            ["up", "-d", "web-1"]
        );
        assert_eq!(arguments("stop", None).unwrap(), ["stop"]);
        assert_eq!(arguments("down", None).unwrap(), ["down"]);
        assert!(arguments("down", Some("web")).is_err());
        assert!(arguments("remove", None).is_err());
        assert!(arguments("kill", None).is_err());
        assert!(arguments("up", Some("--build")).is_err());
        assert!(arguments("up", Some("a b")).is_err());
        let steps = container_steps("remove", "web-1").unwrap();
        assert_eq!(steps, [["stop", "web-1"], ["rm", "web-1"]]);
        assert!(container_steps("remove", "-f").is_err());
        assert!(container_steps("exec", "web-1").is_err());
    }
}

//! PHP and Composer, which often live in a Docker container and not on the computer. The container is the
//! one named in Settings, or else a running one that uses the project's files.

use crate::languages::{find, output};
use std::path::{Path, PathBuf};

type Result<T> = std::result::Result<T, String>;

#[derive(Clone, Debug, PartialEq)]
pub struct Container {
    pub name: String,
    running: bool,
    /// Folders and files of this computer, and where the container sees them.
    mounts: Vec<(PathBuf, String)>,
    /// The folder of the Compose file it comes from.
    project: PathBuf,
}

/// Only these parts: the rest of what Docker tells holds passwords, in the environment.
const PARTS: &str = "{{json .Name}}\t{{json .State.Running}}\t{{json .Mounts}}\t{{json (index .Config.Labels \"com.docker.compose.project.working_dir\")}}";

fn read(line: &str) -> Option<Container> {
    let mut parts = line
        .split('\t')
        .map(serde_json::from_str::<serde_json::Value>);
    let mut next = || parts.next()?.ok();
    let name = next()?.as_str()?.trim_start_matches('/').to_owned();
    let running = next()?.as_bool()?;
    let mounts = next()?;
    let mounts = mounts.as_array().into_iter().flatten().filter_map(|m| {
        let bind = m["Type"] == "bind";
        let pair = (m["Source"].as_str()?, m["Destination"].as_str()?);
        bind.then(|| (pair.0.into(), pair.1.to_owned()))
    });
    Some(Container {
        name,
        running,
        mounts: mounts.collect(),
        project: next()?.as_str().unwrap_or_default().into(),
    })
}

impl Container {
    /// Where the container sees `dir`, through the closest mount.
    fn inside(&self, dir: &Path) -> Option<String> {
        let around = self.mounts.iter().filter(|(from, _)| dir.starts_with(from));
        let (from, to) = around.max_by_key(|(from, _)| from.components().count())?;
        let rest = dir.strip_prefix(from).ok()?.to_str()?;
        let to = to.trim_end_matches('/');
        Some(if rest.is_empty() && !to.is_empty() {
            to.to_owned()
        } else {
            format!("{to}/{rest}")
        })
    }

    /// How much it has to do with a project: it sees all of it, its Compose file is there, or it sees a part. 0 is nothing.
    fn closeness(&self, root: &Path) -> u8 {
        // Sees the whole disk, as a monitor does. That says nothing.
        let whole = |from: &Path| from.components().count() < 2;
        let mut sources = self
            .mounts
            .iter()
            .map(|(from, _)| from)
            .filter(|from| !whole(from));
        if sources.any(|from| root.starts_with(from)) {
            3
        } else if !whole(&self.project)
            && (self.project.starts_with(root) || root.starts_with(&self.project))
        {
            2
        } else if self.mounts.iter().any(|(from, _)| from.starts_with(root)) {
            1
        } else {
            0
        }
    }
}

fn docker(args: &[&str]) -> Result<String> {
    let file = find("docker").ok_or("Docker is not installed.")?;
    let mut command = crate::spawn::command(file);
    command.args(args);
    output(command)
}

fn inspect(names: &[&str]) -> Result<Vec<Container>> {
    let said = docker(&[&["container", "inspect", "--format", PARTS], names].concat())?;
    Ok(said.lines().filter_map(read).collect())
}

/// The running containers of a project, the closest first.
fn around(root: &Path) -> Vec<Container> {
    let ids = docker(&["ps", "--quiet"]).unwrap_or_default();
    let ids: Vec<_> = ids.split_whitespace().collect();
    if ids.is_empty() {
        return Vec::new();
    }
    let mut found = inspect(&ids).unwrap_or_default();
    found.retain(|c| c.closeness(root) > 0);
    found.sort_by_key(|c| std::cmp::Reverse(c.closeness(root)));
    found
}

/// The container named in Settings.
fn named(name: &str) -> Result<Container> {
    let good = |c: char| c.is_ascii_alphanumeric() || "._-".contains(c);
    if !name.starts_with(|c: char| c.is_ascii_alphanumeric()) || !name.chars().all(good) {
        return Err(format!("{name} is not the name of a container."));
    }
    let found = inspect(&[name]).map_err(|e| {
        if e.to_lowercase().contains("no such container") {
            format!("There is no container called {name}, the one in Settings.")
        } else {
            e
        }
    })?;
    match found.into_iter().next() {
        Some(container) if container.running => Ok(container),
        Some(_) => Err(format!(
            "The container {name} is not running. Start it, for example from the Docker card."
        )),
        None => Err(format!("Docker does not tell how the container {name} is.")),
    }
}

/// What a program in a container answers to `--version`.
fn version(container: &Container, program: &str) -> Result<String> {
    let said = docker(&["exec", &container.name, program, "--version"])?;
    Ok(said
        .lines()
        .find(|l| !l.trim().is_empty())
        .unwrap_or_default()
        .trim()
        .to_owned())
}

/// The container to run `program` (`php` or `composer`) in, with its version. `None` is for this computer:
/// it is installed here, or nowhere.
pub fn container_for(
    root: &Path,
    program: &str,
    chosen: &str,
) -> Result<Option<(Container, String)>> {
    let chosen = chosen.trim();
    if !chosen.is_empty() {
        let container = named(chosen)?;
        let version = version(&container, program)
            .map_err(|e| format!("{program} does not work in the container {chosen}: {e}"))?;
        return Ok(Some((container, version)));
    }
    // Composer is itself a PHP program.
    if find("php").is_some() && find(program).is_some() {
        return Ok(None);
    }
    let found = around(root)
        .into_iter()
        .find_map(|c| Some((version(&c, program).ok()?, c)));
    Ok(found.map(|(version, container)| (container, version)))
}

#[derive(Default, serde::Serialize)]
pub struct Place {
    container: Option<String>,
    /// `dir` as the container sees it. `None` when it does not: its own folder is used.
    dir: Option<String>,
    version: Option<String>,
}

/// Where `program` runs for a project. Everything is empty when it is on this computer.
#[tauri::command(async)]
pub fn php_place(root: String, dir: String, program: String, container: String) -> Result<Place> {
    if program != "php" && program != "composer" {
        return Err(format!("Unknown program {program}"));
    }
    let found = container_for(Path::new(&root), &program, &container)?;
    Ok(
        found.map_or_else(Place::default, |(container, version)| Place {
            dir: container.inside(Path::new(&dir)),
            container: Some(container.name),
            version: Some(version),
        }),
    )
}

#[cfg(test)]
mod tests {
    use super::*;

    fn container(mounts: &str, project: &str) -> Container {
        read(&format!("\"/app-1\"\ttrue\t{mounts}\t\"{project}\"")).unwrap()
    }

    #[test]
    fn a_folder_is_translated_through_the_closest_mount() {
        let app = container(
            r#"[{"Type":"bind","Source":"/home/me/app","Destination":"/var/www/"},
                {"Type":"bind","Source":"/home/me/app/lib","Destination":"/lib"},
                {"Type":"volume","Source":"/x","Destination":"/data"}]"#
                .replace('\n', "")
                .as_str(),
            "",
        );
        assert_eq!(
            (app.name.as_str(), app.running, app.mounts.len()),
            ("app-1", true, 2)
        );
        let inside = |dir: &str| app.inside(Path::new(dir));
        assert_eq!(inside("/home/me/app").as_deref(), Some("/var/www"));
        assert_eq!(inside("/home/me/app/web").as_deref(), Some("/var/www/web"));
        assert_eq!(inside("/home/me/app/lib/a").as_deref(), Some("/lib/a"));
        assert_eq!(inside("/home/me/application"), None);
    }

    #[test]
    fn the_container_that_sees_the_project_comes_first() {
        let root = Path::new("/home/me/app");
        let mount =
            |from: &str| format!(r#"[{{"Type":"bind","Source":"{from}","Destination":"/x"}}]"#);
        let close = |from: &str, project: &str| container(&mount(from), project).closeness(root);
        assert_eq!(close("/home/me/app", ""), 3);
        assert_eq!(close("/home/me", ""), 3);
        assert_eq!(close("/elsewhere", "/home/me/app/docker"), 2);
        assert_eq!(close("/home/me/app/nginx.conf", ""), 1);
        assert_eq!(close("/elsewhere", "/home/me/other"), 0);
        assert_eq!(close("/", ""), 0);
    }

    #[test]
    fn names_are_checked_before_docker_sees_them() {
        for name in ["-v", "a b", "a;b", "$(x)"] {
            assert!(named(name).unwrap_err().contains("is not the name"));
        }
    }
}

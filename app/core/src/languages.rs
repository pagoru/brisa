//! Finds the programs of each language (its server, compiler and so on) and says whether they work.

use crate::{
    php,
    toolchain::{self, Tool},
    types,
};
use std::{
    io::Read,
    path::{Path, PathBuf},
    process::{Command, Stdio},
    thread::JoinHandle,
    time::{Duration, Instant},
};

type Result<T> = std::result::Result<T, String>;

pub struct Program {
    name: &'static str,
    /// For a language server: how it is told to talk over its standard input and output.
    serve: Option<&'static [&'static str]>,
    /// Whether `--version` answers. Some only start serving.
    version: bool,
}

const fn server(name: &'static str, serve: &'static [&'static str], version: bool) -> Program {
    Program {
        name,
        serve: Some(serve),
        version,
    }
}

const fn tool(name: &'static str) -> Program {
    Program {
        name,
        serve: None,
        version: true,
    }
}

/// The programs of a language (app/client/languages/languages.ts). Of its servers, the first one installed is used.
fn programs(language: &str) -> &'static [Program] {
    const RUST: &[Program] = &[
        server("rust-analyzer", &[], true),
        tool("cargo"),
        tool("rustc"),
        tool("rustfmt"),
    ];
    const PHP: &[Program] = &[
        // Asking its version starts nothing useful: it only serves.
        server("intelephense", &["--stdio"], false),
        server("phpactor", &["language-server"], true),
        tool("php"),
        tool("composer"),
    ];
    const LUA: &[Program] = &[server("lua-language-server", &[], true)];
    const PYTHON: &[Program] = &[
        // Neither answers `--version`: they only serve.
        server("pyright-langserver", &["--stdio"], false),
        server("basedpyright-langserver", &["--stdio"], false),
        tool("python3"),
        tool("uv"),
        tool("ruff"),
    ];
    match language {
        "python" => PYTHON,
        "lua" => LUA,
        "rust" => RUST,
        "php" => PHP,
        _ => &[],
    }
}

/// The folders inside `dir`, newest name first.
fn inside(dir: PathBuf) -> Vec<PathBuf> {
    let mut found: Vec<_> = std::fs::read_dir(dir)
        .into_iter()
        .flatten()
        .filter_map(|e| Some(e.ok()?.path()))
        .collect();
    // `v9` before `v25` by text, so compare the numbers.
    found.sort_by_key(|path| {
        let name = path.file_name().unwrap_or_default().to_string_lossy();
        let number = |part: &str| part.parse::<u32>().unwrap_or(0);
        let parts = name.trim_start_matches('v').split('.').map(number);
        std::cmp::Reverse(parts.collect::<Vec<_>>())
    });
    found
}

/// Deno puts a folder in front of the `PATH` of its tasks whose `node` is Deno itself, when there is no other.
/// Programs written for Node fail in it, and whoever starts Brisa from a task passes it on.
fn poses_as_node(dir: &Path) -> bool {
    std::fs::canonicalize(dir.join(format!("node{}", std::env::consts::EXE_SUFFIX)))
        .is_ok_and(|real| real.file_stem().is_some_and(|name| name == "deno"))
}

/// Where programs are looked for. Apps started from a menu have a short PATH, so also the usual install folders.
fn folders() -> Vec<PathBuf> {
    let home = PathBuf::from(
        std::env::var("HOME")
            .or_else(|_| std::env::var("USERPROFILE"))
            .unwrap_or_default(),
    );
    let path = crate::spawn::var("PATH").unwrap_or_default();
    let mut all: Vec<_> = std::env::split_paths(&path)
        .filter(|dir| !poses_as_node(dir))
        .collect();
    let usual = [
        ".cargo/bin",
        ".local/bin",
        ".deno/bin",
        ".bun/bin",
        ".npm-global/bin",
        ".config/composer/vendor/bin",
        ".composer/vendor/bin",
    ];
    all.extend(usual.map(|dir| home.join(dir)));
    all.extend(["/opt/homebrew/bin".into(), "/usr/local/bin".into()]);
    all.extend(crate::language_install::own_folders());
    // What `npm install -g` fills when Node comes from nvm, in bash and in fish.
    for nvm in [".nvm/versions/node", ".local/share/nvm"] {
        all.extend(
            inside(home.join(nvm))
                .into_iter()
                .map(|dir| dir.join("bin")),
        );
    }
    all
}

pub fn find(name: &str) -> Option<PathBuf> {
    let file = format!("{name}{}", std::env::consts::EXE_SUFFIX);
    folders()
        .into_iter()
        .map(|dir| dir.join(&file))
        .find(|f| f.is_file())
}

/// The program the user chose in Settings, or an error if it is not there.
fn chosen(path: &str) -> Result<Option<PathBuf>> {
    let path = path.trim();
    if path.is_empty() {
        return Ok(None);
    }
    let file = match path.strip_prefix("~/") {
        Some(rest) => Path::new(&std::env::var("HOME").unwrap_or_default()).join(rest),
        None => path.into(),
    };
    if file.is_absolute() && file.is_file() {
        Ok(Some(file))
    } else {
        Err(format!(
            "There is no program at {path}, the path in Settings."
        ))
    }
}

/// `file` with the project's toolchain. An npm program gets the `node` it was installed with, or else one that is found.
pub fn command(file: &Path, root: &Path) -> Command {
    let mut command = crate::spawn::command(file);
    toolchain::apply(&mut command, root);
    let set = command.get_envs().find(|(name, _)| *name == "PATH");
    let path = set.and_then(|(_, value)| value.map(ToOwned::to_owned));
    let path = path
        .or_else(|| crate::spawn::var("PATH"))
        .unwrap_or_default();
    let own = file.parent().map(Path::to_owned);
    let node = format!("node{}", std::env::consts::EXE_SUFFIX);
    let beside = own
        .clone()
        .filter(|dir| dir.join(node).is_file() && !poses_as_node(dir));
    let found = find("node").and_then(|node| Some(node.parent()?.to_owned()));
    let all = beside
        .into_iter()
        .chain(std::env::split_paths(&path).filter(|dir| !poses_as_node(dir)))
        .chain(own)
        .chain(found);
    if let Ok(path) = std::env::join_paths(all) {
        command.env("PATH", path);
    }
    command.current_dir(root);
    command
}

/// The folder of programs of the project's own virtual environment, when it has one.
pub fn venv(root: &Path) -> Option<PathBuf> {
    let bin = if cfg!(windows) { "Scripts" } else { "bin" };
    let python = format!("python{}", std::env::consts::EXE_SUFFIX);
    Some(root.join(".venv").join(bin)).filter(|dir| dir.join(python).is_file())
}

/// Puts the virtual environment in front of the `PATH`, as activating it does: Python servers ask that
/// `python` where the installed packages are.
fn activate(command: &mut Command, bin: &Path) {
    let set = command.get_envs().find(|(name, _)| *name == "PATH");
    let path = set.and_then(|(_, value)| value.map(ToOwned::to_owned)).unwrap_or_default();
    let all = std::iter::once(bin.to_owned()).chain(std::env::split_paths(&path));
    if let Ok(path) = std::env::join_paths(all) {
        command.env("PATH", path);
    }
    if let Some(home) = bin.parent() {
        command.env("VIRTUAL_ENV", home);
    }
}

/// How to start the server of a language: the one at `path`, or else the first one installed.
pub fn serve(language: &str, path: &str, root: &Path) -> Result<Command> {
    let servers = || {
        programs(language)
            .iter()
            .filter_map(|p| Some((p.name, p.serve?)))
    };
    let (file, args) = match chosen(path)? {
        Some(file) => {
            let called = file
                .file_stem()
                .unwrap_or_default()
                .to_string_lossy()
                .into_owned();
            let same = servers().find(|(name, _)| called.contains(name));
            let (_, args) = same
                .or_else(|| servers().next())
                .ok_or("Unknown language")?;
            (file, args)
        }
        None => servers()
            .find_map(|(name, args)| Some((find(name)?, args)))
            .ok_or_else(|| {
                let names: Vec<_> = servers().map(|(name, _)| name).collect();
                format!("{} was not found.", names.join(" or "))
            })?,
    };
    let mut command = command(&file, root);
    command.args(args);
    if language == "python"
        && let Some(bin) = venv(root)
    {
        activate(&mut command, &bin);
    }
    Ok(command)
}

/// How long a program may take to answer.
const PATIENCE: Duration = Duration::from_secs(5);

fn first_line(text: &str) -> Option<String> {
    let line = text.lines().find(|l| !l.trim().is_empty())?;
    Some(line.trim().to_owned())
}

/// What a short command writes, or the first line of its complaint.
pub fn output(mut command: Command) -> Result<String> {
    let mut child = command
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .map_err(|e| e.to_string())?;
    // Read while it runs: a full pipe would stop it.
    fn read(from: Option<impl Read + Send + 'static>) -> JoinHandle<String> {
        std::thread::spawn(move || {
            let mut all = Vec::new();
            if let Some(mut from) = from {
                let _ = from.read_to_end(&mut all);
            }
            String::from_utf8_lossy(&all).into_owned()
        })
    }
    let (out, err) = (read(child.stdout.take()), read(child.stderr.take()));
    let start = Instant::now();
    let status = loop {
        match child.try_wait() {
            Ok(Some(status)) => break status,
            Ok(None) if start.elapsed() < PATIENCE => std::thread::sleep(Duration::from_millis(10)),
            _ => {
                let _ = child.kill();
                let _ = child.wait();
                return Err("It did not answer in time.".into());
            }
        }
    };
    if status.success() {
        Ok(out.join().unwrap_or_default())
    } else {
        let why = err.join().unwrap_or_default();
        Err(first_line(&why).unwrap_or_else(|| "It failed without saying why.".into()))
    }
}

/// The first line of `--version`, or why there is none.
fn version(mut command: Command) -> Result<String> {
    // Looking must not download a toolchain the project asks for.
    command.arg("--version").env("RUSTUP_AUTO_INSTALL", "0");
    Ok(first_line(&output(command)?).unwrap_or_default())
}

#[derive(serde::Serialize)]
pub struct Found {
    name: String,
    path: Option<String>,
    version: Option<String>,
    /// Why it cannot be used, though it is there.
    error: Option<String>,
    /// The Docker container it is in, instead of a path.
    container: Option<String>,
}

fn look(name: &str, file: Result<Option<PathBuf>>, ask: bool, root: &Path) -> Found {
    let (file, missing) = match file {
        Ok(file) => (file, None),
        Err(why) => (None, Some(why)),
    };
    let said = match &file {
        Some(file) if ask => Some(version(command(file, root))),
        _ => None,
    };
    let (version, error) = match said {
        Some(Ok(version)) => (Some(version), None),
        Some(Err(why)) => (None, Some(why)),
        None => (None, missing),
    };
    Found {
        name: name.into(),
        path: file.map(|f| f.to_string_lossy().into_owned()),
        version,
        error,
        container: None,
    }
}

/// Brisa's own TypeScript service: it runs in Deno, which also brings the compiler.
fn typescript(root: &Path) -> Vec<Found> {
    let deno = types::deno_of(root).map(|file| Some(file).filter(|f| f.is_file()));
    let (version, error) = match types::typescript_of(root) {
        Ok((version, pinned)) => {
            let from = if pinned {
                "pinned in brisa.json"
            } else {
                "Brisa's own"
            };
            (Some(format!("{version}, {from}")), None)
        }
        Err(why) => (None, Some(why)),
    };
    vec![
        look("deno", deno, true, root),
        Found {
            name: "typescript".into(),
            path: None,
            version,
            error,
            container: None,
        },
        look(
            "node",
            Ok(pinned_node(root).or_else(|| find("node"))),
            true,
            root,
        ),
    ]
}

fn pinned_node(root: &Path) -> Option<PathBuf> {
    let (_, folder) = toolchain::installed(root, Tool::Node).ok()??;
    let bin = if cfg!(windows) {
        folder
    } else {
        folder.join("bin")
    };
    Some(bin.join(format!("node{}", std::env::consts::EXE_SUFFIX))).filter(|f| f.is_file())
}

/// PHP or Composer, here or in a container.
fn php(program: &str, container: &str, root: &Path) -> Found {
    let nowhere = Found {
        name: program.into(),
        path: None,
        version: None,
        error: None,
        container: None,
    };
    match php::container_for(root, program, container) {
        Ok(Some((container, version))) => Found {
            version: Some(version),
            container: Some(container.name),
            ..nowhere
        },
        Ok(None) => look(program, Ok(find(program)), true, root),
        Err(why) => Found {
            error: Some(why),
            ..nowhere
        },
    }
}

/// Where each program of a language is, as `root` would use it. `path` is the server the user chose, and
/// `container` the one that has PHP.
#[tauri::command(async)]
pub fn language_programs(
    root: String,
    language: String,
    path: String,
    container: String,
) -> Vec<Found> {
    let root = Path::new(&root);
    if language == "typescript" {
        return typescript(root);
    }
    // At once: starting a Node program alone takes a moment.
    std::thread::scope(|scope| {
        let chosen = chosen(&path);
        let own = chosen.as_ref().ok().and_then(Option::as_ref);
        let called = own.and_then(|f| Some(f.file_stem()?.to_string_lossy().into_owned()));
        let servers = || programs(&language).iter().filter(|p| p.serve.is_some());
        // The path stands for the server it is named after, or else the first one.
        let stands_for = (!path.trim().is_empty())
            .then(|| {
                let same = servers().find(|p| called.as_ref().is_some_and(|c| c.contains(p.name)));
                same.or_else(|| servers().next()).map(|p| p.name)
            })
            .flatten();
        let looks: Vec<_> = programs(&language)
            .iter()
            .map(|program| {
                let file = if stands_for == Some(program.name) {
                    chosen.clone()
                } else {
                    let own = matches!(program.name, "python3" | "ruff")
                        .then(|| venv(root))
                        .flatten()
                        .map(|dir| dir.join(format!("{}{}", program.name, std::env::consts::EXE_SUFFIX)))
                        .filter(|file| file.is_file());
                    Ok(own.or_else(|| find(program.name)))
                };
                let container = &container;
                scope.spawn(move || match program.name {
                    name @ ("php" | "composer") => php(name, container, root),
                    name => look(name, file, program.version, root),
                })
            })
            .collect();
        looks
            .into_iter()
            .filter_map(|look| look.join().ok())
            .collect()
    })
}

#[cfg(all(test, unix))]
mod tests {
    use super::*;
    use std::os::unix::fs::PermissionsExt;

    /// A folder with a program that runs `script`.
    fn program(test: &str, name: &str, script: &str) -> (PathBuf, PathBuf) {
        let dir = std::env::temp_dir().join(format!("brisa {test} {}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        let file = dir.join(name);
        std::fs::write(&file, format!("#!/bin/sh\n{script}\n")).unwrap();
        std::fs::set_permissions(&file, std::fs::Permissions::from_mode(0o755)).unwrap();
        (dir, file)
    }

    #[test]
    fn tells_a_program_that_works_from_one_that_does_not() {
        let (dir, file) = program("works", "good", "echo 'good 1.2'; echo more");
        let found = look("good", Ok(Some(file.clone())), true, &dir);
        assert_eq!(found.version.as_deref(), Some("good 1.2"));
        assert_eq!(found.path.as_deref(), file.to_str());

        // As rustup's stand-in for a component that is not installed.
        std::fs::write(
            &file,
            "#!/bin/sh\necho \"error: Unknown binary\" >&2\nexit 1\n",
        )
        .unwrap();
        let found = look("good", Ok(Some(file)), true, &dir);
        assert_eq!(
            (found.version, found.error.as_deref()),
            (None, Some("error: Unknown binary"))
        );
        assert!(found.path.is_some());

        let found = look("none", Ok(None), true, &dir);
        assert!(found.path.is_none() && found.error.is_none());
        std::fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn the_path_in_settings_wins_and_has_to_exist() {
        let (dir, file) = program("chosen", "rust-analyzer-nightly", "echo mine 3");
        let path = file.to_str().unwrap();
        let command = serve("rust", path, &dir).unwrap();
        assert_eq!(command.get_program(), file.as_os_str());

        let root = dir.to_string_lossy().into_owned();
        let found = language_programs(root, "rust".into(), path.into(), String::new());
        assert_eq!(found[0].version.as_deref(), Some("mine 3"));

        assert!(
            serve("rust", "/no/such/program", &dir)
                .unwrap_err()
                .contains("/no/such/program")
        );
        // Relative to what would be a guess, and a project could put a program there.
        assert!(serve("rust", "rust-analyzer", &dir).is_err());
        std::fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn a_php_server_is_told_apart_by_its_name() {
        let (dir, file) = program("php", "phpactor.phar", "echo Phpactor 1");
        let command = serve("php", file.to_str().unwrap(), &dir).unwrap();
        assert_eq!(command.get_args().collect::<Vec<_>>(), ["language-server"]);
        let other = dir.join("mine");
        std::fs::copy(&file, &other).unwrap();
        let command = serve("php", other.to_str().unwrap(), &dir).unwrap();
        assert_eq!(command.get_args().collect::<Vec<_>>(), ["--stdio"]);
        std::fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn python_servers_get_the_projects_virtual_environment() {
        let (dir, file) = program("venv", "pyright-langserver", "echo");
        let path = file.to_str().unwrap();
        let path_of = |command: &Command| {
            let (_, path) = command.get_envs().find(|(name, _)| *name == "PATH")?;
            std::env::split_paths(path?).next()
        };
        let bin = dir.join(".venv/bin");
        assert_ne!(path_of(&serve("python", path, &dir).unwrap()), Some(bin.clone()));
        std::fs::create_dir_all(&bin).unwrap();
        std::fs::write(bin.join("python"), "").unwrap();
        let command = serve("python", path, &dir).unwrap();
        assert_eq!(command.get_args().collect::<Vec<_>>(), ["--stdio"]);
        assert_eq!(path_of(&command), Some(bin));
        std::fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn deno_does_not_pass_for_node() {
        let (dir, deno) = program("deno", "deno", "echo deno");
        let (shim, real) = (dir.join("shim"), dir.join("real"));
        for folder in [&shim, &real] {
            std::fs::create_dir_all(folder).unwrap();
        }
        std::os::unix::fs::symlink(&deno, shim.join("node")).unwrap();
        std::fs::copy(&deno, real.join("node")).unwrap();
        assert!(poses_as_node(&shim));
        assert!(!poses_as_node(&real) && !poses_as_node(&dir));
        // The Node beside a program comes first, whatever the PATH says.
        let server = real.join("server");
        std::fs::copy(&deno, &server).unwrap();
        let command = command(&server, &dir);
        let (_, path) = command
            .get_envs()
            .find(|(name, _)| *name == "PATH")
            .unwrap();
        assert_eq!(std::env::split_paths(path.unwrap()).next(), Some(real));
        std::fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn newest_node_first() {
        let dir = std::env::temp_dir().join(format!("brisa nvm {}", std::process::id()));
        for version in ["v9.1.0", "v25.1.0", "v22.3.0"] {
            std::fs::create_dir_all(dir.join(version)).unwrap();
        }
        let names: Vec<_> = inside(dir.clone())
            .iter()
            .map(|p| p.file_name().unwrap().to_string_lossy().into_owned())
            .collect();
        assert_eq!(names, ["v25.1.0", "v22.3.0", "v9.1.0"]);
        std::fs::remove_dir_all(dir).unwrap();
    }
}

//! How other programs are started. Every process goes through here: an AppImage points variables
//! such as `LD_LIBRARY_PATH` at its own libraries, which break the system's `git`, `curl` and
//! friends. Brisa keeps them for its window; what it starts gets them taken out.

use portable_pty::CommandBuilder;
use std::{
    env,
    ffi::{OsStr, OsString},
    path::Path,
    process::Command,
    sync::LazyLock,
};

/// Set by the AppImage and about it alone. It overwrites the user's own value, so none is left.
const ITS_OWN: [&str; 7] = [
    "APPDIR",
    "APPIMAGE",
    "ARGV0",
    "OWD",
    "GDK_BACKEND",
    "GTK_THEME",
    "PYTHONDONTWRITEBYTECODE",
];

/// A variable to set to a new value, or to remove.
type Change = (OsString, Option<OsString>);

static CHANGES: LazyLock<Vec<Change>> = LazyLock::new(|| match appdir() {
    Some(appdir) => changes(env::vars_os(), Path::new(&appdir)),
    None => Vec::new(),
});

/// The folder of the AppImage this process runs from. Not one inherited from another program.
fn appdir() -> Option<OsString> {
    let appdir = env::var_os("APPDIR")?;
    let real = std::fs::canonicalize(&appdir).ok()?;
    env::current_exe().ok()?.starts_with(real).then_some(appdir)
}

/// Takes every entry inside `appdir` out of the lists in `variables`.
fn changes(variables: impl Iterator<Item = (OsString, OsString)>, appdir: &Path) -> Vec<Change> {
    let inside = |entry: &Path| entry.starts_with(appdir);
    variables
        .filter_map(|(name, value)| {
            if ITS_OWN.iter().any(|own| name == *own) {
                return Some((name, None));
            }
            if !env::split_paths(&value).any(|entry| inside(&entry)) {
                return None;
            }
            // An empty entry, as in `lib:`, would mean the current folder.
            let kept = env::split_paths(&value)
                .filter(|entry| !entry.as_os_str().is_empty() && !inside(entry));
            let kept = env::join_paths(kept).ok().filter(|kept| !kept.is_empty());
            Some((name, kept))
        })
        .collect()
}

/// Use instead of [`Command::new`].
pub fn command(program: impl AsRef<OsStr>) -> Command {
    let mut command = Command::new(program);
    for (name, value) in CHANGES.iter() {
        match value {
            Some(value) => command.env(name, value),
            None => command.env_remove(name),
        };
    }
    command
}

/// Use instead of [`CommandBuilder::new`], for terminals.
pub fn terminal(program: impl AsRef<OsStr>) -> CommandBuilder {
    let mut command = CommandBuilder::new(program);
    for (name, value) in CHANGES.iter() {
        match value {
            Some(value) => command.env(name, value),
            None => command.env_remove(name),
        }
    }
    command
}

/// Use instead of [`env::var_os`] for a value that is passed on, such as the `PATH`.
pub fn var(name: &str) -> Option<OsString> {
    match CHANGES.iter().find(|(changed, _)| changed == name) {
        Some((_, value)) => value.clone(),
        None => env::var_os(name),
    }
}

#[cfg(all(test, unix))]
mod tests {
    use super::*;

    #[test]
    fn takes_the_appimage_out_of_the_environment() {
        let appdir = "/tmp/.mount_Brisa.abc";
        let variables = [
            // As AppRun leaves it when the user had none: a trailing `:`.
            ("LD_LIBRARY_PATH", "{}/usr/lib/:{}/lib64/:"),
            ("PATH", "{}/usr/bin/:/usr/local/bin:/usr/bin"),
            ("XDG_DATA_DIRS", "{}/usr/share/:/usr/share:/opt/share"),
            ("GTK_PATH", "{}//usr/lib/gtk-3.0"),
            ("GTK_DATA_PREFIX", "{}"),
            ("GDK_BACKEND", "x11"),
            ("APPDIR", "{}"),
            // Not inside the AppImage, so left as they are.
            ("DBUS_SESSION_BUS_ADDRESS", "unix:path=/run/user/1000/bus"),
            ("NEIGHBOR", "{}-other/lib:"),
        ]
        .map(|(name, value)| (name.into(), value.replace("{}", appdir).into()));

        let changed: Vec<(String, Option<String>)> =
            changes(variables.into_iter(), Path::new(appdir))
                .into_iter()
                .map(|(name, value)| {
                    let value = value.map(|v| v.into_string().unwrap());
                    (name.into_string().unwrap(), value)
                })
                .collect();

        let expected = [
            ("LD_LIBRARY_PATH", None),
            ("PATH", Some("/usr/local/bin:/usr/bin")),
            ("XDG_DATA_DIRS", Some("/usr/share:/opt/share")),
            ("GTK_PATH", None),
            ("GTK_DATA_PREFIX", None),
            ("GDK_BACKEND", None),
            ("APPDIR", None),
        ]
        .map(|(name, value)| (name.to_owned(), value.map(str::to_owned)));
        assert_eq!(changed, expected);
    }
}

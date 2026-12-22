//! The terminal's shell. Startup files such as `.zshrc` put global installs in front of the `PATH`,
//! so with pinned versions the pins are put back first after them, and again at every prompt.

use super::{Environment, cache};
use portable_pty::CommandBuilder;
use std::{fs, path::Path};

/// Each file runs the user's own with their `ZDOTDIR`, then comes back for the next one.
const ZSH_USER: &str = r#"
brisa_zsh=$ZDOTDIR
ZDOTDIR=${BRISA_ZDOTDIR:-$HOME}
[[ -f $ZDOTDIR/FILE ]] && source $ZDOTDIR/FILE
BRISA_ZDOTDIR=$ZDOTDIR
ZDOTDIR=$brisa_zsh
"#;

const ZSH_LAST: &str = r#"
ZDOTDIR=${BRISA_ZDOTDIR:-$HOME}
[[ -f $ZDOTDIR/.zlogin ]] && source $ZDOTDIR/.zlogin
unset BRISA_ZDOTDIR brisa_zsh
brisa_dirs=(${(s.:.)BRISA_PATH})
brisa_pin() { path=($brisa_dirs ${path:|brisa_dirs}) }
precmd_functions+=(brisa_pin)
brisa_pin
"#;

const BASH: &str = r#"
[ -f /etc/profile ] && . /etc/profile
for file in "$HOME/.bash_profile" "$HOME/.bash_login" "$HOME/.profile"; do
  [ -f "$file" ] && { . "$file"; break; }
done
brisa_pin() { case "$PATH:" in "$BRISA_PATH:"*) ;; *) PATH="$BRISA_PATH:$PATH" ;; esac; }
PROMPT_COMMAND="brisa_pin${PROMPT_COMMAND:+;$PROMPT_COMMAND}"
brisa_pin
"#;

fn zsh_files(dir: &Path) -> std::io::Result<()> {
    fs::create_dir_all(dir)?;
    for file in [".zshenv", ".zprofile", ".zshrc"] {
        let mut text = ZSH_USER.replace("FILE", file);
        if file == ".zshrc" {
            // macOS names the history after `ZDOTDIR` before this runs.
            text = format!(
                "[[ $HISTFILE == $ZDOTDIR/* ]] && HISTFILE=${{BRISA_ZDOTDIR:-$HOME}}/.zsh_history\n{text}"
            );
        }
        fs::write(dir.join(file), text)?;
    }
    fs::write(dir.join(".zlogin"), ZSH_LAST)
}

/// The user's login shell, using the pinned versions of `environment`. With a `task` it runs that and ends with its exit code.
pub fn command(environment: &Environment, task: Option<&str>) -> CommandBuilder {
    let pinned = !environment.paths.is_empty();
    let path = std::env::join_paths(&environment.paths).unwrap_or_default();
    let path = path.to_string_lossy();

    let mut command = if cfg!(windows) {
        let mut command = crate::spawn::terminal("powershell.exe");
        let set = pinned.then(|| {
            let quoted = path.replace('\'', "''");
            format!("$env:Path = '{quoted};' + $env:Path")
        });
        match (set, task) {
            (set, Some(task)) => {
                let set = set.unwrap_or_default();
                command.args(["-Command", &format!("{set}\n{task}\nexit $LASTEXITCODE")]);
            }
            (Some(set), None) => command.args(["-NoExit", "-Command", &set]),
            (None, None) => {}
        }
        command
    } else {
        let shell = std::env::var("SHELL").unwrap_or_else(|_| "/bin/sh".into());
        unix(&shell, pinned.then_some(&path), task)
    };
    for (name, value) in environment.variables() {
        command.env(name, value);
    }
    command
}

pub fn unix(
    shell: &str,
    path: Option<&std::borrow::Cow<str>>,
    task: Option<&str>,
) -> CommandBuilder {
    let name = Path::new(shell)
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or_default();
    let mut command = crate::spawn::terminal(shell);
    // Tools such as nvm are often set up in `.zshrc` and `.bashrc`, which only interactive shells read.
    let run = |mut command: CommandBuilder| {
        if let Some(task) = task {
            if matches!(name, "zsh" | "bash") {
                command.arg("-i");
            }
            command.args(["-c", task]);
        }
        command
    };
    let Some(path) = path else {
        command.arg("-l");
        return run(command);
    };
    let dir = cache().join(".shell");
    command.env("BRISA_PATH", &**path);
    match name {
        "zsh" if zsh_files(&dir.join("zsh")).is_ok() => {
            command.arg("-l");
            if let Some(user) = std::env::var_os("ZDOTDIR") {
                command.env("BRISA_ZDOTDIR", user);
            }
            command.env("ZDOTDIR", dir.join("zsh"));
        }
        "bash"
            if fs::create_dir_all(&dir)
                .and_then(|_| fs::write(dir.join("bashrc"), BASH))
                .is_ok() =>
        {
            command.arg("--rcfile");
            command.arg(dir.join("bashrc"));
            if task.is_none() {
                command.arg("-i");
            }
        }
        "fish" => {
            command.args([
                "-l",
                "-C",
                "set -gx PATH (string split : -- $BRISA_PATH) $PATH",
            ]);
        }
        _ => {
            command.arg("-l");
        }
    }
    run(command)
}

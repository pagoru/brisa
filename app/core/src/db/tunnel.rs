//! An SSH tunnel through the system's `ssh`, so `~/.ssh/config`, the agent and `known_hosts` work as in a terminal.
//! What `ssh` asks, it asks this same program (`SSH_ASKPASS`), which answers from what the user said before.

use super::{
    Failure, Result,
    store::{Secret, Ssh},
};
use std::{net::TcpListener, process::Stdio, time::Duration};
use tokio::{io::AsyncReadExt, net::TcpStream, process::Child};

const ASKED: &str = "BRISA_ASKPASS";
const SECRET: &str = "BRISA_ASKPASS_SECRET";
const TRUSTED: &str = "BRISA_ASKPASS_TRUSTED";
/// What the helper writes to the error output of `ssh`, which this process reads.
const UNKNOWN: &str = "brisa-unknown-host ";
const NO_SECRET: &str = "brisa-no-secret";
const WAIT: Duration = Duration::from_secs(40);

/// The tunnel closes when this is dropped.
pub struct Tunnel {
    pub port: u16,
    _ssh: Child,
}

/// The words of `prompt` that identify a host key.
fn fingerprint(prompt: &str) -> Option<&str> {
    let word = prompt.split_whitespace().find(|w| w.starts_with("SHA256:"))?;
    Some(word.trim_end_matches('.'))
}

/// What to print for `prompt`, or what to say went wrong.
fn answer(prompt: &str, trusted: &str, secret: Option<&str>) -> std::result::Result<String, String> {
    if prompt.contains("(yes/no") {
        let key = fingerprint(prompt).unwrap_or_default();
        let host = prompt.split('\'').nth(1).unwrap_or_default();
        return if !key.is_empty() && trusted.split(',').any(|t| t == key) {
            Ok("yes".into())
        } else {
            Err(format!("{UNKNOWN}{key} {host}"))
        };
    }
    secret.map(str::to_owned).ok_or_else(|| NO_SECRET.into())
}

/// When `ssh` started this process to ask something, answers it. Returns whether it did.
pub fn askpass() -> bool {
    if std::env::var_os(ASKED).is_none() {
        return false;
    }
    let prompt = std::env::args().nth(1).unwrap_or_default();
    let trusted = std::env::var(TRUSTED).unwrap_or_default();
    match answer(&prompt, &trusted, std::env::var(SECRET).ok().as_deref()) {
        Ok(text) => println!("{text}"),
        Err(said) => {
            eprintln!("{said}");
            // Anything but yes is a no; without an answer `ssh` would ask again.
            println!("no");
        }
    }
    true
}

fn explain(said: &str, had_secret: bool) -> Failure {
    if let Some(line) = said.lines().find_map(|l| l.trim().strip_prefix(UNKNOWN)) {
        let (fingerprint, host) = line.split_once(' ').unwrap_or((line, ""));
        if !fingerprint.is_empty() {
            return Failure::HostKey {
                host: host.into(),
                fingerprint: fingerprint.into(),
            };
        }
    }
    if said.contains("REMOTE HOST IDENTIFICATION HAS CHANGED") {
        return "The key of the SSH host is not the one in known_hosts. Someone may be in the middle, or the host was \
                set up again. If you are sure, remove the old key with `ssh-keygen -R <host>`."
            .into();
    }
    if said.contains(NO_SECRET) || (had_secret && said.contains("Permission denied")) {
        let message = if had_secret { "SSH did not accept the password or passphrase." } else { "SSH needs a password or passphrase." };
        return Failure::Password {
            secret: Secret::Ssh,
            message: message.into(),
        };
    }
    let lines: Vec<_> = said.lines().map(str::trim).filter(|l| !l.is_empty()).collect();
    match lines.len() {
        0 => "SSH ended without saying why.".into(),
        n => format!("SSH: {}", lines[n.saturating_sub(3)..].join("\n")).into(),
    }
}

/// Names go to `ssh` as arguments, so none may look like an option or have spaces.
fn check(name: &str, what: &str) -> Result<()> {
    if name.starts_with('-') || name.chars().any(|c| c.is_whitespace() || c.is_control()) {
        return Err(format!("\"{name}\" is not a valid {what}.").into());
    }
    Ok(())
}

fn args(ssh: &Ssh, local: u16, host: &str, port: u16) -> Result<Vec<String>> {
    check(&ssh.host, "SSH host")?;
    check(&ssh.user, "SSH user")?;
    check(host, "host")?;
    if ssh.host.is_empty() || host.is_empty() {
        return Err("The host is missing.".into());
    }
    let host = if host.contains(':') { format!("[{host}]") } else { host.into() };
    let mut args: Vec<String> = vec!["-N".into(), "-T".into(), "-L".into(), format!("127.0.0.1:{local}:{host}:{port}")];
    for option in [
        "ExitOnForwardFailure=yes",
        // Never silently, whatever the user's file says.
        "StrictHostKeyChecking=ask",
        "NumberOfPasswordPrompts=1",
        "ConnectTimeout=15",
        "ServerAliveInterval=15",
        "ServerAliveCountMax=3",
        // Its own process, which ends with the connection.
        "ControlMaster=no",
        "ControlPath=none",
        "ForkAfterAuthentication=no",
        "RemoteCommand=none",
        "LogLevel=INFO",
    ] {
        args.extend(["-o".into(), option.into()]);
    }
    if let Some(port) = ssh.port {
        args.extend(["-p".into(), port.to_string()]);
    }
    if !ssh.user.is_empty() {
        args.extend(["-l".into(), ssh.user.clone()]);
    }
    if !ssh.key.is_empty() {
        let key = match (ssh.key.strip_prefix("~/"), std::env::var("HOME")) {
            (Some(rest), Ok(home)) => format!("{home}/{rest}"),
            _ => ssh.key.clone(),
        };
        args.extend(["-i".into(), key, "-o".into(), "IdentitiesOnly=yes".into()]);
    }
    args.extend(["--".into(), ssh.host.clone()]);
    Ok(args)
}

pub async fn open(ssh: &Ssh, host: &str, port: u16, secret: Option<&str>, trusted: &[String]) -> Result<Tunnel> {
    let io = |e: std::io::Error| Failure::from(format!("SSH: {e}"));
    let local = TcpListener::bind("127.0.0.1:0").and_then(|l| l.local_addr()).map_err(io)?.port();
    let mut command = crate::spawn::command("ssh");
    command
        .args(args(ssh, local, host, port)?)
        .env("SSH_ASKPASS", std::env::current_exe().map_err(io)?)
        .env("SSH_ASKPASS_REQUIRE", "force")
        .env(ASKED, "1")
        .env(TRUSTED, trusted.join(","))
        .env_remove(SECRET)
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::piped());
    if let Some(secret) = secret {
        command.env(SECRET, secret);
    }
    let mut command = tokio::process::Command::from(command);
    let mut child = command.kill_on_drop(true).spawn().map_err(|e| match e.kind() {
        std::io::ErrorKind::NotFound => "`ssh` is not installed.".into(),
        _ => io(e),
    })?;
    let mut errors = child.stderr.take().ok_or("SSH has no error output")?;
    // Read all along, or a full pipe would stop `ssh`; only the start is kept.
    let said = tokio::spawn(async move {
        let mut kept = Vec::new();
        let mut part = [0; 4096];
        while let Ok(n @ 1..) = errors.read(&mut part).await {
            if kept.len() < 64_000 {
                kept.extend_from_slice(&part[..n]);
            }
        }
        String::from_utf8_lossy(&kept).into_owned()
    });
    let ready = async {
        while TcpStream::connect(("127.0.0.1", local)).await.is_err() {
            tokio::time::sleep(Duration::from_millis(50)).await;
        }
    };
    tokio::select! {
        biased;
        _ = child.wait() => Err(explain(&said.await.unwrap_or_default(), secret.is_some())),
        _ = ready => Ok(Tunnel { port: local, _ssh: child }),
        _ = tokio::time::sleep(WAIT) => Err("SSH took too long to connect.".into()),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const PROMPT: &str = "The authenticity of host 'db.example.com (192.0.2.1)' can't be established.\nED25519 key fingerprint is SHA256:abc+/1.\nThis key is not known by any other names.\nAre you sure you want to continue connecting (yes/no/[fingerprint])? ";

    #[test]
    fn an_unknown_host_is_trusted_only_by_its_fingerprint() {
        let no = answer(PROMPT, "SHA256:other", Some("secret")).unwrap_err();
        let failure = explain(&format!("{no}\nHost key verification failed."), true);
        let Failure::HostKey { host, fingerprint } = failure else { panic!("{failure:?}") };
        assert_eq!((host.as_str(), fingerprint.as_str()), ("db.example.com (192.0.2.1)", "SHA256:abc+/1"));
        assert_eq!(answer(PROMPT, "SHA256:x,SHA256:abc+/1", None).unwrap(), "yes");
        assert!(answer("Continue (yes/no)?", "", None).is_err());
    }

    #[test]
    fn asks_for_a_secret_it_lacks() {
        let prompt = "Enter passphrase for key '/home/u/.ssh/id': ";
        assert_eq!(answer(prompt, "", Some("s")).unwrap(), "s");
        let said = answer(prompt, "", None).unwrap_err();
        assert!(matches!(explain(&said, false), Failure::Password { secret: Secret::Ssh, .. }));
        assert!(matches!(explain("u@h: Permission denied (publickey).", false), Failure::Message { .. }));
    }

    #[test]
    fn names_cannot_be_options() {
        let ssh = |host: &str, user: &str| Ssh { host: host.into(), port: Some(2222), user: user.into(), key: "/k".into() };
        assert!(args(&ssh("-oProxyCommand=x", ""), 1, "h", 2).is_err());
        assert!(args(&ssh("h", "-x"), 1, "h", 2).is_err());
        assert!(args(&ssh("h", ""), 1, "a b", 2).is_err());
        let all = args(&ssh("jump", "me"), 1, "::1", 3306).unwrap().join(" ");
        assert!(all.contains("-L 127.0.0.1:1:[::1]:3306"), "{all}");
        assert!(all.ends_with("-p 2222 -l me -i /k -o IdentitiesOnly=yes -- jump"), "{all}");
    }
}

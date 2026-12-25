//! Finds the TCP ports that a terminal's processes listen on, so the preview can offer them
//! even when nothing printed an address. Works on macOS and Linux. This runs every second, so on Linux it reads
//! `/proc` itself: `ps` and `lsof` go through every process of the computer.

use std::collections::{HashMap, HashSet};

/// Process ids below `root`, `root` included, given `(pid, parent)` pairs.
pub fn descendants(pairs: &[(u32, u32)], root: u32) -> HashSet<u32> {
    let mut found = HashSet::from([root]);
    loop {
        let before = found.len();
        for &(pid, parent) in pairs {
            if found.contains(&parent) {
                found.insert(pid);
            }
        }
        if found.len() == before {
            return found;
        }
    }
}

/// `(pid, parent)` from `ps -A -o pid=,ppid=`.
#[cfg(any(test, not(target_os = "linux")))]
pub fn parse_ps(text: &str) -> Vec<(u32, u32)> {
    text.lines()
        .filter_map(|line| {
            let mut words = line.split_whitespace();
            Some((words.next()?.parse().ok()?, words.next()?.parse().ok()?))
        })
        .collect()
}

/// `(pid, port)` from `lsof -nP -iTCP -sTCP:LISTEN -F pn`.
#[cfg(any(test, not(target_os = "linux")))]
pub fn parse_lsof(text: &str) -> Vec<(u32, u16)> {
    let mut pid = None;
    let mut found = Vec::new();
    for line in text.lines() {
        if let Some(p) = line.strip_prefix('p') {
            pid = p.parse().ok();
        } else if let (Some(name), Some(pid)) = (line.strip_prefix('n'), pid)
            && let Some(port) = name.rsplit(':').next().and_then(|p| p.parse().ok())
        {
            found.push((pid, port));
        }
    }
    found
}

/// `(pid, port)` from `ss -ltnpH`, where the process column holds `pid=1234`.
#[cfg(any(test, not(target_os = "linux")))]
pub fn parse_ss(text: &str) -> Vec<(u32, u16)> {
    let mut found = Vec::new();
    for line in text.lines() {
        let words: Vec<&str> = line.split_whitespace().collect();
        let Some(port) = words
            .get(3)
            .and_then(|local| local.rsplit(':').next()?.parse::<u16>().ok())
        else {
            continue;
        };
        for part in line.split("pid=").skip(1) {
            let digits: String = part.chars().take_while(char::is_ascii_digit).collect();
            if let Ok(pid) = digits.parse() {
                found.push((pid, port));
            }
        }
    }
    found
}

/// Ports listened on by `pids`, lowest first, each once.
pub fn ports_of(listening: &[(u32, u16)], pids: &HashSet<u32>) -> Vec<u16> {
    let mut ports: Vec<u16> = listening
        .iter()
        .filter(|(pid, _)| pids.contains(pid))
        .map(|&(_, port)| port)
        .collect();
    ports.sort_unstable();
    ports.dedup();
    ports
}

#[cfg(not(target_os = "linux"))]
fn run(program: &str, args: &[&str]) -> Option<String> {
    let out = crate::spawn::command(program).args(args).output().ok()?;
    // `lsof` exits 1 when it finds nothing, which is not an error.
    Some(String::from_utf8_lossy(&out.stdout).into_owned())
}

/// Every listening `(pid, port)`: `lsof` where there is one, else `ss`.
#[cfg(not(target_os = "linux"))]
pub fn listening() -> Vec<(u32, u16)> {
    if let Some(text) = run("lsof", &["-nP", "-iTCP", "-sTCP:LISTEN", "-F", "pn"])
        && !text.is_empty()
    {
        return parse_lsof(&text);
    }
    run("ss", &["-ltnpH"])
        .map(|text| parse_ss(&text))
        .unwrap_or_default()
}

/// The listening ports of the process trees started by each shell, by shell pid.
#[cfg(not(target_os = "linux"))]
pub fn by_shell(shells: &[(String, u32)]) -> HashMap<String, Vec<u16>> {
    if shells.is_empty() {
        return HashMap::new();
    }
    let ps = run("ps", &["-A", "-o", "pid=,ppid="]).unwrap_or_default();
    let tree = parse_ps(&ps);
    let sockets = listening();
    shells
        .iter()
        .filter_map(|(id, shell)| {
            let ports = ports_of(&sockets, &descendants(&tree, *shell));
            (!ports.is_empty()).then(|| (id.clone(), ports))
        })
        .collect()
}

/// The listening ports of the process trees started by each shell, by shell pid.
#[cfg(target_os = "linux")]
pub fn by_shell(shells: &[(String, u32)]) -> HashMap<String, Vec<u16>> {
    if shells.is_empty() {
        return HashMap::new();
    }
    let tree: Vec<(u32, u32)> = crate::proc::all().map(|p| (p.pid, p.parent)).collect();
    // Read when the first process has a socket: a shell that waits has none.
    let mut table: Option<HashMap<u64, u16>> = None;
    let mut found = HashMap::new();
    for (id, shell) in shells {
        let mut sockets = Vec::new();
        let pids = descendants(&tree, *shell);
        for &pid in &pids {
            for socket in crate::proc::sockets(pid) {
                let table = table.get_or_insert_with(|| {
                    // The second one is IPv6, which may be off.
                    ["/proc/net/tcp", "/proc/net/tcp6"]
                        .iter()
                        .flat_map(|file| parse_tcp(&std::fs::read_to_string(file).unwrap_or_default()))
                        .collect()
                });
                sockets.extend(table.get(&socket).map(|&port| (pid, port)));
            }
        }
        let ports = ports_of(&sockets, &pids);
        if !ports.is_empty() {
            found.insert(id.clone(), ports);
        }
    }
    found
}

/// The sockets that listen and their ports, from `/proc/net/tcp`.
#[cfg(target_os = "linux")]
fn parse_tcp(text: &str) -> Vec<(u64, u16)> {
    const LISTEN: &str = "0A";
    text.lines()
        .skip(1)
        .filter_map(|line| {
            let mut words = line.split_whitespace().skip(1);
            let port = u16::from_str_radix(words.next()?.rsplit(':').next()?, 16).ok()?;
            let state = words.nth(1)?;
            let inode = words.nth(5)?.parse().ok()?;
            (state == LISTEN).then_some((inode, port))
        })
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn follows_the_process_tree() {
        let tree = parse_ps("  1     0\n 10     1\n 11    10\n 12    11\n 20     1\n");
        let pids = descendants(&tree, 10);
        assert_eq!(pids, HashSet::from([10, 11, 12]));
    }

    #[test]
    fn reads_lsof() {
        let text = "p12\nf20\nn*:5173\nf21\nn[::1]:5173\np99\nn127.0.0.1:3000\n";
        let sockets = parse_lsof(text);
        assert_eq!(sockets, [(12, 5173), (12, 5173), (99, 3000)]);
        assert_eq!(ports_of(&sockets, &HashSet::from([12])), [5173]);
    }

    #[test]
    fn reads_ss() {
        let text = "LISTEN 0 511 127.0.0.1:8000 0.0.0.0:* users:((\"node\",pid=42,fd=19))\nLISTEN 0 4096 [::]:22 [::]:*\n";
        assert_eq!(parse_ss(text), [(42, 8000)]);
    }

    #[cfg(target_os = "linux")]
    #[test]
    fn reads_the_table_of_sockets() {
        let text = "  sl  local_address rem_address   st tx_queue rx_queue tr tm->when retrnsmt   uid  timeout inode\n   0: 0100007F:1435 00000000:0000 0A 00000000:00000000 00:00000000 00000000  1000        0 4242 1 0000000000000000 100 0 0 10 0\n   1: 0100007F:1435 0100007F:C350 01 00000000:00000000 00:00000000 00000000  1000        0 4243 1 0000000000000000 20 4 30 10 -1\n";
        assert_eq!(parse_tcp(text), [(4242, 5173)]);
    }

    #[cfg(target_os = "linux")]
    #[test]
    fn finds_the_port_of_a_process() {
        let open = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let ports = by_shell(&[("t".into(), std::process::id())]);
        assert!(ports["t"].contains(&open.local_addr().unwrap().port()));
        assert!(by_shell(&[("t".into(), u32::MAX)]).is_empty());
    }
}

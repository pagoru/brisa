//! The processes of the computer from `/proc`, without starting `ps`. Linux only.

use std::fs;

pub struct Process {
    pub pid: u32,
    pub parent: u32,
    pub group: i32,
}

/// Every process. One that ends meanwhile is left out.
pub fn all() -> impl Iterator<Item = Process> {
    fs::read_dir("/proc").into_iter().flatten().flatten().filter_map(|entry| {
        let pid = entry.file_name().to_str()?.parse().ok()?;
        parse(pid, &fs::read_to_string(entry.path().join("stat")).ok()?)
    })
}

/// `12 (the name) S 1 12 …`: the name may hold spaces and parentheses.
fn parse(pid: u32, stat: &str) -> Option<Process> {
    let mut words = stat.rsplit_once(')')?.1.split_whitespace().skip(1);
    Some(Process { pid, parent: words.next()?.parse().ok()?, group: words.next()?.parse().ok()? })
}

/// Its command line, as `ps` shows it. None when it ended.
pub fn command(pid: u32) -> Option<String> {
    let bytes = fs::read(format!("/proc/{pid}/cmdline")).ok()?;
    let text = String::from_utf8_lossy(&bytes).replace('\0', " ").trim().to_owned();
    (!text.is_empty()).then_some(text)
}

/// The inodes of its open sockets. None of a process of someone else.
pub fn sockets(pid: u32) -> Vec<u64> {
    fs::read_dir(format!("/proc/{pid}/fd"))
        .into_iter()
        .flatten()
        .flatten()
        .filter_map(|entry| {
            let target = fs::read_link(entry.path()).ok()?;
            target.to_str()?.strip_prefix("socket:[")?.strip_suffix(']')?.parse().ok()
        })
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_processes() {
        let odd = parse(7, "7 (a) b (c) S 3 5 5 0 -1").unwrap();
        assert_eq!((odd.parent, odd.group), (3, 5));
        let me = all().find(|p| p.pid == std::process::id()).unwrap();
        assert_eq!(me.parent, std::os::unix::process::parent_id());
        assert!(command(me.pid).is_some_and(|line| !line.contains('\0')));
    }
}

//! More about a few processes, for a row that is open in the card.

use std::time::{SystemTime, UNIX_EPOCH};
use sysinfo::{Pid, ProcessRefreshKind, ProcessesToUpdate, System};

/// Together. Absent is what the system does not tell.
#[derive(Debug, Default, PartialEq, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Details {
    /// How long the oldest runs, in milliseconds.
    runs: u64,
    /// Processor time of those that still run, in milliseconds.
    cpu_time: u64,
    /// Bytes since each started.
    read: u64,
    written: u64,
    #[serde(skip_serializing_if = "Option::is_none")]
    threads: Option<usize>,
    #[serde(skip_serializing_if = "Option::is_none")]
    files: Option<usize>,
    /// Folders and files the system watches for them.
    #[serde(skip_serializing_if = "Option::is_none")]
    watched: Option<usize>,
}

pub fn of(pids: &[u32]) -> Details {
    let pids: Vec<Pid> = pids.iter().map(|it| Pid::from_u32(*it)).collect();
    let kind = ProcessRefreshKind::nothing()
        .with_cpu()
        .with_disk_usage()
        .without_tasks();
    let mut system = System::new();
    system.refresh_processes_specifics(ProcessesToUpdate::Some(&pids), true, kind);

    let now = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_millis() as u64;
    let mut found = Details::default();
    for process in pids.iter().filter_map(|it| system.process(*it)) {
        let disk = process.disk_usage();
        let pid = process.pid().as_u32();
        found.runs = found
            .runs
            .max(now.saturating_sub(process.start_time() * 1000));
        found.cpu_time += process.accumulated_cpu_time();
        found.read += disk.total_read_bytes;
        found.written += disk.total_written_bytes;
        add(&mut found.threads, threads(pid));
        // Windows counts every handle, of which files are a few.
        if cfg!(not(windows)) {
            add(&mut found.files, process.open_files());
        }
        add(&mut found.watched, watched(pid));
    }
    found
}

fn add(sum: &mut Option<usize>, more: Option<usize>) {
    if let Some(more) = more {
        *sum = Some(sum.unwrap_or(0) + more);
    }
}

#[cfg(target_os = "linux")]
fn threads(pid: u32) -> Option<usize> {
    let status = std::fs::read_to_string(format!("/proc/{pid}/status")).ok()?;
    let count = status.lines().find_map(|it| it.strip_prefix("Threads:"))?;
    count.trim().parse().ok()
}

#[cfg(target_os = "macos")]
fn threads(pid: u32) -> Option<usize> {
    // SAFETY: plain numbers, for which zero is a value.
    let mut info: libc::proc_taskinfo = unsafe { std::mem::zeroed() };
    let size = size_of::<libc::proc_taskinfo>() as libc::c_int;
    // SAFETY: the buffer is as large as it says.
    let got = unsafe {
        libc::proc_pidinfo(
            pid as libc::c_int,
            libc::PROC_PIDTASKINFO,
            0,
            (&raw mut info).cast(),
            size,
        )
    };
    (got == size).then_some(info.pti_threadnum as usize)
}

#[cfg(not(any(target_os = "linux", target_os = "macos")))]
fn threads(_pid: u32) -> Option<usize> {
    None
}

/// Each watch is a line in what the kernel tells about the open files of a process.
#[cfg(target_os = "linux")]
fn watched(pid: u32) -> Option<usize> {
    let files = std::fs::read_dir(format!("/proc/{pid}/fdinfo")).ok()?;
    let texts = files.filter_map(|it| std::fs::read_to_string(it.ok()?.path()).ok());
    let count = |text: String| {
        text.lines()
            .filter(|it| it.starts_with("inotify wd:"))
            .count()
    };
    Some(texts.map(count).sum()).filter(|it| *it > 0)
}

#[cfg(not(target_os = "linux"))]
fn watched(_pid: u32) -> Option<usize> {
    None
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn tells_about_this_process() {
        let until = std::time::Instant::now() + std::time::Duration::from_millis(50);
        while std::time::Instant::now() < until {
            std::hint::black_box(1 + 1);
        }
        let found = of(&[std::process::id()]);
        println!("{found:?}");
        assert!(found.cpu_time > 0 && found.runs < 86_400_000);
        if cfg!(any(target_os = "linux", target_os = "macos")) {
            assert!(found.threads.unwrap() > 0 && found.files.unwrap() > 0);
        }
    }

    #[test]
    fn a_process_that_ended_counts_as_nothing() {
        assert_eq!(of(&[u32::MAX - 1]), Details::default());
    }

    #[cfg(target_os = "linux")]
    #[test]
    fn counts_what_is_watched() {
        // SAFETY: plain system calls, on a file of this test.
        unsafe {
            let fd = libc::inotify_init1(libc::IN_CLOEXEC);
            assert!(fd >= 0);
            for path in [c"/tmp", c"/usr"] {
                assert!(libc::inotify_add_watch(fd, path.as_ptr(), libc::IN_CREATE) >= 0);
            }
            assert!(watched(std::process::id()).unwrap() >= 2);
            libc::close(fd);
        }
    }
}

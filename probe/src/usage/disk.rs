//! The room on the project's disk, and how much the disks read and write.

use std::path::Path;

#[derive(Clone, Debug, Default, serde::Serialize)]
pub struct Room {
    /// Where the disk is found, such as `/home` or `C:`.
    pub name: String,
    pub size: u64,
    pub free: u64,
}

/// Asked of the one disk that holds `path`: a list of all would wait for a network disk that is gone.
#[cfg(unix)]
pub fn room(path: &Path) -> Option<Room> {
    use std::os::unix::ffi::OsStrExt;
    let name = std::ffi::CString::new(path.as_os_str().as_bytes()).ok()?;
    let mut found = std::mem::MaybeUninit::<libc::statvfs>::uninit();
    // SAFETY: `name` ends in a zero and `found` is only read when the call says it filled it.
    let found = unsafe {
        if libc::statvfs(name.as_ptr(), found.as_mut_ptr()) != 0 {
            return None;
        }
        found.assume_init()
    };
    #[allow(clippy::unnecessary_cast)]
    let (block, blocks, available) = (
        found.f_frsize as u64,
        found.f_blocks as u64,
        found.f_bavail as u64,
    );
    Some(Room {
        name: mount(path),
        size: block * blocks,
        free: block * available,
    })
}

/// The highest folder that is on the same disk as `path`.
#[cfg(unix)]
fn mount(path: &Path) -> String {
    use std::os::unix::fs::MetadataExt;
    let device = |path: &Path| std::fs::metadata(path).map(|it| it.dev()).ok();
    let own = device(path);
    let top = path
        .ancestors()
        .take_while(|it| device(it) == own)
        .last()
        .unwrap_or(path);
    let name = top.to_string_lossy();
    // macOS keeps the user's files on a volume of its own that shows as part of the main one.
    match name.strip_prefix("/Volumes/") {
        Some(volume) => volume.into(),
        None if cfg!(target_os = "macos") => "Main disk".into(),
        None => name.into(),
    }
}

#[cfg(windows)]
pub fn room(path: &Path) -> Option<Room> {
    let disks = sysinfo::Disks::new_with_refreshed_list_specifics(
        sysinfo::DiskRefreshKind::nothing().with_storage(),
    )
    .ok()?;
    let disk = disks
        .iter()
        .filter(|it| path.starts_with(it.mount_point()))
        .max_by_key(|it| it.mount_point().as_os_str().len())?;
    Some(Room {
        name: disk
            .mount_point()
            .to_string_lossy()
            .trim_end_matches('\\')
            .into(),
        size: disk.total_space(),
        free: disk.available_space(),
    })
}

/// Counts what all disks read and wrote since the last look.
pub struct Traffic {
    #[cfg(target_os = "linux")]
    last: Option<u64>,
    #[cfg(not(target_os = "linux"))]
    disks: Option<sysinfo::Disks>,
}

#[cfg(target_os = "linux")]
impl Traffic {
    pub fn new() -> Self {
        Self { last: None }
    }

    /// Bytes since the last call. Nothing at first, or when the system does not tell.
    pub fn moved(&mut self) -> Option<u64> {
        let text = std::fs::read_to_string("/proc/diskstats").ok()?;
        // Real disks only: a partition or an encrypted volume counts the same bytes again.
        let real = |name: &str| Path::new("/sys/block").join(name).join("device").exists();
        let now = total(&text, real);
        let last = self.last.replace(now)?;
        Some(now.saturating_sub(last))
    }
}

/// Bytes read and written since the computer started, from `/proc/diskstats`.
#[cfg(target_os = "linux")]
fn total(text: &str, real: impl Fn(&str) -> bool) -> u64 {
    // Always 512, whatever the disk's own size of a sector.
    const SECTOR: u64 = 512;
    text.lines()
        .filter_map(|line| {
            let words: Vec<&str> = line.split_whitespace().collect();
            let sectors = |at: usize| words.get(at)?.parse::<u64>().ok();
            real(words.get(2)?).then_some((sectors(5)? + sectors(9)?) * SECTOR)
        })
        .sum()
}

#[cfg(not(target_os = "linux"))]
impl Traffic {
    pub fn new() -> Self {
        let kind = sysinfo::DiskRefreshKind::nothing().with_io_usage();
        Self {
            disks: sysinfo::Disks::new_with_refreshed_list_specifics(kind).ok(),
        }
    }

    pub fn moved(&mut self) -> Option<u64> {
        let disks = self.disks.as_mut()?;
        disks.refresh_specifics(true, sysinfo::DiskRefreshKind::nothing().with_io_usage());
        // Volumes of one disk each report all of it, so the busiest is the disk.
        disks
            .iter()
            .map(|it| it.usage())
            .map(|it| it.read_bytes + it.written_bytes)
            .max()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn tells_the_room_of_the_disk_a_folder_is_on() {
        let room = room(&std::env::temp_dir()).unwrap();
        assert!(room.size > 0 && room.free <= room.size, "{room:?}");
        assert!(!room.name.is_empty());
        #[cfg(unix)]
        assert!(super::room(Path::new("/no/such/folder")).is_none());
    }

    #[cfg(target_os = "linux")]
    #[test]
    fn counts_real_disks_once() {
        let text = " 259 0 nvme0n1 10 0 100 5 20 0 300 9 0 1 2\n 259 1 nvme0n1p1 10 0 100 5 20 0 300 9 0 1 2\n 253 0 dm-0 10 0 100 5 20 0 300 9 0 1 2\n";
        assert_eq!(total(text, |name| name == "nvme0n1"), 400 * 512);
    }
}

//! Linux has a folder of numbers for each card, and tells how long each open connection to one has used it.

use super::{Reading, nvidia::Nvidia};
use std::{
    collections::HashMap,
    fs,
    path::{Path, PathBuf},
    time::Instant,
};

pub struct Gpu {
    card: Option<Card>,
    clients: Clients,
}

/// The card that draws the desktop. On a laptop with two, reading the other would keep it awake.
struct Card {
    folder: PathBuf,
    /// Its address, such as `0000:c1:00.0`.
    address: String,
    name: String,
    /// For a card with NVIDIA's own driver, whose library may still be missing.
    nvidia: Option<Option<Nvidia>>,
}

fn text(path: PathBuf) -> Option<String> {
    Some(fs::read_to_string(path).ok()?.trim().to_owned())
}

fn number(path: PathBuf) -> Option<u64> {
    text(path)?.parse().ok()
}

/// `card0` and so on, not their outputs such as `card0-DP-1`.
fn cards(folder: &Path) -> Vec<PathBuf> {
    let mut found: Vec<PathBuf> = fs::read_dir(folder)
        .into_iter()
        .flatten()
        .flatten()
        .filter(|it| {
            it.file_name()
                .to_string_lossy()
                .strip_prefix("card")
                .is_some_and(|n| n.parse::<u32>().is_ok())
        })
        .map(|it| it.path().join("device"))
        .collect();
    found.sort();
    found
}

/// The device's name in the system's list of all devices, whose nice part is often in brackets.
fn name_in(list: &str, vendor: &str, device: &str) -> Option<String> {
    let line = list
        .lines()
        .skip_while(|line| {
            !line
                .strip_prefix(vendor)
                .is_some_and(|rest| rest.starts_with(' '))
        })
        .skip(1)
        .take_while(|line| line.starts_with(['\t', '#']))
        .find_map(|line| {
            line.strip_prefix('\t')?
                .strip_prefix(device)?
                .strip_prefix(' ')
        })?
        .trim();
    let inner = line
        .rsplit_once('[')
        .and_then(|(_, rest)| rest.strip_suffix(']'));
    Some(inner.unwrap_or(line).to_owned())
}

fn name_of(folder: &Path) -> String {
    let id =
        |file: &str| text(folder.join(file)).map(|it| it.trim_start_matches("0x").to_lowercase());
    let vendor = id("vendor").unwrap_or_default();
    let brand = match vendor.as_str() {
        "1002" => "AMD",
        "8086" => "Intel",
        "10de" => "NVIDIA",
        _ => "",
    };
    let model = ["/usr/share/hwdata/pci.ids", "/usr/share/misc/pci.ids"]
        .iter()
        .find_map(|file| fs::read(file).ok())
        .and_then(|list| name_in(&String::from_utf8_lossy(&list), &vendor, &id("device")?))
        .unwrap_or_else(|| "GPU".into());
    if model.starts_with(brand) {
        model
    } else {
        format!("{brand} {model}")
    }
}

/// How long an engine has worked for a connection, or how many of its cycles.
#[derive(Clone, Copy, Debug, PartialEq)]
struct Work {
    done: u64,
    /// The engine's cycles in all, when it counts those and not nanoseconds.
    of: Option<u64>,
    /// How many engines there are of the kind.
    engines: u64,
}

/// A connection of a program to a card.
#[derive(Debug, Default)]
struct Client {
    id: String,
    /// By the engine's name.
    work: HashMap<String, Work>,
}

/// What the kernel tells about an open connection to a card, when it is this one.
fn client(text: &str, address: &str) -> Option<Client> {
    let lines: HashMap<&str, &str> = text
        .lines()
        .filter_map(|it| it.split_once(':'))
        .map(|(name, value)| (name, value.trim()))
        .collect();
    if lines.get("drm-pdev").is_some_and(|it| *it != address) {
        return None;
    }
    // Some have a unit, such as `ns`.
    let number = |name: &str| lines.get(name)?.split(' ').next()?.parse::<u64>().ok();
    let engine = |name: &str, done: u64, of: Option<u64>| {
        let engines = number(&format!("drm-engine-capacity-{name}"))
            .unwrap_or(1)
            .max(1);
        (name.to_owned(), Work { done, of, engines })
    };
    let work = lines.keys().filter_map(|key| {
        if let Some(name) = key.strip_prefix("drm-cycles-") {
            return Some(engine(
                name,
                number(key)?,
                Some(number(&format!("drm-total-cycles-{name}"))?),
            ));
        }
        let name = key
            .strip_prefix("drm-engine-")
            .filter(|it| !it.starts_with("capacity-"))?;
        Some(engine(name, number(key)?, None))
    });
    Some(Client {
        work: work.collect(),
        id: (*lines.get("drm-client-id")?).to_owned(),
    })
}

/// The connections of all programs that this user may see.
fn clients(processes: &Path, address: &str) -> Vec<(u32, Client)> {
    let mut found = Vec::new();
    for process in fs::read_dir(processes).into_iter().flatten().flatten() {
        let Some(pid) = process.file_name().to_str().and_then(|it| it.parse().ok()) else {
            continue;
        };
        let folder = process.path();
        for file in fs::read_dir(folder.join("fd"))
            .into_iter()
            .flatten()
            .flatten()
        {
            if !fs::read_link(file.path()).is_ok_and(|it| it.starts_with("/dev/dri")) {
                continue;
            }
            let about = fs::read_to_string(folder.join("fdinfo").join(file.file_name()));
            if let Some(client) = about.ok().and_then(|it| client(&it, address)) {
                found.push((pid, client));
            }
        }
    }
    found
}

/// Compares the work of each connection with that of the last look.
struct Clients {
    before: HashMap<(String, String), Work>,
    last: Instant,
}

impl Clients {
    fn new() -> Self {
        Self {
            before: HashMap::new(),
            last: Instant::now(),
        }
    }

    /// Percent of the busiest engine, in all and by process. `passed` is in nanoseconds.
    fn used(&mut self, clients: Vec<(u32, Client)>, passed: u64) -> (f32, HashMap<u32, f32>) {
        let mut now = HashMap::new();
        let mut all: HashMap<String, f64> = HashMap::new();
        let mut by_process: HashMap<(u32, String), f64> = HashMap::new();
        for (pid, client) in clients {
            for (engine, work) in client.work {
                let key = (client.id.clone(), engine);
                // A program can hold the same connection more than once, and share it with others.
                if now.insert(key.clone(), work).is_some() {
                    continue;
                }
                let Some(before) = self.before.get(&key) else {
                    continue;
                };
                let time = work
                    .of
                    .zip(before.of)
                    .map_or(passed, |(now, before)| now.saturating_sub(before));
                let done = work.done.saturating_sub(before.done) as f64;
                let part = done / time.max(1) as f64 / work.engines as f64 * 100.0;
                *all.entry(key.1.clone()).or_default() += part;
                *by_process.entry((pid, key.1)).or_default() += part;
            }
        }
        self.before = now;
        let mut processes: HashMap<u32, f32> = HashMap::new();
        for ((pid, _), part) in by_process {
            let most = processes.entry(pid).or_default();
            *most = most.max(part.min(100.0) as f32);
        }
        (
            all.into_values().fold(0.0, f64::max).min(100.0) as f32,
            processes,
        )
    }
}

impl Gpu {
    pub fn new() -> Self {
        Self::in_folder(Path::new("/sys/class/drm"))
    }

    fn in_folder(folder: &Path) -> Self {
        let cards = cards(folder);
        let first = cards
            .iter()
            .find(|it| text(it.join("boot_vga")).as_deref() == Some("1"))
            .or(cards.first());
        let card = first.map(|folder| {
            let link = |path: &Path| {
                Some(
                    fs::canonicalize(path)
                        .ok()?
                        .file_name()?
                        .to_string_lossy()
                        .into_owned(),
                )
            };
            let address = link(folder).unwrap_or_default();
            Card {
                name: name_of(folder),
                nvidia: (link(&folder.join("driver")).as_deref() == Some("nvidia"))
                    .then(|| Nvidia::new(&address)),
                folder: folder.clone(),
                address,
            }
        });
        Self {
            card,
            clients: Clients::new(),
        }
    }

    pub fn read(&mut self) -> Option<Reading> {
        let card = self.card.as_ref()?;
        // Asking wakes a card that sleeps.
        if text(card.folder.join("power/runtime_status")).as_deref() == Some("suspended") {
            return Some(Reading {
                name: card.name.clone(),
                busy: Some(0.0),
                ..Default::default()
            });
        }
        if let Some(library) = &card.nvidia {
            let unknown = || Reading {
                name: card.name.clone(),
                ..Default::default()
            };
            return Some(
                library
                    .as_ref()
                    .map_or_else(unknown, |it| it.read(&card.name)),
            );
        }
        let clients = clients(Path::new("/proc"), &card.address);
        let passed = self.clients.last.elapsed().as_nanos() as u64;
        self.clients.last = Instant::now();
        // Without any connection to look at, the driver does not tell.
        let told = clients.iter().any(|(_, it)| !it.work.is_empty());
        let (all, processes) = told.then(|| self.clients.used(clients, passed)).unzip();
        let file = |name: &str| number(card.folder.join(name));
        Some(Reading {
            name: card.name.clone(),
            // AMD has the number. For the others it is what the programs use together.
            busy: file("gpu_busy_percent").map(|it| it as f32).or(all),
            memory: file("mem_info_vram_used").zip(file("mem_info_vram_total")),
            processes,
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const LIST: &str = "# comment\n1002  Advanced Micro Devices, Inc. [AMD/ATI]\n\t15bf  Phoenix1\n\t744c  Navi 31 [Radeon RX 7900 XT/7900 XTX]\n\t\t1002 0e3b  Sub\n8086  Intel Corporation\n\t46a6  Alder Lake-P GT2 [Iris Xe Graphics]\n\t15bf  Other\n";

    #[test]
    fn finds_the_name_of_a_card() {
        assert_eq!(
            name_in(LIST, "1002", "744c").as_deref(),
            Some("Radeon RX 7900 XT/7900 XTX")
        );
        assert_eq!(name_in(LIST, "1002", "15bf").as_deref(), Some("Phoenix1"));
        assert_eq!(
            name_in(LIST, "8086", "46a6").as_deref(),
            Some("Iris Xe Graphics")
        );
        assert_eq!(name_in(LIST, "1002", "46a6"), None);
    }

    #[test]
    fn reads_the_card_of_the_desktop_and_leaves_one_that_sleeps() {
        let folder = std::env::temp_dir().join(format!("brisa-gpu-{}", std::process::id()));
        let write = |file: &str, text: &str| {
            let path = folder.join(file);
            fs::create_dir_all(path.parent().unwrap()).unwrap();
            fs::write(path, text).unwrap();
        };
        write("card0/device/boot_vga", "0\n");
        write("card0-DP-1/device/boot_vga", "1\n");
        write("card1/device/boot_vga", "1\n");
        write("card1/device/vendor", "0x1002\n");
        write("card1/device/gpu_busy_percent", "37\n");
        write("card1/device/mem_info_vram_used", "100\n");
        write("card1/device/mem_info_vram_total", "400\n");
        let mut gpu = Gpu::in_folder(&folder);
        let reading = gpu.read().unwrap();
        assert_eq!(
            (reading.busy, reading.memory),
            (Some(37.0), Some((100, 400)))
        );
        assert!(reading.name.starts_with("AMD"), "{}", reading.name);
        write("card1/device/power/runtime_status", "suspended\n");
        assert_eq!(gpu.read().unwrap().busy, Some(0.0));
        fs::remove_dir_all(&folder).unwrap();
        assert!(Gpu::in_folder(&folder).read().is_none());
    }

    const AMD: &str = "pos:\t0\ndrm-driver:\tamdgpu\ndrm-pdev:\t0000:c1:00.0\ndrm-client-id:\t7\ndrm-engine-gfx:\t5000 ns\ndrm-engine-enc:\t100 ns\ndrm-engine-capacity-enc:\t2\n";
    const XE: &str = "drm-pdev: 0000:c1:00.0\ndrm-client-id: 8\ndrm-cycles-rcs: 400\ndrm-total-cycles-rcs: 1000\n";

    #[test]
    fn reads_a_connection_to_the_card() {
        let amd = client(AMD, "0000:c1:00.0").unwrap();
        assert_eq!(amd.work.len(), 2);
        assert_eq!(
            amd.work["gfx"],
            Work {
                done: 5000,
                of: None,
                engines: 1
            }
        );
        assert_eq!(amd.work["enc"].engines, 2);
        assert_eq!(
            client(XE, "0000:c1:00.0").unwrap().work["rcs"].of,
            Some(1000)
        );
        assert!(client(AMD, "0000:01:00.0").is_none(), "another card");
        assert!(client("pos: 0\n", "").is_none());
    }

    #[test]
    fn tells_who_uses_the_card() {
        let one = |id: &str, engine: &str, done, of| {
            let work = Work {
                done,
                of,
                engines: 1,
            };
            Client {
                id: id.into(),
                work: HashMap::from([(engine.to_owned(), work)]),
            }
        };
        let mut clients = Clients::new();
        let first = vec![
            (1, one("7", "gfx", 0, None)),
            (2, one("8", "gfx", 100, None)),
            (3, one("9", "rcs", 0, Some(0))),
        ];
        assert_eq!(clients.used(first, 1000), (0.0, HashMap::new()));
        let next = vec![
            (1, one("7", "gfx", 300, None)),
            (1, one("7", "gfx", 300, None)),
            (2, one("8", "gfx", 300, None)),
            (3, one("9", "rcs", 10, Some(100))),
        ];
        let (all, processes) = clients.used(next, 1000);
        assert_eq!(all, 50.0);
        assert_eq!(processes, HashMap::from([(1, 30.0), (2, 20.0), (3, 10.0)]));
    }
}

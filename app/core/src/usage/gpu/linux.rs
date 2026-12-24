//! Linux has a folder of numbers for each card, and tells how long each open connection to one has used it.

use super::{Memory, Reading, nvidia::Nvidia};
use std::{
    collections::HashMap,
    fs,
    path::{Path, PathBuf},
    time::{Duration, Instant},
};

pub struct Gpu {
    cards: Vec<Card>,
}

struct Card {
    folder: PathBuf,
    /// Its address, such as `0000:c1:00.0`.
    address: String,
    name: String,
    integrated: bool,
    /// The one that draws the desktop, which never sleeps while the screen is on.
    desktop: bool,
    driver: Driver,
    /// Until then it is left alone, so that it can go to sleep.
    rests: Option<Instant>,
    clients: Clients,
}

enum Driver {
    /// Tells its numbers in files, as all but one do.
    Files,
    /// NVIDIA's own, with its library while that is in use.
    Nvidia(Option<Nvidia>),
    /// NVIDIA's own, without the library.
    Silent,
}

/// Asking a card keeps it awake. One that could sleep and has nothing to do is not asked for this long, which is
/// more than the few seconds that drivers wait.
const REST: Duration = Duration::from_secs(15);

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
    // Some only show a picture that another draws. NVIDIA's may lack the folder that tells.
    found.retain(|it| {
        let draws = fs::read_dir(it.join("drm"))
            .into_iter()
            .flatten()
            .flatten()
            .any(|it| it.file_name().to_string_lossy().starts_with("renderD"));
        draws || target(&it.join("driver")).as_deref() == Some("nvidia")
    });
    found.sort();
    found
}

/// The name of the folder that a link leads to.
fn target(link: &Path) -> Option<String> {
    let folder = fs::canonicalize(link).ok()?;
    Some(folder.file_name()?.to_string_lossy().into_owned())
}

const AMD: &str = "1002";
const INTEL: &str = "8086";
const NVIDIA: &str = "10de";

/// A number that tells what the device is, without its `0x`.
fn id(folder: &Path, file: &str) -> Option<String> {
    text(folder.join(file)).map(|it| it.trim_start_matches("0x").to_lowercase())
}

fn is_integrated(folder: &Path, address: &str) -> bool {
    match id(folder, "vendor").as_deref() {
        // Only those have a sensor for the voltage of the processor's other half.
        Some(AMD) => fs::read_dir(folder.join("hwmon"))
            .into_iter()
            .flatten()
            .flatten()
            .any(|it| text(it.path().join("in1_label")).as_deref() == Some("vddnb")),
        // On the first bus, where no card can be put.
        Some(INTEL) => address.starts_with("0000:00:"),
        Some(_) => false,
        // Not on the bus for cards at all, as in chips for phones and small boards.
        None => true,
    }
}

/// The name AMD sells it by, from the list of its driver: `15BF,<tab>C4,<tab>AMD Radeon 780M Graphics`.
fn sold_as(list: &str, device: &str, revision: &str) -> Option<String> {
    list.lines().find_map(|line| {
        let mut parts = line.splitn(3, ',').map(str::trim);
        let same = parts.next()?.eq_ignore_ascii_case(device)
            && parts.next()?.eq_ignore_ascii_case(revision);
        same.then(|| parts.next().map(str::to_owned))?
    })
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
    let id = |file: &str| id(folder, file).unwrap_or_default();
    let (vendor, device) = (id("vendor"), id("device"));
    let brand = match vendor.as_str() {
        AMD => "AMD",
        INTEL => "Intel",
        NVIDIA => "NVIDIA",
        _ => "",
    };
    let list = |files: &[&str]| {
        let bytes = files.iter().find_map(|file| fs::read(file).ok())?;
        Some(String::from_utf8_lossy(&bytes).into_owned())
    };
    // The list of all devices has only the code names of AMD's integrated ones, such as "Phoenix1".
    let sold = (vendor == AMD)
        .then(|| list(&["/usr/share/libdrm/amdgpu.ids"]))
        .flatten()
        .and_then(|list| sold_as(&list, &device, &id("revision")));
    let model = sold
        .or_else(|| {
            let list = list(&["/usr/share/hwdata/pci.ids", "/usr/share/misc/pci.ids"])?;
            name_in(&list, &vendor, &device)
        })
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
#[derive(Clone, Debug, Default)]
struct Client {
    id: String,
    /// The address of the card. Those that are not on the bus for cards have none.
    card: Option<String>,
    /// By the engine's name.
    work: HashMap<String, Work>,
}

/// What the kernel tells about an open connection to a card.
fn client(text: &str) -> Option<Client> {
    let lines: HashMap<&str, &str> = text
        .lines()
        .filter_map(|it| it.split_once(':'))
        .map(|(name, value)| (name, value.trim()))
        .collect();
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
        card: lines.get("drm-pdev").map(|it| (*it).to_owned()),
    })
}

/// The connections of all programs that this user may see.
fn clients(processes: &Path) -> Vec<(u32, Client)> {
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
            if let Some(client) = about.ok().and_then(|it| client(&it)) {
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
    fn used(&mut self, clients: &[(u32, Client)], passed: u64) -> (f32, HashMap<u32, f32>) {
        let mut now = HashMap::new();
        let mut all: HashMap<String, f64> = HashMap::new();
        let mut by_process: HashMap<(u32, String), f64> = HashMap::new();
        for (pid, client) in clients {
            for (engine, work) in &client.work {
                let key = (client.id.clone(), engine.clone());
                // A program can hold the same connection more than once, and share it with others.
                if now.insert(key.clone(), *work).is_some() {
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
                *by_process.entry((*pid, key.1)).or_default() += part;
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

impl Card {
    fn new(folder: PathBuf) -> Self {
        let address = target(&folder).unwrap_or_default();
        let nvidia = target(&folder.join("driver")).as_deref() == Some("nvidia");
        Self {
            name: name_of(&folder),
            integrated: is_integrated(&folder, &address),
            desktop: text(folder.join("boot_vga")).as_deref() == Some("1"),
            driver: if nvidia {
                Driver::Nvidia(None)
            } else {
                Driver::Files
            },
            rests: None,
            clients: Clients::new(),
            folder,
            address,
        }
    }

    /// `clients` are those of all cards.
    fn read(&mut self, clients: &[(u32, Client)]) -> Reading {
        let nothing = Reading {
            name: self.name.clone(),
            integrated: self.integrated,
            ..Default::default()
        };
        let idle = Reading {
            busy: Some(0.0),
            ..nothing.clone()
        };
        let asleep = text(self.folder.join("power/runtime_status")).as_deref() == Some("suspended");
        let may_sleep =
            !self.desktop && text(self.folder.join("power/control")).as_deref() == Some("auto");
        let rests = asleep || self.rests.is_some_and(|it| Instant::now() < it);

        let reading = match &mut self.driver {
            Driver::Silent => return nothing,
            Driver::Nvidia(library) if rests => {
                *library = None;
                return idle;
            }
            Driver::Nvidia(library) => {
                if library.is_none() {
                    *library = Nvidia::new(&self.address);
                }
                let Some(library) = library else {
                    self.driver = Driver::Silent;
                    return nothing;
                };
                library.read(&self.name)
            }
            // What the programs use is known without asking the card.
            Driver::Files => {
                let own: Vec<_> = clients
                    .iter()
                    .filter(|(_, it)| match &it.card {
                        Some(card) => *card == self.address,
                        None => !self.folder.join("vendor").exists(),
                    })
                    .cloned()
                    .collect();
                let passed = self.clients.last.elapsed().as_nanos() as u64;
                self.clients.last = Instant::now();
                let told = own.iter().any(|(_, it)| !it.work.is_empty());
                let used = self.clients.used(&own, passed);
                // Without any connection to look at, the driver does not tell.
                let (all, processes) = told.then_some(used).unzip();
                if asleep || (rests && all.unwrap_or(0.0) == 0.0) {
                    return Reading { processes, ..idle };
                }
                Reading {
                    // AMD has the number. For the others it is what the programs use together.
                    busy: number(self.folder.join("gpu_busy_percent"))
                        .map(|it| it as f32)
                        .or(all),
                    memory: self.memory(),
                    processes,
                    ..nothing
                }
            }
        };
        self.rests = (may_sleep && reading.busy == Some(0.0)).then(|| Instant::now() + REST);
        reading
    }

    /// AMD's own memory. An integrated one has a small part of the computer's set aside for it, and takes more
    /// as it needs.
    fn memory(&self) -> Option<Memory> {
        let of = |kind: &str| {
            let file = |what: &str| number(self.folder.join(format!("mem_info_{kind}_{what}")));
            file("used").zip(file("total"))
        };
        let (mut used, mut size) = of("vram")?;
        if self.integrated {
            let (more, room) = of("gtt").unwrap_or_default();
            used += more;
            size += room;
        }
        Some(Memory {
            used,
            size: Some(size),
        })
    }
}

impl Gpu {
    pub fn new() -> Self {
        Self::in_folder(Path::new("/sys/class/drm"))
    }

    fn in_folder(folder: &Path) -> Self {
        let mut cards: Vec<Card> = cards(folder).into_iter().map(Card::new).collect();
        cards.sort_by_key(|it| (!it.desktop, !it.integrated));
        Self { cards }
    }

    /// That of the desktop first.
    pub fn read(&mut self) -> Vec<Reading> {
        let looks = |it: &Card| matches!(it.driver, Driver::Files);
        let clients = if self.cards.iter().any(looks) {
            clients(Path::new("/proc"))
        } else {
            Vec::new()
        };
        self.cards.iter_mut().map(|it| it.read(&clients)).collect()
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
    fn finds_the_name_it_is_sold_by() {
        let list = "# comment\n1.0.0\n15BF,\tC4,\tAMD Radeon 780M Graphics\n15BF,\tC5,\tAMD Radeon 740M Graphics\n";
        assert_eq!(
            sold_as(list, "15bf", "c5").as_deref(),
            Some("AMD Radeon 740M Graphics")
        );
        assert_eq!(sold_as(list, "15bf", "00"), None);
    }

    /// A folder like the system's, with cards made of files.
    struct Folder(PathBuf);

    impl Folder {
        fn new(name: &str) -> Self {
            let folder = std::env::temp_dir().join(format!("brisa-{name}-{}", std::process::id()));
            let _ = fs::remove_dir_all(&folder);
            Self(folder)
        }

        /// `address` is a device that the card links to, as on a real computer.
        fn card(&self, name: &str, address: &str, files: &[(&str, &str)]) {
            let device = self.0.join("devices").join(address);
            fs::create_dir_all(device.join("drm/renderD128")).unwrap();
            fs::create_dir_all(self.0.join("drm").join(name)).unwrap();
            std::os::unix::fs::symlink(&device, self.0.join("drm").join(name).join("device"))
                .unwrap();
            for (file, text) in files {
                self.write(address, file, text);
            }
        }

        fn write(&self, address: &str, file: &str, text: &str) {
            let path = self.0.join("devices").join(address).join(file);
            fs::create_dir_all(path.parent().unwrap()).unwrap();
            fs::write(path, format!("{text}\n")).unwrap();
        }

        fn gpu(&self) -> Gpu {
            Gpu::in_folder(&self.0.join("drm"))
        }
    }

    impl Drop for Folder {
        fn drop(&mut self) {
            let _ = fs::remove_dir_all(&self.0);
        }
    }

    #[test]
    fn reads_an_integrated_one_next_to_a_card() {
        let folder = Folder::new("two-gpus");
        folder.card(
            "card0",
            "0000:03:00.0",
            &[
                ("boot_vga", "0"),
                ("vendor", "0x1002"),
                ("gpu_busy_percent", "80"),
                ("mem_info_vram_used", "100"),
                ("mem_info_vram_total", "400"),
                ("mem_info_gtt_used", "7"),
                ("mem_info_gtt_total", "900"),
                ("power/control", "auto"),
                ("power/runtime_status", "active"),
            ],
        );
        folder.card(
            "card1",
            "0000:c1:00.0",
            &[
                ("boot_vga", "1"),
                ("vendor", "0x1002"),
                ("hwmon/hwmon3/in1_label", "vddnb"),
                ("gpu_busy_percent", "37"),
                ("mem_info_vram_used", "20"),
                ("mem_info_vram_total", "50"),
                ("mem_info_gtt_used", "30"),
                ("mem_info_gtt_total", "950"),
            ],
        );
        fs::create_dir_all(folder.0.join("drm/card1-DP-1")).unwrap();
        // Only shows pictures.
        fs::create_dir_all(folder.0.join("drm/card2/device")).unwrap();
        let mut gpu = folder.gpu();
        let of = |it: &Reading| {
            let memory = it.memory.map(|it| (it.used, it.size.unwrap()));
            (it.integrated, it.busy, memory)
        };
        let read = |gpu: &mut Gpu| gpu.read().iter().map(of).collect::<Vec<_>>();
        assert_eq!(
            read(&mut gpu),
            [
                (true, Some(37.0), Some((50, 1000))),
                (false, Some(80.0), Some((100, 400)))
            ]
        );
        assert!(gpu.read()[0].name.starts_with("AMD"));

        folder.write("0000:03:00.0", "power/runtime_status", "suspended");
        assert_eq!(read(&mut gpu)[1], (false, Some(0.0), None));
    }

    #[test]
    fn leaves_an_idle_card_alone_but_never_that_of_the_desktop() {
        let folder = Folder::new("idle-gpu");
        for (name, address, boot) in [
            ("card0", "0000:00:02.0", "1"),
            ("card1", "0000:01:00.0", "0"),
        ] {
            let files = [
                ("boot_vga", boot),
                ("vendor", "0x8086"),
                ("gpu_busy_percent", "0"),
                ("power/control", "auto"),
                ("power/runtime_status", "active"),
            ];
            folder.card(name, address, &files);
        }
        let mut gpu = folder.gpu();
        assert_eq!(
            gpu.read()
                .iter()
                .map(|it| it.integrated)
                .collect::<Vec<_>>(),
            [true, false]
        );
        folder.write("0000:00:02.0", "gpu_busy_percent", "50");
        folder.write("0000:01:00.0", "gpu_busy_percent", "50");
        let busy = |gpu: &mut Gpu| gpu.read().iter().map(|it| it.busy).collect::<Vec<_>>();
        assert_eq!(busy(&mut gpu), [Some(50.0), Some(0.0)]);
        gpu.cards[1].rests = Some(Instant::now());
        assert_eq!(busy(&mut gpu), [Some(50.0), Some(50.0)]);
    }

    #[test]
    fn finds_none() {
        assert!(Folder::new("no-gpu").gpu().read().is_empty());
    }

    const FROM_AMD: &str = "pos:\t0\ndrm-driver:\tamdgpu\ndrm-pdev:\t0000:c1:00.0\ndrm-client-id:\t7\ndrm-engine-gfx:\t5000 ns\ndrm-engine-enc:\t100 ns\ndrm-engine-capacity-enc:\t2\n";
    const FROM_XE: &str = "drm-pdev: 0000:c1:00.0\ndrm-client-id: 8\ndrm-cycles-rcs: 400\ndrm-total-cycles-rcs: 1000\n";

    #[test]
    fn reads_a_connection_to_the_card() {
        let amd = client(FROM_AMD).unwrap();
        assert_eq!(amd.card.as_deref(), Some("0000:c1:00.0"));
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
        assert_eq!(client(FROM_XE).unwrap().work["rcs"].of, Some(1000));
        assert!(client("pos: 0\n").is_none());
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
                card: None,
                work: HashMap::from([(engine.to_owned(), work)]),
            }
        };
        let mut clients = Clients::new();
        let first = vec![
            (1, one("7", "gfx", 0, None)),
            (2, one("8", "gfx", 100, None)),
            (3, one("9", "rcs", 0, Some(0))),
        ];
        assert_eq!(clients.used(&first, 1000), (0.0, HashMap::new()));
        let next = vec![
            (1, one("7", "gfx", 300, None)),
            (1, one("7", "gfx", 300, None)),
            (2, one("8", "gfx", 300, None)),
            (3, one("9", "rcs", 10, Some(100))),
        ];
        let (all, processes) = clients.used(&next, 1000);
        assert_eq!(all, 50.0);
        assert_eq!(processes, HashMap::from([(1, 30.0), (2, 20.0), (3, 10.0)]));
    }
}

//! How busy the GPU is. The `sysinfo` library knows it on macOS, on Windows and for NVIDIA. On Linux the
//! others are read here: the library loads Vulkan for them, and has no number for Intel.

#[derive(Clone, Debug, Default)]
pub struct Reading {
    pub name: String,
    /// Percent. Nothing when it does not tell.
    pub busy: Option<f32>,
    /// Bytes of its own memory: used and all.
    pub memory: Option<(u64, u64)>,
}

/// Every GPU the library knows, as one: the one that works the most.
struct Library(Option<sysinfo::Gpus>);

// SAFETY: it holds handles of NVML and of the Windows counters, which any thread may use. The meter's lock
// lets one at a time.
unsafe impl Send for Library {}

impl Library {
    fn new() -> Self {
        Self(sysinfo::Gpus::new_with_refreshed_list().ok())
    }

    fn read(&mut self, only: Option<&str>) -> Option<Reading> {
        let gpus = self.0.as_mut()?;
        gpus.refresh(true);
        gpus.iter()
            .map(|gpu| Reading {
                name: gpu.model().or(gpu.vendor()).unwrap_or("GPU").into(),
                busy: gpu.usage(),
                memory: gpu
                    .used_memory()
                    .zip(gpu.total_memory())
                    .filter(|(_, all)| *all > 0),
            })
            .zip(gpus.iter().map(|gpu| gpu.pci().to_string()))
            .filter(|(_, pci)| only.is_none_or(|it| it == pci))
            .map(|(reading, _)| reading)
            .max_by(|a, b| a.busy.unwrap_or(-1.0).total_cmp(&b.busy.unwrap_or(-1.0)))
    }
}

#[cfg(not(target_os = "linux"))]
pub struct Gpu(Library);

#[cfg(not(target_os = "linux"))]
impl Gpu {
    pub fn new() -> Self {
        Self(Library::new())
    }

    /// Whether the system says how much of it each process uses.
    pub fn by_process(&self) -> bool {
        true
    }

    /// `processes` is what all processes use together.
    pub fn read(&mut self, _processes: f32) -> Option<Reading> {
        self.0.read(None)
    }
}

#[cfg(target_os = "linux")]
pub use linux::Gpu;

#[cfg(target_os = "linux")]
mod linux {
    use super::{Library, Reading};
    use std::{
        fs,
        path::{Path, PathBuf},
    };

    pub struct Gpu(Option<Card>);

    /// The card that draws the desktop. On a laptop with two, reading the other would keep it awake.
    struct Card {
        folder: PathBuf,
        /// Its address, such as `0000:c1:00.0`.
        address: String,
        name: String,
        nvidia: Option<Library>,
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
        let id = |file: &str| {
            text(folder.join(file)).map(|it| it.trim_start_matches("0x").to_lowercase())
        };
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
            Self(first.map(|folder| {
                let link = |path: &Path| {
                    Some(
                        fs::canonicalize(path)
                            .ok()?
                            .file_name()?
                            .to_string_lossy()
                            .into_owned(),
                    )
                };
                Card {
                    address: link(folder).unwrap_or_default(),
                    name: name_of(folder),
                    nvidia: (link(&folder.join("driver")).as_deref() == Some("nvidia"))
                        .then(Library::new),
                    folder: folder.clone(),
                }
            }))
        }

        pub fn by_process(&self) -> bool {
            self.0.as_ref().is_some_and(|card| card.nvidia.is_none())
        }

        pub fn read(&mut self, processes: f32) -> Option<Reading> {
            let card = self.0.as_mut()?;
            if let Some(library) = &mut card.nvidia {
                let reading = library.read(Some(&card.address));
                return Some(reading.unwrap_or_else(|| Reading {
                    name: card.name.clone(),
                    ..Default::default()
                }));
            }
            // Asking wakes a card that sleeps.
            let asleep =
                text(card.folder.join("power/runtime_status")).as_deref() == Some("suspended");
            let file = |name: &str| {
                if asleep {
                    None
                } else {
                    number(card.folder.join(name))
                }
            };
            Some(Reading {
                name: card.name.clone(),
                // AMD has the number. For the others it is what the programs use together.
                busy: Some(file("gpu_busy_percent").map_or(processes, |it| it as f32)),
                memory: file("mem_info_vram_used").zip(file("mem_info_vram_total")),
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
            let reading = gpu.read(5.0).unwrap();
            assert_eq!(
                (reading.busy, reading.memory),
                (Some(37.0), Some((100, 400)))
            );
            assert!(reading.name.starts_with("AMD"), "{}", reading.name);
            write("card1/device/power/runtime_status", "suspended\n");
            assert_eq!(gpu.read(0.0).unwrap().busy, Some(0.0));
            fs::remove_dir_all(&folder).unwrap();
            assert!(Gpu::in_folder(&folder).read(0.0).is_none());
        }
    }
}

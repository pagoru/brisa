//! Windows counts how busy each engine of a GPU is with each process: drawing, copying, video and so on.

use super::Reading;
use std::collections::HashMap;
use windows::{
    Win32::{
        Foundation::ERROR_SUCCESS,
        Graphics::Dxgi::{CreateDXGIFactory1, DXGI_ADAPTER_FLAG_SOFTWARE, IDXGIFactory1},
        System::Performance::{
            PDH_FMT_COUNTERVALUE_ITEM_W, PDH_FMT_DOUBLE, PDH_HCOUNTER, PDH_HQUERY,
            PdhAddEnglishCounterW, PdhCloseQuery, PdhCollectQueryData,
            PdhGetFormattedCounterArrayW, PdhOpenQueryW,
        },
    },
    core::{PCWSTR, w},
};

struct Card {
    /// How the counters call it.
    id: String,
    name: String,
    memory: u64,
}

pub struct Gpu {
    query: PDH_HQUERY,
    engines: Option<PDH_HCOUNTER>,
    memory: Option<PDH_HCOUNTER>,
    cards: Vec<Card>,
}

// SAFETY: any thread may use the handles of a query, one at a time, and the meter's lock sees to that.
unsafe impl Send for Gpu {}

impl Drop for Gpu {
    fn drop(&mut self) {
        // SAFETY: the query is not used after this. Closing it takes its counters along.
        unsafe { PdhCloseQuery(self.query) };
    }
}

/// Windows' own "Basic Render Driver", which is a program and not a GPU.
const BASIC: (u32, u32) = (0x1414, 0x8c);

/// The real ones.
fn cards() -> Vec<Card> {
    let mut found = Vec::new();
    // SAFETY: calls without conditions. The list ends with an error.
    unsafe {
        let Ok(factory) = CreateDXGIFactory1::<IDXGIFactory1>() else {
            return found;
        };
        for index in 0.. {
            let Ok(card) = factory.EnumAdapters1(index) else {
                break;
            };
            let Ok(about) = card.GetDesc1() else { continue };
            println!("CARD {:x} {:x} {:x} flags {} {}", about.AdapterLuid.LowPart, about.VendorId, about.DeviceId, about.Flags, String::from_utf16_lossy(&about.Description));
            let software = about.Flags & DXGI_ADAPTER_FLAG_SOFTWARE.0 as u32 != 0;
            if software || (about.VendorId, about.DeviceId) == BASIC {
                continue;
            }
            let name = about
                .Description
                .split(|it| *it == 0)
                .next()
                .unwrap_or_default();
            found.push(Card {
                id: format!(
                    "luid_0x{:08x}_0x{:08x}",
                    about.AdapterLuid.HighPart, about.AdapterLuid.LowPart
                ),
                name: String::from_utf16_lossy(name),
                memory: about.DedicatedVideoMemory as u64,
            });
        }
    }
    found
}

/// The numbers of a counter, by the lowercase name of what each is about.
fn numbers(counter: PDH_HCOUNTER) -> Vec<(String, f64)> {
    let (mut bytes, mut count) = (0, 0);
    // SAFETY: the first call tells the size that the second needs. The list and the names it points to are in
    // `room`, which has the alignment of the list and lives until both are read.
    unsafe {
        PdhGetFormattedCounterArrayW(counter, PDH_FMT_DOUBLE, &mut bytes, &mut count, None);
        let mut room = vec![0u64; (bytes as usize).div_ceil(8)];
        let list = room.as_mut_ptr().cast::<PDH_FMT_COUNTERVALUE_ITEM_W>();
        let done = PdhGetFormattedCounterArrayW(
            counter,
            PDH_FMT_DOUBLE,
            &mut bytes,
            &mut count,
            Some(list),
        );
        if bytes == 0 || done != ERROR_SUCCESS.0 {
            return Vec::new();
        }
        std::slice::from_raw_parts(list, count as usize)
            .iter()
            .filter_map(|it| {
                Some((
                    it.szName.to_string().ok()?.to_lowercase(),
                    it.FmtValue.Anonymous.doubleValue,
                ))
            })
            .collect()
    }
}

/// The process and the engine of a name such as `pid_912_luid_0x0_0xd1b5_phys_0_eng_3_engtype_3d`.
fn engine<'a>(name: &'a str, card: &str) -> Option<(u32, &'a str)> {
    let (pid, rest) = name.strip_prefix("pid_")?.split_once('_')?;
    Some((pid.parse().ok()?, rest.strip_prefix(card)?))
}

/// The busiest engine, as the Task Manager counts, in all and for each process. Nothing when the card is not
/// counted.
fn busiest(engines: &[(String, f64)], card: &str) -> Option<(f32, HashMap<u32, f32>)> {
    let mut all: HashMap<&str, f64> = HashMap::new();
    let mut processes: HashMap<u32, f32> = HashMap::new();
    for (name, busy) in engines {
        let Some((pid, engine)) = engine(name, card) else {
            continue;
        };
        *all.entry(engine).or_default() += busy;
        let own = processes.entry(pid).or_default();
        *own = own.max(*busy as f32);
    }
    let most = all.into_values().reduce(f64::max)?;
    Some((most.min(100.0) as f32, processes))
}

impl Gpu {
    pub fn new() -> Self {
        let mut query = PDH_HQUERY::default();
        // SAFETY: the names are C strings, and a counter is only used when it was made.
        let add = |query, name: PCWSTR| unsafe {
            let mut counter = PDH_HCOUNTER::default();
            (PdhAddEnglishCounterW(query, name, 0, &mut counter) == ERROR_SUCCESS.0)
                .then_some(counter)
        };
        // SAFETY: as above.
        let open = unsafe { PdhOpenQueryW(PCWSTR::null(), 0, &mut query) } == ERROR_SUCCESS.0;
        let (engines, memory) = if open {
            (
                add(query, w!("\\GPU Engine(*)\\Utilization Percentage")),
                add(query, w!("\\GPU Adapter Memory(*)\\Dedicated Usage")),
            )
        } else {
            (None, None)
        };
        Self {
            query,
            engines,
            memory,
            cards: cards(),
        }
    }

    /// Of more than one, the one that works the most.
    pub fn read(&mut self) -> Option<Reading> {
        if self.cards.is_empty() {
            return None;
        }
        // SAFETY: a query that was not opened only gives an error.
        unsafe { PdhCollectQueryData(self.query) };
        let engines = self.engines.map(numbers).unwrap_or_default();
        let memory = self.memory.map(numbers).unwrap_or_default();
        let read = |card: &Card| {
            let (busy, processes) = busiest(&engines, &card.id).unzip();
            let used: f64 = memory
                .iter()
                .filter(|(name, _)| name.starts_with(&card.id))
                .map(|(_, used)| used)
                .sum();
            Reading {
                name: card.name.clone(),
                busy,
                memory: (card.memory > 0).then_some((used as u64, card.memory)),
                processes,
            }
        };
        // The first when they are equal: it has the desktop.
        self.cards
            .iter()
            .map(read)
            .reduce(|a, b| if b.busy > a.busy { b } else { a })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn counts_the_busiest_engine() {
        let name = |pid: u32, card: &str, engine: &str| {
            format!("pid_{pid}_luid_0x00000000_0x{card}_phys_0_{engine}")
        };
        let engines = [
            (name(1, "0000aaaa", "eng_0_engtype_3d"), 30.0),
            (name(2, "0000aaaa", "eng_0_engtype_3d"), 20.0),
            (name(2, "0000aaaa", "eng_1_engtype_copy"), 25.0),
            (name(3, "0000bbbb", "eng_0_engtype_3d"), 90.0),
        ];
        let (all, processes) = busiest(&engines, "luid_0x00000000_0x0000aaaa").unwrap();
        assert_eq!(all, 50.0);
        assert_eq!(processes, HashMap::from([(1, 30.0), (2, 25.0)]));
        assert_eq!(busiest(&engines, "luid_0x00000000_0x0000cccc"), None);
    }

    #[test]
    fn reads_this_computer() {
        let mut gpu = Gpu::new();
        gpu.read();
        std::thread::sleep(std::time::Duration::from_millis(300));
        let started = std::time::Instant::now();
        println!("{:?} in {:?}", gpu.read(), started.elapsed());
        println!("{:?}", gpu.engines.map(numbers));
    }
}

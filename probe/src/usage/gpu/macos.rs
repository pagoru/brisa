//! macOS keeps the numbers of the GPU in its registry of devices, with one entry below it for each connection
//! of a program.

use super::{Memory, Reading, Times};
use objc2_core_foundation::{
    CFArray, CFData, CFDictionary, CFNumber, CFRetained, CFString, CFType, kCFAllocatorDefault,
};
use objc2_io_kit::{
    IOIteratorNext, IOObjectRelease, IORegistryEntryCreateCFProperty,
    IORegistryEntryGetChildIterator, IORegistryEntrySearchCFProperty, IOServiceGetMatchingServices,
    IOServiceMatching, io_object_t, kIORegistryIterateParents, kIORegistryIterateRecursively,
    kIOReturnSuccess, kIOServicePlane,
};
use std::{collections::HashMap, time::Instant};

/// An entry of the registry, let go when dropped.
struct Entry(io_object_t);

impl Drop for Entry {
    fn drop(&mut self) {
        IOObjectRelease(self.0);
    }
}

/// Goes through a list of entries.
struct Entries(Entry);

impl Iterator for Entries {
    type Item = Entry;

    fn next(&mut self) -> Option<Entry> {
        let next = IOIteratorNext(self.0.0);
        (next != 0).then_some(Entry(next))
    }
}

type Dictionary = CFDictionary<CFString, CFType>;

impl Entry {
    fn read(&self, name: &str) -> Option<CFRetained<CFType>> {
        // SAFETY: the entry is alive as long as `self`.
        unsafe {
            IORegistryEntryCreateCFProperty(
                self.0,
                Some(&CFString::from_str(name)),
                kCFAllocatorDefault,
                0,
            )
        }
    }

    /// Its own property, or that of the closest entry above that has one. The device of an Intel Mac is above
    /// its driver.
    fn find(&self, name: &str) -> Option<CFRetained<CFType>> {
        // SAFETY: as above, and the name of the plane is a C string.
        unsafe {
            IORegistryEntrySearchCFProperty(
                self.0,
                kIOServicePlane.as_ptr() as *mut _,
                Some(&CFString::from_str(name)),
                kCFAllocatorDefault,
                kIORegistryIterateRecursively | kIORegistryIterateParents,
            )
        }
    }

    fn model(&self) -> Option<String> {
        let found = self.find("model")?;
        let text = match found.downcast_ref::<CFString>() {
            Some(text) => text.to_string(),
            None => text_of(&found.downcast_ref::<CFData>()?.to_vec()),
        };
        // At the top is the computer itself, such as "MacBookPro16,1".
        (!text.is_empty() && !text.contains("Mac")).then_some(text)
    }

    /// Any but AMD's and NVIDIA's, which are cards or have memory of their own.
    fn is_integrated(&self) -> bool {
        let vendor = self.find("vendor-id").and_then(|it| {
            let bytes = it.downcast_ref::<CFData>()?.to_vec();
            Some(u16::from_le_bytes([*bytes.first()?, *bytes.get(1)?]))
        });
        !matches!(vendor, Some(0x1002 | 0x10de))
    }

    fn text(&self, name: &str) -> Option<String> {
        Some(self.read(name)?.downcast::<CFString>().ok()?.to_string())
    }

    fn children(&self) -> Option<Entries> {
        let mut list = 0;
        // SAFETY: the name of the plane is a C string, and `list` is only used when the call filled it.
        let done = unsafe {
            IORegistryEntryGetChildIterator(self.0, kIOServicePlane.as_ptr() as *mut _, &mut list)
        };
        (done == kIOReturnSuccess && list != 0).then(|| Entries(Entry(list)))
    }
}

fn number(value: &CFType) -> Option<u64> {
    u64::try_from(value.downcast_ref::<CFNumber>()?.as_i64()?).ok()
}

fn in_dictionary(value: &CFType, name: &str) -> Option<u64> {
    let dictionary = value.downcast_ref::<CFDictionary>()?;
    // SAFETY: the registry's names are all strings.
    let dictionary: &Dictionary = unsafe { dictionary.cast_unchecked() };
    number(&*dictionary.get(&CFString::from_str(name))?)
}

/// A text that ends at the first zero.
fn text_of(bytes: &[u8]) -> String {
    let text = bytes.split(|it| *it == 0).next().unwrap_or_default();
    String::from_utf8_lossy(text).into_owned()
}

fn gpus() -> Option<Entries> {
    let mut list = 0;
    // SAFETY: `list` is only used when the call filled it. Zero is the main port.
    unsafe {
        let wanted = IOServiceMatching(c"IOAccelerator".as_ptr())?;
        let wanted = CFRetained::<CFDictionary>::from(&wanted);
        let done = IOServiceGetMatchingServices(0, Some(wanted), &mut list);
        (done == kIOReturnSuccess && list != 0).then(|| Entries(Entry(list)))
    }
}

/// The process that made a connection, from a text such as `pid 412, WindowServer`.
fn owner(text: &str) -> Option<u32> {
    text.strip_prefix("pid ")?
        .split(',')
        .next()?
        .trim()
        .parse()
        .ok()
}

/// How long a connection has used the GPU, in nanoseconds: its own number, or that of each of its parts.
fn time(connection: &Entry) -> Option<u64> {
    const TIME: &str = "accumulatedGPUTime";
    if let Some(time) = connection.read(TIME).and_then(|it| number(&it)) {
        return Some(time);
    }
    let parts = connection.read("AppUsage")?;
    let parts = parts.downcast_ref::<CFArray>()?;
    // SAFETY: all in the registry are objects of Core Foundation.
    let parts: &CFArray<CFType> = unsafe { parts.cast_unchecked() };
    Some(parts.iter().filter_map(|it| in_dictionary(&it, TIME)).sum())
}

pub struct Gpu {
    /// One for each GPU.
    times: Vec<Times>,
    last: Instant,
}

impl Gpu {
    pub fn new() -> Self {
        Self {
            times: Vec::new(),
            last: Instant::now(),
        }
    }

    pub fn read(&mut self) -> Vec<Reading> {
        let gpus: Vec<Entry> = gpus().into_iter().flatten().collect();
        let passed = self.last.elapsed().as_nanos() as u64;
        self.last = Instant::now();
        // After one was plugged in or out, there is nothing to compare with.
        if self.times.len() != gpus.len() {
            self.times = gpus.iter().map(|_| Times::default()).collect();
        }
        gpus.iter()
            .zip(&mut self.times)
            .map(|(gpu, times)| read(gpu, times, passed))
            .collect()
    }
}

fn read(gpu: &Entry, times: &mut Times, passed: u64) -> Reading {
    let numbers = gpu.read("PerformanceStatistics");
    let number = |name: &str| in_dictionary(numbers.as_deref()?, name);
    let integrated = gpu.is_integrated();
    let mut now: Option<HashMap<u32, u64>> = None;
    for connection in gpu.children().into_iter().flatten() {
        let pid = connection
            .text("IOUserClientCreator")
            .and_then(|it| owner(&it));
        if let Some((pid, time)) = pid.zip(time(&connection)) {
            *now.get_or_insert_default().entry(pid).or_default() += time;
        }
    }
    Reading {
        name: gpu.model().unwrap_or_else(|| "GPU".into()),
        integrated,
        busy: number("Device Utilization %")
            .or_else(|| number("Device Utilization"))
            .map(|it| it as f32),
        memory: number("In use system memory")
            .filter(|_| integrated)
            .map(|used| Memory { used, size: None }),
        processes: now.map(|now| times.used(now, passed)),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn finds_who_made_a_connection() {
        assert_eq!(owner("pid 412, WindowServer"), Some(412));
        assert_eq!(owner("WindowServer"), None);
    }

    #[test]
    fn reads_a_text_with_an_end() {
        assert_eq!(
            text_of(b"Intel UHD Graphics 630\0"),
            "Intel UHD Graphics 630"
        );
        assert_eq!(text_of(b""), "");
    }

    #[test]
    fn reads_this_computer() {
        let mut gpu = Gpu::new();
        gpu.read();
        std::thread::sleep(std::time::Duration::from_millis(300));
        let started = Instant::now();
        println!("{:?} in {:?}", gpu.read(), started.elapsed());
    }
}

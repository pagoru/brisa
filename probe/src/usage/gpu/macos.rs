//! macOS keeps the numbers of the GPU in its registry of devices, with one entry below it for each connection
//! of a program.

use super::{Reading, Times};
use objc2_core_foundation::{
    CFArray, CFDictionary, CFNumber, CFRetained, CFString, CFType, kCFAllocatorDefault,
};
use objc2_io_kit::{
    IOIteratorNext, IOObjectRelease, IORegistryEntryCreateCFProperty,
    IORegistryEntryGetChildIterator, IOServiceGetMatchingServices, IOServiceMatching, io_object_t,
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
    times: Times,
    last: Instant,
}

impl Gpu {
    pub fn new() -> Self {
        Self {
            times: Times::default(),
            last: Instant::now(),
        }
    }

    /// Of more than one, the one that works the most.
    pub fn read(&mut self) -> Option<Reading> {
        let mut found: Option<Reading> = None;
        let mut times: Option<HashMap<u32, u64>> = None;
        for gpu in gpus()? {
            let busy = gpu.read("PerformanceStatistics").and_then(|it| {
                in_dictionary(&it, "Device Utilization %")
                    .or_else(|| in_dictionary(&it, "Device Utilization"))
            });
            let reading = Reading {
                name: gpu.text("model").unwrap_or_else(|| "GPU".into()),
                busy: busy.map(|it| it as f32),
                ..Default::default()
            };
            if found.as_ref().is_none_or(|it| it.busy < reading.busy) {
                found = Some(reading);
            }
            for connection in gpu.children().into_iter().flatten() {
                let pid = connection
                    .text("IOUserClientCreator")
                    .and_then(|it| owner(&it));
                if let Some((pid, time)) = pid.zip(time(&connection)) {
                    *times.get_or_insert_default().entry(pid).or_default() += time;
                }
            }
        }
        let passed = self.last.elapsed().as_nanos() as u64;
        self.last = Instant::now();
        let mut found = found?;
        found.processes = times.map(|now| self.times.used(now, passed));
        Some(found)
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
    fn reads_this_computer() {
        let mut gpu = Gpu::new();
        gpu.read();
        std::thread::sleep(std::time::Duration::from_millis(300));
        let started = Instant::now();
        println!("{:?} in {:?}", gpu.read(), started.elapsed());
    }
}

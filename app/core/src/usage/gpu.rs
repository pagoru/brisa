//! How busy each GPU is, and by which processes. Each system has its own way to tell.

use std::collections::HashMap;

#[cfg(target_os = "linux")]
mod linux;
#[cfg(target_os = "macos")]
mod macos;
#[cfg(target_os = "linux")]
mod nvidia;
#[cfg(windows)]
mod windows;

#[cfg(target_os = "linux")]
pub use linux::Gpu;
#[cfg(target_os = "macos")]
pub use macos::Gpu;
#[cfg(windows)]
pub use windows::Gpu;

/// Bytes of the GPU's own memory, or of the computer's that an integrated one uses.
#[derive(Clone, Copy, Debug, PartialEq, serde::Serialize)]
pub struct Memory {
    pub used: u64,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub size: Option<u64>,
}

#[derive(Clone, Debug, Default)]
pub struct Reading {
    pub name: String,
    /// Part of the processor's chip or board, with no memory but the computer's.
    pub integrated: bool,
    /// Percent. Nothing when it does not tell.
    pub busy: Option<f32>,
    pub memory: Option<Memory>,
    /// Percent by process id. Nothing when it does not tell them apart; one that is missing uses none.
    pub processes: Option<HashMap<u32, f32>>,
}

/// Counts the time that each process has used the GPU, to tell how much of the time since the last look.
#[cfg(any(target_os = "macos", test))]
#[derive(Default)]
struct Times(HashMap<u32, u64>);

#[cfg(any(target_os = "macos", test))]
impl Times {
    /// `now` is nanoseconds by process id, `passed` those since the last call. Percent by process id.
    fn used(&mut self, now: HashMap<u32, u64>, passed: u64) -> HashMap<u32, f32> {
        let used = now
            .iter()
            .filter_map(|(pid, time)| {
                let before = self.0.get(pid)?;
                let part = time.saturating_sub(*before) as f64 / passed.max(1) as f64;
                Some((*pid, (part * 100.0).min(100.0) as f32))
            })
            .collect();
        self.0 = now;
        used
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn tells_the_part_of_the_time_since_the_last_look() {
        let mut times = Times::default();
        assert!(
            times.used(HashMap::from([(1, 500)]), 1000).is_empty(),
            "nothing to compare with"
        );
        let used = times.used(HashMap::from([(1, 750), (2, 900)]), 1000);
        assert_eq!(used, HashMap::from([(1, 25.0)]));
    }
}

//! NVIDIA's driver on Linux tells its numbers only through its own library, NVML, which comes with it.

use super::{Memory, Reading};
use libc::{c_char, c_int, c_uint, c_ulonglong, c_void};
use std::ffi::{CStr, CString};

type Device = *mut c_void;

#[repr(C)]
#[derive(Default)]
struct Utilization {
    gpu: c_uint,
    memory: c_uint,
}

#[repr(C)]
#[derive(Default)]
struct MemoryInfo {
    total: c_ulonglong,
    free: c_ulonglong,
    used: c_ulonglong,
}

pub struct Nvidia {
    device: Device,
    name: Option<String>,
    stop: unsafe extern "C" fn() -> c_int,
    utilization: unsafe extern "C" fn(Device, *mut Utilization) -> c_int,
    memory: unsafe extern "C" fn(Device, *mut MemoryInfo) -> c_int,
}

// SAFETY: NVML may be called from any thread, and its devices are not tied to one.
unsafe impl Send for Nvidia {}

/// While it is in use, a card that could sleep may stay awake.
impl Drop for Nvidia {
    fn drop(&mut self) {
        // SAFETY: the device is not used after this.
        unsafe { (self.stop)() };
    }
}

/// `None` in the function that uses it when the library lacks the call. The type is that of the place it goes.
macro_rules! call {
    ($library:expr, $name:literal) => {{
        let found = libc::dlsym($library, $name.as_ptr());
        if found.is_null() {
            return None;
        }
        std::mem::transmute(found)
    }};
}

impl Nvidia {
    /// `address` is the card's, such as `0000:01:00.0`. The library stays loaded until Brisa ends.
    pub fn new(address: &str) -> Option<Self> {
        let address = CString::new(address).ok()?;
        // SAFETY: the types are those of NVML's header, and nothing is called without its library.
        unsafe {
            let library = libc::dlopen(c"libnvidia-ml.so.1".as_ptr(), libc::RTLD_NOW);
            if library.is_null() {
                return None;
            }
            let start: unsafe extern "C" fn() -> c_int = call!(library, c"nvmlInit_v2");
            let stop: unsafe extern "C" fn() -> c_int = call!(library, c"nvmlShutdown");
            let find: unsafe extern "C" fn(*const c_char, *mut Device) -> c_int =
                call!(library, c"nvmlDeviceGetHandleByPciBusId_v2");
            let name: unsafe extern "C" fn(Device, *mut c_char, c_uint) -> c_int =
                call!(library, c"nvmlDeviceGetName");
            let utilization: unsafe extern "C" fn(Device, *mut Utilization) -> c_int =
                call!(library, c"nvmlDeviceGetUtilizationRates");
            let memory: unsafe extern "C" fn(Device, *mut MemoryInfo) -> c_int =
                call!(library, c"nvmlDeviceGetMemoryInfo");
            let mut device = std::ptr::null_mut();
            if start() != 0 {
                return None;
            }
            if find(address.as_ptr(), &mut device) != 0 {
                stop();
                return None;
            }
            // As long as NVML ever writes.
            let mut text = [0 as c_char; 96];
            let named = name(device, text.as_mut_ptr(), text.len() as c_uint) == 0;
            Some(Self {
                device,
                name: named.then(|| CStr::from_ptr(text.as_ptr()).to_string_lossy().into_owned()),
                stop,
                utilization,
                memory,
            })
        }
    }

    pub fn read(&self, name: &str) -> Reading {
        let (mut utilization, mut memory) = (Utilization::default(), MemoryInfo::default());
        // SAFETY: the device is one that NVML gave.
        let (busy, told) = unsafe {
            (
                (self.utilization)(self.device, &mut utilization) == 0,
                (self.memory)(self.device, &mut memory) == 0,
            )
        };
        Reading {
            name: self.name.clone().unwrap_or_else(|| name.into()),
            busy: busy.then_some(utilization.gpu as f32),
            memory: told.then_some(Memory {
                used: memory.used,
                size: Some(memory.total),
            }),
            ..Default::default()
        }
    }
}

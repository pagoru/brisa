//! Takes one sample at a time of the whole computer, and keeps those of the last hour.

use super::{
    disk::{self, Room, Traffic},
    gpu::{Gpu, Memory, Reading},
    programs::{self, Label, Process, Program},
};
use std::{
    collections::{HashMap, VecDeque},
    path::Path,
    thread,
    time::{Duration, Instant, SystemTime, UNIX_EPOCH},
};
use sysinfo::{
    MemoryRefreshKind, ProcessRefreshKind, ProcessesToUpdate, System, ThreadKind, UpdateKind,
};

/// The longest time the card shows.
const KEPT: u64 = 60 * 60 * 1000;
/// Asked again sooner than this, the last sample is still good.
const FRESH: Duration = Duration::from_millis(500);
/// The processor's use is counted between two looks. This is the time between the first two.
const FIRST: Duration = Duration::from_millis(250);

#[derive(Clone, Copy, Debug, serde::Serialize)]
pub struct Share {
    /// Brisa and what it started. Nothing when the system does not say.
    #[serde(skip_serializing_if = "Option::is_none")]
    ours: Option<f64>,
    all: f64,
}

impl Share {
    fn new(ours: f64, all: f64, top: f64) -> Self {
        let ours = ours.clamp(0.0, top);
        // The parts are counted a moment apart from the whole.
        Self {
            ours: Some(ours),
            all: all.clamp(ours, top),
        }
    }
}

#[derive(Clone, Debug, serde::Serialize)]
pub struct Sample {
    /// Milliseconds since 1970.
    at: u64,
    cpu: Share,
    /// In the order of the machine's. Nothing for one that does not tell.
    gpus: Vec<Option<Share>>,
    memory: Share,
    disk: Share,
}

#[derive(serde::Serialize)]
pub struct Machine {
    cpu: String,
    cores: usize,
    gpus: Vec<Graphics>,
    memory: u64,
    disk: Room,
}

#[derive(serde::Serialize)]
struct Graphics {
    name: String,
    integrated: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    memory: Option<Memory>,
}

pub struct Meter {
    system: System,
    gpu: Gpu,
    readings: Vec<Reading>,
    traffic: Traffic,
    last: Instant,
    own: Option<String>,
    samples: VecDeque<Sample>,
    programs: Vec<Program>,
}

/// The program file of a process, also after an update replaced it.
fn file_of(path: &Path) -> String {
    let path = path.to_string_lossy();
    path.strip_suffix(" (deleted)").unwrap_or(&path).to_owned()
}

/// Memory of the process alone. Linux counts what it shares, such as libraries, in every process.
#[cfg(target_os = "linux")]
fn memory_of(pid: u32, all: u64) -> u64 {
    let own = || {
        let text = std::fs::read_to_string(format!("/proc/{pid}/statm")).ok()?;
        let mut words = text.split(' ').skip(1).map(|it| it.parse::<u64>().ok());
        let (resident, shared) = (words.next()??, words.next()??);
        // SAFETY: plain system call.
        let page = unsafe { libc::sysconf(libc::_SC_PAGESIZE) } as u64;
        Some(resident.saturating_sub(shared) * page)
    };
    own().unwrap_or(all)
}

#[cfg(not(target_os = "linux"))]
fn memory_of(_pid: u32, all: u64) -> u64 {
    all
}

/// macOS starts the web view's processes itself, and knows which app they are for. The call is in no public
/// header, so it is looked up, and nothing is known without it.
#[cfg(target_os = "macos")]
fn works_for(pid: u32) -> Option<u32> {
    type Ask = unsafe extern "C" fn(libc::pid_t) -> libc::pid_t;
    static ASK: std::sync::LazyLock<Option<Ask>> = std::sync::LazyLock::new(|| {
        // SAFETY: a function of this name takes and returns a process id.
        unsafe {
            let found = libc::dlsym(
                libc::RTLD_DEFAULT,
                c"responsibility_get_pid_responsible_for_pid".as_ptr(),
            );
            (!found.is_null()).then(|| std::mem::transmute::<*mut libc::c_void, Ask>(found))
        }
    });
    // SAFETY: as above.
    let found = unsafe { (*ASK)?(pid as libc::pid_t) };
    (found > 0 && found as u32 != pid).then_some(found as u32)
}

#[cfg(not(target_os = "macos"))]
fn works_for(_pid: u32) -> Option<u32> {
    None
}

impl Meter {
    pub fn new() -> Self {
        let mut meter = Self {
            system: System::new(),
            gpu: Gpu::new(),
            readings: Vec::new(),
            traffic: Traffic::new(),
            last: Instant::now(),
            own: std::env::current_exe().ok().map(|path| file_of(&path)),
            samples: VecDeque::new(),
            programs: Vec::new(),
        };
        meter.look();
        if cfg!(windows) {
            // The library starts to count at its second look there, and would tell the average since the
            // computer started.
            thread::sleep(FIRST);
            meter.look();
        }
        meter.gpu.read();
        meter.traffic.moved();
        thread::sleep(FIRST);
        meter
    }

    fn look(&mut self) {
        let kind = ProcessRefreshKind::nothing()
            .with_cpu()
            .with_memory()
            .with_disk_usage()
            .with_exe(UpdateKind::OnlyIfNotSet)
            .without_tasks();
        self.system.refresh_cpu_usage();
        self.system
            .refresh_memory_specifics(MemoryRefreshKind::nothing().with_ram());
        self.system
            .refresh_processes_specifics(ProcessesToUpdate::All, true, kind);
    }

    /// Adds a sample, unless the last one is fresh.
    pub fn measure(&mut self, labels: &HashMap<u32, Label>) {
        if !self.samples.is_empty() && self.last.elapsed() < FRESH {
            return;
        }
        self.look();
        let seconds = self.last.elapsed().as_secs_f64().max(0.001);
        self.last = Instant::now();
        let moved = self.traffic.moved().unwrap_or(0) as f64 / seconds;

        let cores = self.system.cpus().len().max(1) as f32;
        self.readings = self.gpu.read();
        // Nothing for a GPU that does not tell, in all or its processes apart.
        let on_gpus: Vec<Option<HashMap<u32, f32>>> = self
            .readings
            .iter_mut()
            .map(|it| it.processes.take().filter(|_| it.busy.is_some()))
            .collect();
        let processes: Vec<Process> = self
            .system
            .processes()
            .values()
            .map(|it| {
                let pid = it.pid().as_u32();
                let disk = it.disk_usage();
                Process {
                    pid,
                    parent: it.parent().map(|it| it.as_u32()),
                    session: it.session_id().map(|it| it.as_u32()),
                    works_for: works_for(pid),
                    kernel: matches!(it.thread_kind(), Some(ThreadKind::Kernel)),
                    name: it.name().to_string_lossy().into_owned(),
                    file: it
                        .exe()
                        .filter(|it| !it.as_os_str().is_empty())
                        .map(file_of),
                    cpu: it.cpu_usage() / cores,
                    gpus: on_gpus
                        .iter()
                        .map(|it| Some(it.as_ref()?.get(&pid).copied().unwrap_or(0.0)))
                        .collect(),
                    memory: memory_of(pid, it.memory()),
                    disk: (disk.read_bytes + disk.written_bytes) as f64 / seconds,
                }
            })
            .collect();
        self.programs = programs::group(&processes, labels, self.own.as_deref());

        let ours = || self.programs.iter().filter(|it| it.ours);
        let sum = |of: fn(&Program) -> f64| ours().map(of).sum::<f64>();
        let gpus = self.readings.iter().zip(&on_gpus).enumerate();
        let gpus = gpus.map(|(n, (it, told))| {
            let busy = it.busy? as f64;
            Some(if told.is_some() {
                let used = ours().filter_map(|it| *it.gpus.get(n)?);
                Share::new(used.sum::<f32>() as f64, busy, 100.0)
            } else {
                Share {
                    ours: None,
                    all: busy.clamp(0.0, 100.0),
                }
            })
        });
        let gpus = gpus.collect();
        let at = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap_or_default()
            .as_millis() as u64;
        self.samples.push_back(Sample {
            at,
            cpu: Share::new(
                sum(|it| it.cpu as f64),
                self.system.global_cpu_usage() as f64,
                100.0,
            ),
            gpus,
            memory: Share::new(
                sum(|it| it.memory as f64),
                self.system.used_memory() as f64,
                self.system.total_memory() as f64,
            ),
            disk: Share::new(sum(|it| it.disk), moved, f64::MAX),
        });
        while self.samples.front().is_some_and(|it| it.at + KEPT < at) {
            self.samples.pop_front();
        }
    }

    pub fn since(&self, at: u64) -> Vec<Sample> {
        let from = self.samples.partition_point(|it| it.at <= at);
        self.samples.range(from..).cloned().collect()
    }

    pub fn programs(&self) -> Vec<Program> {
        self.programs.clone()
    }

    pub fn machine(&self, project: &Path) -> Machine {
        let cpus = self.system.cpus();
        let graphics = |it: &Reading| Graphics {
            name: it.name.clone(),
            integrated: it.integrated,
            memory: it.memory,
        };
        Machine {
            cpu: cpus
                .first()
                .map(|it| it.brand().trim().to_owned())
                .unwrap_or_default(),
            cores: cpus.len(),
            gpus: self.readings.iter().map(graphics).collect(),
            memory: self.system.total_memory(),
            disk: disk::room(project).unwrap_or_default(),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::super::programs::Kind;
    use super::*;

    #[test]
    fn brisa_never_uses_more_than_the_computer() {
        let share = Share::new(30.0, 20.0, 100.0);
        assert_eq!((share.ours, share.all), (Some(30.0), 30.0));
        assert_eq!(Share::new(130.0, 20.0, 100.0).all, 100.0);
    }

    #[test]
    fn measures_this_computer() {
        let mut child = std::process::Command::new(if cfg!(windows) { "ping" } else { "sleep" })
            .args(if cfg!(windows) {
                vec!["-n", "20", "127.0.0.1"]
            } else {
                vec!["20"]
            })
            .stdout(std::process::Stdio::null())
            .spawn()
            .unwrap();
        let labels = HashMap::from([
            (std::process::id(), Label::new(Kind::Window, "", "")),
            (child.id(), Label::new(Kind::Terminal, "t", "sleep")),
        ]);
        // Keeps one core busy, which must show. Some is before the first look: of a process that has done
        // nothing yet, that look takes no count.
        let busy = |time| {
            let until = Instant::now() + time;
            while Instant::now() < until {
                std::hint::black_box(1 + 1);
            }
        };
        busy(Duration::from_millis(100));
        let mut meter = Meter::new();
        busy(Duration::from_millis(700));
        meter.measure(&labels);
        let started = Instant::now();
        meter.measure(&labels);
        assert_eq!(meter.samples.len(), 1, "the last sample was fresh");
        thread::sleep(FRESH * 2);
        meter.measure(&labels);
        let took = started.elapsed() - FRESH * 2;
        let _ = child.kill();
        let _ = child.wait();

        let machine = meter.machine(&std::env::temp_dir());
        println!("{}", serde_json::to_string_pretty(&machine).unwrap());
        println!("{}", serde_json::to_string(&meter.samples).unwrap());
        for it in &meter.programs {
            println!("{}", serde_json::to_string(it).unwrap());
        }
        println!("a sample took {took:?}");
        let first = &meter.samples[0];
        assert!(
            first.cpu.ours.unwrap() > 20.0 / machine.cores as f64,
            "{first:?}"
        );
        assert!(first.memory.ours.unwrap() > 0.0 && first.memory.all < machine.memory as f64);
        assert!(!machine.cpu.is_empty() && machine.disk.size > 0);
        assert!(
            meter
                .programs
                .iter()
                .any(|it| it.kind == Kind::Terminal && it.count == 1)
        );
        assert!(meter.programs.iter().any(|it| it.kind == Kind::Program));
        assert_eq!(meter.since(first.at).len(), 1);
        assert_eq!(meter.since(0).len(), 2);
    }
}

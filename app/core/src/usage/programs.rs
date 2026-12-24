//! Puts the computer's processes together as programs: what Brisa started by what it is for, and the rest by
//! their program file.

use std::{collections::HashMap, path::Path};

/// Programs listed one by one; the others are one line.
const LISTED: usize = 40;
/// Parents followed up to one that Brisa knows.
const DEPTH: usize = 64;

#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash, PartialOrd, Ord, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub enum Kind {
    /// This Brisa: its window, git and whatever else it runs.
    Window,
    /// Brisa windows of their own process, with what they run.
    Windows,
    /// A terminal or a task. `name` is the terminal's id, `detail` the task's command.
    Terminal,
    /// A language server. `name` is the server, `detail` the project.
    Server,
    /// The TypeScript service. `detail` is the project.
    Types,
    Preview,
    /// Not started by Brisa.
    Program,
    /// The system's own work.
    System,
    /// All that is too small to list.
    Rest,
}

#[derive(Clone, Debug, PartialEq, Eq, Hash)]
pub struct Label {
    pub kind: Kind,
    pub name: String,
    pub detail: String,
}

impl Label {
    pub fn new(kind: Kind, name: &str, detail: &str) -> Self {
        Self {
            kind,
            name: name.into(),
            detail: detail.into(),
        }
    }

    fn ours(&self) -> bool {
        !matches!(self.kind, Kind::Program | Kind::System | Kind::Rest)
    }
}

/// One process, with its use since the last look.
#[derive(Clone, Debug, Default)]
pub struct Process {
    pub pid: u32,
    pub parent: Option<u32>,
    pub session: Option<u32>,
    /// The process this one works for, where the system says so (macOS).
    pub works_for: Option<u32>,
    pub kernel: bool,
    pub name: String,
    pub file: Option<String>,
    /// Percent of the whole processor.
    pub cpu: f32,
    /// Percent of each GPU, when it tells.
    pub gpus: Vec<Option<f32>>,
    pub memory: u64,
    /// Bytes read and written a second.
    pub disk: f64,
}

/// What a part of a program does for Brisa. The web view has processes of its own.
#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub enum Role {
    /// Draws the window and runs its code.
    Window,
    /// Brisa's own program.
    Core,
    Network,
    /// Speaks to the GPU for the window.
    Graphics,
    /// Anything else, by the name of its file.
    Other,
}

fn role_of(file: Option<&str>, name: &str, own: Option<&str>) -> Role {
    if file.is_some() && file == own {
        return Role::Core;
    }
    // Linux, macOS, and Windows, where only the command line tells its processes apart.
    match name {
        "WebKitWebProcess" | "com.apple.WebKit.WebContent" | "msedgewebview2" => Role::Window,
        "WebKitNetworkProcess" | "com.apple.WebKit.Networking" => Role::Network,
        "WebKitGPUProcess" | "com.apple.WebKit.GPU" => Role::Graphics,
        _ => Role::Other,
    }
}

/// The processes of a program that run the same file.
#[derive(Clone, Debug, serde::Serialize)]
pub struct Part {
    pub role: Role,
    pub name: String,
    pub pids: Vec<u32>,
    pub cpu: f32,
    pub gpus: Vec<Option<f32>>,
    pub memory: u64,
    pub disk: f64,
}

/// `None` is a GPU that does not tell.
fn add_gpus(sums: &mut Vec<Option<f32>>, gpus: &[Option<f32>]) {
    sums.resize(sums.len().max(gpus.len()), None);
    for (sum, gpu) in sums.iter_mut().zip(gpus) {
        *sum = sum.zip(*gpu).map(|(a, b)| a + b).or(*sum).or(*gpu);
    }
}

#[derive(Clone, Debug, serde::Serialize)]
pub struct Program {
    pub kind: Kind,
    pub name: String,
    pub detail: String,
    pub ours: bool,
    /// Processes in it. For `Rest`, programs.
    pub count: usize,
    pub cpu: f32,
    pub gpus: Vec<Option<f32>>,
    pub memory: u64,
    pub disk: f64,
    /// Only of what is Brisa's.
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub parts: Vec<Part>,
}

impl Program {
    fn add(&mut self, cpu: f32, gpus: &[Option<f32>], memory: u64, disk: f64) {
        self.count += 1;
        self.cpu += cpu;
        add_gpus(&mut self.gpus, gpus);
        self.memory += memory;
        self.disk += disk;
    }

    fn add_part(&mut self, process: &Process, own: Option<&str>) {
        let file = process.file.as_deref();
        let name = file.map_or(process.name.as_str(), name_of);
        let role = role_of(file, name, own);
        let at = self
            .parts
            .iter()
            .position(|it| it.role == role && it.name == name)
            .unwrap_or_else(|| {
                self.parts.push(Part {
                    role,
                    name: name.into(),
                    pids: Vec::new(),
                    cpu: 0.0,
                    gpus: Vec::new(),
                    memory: 0,
                    disk: 0.0,
                });
                self.parts.len() - 1
            });
        let part = &mut self.parts[at];
        part.pids.push(process.pid);
        part.cpu += process.cpu;
        add_gpus(&mut part.gpus, &process.gpus);
        part.memory += process.memory;
        part.disk += process.disk;
    }

    fn of(label: Label) -> Self {
        Self {
            ours: label.ours(),
            kind: label.kind,
            name: label.name,
            detail: label.detail,
            count: 0,
            cpu: 0.0,
            gpus: Vec::new(),
            memory: 0,
            disk: 0.0,
            parts: Vec::new(),
        }
    }

    /// Its largest share of anything, to choose which are listed.
    fn weight(&self) -> f64 {
        (self.cpu as f64)
            .max(self.gpus.iter().flatten().fold(0.0_f32, |a, b| a.max(*b)) as f64)
            .max(self.memory as f64 / 100e6)
            .max(self.disk / 1e6)
    }
}

/// The whole app a file belongs to: on macOS the outermost bundle, which holds the helpers too.
fn app_of(file: &str) -> &str {
    match file.find(".app/") {
        Some(at) => &file[..at + 4],
        None => file,
    }
}

fn name_of(file: &str) -> &str {
    let name = Path::new(file)
        .file_name()
        .and_then(|name| name.to_str())
        .unwrap_or(file);
    name.strip_suffix(".app")
        .or_else(|| name.strip_suffix(".exe"))
        .unwrap_or(name)
}

/// `own` is the program file of this Brisa, by which its other windows are known.
pub fn group(
    processes: &[Process],
    labels: &HashMap<u32, Label>,
    own: Option<&str>,
) -> Vec<Program> {
    let by_pid: HashMap<u32, &Process> = processes.iter().map(|it| (it.pid, it)).collect();
    let known = |pid: u32| {
        labels.get(&pid).cloned().or_else(|| {
            let file = by_pid.get(&pid)?.file.as_deref()?;
            (Some(file) == own).then(|| Label::new(Kind::Windows, "", ""))
        })
    };
    let owner = |process: &Process| {
        let mut at = Some(process.pid);
        for _ in 0..DEPTH {
            let Some(pid) = at else { break };
            if let Some(label) = known(pid) {
                return Some(label);
            }
            at = by_pid.get(&pid).and_then(|it| it.parent);
        }
        // Left behind by the shell that started it, but still in its terminal.
        process
            .session
            .and_then(|it| labels.get(&it).cloned())
            .or_else(|| process.works_for.and_then(known))
    };

    let mut found: HashMap<(Label, String), Program> = HashMap::new();
    for process in processes {
        let (label, key) = match owner(process) {
            Some(label) => (label, String::new()),
            None if process.kernel => (Label::new(Kind::System, "", ""), String::new()),
            None => {
                let file = process.file.as_deref().map(app_of);
                let name = file.map_or(process.name.as_str(), name_of);
                (
                    Label::new(Kind::Program, name, ""),
                    file.unwrap_or_default().to_owned(),
                )
            }
        };
        let program = found
            .entry((label.clone(), key))
            .or_insert_with(|| Program::of(label));
        program.add(process.cpu, &process.gpus, process.memory, process.disk);
        if program.ours {
            program.add_part(process, own);
        }
    }

    let (mut list, mut others): (Vec<_>, Vec<_>) = found.into_values().partition(|it| it.ours);
    others.sort_by(|a, b| b.weight().total_cmp(&a.weight()));
    let small = others.split_off(others.len().min(LISTED));
    list.extend(others);
    if !small.is_empty() {
        let mut rest = Program::of(Label::new(Kind::Rest, "", ""));
        for it in small {
            rest.add(it.cpu, &it.gpus, it.memory, it.disk);
        }
        list.push(rest);
    }
    for program in &mut list {
        program
            .parts
            .sort_by(|a, b| (a.role, &a.name).cmp(&(b.role, &b.name)));
        program
            .parts
            .iter_mut()
            .for_each(|it| it.pids.sort_unstable());
    }
    // The same order each time for those that use the same.
    list.sort_by(|a, b| (a.kind, &a.name, &a.detail).cmp(&(b.kind, &b.name, &b.detail)));
    list
}

#[cfg(test)]
mod tests {
    use super::*;

    fn process(pid: u32, parent: u32, file: &str, cpu: f32) -> Process {
        Process {
            pid,
            parent: Some(parent),
            file: Some(file.into()),
            cpu,
            memory: 100,
            ..Default::default()
        }
    }

    fn find<'a>(list: &'a [Program], kind: Kind, name: &str) -> &'a Program {
        list.iter()
            .find(|it| it.kind == kind && it.name == name)
            .unwrap_or_else(|| panic!("no {kind:?} {name} in {list:?}"))
    }

    fn labels() -> HashMap<u32, Label> {
        HashMap::from([
            (10, Label::new(Kind::Window, "", "")),
            (20, Label::new(Kind::Terminal, "t1", "deno task dev")),
        ])
    }

    #[test]
    fn a_process_belongs_to_the_nearest_one_that_brisa_knows() {
        let list = group(
            &[
                process(1, 0, "/sbin/init", 0.0),
                process(10, 1, "/opt/brisa", 1.0),
                process(11, 10, "/usr/bin/git", 2.0),
                process(20, 10, "/bin/bash", 0.0),
                process(21, 20, "/usr/bin/deno", 4.0),
                process(22, 21, "/usr/bin/esbuild", 8.0),
            ],
            &labels(),
            Some("/opt/brisa"),
        );
        assert_eq!(find(&list, Kind::Window, "").cpu, 3.0);
        let task = find(&list, Kind::Terminal, "t1");
        assert_eq!(
            (task.cpu, task.count, task.memory, task.ours),
            (12.0, 3, 300, true)
        );
        assert!(!find(&list, Kind::Program, "init").ours);
    }

    #[test]
    fn parts_tell_what_a_program_is_made_of() {
        let list = group(
            &[
                process(10, 1, "/opt/brisa", 1.0),
                process(13, 10, "/usr/libexec/webkit2gtk-4.1/WebKitWebProcess", 4.0),
                process(
                    12,
                    10,
                    "/usr/libexec/webkit2gtk-4.1/WebKitNetworkProcess",
                    0.0,
                ),
                process(15, 10, "/usr/bin/git", 2.0),
                process(14, 10, "/usr/bin/git", 0.5),
                process(20, 10, "/bin/bash", 0.0),
                process(21, 20, "/usr/bin/deno", 4.0),
                process(30, 1, "/usr/bin/firefox", 4.0),
            ],
            &labels(),
            Some("/opt/brisa"),
        );
        let window = find(&list, Kind::Window, "");
        let parts: Vec<_> = window
            .parts
            .iter()
            .map(|it| (it.role, it.name.as_str(), it.pids.as_slice(), it.cpu))
            .collect();
        assert_eq!(
            parts,
            [
                (Role::Window, "WebKitWebProcess", &[13][..], 4.0),
                (Role::Core, "brisa", &[10], 1.0),
                (Role::Network, "WebKitNetworkProcess", &[12], 0.0),
                (Role::Other, "git", &[14, 15], 2.5),
            ]
        );
        assert_eq!(
            window.cpu,
            window.parts.iter().map(|it| it.cpu).sum::<f32>()
        );
        assert_eq!(window.memory, 500);
        assert_eq!(find(&list, Kind::Terminal, "t1").parts.len(), 2);
        assert!(find(&list, Kind::Program, "firefox").parts.is_empty());
    }

    #[test]
    fn a_process_whose_shell_is_gone_stays_with_its_terminal() {
        let left = Process {
            session: Some(20),
            ..process(30, 1, "/usr/bin/node", 5.0)
        };
        let list = group(&[process(1, 0, "/sbin/init", 0.0), left], &labels(), None);
        assert_eq!(find(&list, Kind::Terminal, "t1").cpu, 5.0);
    }

    #[test]
    fn other_windows_are_brisa_too() {
        // Started from this window, but with its own tasks.
        let list = group(
            &[
                process(10, 1, "/opt/brisa", 1.0),
                process(40, 10, "/opt/brisa", 2.0),
                process(41, 40, "/bin/bash", 3.0),
            ],
            &labels(),
            Some("/opt/brisa"),
        );
        assert_eq!(find(&list, Kind::Window, "").cpu, 1.0);
        assert_eq!(find(&list, Kind::Windows, "").cpu, 5.0);
    }

    #[test]
    fn a_helper_of_macos_counts_for_the_app_it_works_for() {
        let helper = Process {
            works_for: Some(10),
            ..process(50, 1, "/System/WebKit.WebContent", 6.0)
        };
        let list = group(
            &[
                process(10, 1, "/A/Brisa.app/Contents/MacOS/brisa", 1.0),
                helper,
            ],
            &labels(),
            None,
        );
        assert_eq!(find(&list, Kind::Window, "").cpu, 7.0);
    }

    #[test]
    fn processes_of_one_program_are_one_line() {
        let list = group(
            &[
                process(2, 1, "/usr/lib/firefox/firefox", 1.0),
                process(3, 2, "/usr/lib/firefox/firefox", 2.0),
                process(4, 1, "/Applications/Slack.app/Contents/MacOS/Slack", 1.0),
                process(
                    5,
                    4,
                    "/Applications/Slack.app/Contents/Frameworks/Slack Helper.app/Contents/MacOS/Slack Helper",
                    1.0,
                ),
                Process {
                    kernel: true,
                    pid: 6,
                    name: "kworker".into(),
                    ..Default::default()
                },
                Process {
                    pid: 7,
                    name: "sshd".into(),
                    ..Default::default()
                },
            ],
            &HashMap::new(),
            None,
        );
        assert_eq!(find(&list, Kind::Program, "firefox").count, 2);
        assert_eq!(find(&list, Kind::Program, "Slack").count, 2);
        assert_eq!(find(&list, Kind::System, "").count, 1);
        assert_eq!(find(&list, Kind::Program, "sshd").count, 1);
    }

    #[test]
    fn small_programs_share_a_line_and_nothing_is_lost() {
        let all: Vec<_> = (0..60)
            .map(|n| process(100 + n, 1, &format!("/bin/p{n}"), n as f32))
            .collect();
        let list = group(&all, &HashMap::new(), None);
        assert_eq!(list.len(), LISTED + 1);
        assert_eq!(find(&list, Kind::Rest, "").count, 20);
        assert_eq!(
            list.iter().map(|it| it.cpu).sum::<f32>(),
            (0..60).sum::<i32>() as f32
        );
        find(&list, Kind::Program, "p59");
    }

    #[test]
    fn a_loop_of_parents_ends() {
        let list = group(
            &[process(8, 9, "/a", 1.0), process(9, 8, "/b", 1.0)],
            &HashMap::new(),
            None,
        );
        assert_eq!(list.len(), 2);
    }
}

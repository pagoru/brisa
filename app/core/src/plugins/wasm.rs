//! Runs the Rust half of plugins: WebAssembly with no files, no network and no programs. All it can do is ask
//! the window, which checks the permissions (app/client/plugins/host/rust). See docs/plugins/host-rust.md.
//!
//! Each plugin of each project, and each job, has a thread of its own. While one waits for an answer of the
//! window, the window can call it again, so a panel keeps drawing while a question is open.

use super::{Result, err, id, inside, installed, mine};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use sha2::{Digest, Sha256};
use std::{
    collections::{HashMap, VecDeque},
    fs,
    path::PathBuf,
    sync::{
        Arc, LazyLock, Mutex,
        atomic::{AtomicBool, AtomicUsize, Ordering},
        mpsc,
    },
    thread,
    time::{Duration, Instant},
};
use tauri::{AppHandle, State, ipc::Channel};
use tokio::sync::oneshot;
use wasmtime::{
    AsContextMut, Caller, Config, Engine, Error, ExternType, Instance, Linker, Memory, Module, Store, StoreLimits, StoreLimitsBuilder, Trap, TypedFunc,
    UpdateDeadline, Val,
};

const MOST_MEMORY: usize = 512 << 20;
/// How long a closure may work without asking anything. Jobs have no limit.
const LONGEST: Duration = Duration::from_secs(10);
const TICK: Duration = Duration::from_millis(100);
/// Calls inside calls: more of them wait for their turn.
const DEEPEST: usize = 24;
/// Compiled modules that are kept, for the next project or the next start.
const COMPILED: usize = 40;

pub enum Message {
    Run { call: u64, closure: u64, input: String },
    Answer { id: u64, text: String },
}

/// One that runs.
struct Core {
    inbox: mpsc::Sender<Message>,
    /// Ends it, wherever it is.
    gone: Arc<AtomicBool>,
    /// Asks a job to end by itself.
    asked: Arc<AtomicBool>,
}
#[derive(Default)]
pub struct Cores(Mutex<HashMap<String, Core>>);

/// What the window hears.
#[derive(Clone, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum Event {
    /// A question, to answer with `plugin_core_answer`.
    Ask(u64, String),
    /// Something that needs no answer.
    Say(String),
    /// What a call of `plugin_core_run` gave.
    Ran(u64, Result<String>),
}

// The engine, and the clock that ends closures that never do

static ENGINE: LazyLock<std::result::Result<Engine, String>> = LazyLock::new(|| {
    let mut config = Config::new();
    config.epoch_interruption(true).max_wasm_stack(2 << 20);
    Engine::new(&config).map_err(err)
});
/// How many are working now. The clock stands still while none is.
static BUSY: AtomicUsize = AtomicUsize::new(0);
static CLOCK: LazyLock<Option<thread::Thread>> = LazyLock::new(|| {
    let engine = ENGINE.as_ref().ok()?.clone();
    let clock = thread::Builder::new().name("plugin-clock".into()).spawn(move || {
        loop {
            if BUSY.load(Ordering::SeqCst) == 0 {
                thread::park();
            }
            thread::sleep(TICK);
            engine.increment_epoch();
        }
    });
    Some(clock.ok()?.thread().clone())
});
fn busy(on: bool) {
    if !on {
        BUSY.fetch_sub(1, Ordering::SeqCst);
    } else if BUSY.fetch_add(1, Ordering::SeqCst) == 0
        && let Some(clock) = &*CLOCK
    {
        clock.unpark();
    }
}

static MODULES: Mutex<VecDeque<([u8; 32], Module)>> = Mutex::new(VecDeque::new());
fn compile(bytes: &[u8]) -> Result<Module> {
    let hash = Sha256::digest(bytes).into();
    if let Some((_, module)) = MODULES.lock().unwrap().iter().find(|(other, _)| *other == hash) {
        return Ok(module.clone());
    }
    let module = Module::new(ENGINE.as_ref().map_err(Clone::clone)?, bytes).map_err(|e| format!("This is no WebAssembly that Brisa can run: {e:#}"))?;
    let mut modules = MODULES.lock().unwrap();
    modules.push_back((hash, module.clone()));
    if modules.len() > COMPILED {
        modules.pop_front();
    }
    Ok(module)
}

// One instance

/// What every plugin has, made by brisa-api.
#[derive(Clone)]
struct Parts {
    memory: Memory,
    alloc: TypedFunc<u32, u32>,
    free: TypedFunc<(u32, u32), ()>,
    run: TypedFunc<(u64, u32, u32), u64>,
}
struct Host {
    inbox: mpsc::Receiver<Message>,
    /// Calls that came while it was too deep in others.
    late: VecDeque<Message>,
    answers: HashMap<u64, String>,
    output: Channel<Event>,
    gone: Arc<AtomicBool>,
    asked: Arc<AtomicBool>,
    /// The project, when the plugin may read its files.
    reads: Option<PathBuf>,
    job: bool,
    since: Instant,
    last: u64,
    depth: usize,
    limits: StoreLimits,
    talk: Talk,
    parts: Option<Parts>,
}

/// Bytes of one line of the log, and lines in one second. What is over goes nowhere.
const LINE: usize = 16 << 10;
const LINES: u32 = 200;

/// Counts what a plugin says, so that one that never stops does not fill the memory of the window.
struct Talk {
    since: Instant,
    said: u32,
}
impl Talk {
    /// Whether one more may go out. The second value says that this is the first one that may not.
    fn more(&mut self, now: Instant) -> (bool, bool) {
        if now.duration_since(self.since) >= Duration::from_secs(1) {
            (self.since, self.said) = (now, 0);
        }
        self.said = self.said.saturating_add(1);
        (self.said <= LINES, self.said == LINES + 1)
    }
}

const GONE: &str = "The plugin was stopped";
const LATE: &str = "It worked for 10 seconds without an end, so it was stopped. Long work goes in a job";

trait Inside: AsContextMut<Data = Host> {}
impl<T: AsContextMut<Data = Host>> Inside for T {}

fn parts(at: &impl Inside) -> wasmtime::Result<Parts> {
    at.as_context().data().parts.clone().ok_or_else(|| Error::msg("It asked before it was ready"))
}
/// Memory of the plugin. An address out of it is an error, not a crash.
fn bytes_at(from: &impl Inside, at: u32, length: u32) -> wasmtime::Result<Vec<u8>> {
    let Parts { memory, .. } = parts(from)?;
    let range = at as usize..(at as usize).saturating_add(length as usize);
    memory.data(from).get(range).map(<[u8]>::to_vec).ok_or_else(|| Error::msg("It named memory that it does not have"))
}
/// Puts bytes in memory that the plugin gives for them, which it lets go of itself.
fn put(to: &mut impl Inside, bytes: &[u8]) -> wasmtime::Result<(u32, u32)> {
    let Parts { memory, alloc, .. } = parts(to)?;
    let length = u32::try_from(bytes.len())?;
    let at = alloc.call(&mut *to, length)?;
    memory.write(&mut *to, at as usize, bytes)?;
    Ok((at, length))
}
/// The text that a function of the plugin gave.
fn take(from: &mut impl Inside, packed: u64) -> wasmtime::Result<String> {
    let (at, length) = ((packed >> 32) as u32, packed as u32);
    let text = String::from_utf8(bytes_at(from, at, length)?)?;
    parts(from)?.free.call(from, (at, length))?;
    Ok(text)
}

/// Runs a closure of the plugin, also inside a call of it that waits.
fn enter(to: &mut impl Inside, closure: u64, input: &str) -> wasmtime::Result<String> {
    let run = parts(to)?.run;
    let mut context = to.as_context_mut();
    let host = context.data_mut();
    (host.depth, host.since) = (host.depth + 1, Instant::now());
    busy(true);
    let packed = put(to, input.as_bytes()).and_then(|(at, length)| run.call(&mut *to, (closure, at, length)));
    let text = packed.and_then(|packed| take(to, packed));
    busy(false);
    to.as_context_mut().data_mut().depth -= 1;
    text
}

/// The same for a call of the window, which hears what came out.
fn ran(to: &mut impl Inside, call: u64, closure: u64, input: &str) -> wasmtime::Result<()> {
    let answer = enter(to, closure, input);
    let told = answer.as_ref().map(Clone::clone).map_err(said);
    to.as_context().data().output.send(Event::Ran(call, told))?;
    answer.map(drop)
}

/// What went wrong, in words for the person who wrote the plugin.
fn said(e: &Error) -> String {
    match e.downcast_ref::<Trap>() {
        Some(Trap::UnreachableCodeReached) => "Its Rust half panicked".into(),
        Some(Trap::StackOverflow) => "Its Rust half called itself too many times".into(),
        Some(trap) => format!("Its Rust half broke: {trap}"),
        None => e.root_cause().to_string(),
    }
}

#[derive(Deserialize)]
struct Question {
    on: Option<u64>,
    #[serde(rename = "do")]
    name: Option<String>,
    #[serde(default)]
    with: Vec<Value>,
    #[serde(default)]
    drop: Vec<u64>,
    log: Option<String>,
}

/// A file straight from the disk, when that is what it asks for: as text through the window it would be slow.
fn file(host: &Host, asked: &Question) -> Option<Vec<u8>> {
    if asked.on.is_some() || asked.name.as_deref() != Some("files.readBytes") {
        return None;
    }
    let name = asked.with.first()?.as_str()?;
    let root = host.reads.as_ref()?;
    // The window looks at the permissions for the rest: links that lead away, and Git's own folder.
    let path = super::files::real(&inside(root, name).ok()?)?;
    let own = path.strip_prefix(fs::canonicalize(root).ok()?).ok()?;
    if own.components().any(|part| [".git", "git~"].iter().any(|it| part.as_os_str().to_string_lossy().to_lowercase().starts_with(it))) {
        return None;
    }
    Some(match fs::read(&path) {
        Ok(bytes) => [&[0][..], &bytes].concat(),
        Err(e) => {
            let kind = if e.kind() == std::io::ErrorKind::NotFound { "not-found" } else { "failed" };
            json!({ "error": { "kind": kind, "message": format!("{name}: {e}") } }).to_string().into_bytes()
        }
    })
}

/// `brisa.call`: something that the plugin says or asks.
fn call(mut caller: Caller<Host>, at: u32, length: u32) -> wasmtime::Result<u64> {
    let text = String::from_utf8(bytes_at(&caller, at, length)?)?;
    let answer = ask(&mut caller, text)?;
    // The time that others took is not its own.
    caller.data_mut().since = Instant::now();
    let (at, length) = put(&mut caller, &answer)?;
    Ok((u64::from(at) << 32) | u64::from(length))
}

/// A line for the log, unless there were too many.
fn log(host: &mut Host, line: &str) -> wasmtime::Result<()> {
    let (more, first) = host.talk.more(Instant::now());
    let line = if more { line } else { "It writes too much, so some of it is left out" };
    if more || first {
        host.output.send(Event::Say(json!({ "log": line }).to_string()))?;
    }
    Ok(())
}

fn ask(caller: &mut Caller<Host>, text: String) -> wasmtime::Result<Vec<u8>> {
    let question: Question = serde_json::from_str(&text)?;
    let host = caller.data_mut();
    let Some(name) = question.name.as_deref() else {
        match &question.log {
            Some(line) => log(host, &line[..line.floor_char_boundary(LINE)])?,
            None => host.output.send(Event::Say(text))?,
        }
        return Ok(b"{}".into());
    };
    if name == "$stopped" {
        return Ok(json!({ "ok": host.asked.load(Ordering::SeqCst) }).to_string().into_bytes());
    }
    if let Some(found) = file(host, &question) {
        if !question.drop.is_empty() {
            host.output.send(Event::Say(json!({ "drop": question.drop }).to_string()))?;
        }
        return Ok(found);
    }
    host.last += 1;
    let id = host.last;
    host.output.send(Event::Ask(id, text))?;
    busy(false);
    let answer = wait(caller, id);
    busy(true);
    answer.map(String::into_bytes)
}

/// Until its answer comes. What the window calls meanwhile runs right here.
fn wait(caller: &mut Caller<Host>, id: u64) -> wasmtime::Result<String> {
    loop {
        let host = caller.data_mut();
        if let Some(text) = host.answers.remove(&id) {
            return Ok(text);
        }
        match host.inbox.recv() {
            Ok(Message::Answer { id, text }) => _ = host.answers.insert(id, text),
            Ok(message) if host.depth >= DEEPEST => host.late.push_back(message),
            // When it breaks in there, what is around it cannot go on.
            Ok(Message::Run { call, closure, input }) => ran(caller, call, closure, &input)?,
            Err(_) => return Err(Error::msg(GONE)),
        }
    }
}

/// The few things that Rust's own library asks of a system. The rest answers that it is not there.
fn system(linker: &mut Linker<Host>, module: &Module) -> wasmtime::Result<()> {
    const WASI: &str = "wasi_snapshot_preview1";
    const BAD_FILE: i32 = 8;
    const NOT_THERE: i32 = 52;
    fn write(caller: &mut Caller<Host>, at: u32, bytes: &[u8]) -> wasmtime::Result<i32> {
        let Parts { memory, .. } = parts(caller)?;
        memory.write(caller, at as usize, bytes)?;
        Ok(0)
    }
    /// Pieces of one write. Rust's own library has a few.
    const MOST_PARTS: u32 = 1024;
    linker.func_wrap("brisa", "call", call)?;
    linker.func_wrap(WASI, "clock_time_get", |mut caller: Caller<Host>, clock: i32, _: i64, at: u32| {
        static START: LazyLock<Instant> = LazyLock::new(Instant::now);
        let now = if clock == 0 { std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH)? } else { START.elapsed() };
        write(&mut caller, at, &(now.as_nanos() as u64).to_le_bytes())
    })?;
    linker.func_wrap(WASI, "random_get", |mut caller: Caller<Host>, at: u32, length: u32| {
        let mut bytes = vec![0; (length as usize).min(1 << 20)];
        getrandom::fill(&mut bytes).map_err(|e| Error::msg(e.to_string()))?;
        write(&mut caller, at, &bytes)
    })?;
    for name in ["environ_sizes_get", "args_sizes_get"] {
        linker.func_wrap(WASI, name, |mut caller: Caller<Host>, count: u32, size: u32| {
            write(&mut caller, count, &[0; 4])?;
            write(&mut caller, size, &[0; 4])
        })?;
    }
    for name in ["environ_get", "args_get"] {
        linker.func_wrap(WASI, name, |_: u32, _: u32| 0i32)?;
    }
    // println! and eprintln! go to the log.
    linker.func_wrap(WASI, "fd_write", |mut caller: Caller<Host>, file: i32, parts_at: u32, count: u32, written: u32| {
        if !(1..=2).contains(&file) {
            return Ok(BAD_FILE);
        }
        let (mut text, mut whole) = (Vec::new(), 0u32);
        for part in bytes_at(&caller, parts_at, count.min(MOST_PARTS) * 8)?.chunks_exact(8) {
            let number = |at: usize| u32::from_le_bytes([part[at], part[at + 1], part[at + 2], part[at + 3]]);
            // All of it counts as written, or Rust would send the rest again.
            whole = whole.saturating_add(number(4));
            text.extend(bytes_at(&caller, number(0), number(4).min((LINE - text.len()) as u32))?);
        }
        let line = String::from_utf8_lossy(&text);
        if !line.trim().is_empty() {
            log(caller.data_mut(), line.trim_end())?;
        }
        write(&mut caller, written, &whole.to_le_bytes())
    })?;
    linker.func_wrap(WASI, "proc_exit", |_: i32| -> wasmtime::Result<()> { Err(Error::msg("Its Rust half ended itself")) })?;
    linker.allow_shadowing(false);
    for import in module.imports().filter(|it| it.module() == WASI) {
        let ExternType::Func(kind) = import.ty() else { continue };
        let answer = if import.name().starts_with("fd_") { BAD_FILE } else { NOT_THERE };
        // Those of above are there already.
        let _ = linker.func_new(WASI, import.name(), kind, move |_, _, results| {
            results.iter_mut().for_each(|result| *result = Val::I32(answer));
            Ok(())
        });
    }
    Ok(())
}

fn prepare(module: &Module, host: Host) -> wasmtime::Result<(Store<Host>, Instance)> {
    let mut store = Store::new(module.engine(), host);
    store.limiter(|host| &mut host.limits);
    store.set_epoch_deadline(1);
    store.epoch_deadline_callback(|context| {
        let host = context.data();
        if host.gone.load(Ordering::SeqCst) {
            return Err(Error::msg(GONE));
        }
        if !host.job && host.since.elapsed() > LONGEST {
            return Err(Error::msg(LATE));
        }
        Ok(UpdateDeadline::Continue(1))
    });
    let mut linker = Linker::new(module.engine());
    system(&mut linker, module)?;
    let instance = linker.instantiate(&mut store, module)?;
    let missing = || Error::msg("It has no memory");
    store.data_mut().parts = Some(Parts {
        memory: instance.get_memory(&mut store, "memory").ok_or_else(missing)?,
        alloc: instance.get_typed_func(&mut store, "brisa_alloc")?,
        free: instance.get_typed_func(&mut store, "brisa_free")?,
        run: instance.get_typed_func(&mut store, "brisa_run")?,
    });
    if let Ok(first) = instance.get_typed_func::<(), ()>(&mut store, "_initialize") {
        first.call(&mut store, ())?;
    }
    Ok((store, instance))
}

/// What a job of the plugin is called, and what it gets, as a list in JSON.
#[derive(Deserialize)]
pub struct Job {
    name: String,
    input: String,
}

/// Starts the plugin or its job, and gives what that gives.
fn begin(store: &mut Store<Host>, instance: Instance, job: Option<&Job>) -> wasmtime::Result<String> {
    busy(true);
    store.data_mut().since = Instant::now();
    let packed = match job {
        None => instance
            .get_typed_func::<(), u64>(&mut *store, "brisa_start")
            .map_err(|_| Error::msg("It needs a function with #[brisa_api::plugin]"))
            .and_then(|start| start.call(&mut *store, ())),
        Some(Job { name, input }) => instance
            .get_typed_func::<(u32, u32), u64>(&mut *store, &format!("brisa_job_{name}"))
            .map_err(|_| Error::msg(format!("It has no job called “{name}”: write #[brisa_api::job] over the function")))
            .and_then(|run| {
                let with = put(store, input.as_bytes())?;
                run.call(&mut *store, with)
            }),
    };
    let text = packed.and_then(|packed| take(store, packed));
    busy(false);
    text
}

fn live(module: &Module, host: Host, job: Option<Job>, started: oneshot::Sender<Result<String>>) {
    let output = host.output.clone();
    let ready = prepare(module, host).and_then(|(mut store, instance)| Ok((begin(&mut store, instance, job.as_ref())?, store)));
    let mut store = match ready {
        Ok((text, store)) => {
            let _ = started.send(Ok(text));
            store
        }
        Err(e) => return drop(started.send(Err(said(&e)))),
    };
    while job.is_none() {
        let late = store.data_mut().late.pop_front();
        let Some(message) = late.or_else(|| store.data().inbox.recv().ok()) else { return };
        let Message::Run { call, closure, input } = message else { continue };
        if let Err(e) = ran(&mut store, call, closure, &input) {
            return drop(output.send(Event::Say(json!({ "broke": said(&e) }).to_string())));
        }
    }
}

// What the window calls

#[derive(Deserialize)]
pub struct Start {
    /// Names it from now on: another one for each start.
    key: String,
    plugin: String,
    own: bool,
    root: String,
    reads: bool,
    job: Option<Job>,
}

/// Where the built code of a plugin is.
pub(super) fn built(app: &AppHandle, plugin: &str, own: bool) -> Result<PathBuf> {
    let name = id(plugin)?;
    Ok(if own { mine()?.join("target/brisa").join(format!("{name}.wasm")) } else { installed(app)?.join(name).join("core.wasm") })
}

/// Starts the Rust half of a plugin, or one of its jobs, and waits until that ended.
#[tauri::command]
pub async fn plugin_core_start(app: AppHandle, it: Start, output: Channel<Event>, cores: State<'_, Cores>) -> Result<String> {
    let path = built(&app, &it.plugin, it.own)?;
    let module = tokio::task::spawn_blocking(move || compile(&fs::read(&path).map_err(|e| format!("{}: {e}", path.display()))?)).await.map_err(err)??;
    let (send, inbox) = mpsc::channel();
    let (gone, asked) = <(Arc<AtomicBool>, Arc<AtomicBool>)>::default();
    let host = Host {
        inbox,
        late: VecDeque::new(),
        answers: HashMap::new(),
        output,
        gone: gone.clone(),
        asked: asked.clone(),
        reads: it.reads.then(|| it.root.into()),
        job: it.job.is_some(),
        since: Instant::now(),
        last: 0,
        depth: 0,
        limits: StoreLimitsBuilder::new().memory_size(MOST_MEMORY).build(),
        talk: Talk { since: Instant::now(), said: 0 },
        parts: None,
    };
    let (started, ready) = oneshot::channel();
    cores.0.lock().unwrap().insert(it.key.clone(), Core { inbox: send, gone, asked });
    let job = it.job;
    let done = job.is_some();
    thread::Builder::new()
        .name(format!("plugin-{}", it.plugin))
        .stack_size(16 << 20)
        .spawn(move || live(&module, host, job, started))
        .map_err(err)?;
    let answer = ready.await.unwrap_or_else(|_| Err(GONE.into()));
    if done || answer.is_err() {
        cores.0.lock().unwrap().remove(&it.key);
    }
    answer
}

fn send(cores: &Cores, key: &str, message: Message) -> Result<()> {
    let cores = cores.0.lock().unwrap();
    cores.get(key).and_then(|core| core.inbox.send(message).ok()).ok_or_else(|| GONE.into())
}

/// Calls a closure of the plugin, which gives `Event::Ran`. Not async, so that calls stay in their order.
#[tauri::command]
pub fn plugin_core_run(key: String, call: u64, closure: u64, input: String, cores: State<Cores>) -> Result<()> {
    send(&cores, &key, Message::Run { call, closure, input })
}

/// Answers a question of the plugin.
#[tauri::command]
pub fn plugin_core_answer(key: String, id: u64, text: String, cores: State<Cores>) {
    // It may have been stopped meanwhile.
    let _ = send(&cores, &key, Message::Answer { id, text });
}

/// Ends it. A job is asked first, unless it is `now`.
#[tauri::command]
pub fn plugin_core_stop(key: String, now: bool, cores: State<Cores>) {
    let mut cores = cores.0.lock().unwrap();
    if !now {
        if let Some(core) = cores.get(&key) {
            core.asked.store(true, Ordering::SeqCst);
        }
        return;
    }
    if let Some(core) = cores.remove(&key) {
        core.gone.store(true, Ordering::SeqCst);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_plugin_that_writes_without_end_is_cut() {
        let start = Instant::now();
        let mut talk = Talk { since: start, said: 0 };
        let all: Vec<_> = (0..LINES + 5).map(|_| talk.more(start)).collect();
        assert_eq!((all.iter().filter(|(more, _)| *more).count(), all.iter().filter(|(_, first)| *first).count()), (LINES as usize, 1));
        assert_eq!(talk.more(start + Duration::from_secs(1)), (true, false));
    }
}

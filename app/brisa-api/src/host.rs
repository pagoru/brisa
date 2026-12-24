//! How the plugin and Brisa talk: text in JSON, which goes across through the memory of the plugin.
//!
//! - `{"$fn": 3}` is a closure of the plugin, `{"$draw": 3}` one that draws, and `{"$quick": 3}` one that Brisa
//!   needs an answer from at once, so it keeps the last one.
//! - `{"$ref": 5}` is something of Brisa, such as an open file or what takes back a panel.
//! - `{"$bytes": "…"}` is bytes, in base64.
use std::cell::{Cell, RefCell};
use std::collections::{HashMap, HashSet, VecDeque};
use std::rc::Rc;

use serde::de::DeserializeOwned;
use serde::{Deserialize, Deserializer, Serialize, Serializer};
use serde_json::{Value, json};

use crate::{Brisa, Error, ErrorKind, Job, Result};

#[cfg(target_arch = "wasm32")]
#[link(wasm_import_module = "brisa")]
unsafe extern "C" {
    #[link_name = "call"]
    fn brisa_call(at: *const u8, length: usize) -> u64;
}
#[cfg(not(target_arch = "wasm32"))]
unsafe fn brisa_call(_: *const u8, _: usize) -> u64 {
    panic!("Brisa runs plugins as WebAssembly: build it with --target wasm32-wasip1")
}

// Memory that goes across. Who gets it lets it go.

fn give(bytes: Vec<u8>) -> u64 {
    let bytes = bytes.into_boxed_slice();
    let length = bytes.len() as u64;
    ((Box::into_raw(bytes).cast::<u8>() as usize as u64) << 32) | length
}
fn take(at: *mut u8, length: usize) -> Vec<u8> {
    // SAFETY: it comes from `give` or `brisa_alloc`, which make it exactly this long.
    unsafe { Box::from_raw(std::ptr::slice_from_raw_parts_mut(at, length)) }.into_vec()
}
#[unsafe(no_mangle)]
pub extern "C" fn brisa_alloc(length: usize) -> *mut u8 {
    Box::into_raw(vec![0u8; length].into_boxed_slice()).cast()
}
#[unsafe(no_mangle)]
pub extern "C" fn brisa_free(at: *mut u8, length: usize) {
    drop(take(at, length));
}

// Asking Brisa

fn send(message: &Value) -> Vec<u8> {
    let text = message.to_string();
    // SAFETY: the import only reads the text, and gives memory that it got from `brisa_alloc`.
    let answer = unsafe { brisa_call(text.as_ptr(), text.len()) };
    take((answer >> 32) as usize as *mut u8, (answer & 0xffff_ffff) as usize)
}

#[derive(Deserialize)]
struct Answer {
    #[serde(default)]
    ok: Value,
    error: Option<Error>,
}

/// Bytes come with a zero before them, and everything else as JSON.
fn read(answer: Vec<u8>) -> Result<Value> {
    if answer.first() == Some(&0) {
        return Ok(BYTES.with(|kept| {
            *kept.borrow_mut() = Some(answer[1..].to_vec());
            json!({ "$kept": true })
        }));
    }
    let answer: Answer = serde_json::from_slice(&answer).map_err(Error::failed)?;
    answer.error.map_or(Ok(answer.ok), Err)
}
thread_local! {
    /// The bytes of the last answer, which do not become text on the way.
    static BYTES: RefCell<Option<Vec<u8>>> = const { RefCell::new(None) };
    /// What Brisa can let go of: it hears it with the next call.
    static DROPPED: RefCell<Vec<u64>> = const { RefCell::new(Vec::new()) };
}

fn call_on(on: Option<u64>, name: &str, with: Vec<Value>) -> Result<Value> {
    tell_dirty();
    let dropped = DROPPED.take();
    read(send(&json!({ "on": on, "do": name, "with": with, "drop": dropped })))
}
/// Calls something of `brisa`, such as `files.readText`, and waits for what it gives.
pub fn call(name: &str, with: Vec<Value>) -> Result<Value> {
    call_on(None, name, with)
}
/// Says something that needs no answer.
pub fn tell(message: Value) {
    send(&message);
}
pub fn from<T: DeserializeOwned>(value: Value) -> Result<T> {
    serde_json::from_value(value).map_err(Error::failed)
}
pub fn to(value: impl Serialize) -> Value {
    serde_json::to_value(value).unwrap_or(Value::Null)
}
/// For the calls that cannot fail, unless Brisa has no answer: that goes to the log.
pub fn or_log<T: Default>(result: Result<T>) -> T {
    result.unwrap_or_else(|error| {
        log_error(&error);
        T::default()
    })
}
pub fn log_error(error: &Error) {
    tell(json!({ "error": error }));
}

/// Something of Brisa. It lets go of it when the last handle goes.
#[derive(Clone, Debug)]
pub struct Ref(Rc<Held>);
#[derive(Debug)]
struct Held(u64);
impl Drop for Held {
    fn drop(&mut self) {
        let _ = DROPPED.try_with(|dropped| dropped.borrow_mut().push(self.0));
    }
}
impl Ref {
    pub fn call(&self, name: &str, with: Vec<Value>) -> Result<Value> {
        call_on(Some(self.0.0), name, with)
    }
}
impl Serialize for Ref {
    fn serialize<S: Serializer>(&self, to: S) -> std::result::Result<S::Ok, S::Error> {
        json!({ "$ref": self.0.0 }).serialize(to)
    }
}
impl<'de> Deserialize<'de> for Ref {
    fn deserialize<D: Deserializer<'de>>(from: D) -> std::result::Result<Self, D::Error> {
        #[derive(Deserialize)]
        struct Raw {
            #[serde(rename = "$ref")]
            id: u64,
        }
        Raw::deserialize(from).map(|raw| Ref(Rc::new(Held(raw.id))))
    }
}

/// Bytes, which are no list of numbers on the way.
pub struct Bytes(pub Vec<u8>);
impl Serialize for Bytes {
    fn serialize<S: Serializer>(&self, to: S) -> std::result::Result<S::Ok, S::Error> {
        json!({ "$bytes": to_base64(&self.0) }).serialize(to)
    }
}
impl<'de> Deserialize<'de> for Bytes {
    fn deserialize<D: Deserializer<'de>>(from: D) -> std::result::Result<Self, D::Error> {
        #[derive(Deserialize)]
        struct Raw {
            #[serde(rename = "$bytes", default)]
            text: String,
            #[serde(rename = "$kept", default)]
            kept: bool,
        }
        let raw = Raw::deserialize(from)?;
        Ok(Bytes(if raw.kept { BYTES.take().unwrap_or_default() } else { from_base64(&raw.text) }))
    }
}
const LETTERS: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
fn to_base64(bytes: &[u8]) -> String {
    let mut text = String::with_capacity(bytes.len().div_ceil(3) * 4);
    for three in bytes.chunks(3) {
        let number = three.iter().fold(0u32, |sum, byte| (sum << 8) | u32::from(*byte)) << (8 * (3 - three.len()));
        for at in 0..4 {
            text.push(if at <= three.len() { LETTERS[(number >> (18 - 6 * at)) as usize & 63] as char } else { '=' });
        }
    }
    text
}
fn from_base64(text: &str) -> Vec<u8> {
    let mut bytes = Vec::with_capacity(text.len() / 4 * 3);
    let (mut number, mut bits) = (0u32, 0);
    for letter in text.bytes().filter_map(|letter| LETTERS.iter().position(|it| *it == letter)) {
        number = (number << 6) | letter as u32;
        bits += 6;
        if bits >= 8 {
            bits -= 8;
            bytes.push((number >> bits) as u8);
        }
    }
    bytes
}

// Closures that Brisa calls

type Run = Rc<dyn Fn(Vec<Value>) -> Result<Value>>;
#[derive(Default)]
struct Closures {
    last: u64,
    all: HashMap<u64, Run>,
    /// The closures that came back from each run of a closure, such as the clicks of a panel. Old ones go.
    given: HashMap<u64, VecDeque<Vec<u64>>>,
}
/// How many draws a click may be late.
const KEPT: usize = 16;
thread_local! {
    static CLOSURES: RefCell<Closures> = RefCell::default();
}

fn keep(kind: &str, run: Run) -> Value {
    CLOSURES.with_borrow_mut(|closures| {
        closures.last += 1;
        closures.all.insert(closures.last, run);
        json!({ kind: closures.last })
    })
}
fn wrap<R: Serialize>(run: impl Fn(Vec<Value>) -> Result<R> + 'static) -> Run {
    Rc::new(move |input| run(input).map(to))
}
/// A closure that Brisa calls.
pub fn func<R: Serialize>(run: impl Fn(Vec<Value>) -> Result<R> + 'static) -> Value {
    keep("$fn", wrap(run))
}
/// A closure that draws. It runs again when a state that it read changes.
pub fn draw<R: Serialize>(run: impl Fn(Vec<Value>) -> Result<R> + 'static) -> Value {
    keep("$draw", wrap(run))
}
/// A closure that Brisa needs an answer from at once.
pub fn quick<R: Serialize>(run: impl Fn(Vec<Value>) -> Result<R> + 'static) -> Value {
    keep("$quick", wrap(run))
}
/// The next one of what a closure is called with.
pub fn next<T: DeserializeOwned>(input: &mut Vec<Value>) -> Result<T> {
    from(if input.is_empty() { Value::Null } else { input.remove(0) })
}

fn closures_in(value: &Value, found: &mut Vec<u64>) {
    match value {
        Value::Array(all) => all.iter().for_each(|it| closures_in(it, found)),
        Value::Object(all) => {
            if let Some(id) = ["$fn", "$draw", "$quick"].iter().find_map(|kind| all.get(*kind)?.as_u64()) {
                found.push(id);
            }
            all.values().for_each(|it| closures_in(it, found));
        }
        _ => {}
    }
}

fn run(id: u64, input: Vec<Value>) -> Result<Value> {
    let Some(run) = CLOSURES.with_borrow(|closures| closures.all.get(&id).cloned()) else {
        return Err(Error { kind: ErrorKind::NotFound, message: "This is of an older version of the panel".into() });
    };
    let before = READING.replace(Some(id));
    READ.with_borrow_mut(|read| read.values_mut().for_each(|who| _ = who.remove(&id)));
    let answer = run(input);
    READING.set(before);
    let answer = answer?;
    let mut given = Vec::new();
    closures_in(&answer, &mut given);
    CLOSURES.with_borrow_mut(|closures| {
        if given.is_empty() && !closures.given.contains_key(&id) {
            return;
        }
        let runs = closures.given.entry(id).or_default();
        runs.push_back(given);
        let old = if runs.len() > KEPT { runs.pop_front() } else { None };
        for id in old.unwrap_or_default() {
            closures.all.remove(&id);
            closures.given.remove(&id);
        }
    });
    Ok(answer)
}

// What was read by which closure

thread_local! {
    static READING: Cell<Option<u64>> = const { Cell::new(None) };
    static READ: RefCell<HashMap<u64, HashSet<u64>>> = RefCell::default();
    static DIRTY: RefCell<HashSet<u64>> = RefCell::default();
    static STATES: Cell<u64> = const { Cell::new(0) };
}
pub(crate) fn new_state() -> u64 {
    STATES.set(STATES.get() + 1);
    STATES.get()
}
pub(crate) fn was_read(state: u64) {
    if let Some(id) = READING.get() {
        READ.with_borrow_mut(|read| read.entry(state).or_default().insert(id));
    }
}
pub(crate) fn has_changed(state: u64) {
    let who = READ.with_borrow(|read| read.get(&state).cloned()).unwrap_or_default();
    DIRTY.with_borrow_mut(|dirty| dirty.extend(who));
}
fn tell_dirty() {
    let dirty = DIRTY.take();
    if !dirty.is_empty() {
        tell(json!({ "again": dirty }));
    }
}

// What Brisa calls

/// What went wrong last, for a panic that ends in a trap.
fn watch_panics() {
    std::panic::set_hook(Box::new(|info| tell(json!({ "error": { "kind": "failed", "message": info.to_string() } }))));
}
fn reply(result: Result<Value>) -> u64 {
    tell_dirty();
    let answer = result.map_or_else(|error| json!({ "error": error }), |ok| json!({ "ok": ok }));
    give(answer.to_string().into_bytes())
}
fn input(at: *mut u8, length: usize) -> Result<Vec<Value>> {
    serde_json::from_slice(&take(at, length)).map_err(Error::failed)
}
#[unsafe(no_mangle)]
pub extern "C" fn brisa_run(id: u64, at: *mut u8, length: usize) -> u64 {
    reply(input(at, length).and_then(|input| run(id, input)))
}
pub fn start(plugin: impl Fn(Brisa) -> Result<()>) -> u64 {
    watch_panics();
    reply(plugin(Brisa::here()).map(to))
}
pub fn job<I: DeserializeOwned, O: Serialize>(at: *mut u8, length: usize, run: impl Fn(Brisa, Job, I) -> Result<O>) -> u64 {
    watch_panics();
    reply(input(at, length).and_then(|mut all| next(&mut all)).and_then(|input| run(Brisa::here(), Job::here(), input)).map(to))
}

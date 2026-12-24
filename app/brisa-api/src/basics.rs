//! `docs/plugins/api/basics.md`
use std::cell::RefCell;
use std::fmt;
use std::rc::Rc;

use serde::de::DeserializeOwned;
use serde::{Deserialize, Serialize};
use serde_json::json;

use crate::host::{self, Ref, call, from, func, log_error, next, or_log, to};

pub type Result<T> = std::result::Result<T, Error>;

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct Error {
    pub kind: ErrorKind,
    pub message: String,
}
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum ErrorKind {
    NotFound,
    NotAllowed,
    Cancelled,
    Busy,
    #[default]
    #[serde(other)]
    Failed,
}
impl Error {
    pub fn failed(message: impl fmt::Display) -> Self {
        Error { kind: ErrorKind::Failed, message: message.to_string() }
    }
}
impl fmt::Display for Error {
    fn fmt(&self, to: &mut fmt::Formatter) -> fmt::Result {
        to.write_str(&self.message)
    }
}
impl std::error::Error for Error {}
impl From<std::io::Error> for Error {
    fn from(error: std::io::Error) -> Self {
        Error::failed(error)
    }
}
impl From<serde_json::Error> for Error {
    fn from(error: serde_json::Error) -> Self {
        Error::failed(error)
    }
}

/// The way to everything that Brisa has, in one project. A clone costs nothing.
#[derive(Clone, Debug)]
pub struct Brisa(());
impl Brisa {
    pub(crate) fn here() -> Self {
        Brisa(())
    }
    pub fn id(&self) -> String {
        or_log(call("id", vec![]).and_then(from))
    }
    pub fn version(&self) -> String {
        or_log(call("version", vec![]).and_then(from))
    }
    pub fn folder(&self) -> String {
        or_log(call("folder", vec![]).and_then(from))
    }
    pub fn log(&self, text: impl fmt::Display) {
        host::tell(json!({ "log": text.to_string() }));
    }
    /// A value that panels follow.
    pub fn state<T: Clone + 'static>(&self, first: T) -> State<T> {
        State::new(first)
    }
    /// Asks the TypeScript half of this plugin.
    pub fn call<T: DeserializeOwned>(&self, name: &str, input: impl Serialize) -> Result<T> {
        call("call", vec![to(name), to(input)]).and_then(from)
    }
    /// Answers the TypeScript half.
    pub fn answer<I: DeserializeOwned, O: Serialize>(&self, name: &str, run: impl Fn(I) -> Result<O> + 'static) -> Off {
        Off::or_log(call("answer", vec![to(name), func(move |mut input| run(next(&mut input)?))]))
    }
    pub fn on_stop(&self, run: impl FnOnce() + 'static) -> Off {
        let run = RefCell::new(Some(run));
        Off::or_log(call("onStop", vec![func(move |_| {
            if let Some(run) = run.take() {
                run();
            }
            Ok(())
        })]))
    }
}

/// Takes back what was added. Dropping it does nothing.
#[derive(Clone, Debug, Default)]
pub struct Off(Option<Ref>, Option<Rc<dyn DebugFn>>);
trait DebugFn: Fn() {}
impl<F: Fn()> DebugFn for F {}
impl fmt::Debug for dyn DebugFn {
    fn fmt(&self, to: &mut fmt::Formatter) -> fmt::Result {
        to.write_str("Off")
    }
}
impl Off {
    pub(crate) fn of(value: serde_json::Value) -> Result<Off> {
        Ok(Off(from(value)?, None))
    }
    pub(crate) fn or_log(result: Result<serde_json::Value>) -> Off {
        or_log(result.and_then(Off::of))
    }
    fn local(run: impl Fn() + 'static) -> Off {
        Off(None, Some(Rc::new(run)))
    }
    /// Takes back what was added. Dropping it does nothing.
    pub fn off(self) {
        if let Some(it) = self.0 {
            or_log(it.call("", vec![]).map(drop));
        }
        if let Some(run) = self.1 {
            run();
        }
    }
}

type Heard<T> = Rc<dyn Fn(T) -> Result<()>>;
struct Kept<T> {
    id: u64,
    now: RefCell<T>,
    heard: RefCell<Vec<(u64, Heard<T>)>>,
}
/// A value that panels follow. A clone is another handle to the same one.
pub struct State<T>(Rc<Kept<T>>);
impl<T> Clone for State<T> {
    fn clone(&self) -> Self {
        State(self.0.clone())
    }
}
impl<T: fmt::Debug> fmt::Debug for State<T> {
    fn fmt(&self, to: &mut fmt::Formatter) -> fmt::Result {
        self.0.now.borrow().fmt(to)
    }
}
impl<T: Clone + 'static> State<T> {
    pub(crate) fn new(first: T) -> Self {
        State(Rc::new(Kept { id: host::new_state(), now: RefCell::new(first), heard: RefCell::default() }))
    }
    pub fn get(&self) -> T {
        host::was_read(self.0.id);
        self.0.now.borrow().clone()
    }
    pub fn set(&self, next: T) {
        *self.0.now.borrow_mut() = next;
        host::has_changed(self.0.id);
        let heard: Vec<_> = self.0.heard.borrow().iter().map(|(_, run)| run.clone()).collect();
        for run in heard {
            let now = self.0.now.borrow().clone();
            if let Err(error) = run(now) {
                log_error(&error);
            }
        }
    }
    pub fn update(&self, change: impl FnOnce(&mut T)) {
        let mut next = self.0.now.borrow().clone();
        change(&mut next);
        self.set(next);
    }
    pub fn on_change(&self, run: impl Fn(T) -> Result<()> + 'static) -> Off {
        let id = host::new_state();
        self.0.heard.borrow_mut().push((id, Rc::new(run)));
        let kept = Rc::downgrade(&self.0);
        Off::local(move || {
            if let Some(kept) = kept.upgrade() {
                kept.heard.borrow_mut().retain(|(other, _)| *other != id);
            }
        })
    }
}

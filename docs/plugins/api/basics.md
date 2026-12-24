# Basics

What every plugin starts with. `brisa` is the way to everything else, and is made for one project: a plugin runs once for each open project.

```ts api
export function plugin(start: (brisa: Brisa) => void | Promise<void>): Plugin;
export type Plugin = { readonly start: (brisa: Brisa) => void | Promise<void> };
/** Takes back what was added. Brisa calls it by itself when the plugin stops. */
export type Off = () => void;

export interface Brisa {
  readonly id: string;
  readonly version: string;
  /** Where the plugin is installed. */
  readonly folder: string;
  /** To Plugin Tools, and to the log file. */
  log(...values: unknown[]): void;
  /** A value that panels follow. */
  state<T>(first: T): State<T>;
  /** Asks the Rust half of this plugin. */
  call<T>(name: string, input?: unknown): Promise<T>;
  /** Answers the Rust half. */
  answer<I, O>(name: string, run: (input: I) => O | Promise<O>): Off;
  /** Before the plugin stops. At most 2 seconds. */
  onStop(run: () => void | Promise<void>): Off;
}
export type State<T> = {
  get(): T;
  set(next: T): void;
  update(change: (now: T) => T): void;
  onChange(run: (now: T) => void): Off;
};
/** Draws the component again when the value changes. */
export function useValue<T>(state: State<T>): T;
/** `brisa` inside any component of the plugin. */
export function useBrisa(): Brisa;
export type BrisaError = Error & { readonly kind: "not-found" | "not-allowed" | "cancelled" | "busy" | "failed" };
export function isBrisaError(error: unknown): error is BrisaError;
```

```rust api
impl Brisa {
    pub fn id(&self) -> String;
    pub fn version(&self) -> String;
    pub fn folder(&self) -> String;
    pub fn log(&self, text: impl std::fmt::Display);
    /// A value that panels follow.
    pub fn state<T: Clone + 'static>(&self, first: T) -> State<T>;
    /// Asks the TypeScript half of this plugin.
    pub fn call<T: DeserializeOwned>(&self, name: &str, input: impl Serialize) -> Result<T>;
    /// Answers the TypeScript half.
    pub fn answer<I: DeserializeOwned, O: Serialize>(&self, name: &str, run: impl Fn(I) -> Result<O> + 'static) -> Off;
    pub fn on_stop(&self, run: impl FnOnce() + 'static) -> Off;
}
impl<T: Clone + 'static> State<T> {
    pub fn get(&self) -> T;
    pub fn set(&self, next: T);
    pub fn update(&self, change: impl FnOnce(&mut T));
    pub fn on_change(&self, run: impl Fn(T) -> Result<()> + 'static) -> Off;
}
impl Off {
    /// Takes back what was added. Dropping it does nothing.
    pub fn off(self);
}
pub type Result<T> = std::result::Result<T, Error>;
pub struct Error {
    pub kind: ErrorKind,
    pub message: String,
}
impl Error { pub fn failed(message: impl std::fmt::Display) -> Self; }
pub enum ErrorKind { NotFound, NotAllowed, Cancelled, Busy, Failed }
```

## The same in both languages

| | TypeScript | Rust |
| --- | --- | --- |
| Names | `brisa.files.readText(path)` | `brisa.files().read_text(&path)` |
| Disk, network, programs | Give a Promise | Wait, and give a `Result`. Only the plugin waits, never the window |
| Failing | Throws a `BrisaError` | Gives an `Error` with the same kind |
| Callbacks | Give nothing | Give `Result<()>`; an error goes to the log |
| Keeping `brisa` | A closure | `brisa.clone()`, which costs nothing |

- In TypeScript there are no classes, no `new` and no `this`: everything is a plain object made by a function, so `const { files, editor } = brisa` works.
- Every `add`, `on…` and `change` gives an `Off`. Call it only to take something back early.
- Paths are relative to the project, with `/` on every system. Absolute paths need the permission `"files": "anywhere"`.
- Lines and columns start at 1.
- In Rust, `use brisa_api::prelude::*;` brings all of it, with `Serialize`, `Deserialize` and `json!`. Its plain structs are `Clone`, `Debug` and `Default`. To derive `Serialize` or `Deserialize`, add `serde` to `Cargo.toml` too.

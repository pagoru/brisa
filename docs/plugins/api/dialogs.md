# Asking, telling and long jobs

```ts api
export interface Brisa { readonly dialogs: Dialogs; readonly jobs: Jobs }
export interface Dialogs {
  /** A line at the corner that goes away. For what people did not just ask for. */
  toast(text: string, options?: { tone?: Tone; actions?: { label: string; run: () => void }[] }): void;
  /** True when they agree. Say what happens on the button: "Delete", not "OK". */
  confirm(question: { title: string; text?: string; ok: string; danger?: boolean }): Promise<boolean>;
  /** Undefined when closed. */
  prompt(question: { title: string; first?: string; placeholder?: string; ok?: string; check?: (value: string) => string | undefined }): Promise<string | undefined>;
  /** A list with a search. */
  pick<T>(question: { title: string; items: T[]; label: (it: T) => string; hint?: (it: T) => string | undefined }): Promise<T | undefined>;
  /** The system's own dialogs. They also give the permission for what was picked. */
  openFile(options?: { title?: string; types?: string[]; folder?: boolean; many?: boolean }): Promise<string[]>;
  saveFile(options?: { title?: string; name?: string }): Promise<string | undefined>;
  /** Anything else. `close` ends it. */
  show<T>(render: (close: (result?: T) => void) => ReactNode, options?: { title?: string; width?: number }): Promise<T | undefined>;
}
export interface Jobs {
  /** Shows in Background Tasks until `run` ends. A failure stays there until it is seen. */
  start<T>(title: string, run: (job: Job) => Promise<T>): Promise<T>;
}
export interface Job {
  /** From 0 to 1, with a line about what goes on. */
  progress(part: number, text?: string): void;
  /** Set when someone presses Stop. */
  readonly signal: AbortSignal;
}
```

```rust api
impl Brisa {
    pub fn dialogs(&self) -> Dialogs;
    pub fn jobs(&self) -> Jobs;
}
impl Dialogs {
    pub fn toast(&self, text: &str, tone: Tone);
    pub fn confirm(&self, title: &str, text: &str, ok: &str) -> Result<bool>;
    pub fn prompt(&self, title: &str, first: &str) -> Result<Option<String>>;
    /// The place of the one picked.
    pub fn pick(&self, title: &str, items: &[&str]) -> Result<Option<usize>>;
    pub fn open_file(&self, title: &str, types: &[&str]) -> Result<Vec<String>>;
    pub fn open_folder(&self, title: &str) -> Result<Option<String>>;
    pub fn save_file(&self, title: &str, name: &str) -> Result<Option<String>>;
    /// `draw` gets what closes it.
    pub fn show(&self, title: &str, draw: impl Fn(Close) -> View + 'static) -> Result<Option<Value>>;
}
impl Close { pub fn with(&self, result: impl Serialize) -> Result<()>; }
impl Jobs {
    /// Runs a job of this plugin beside it, so panels keep working. See `#[brisa_api::job]` in rules.md.
    pub fn start(&self, title: &str, job: &str, input: impl Serialize) -> Result<JobRef>;
}
impl JobRef {
    pub fn on_end(self, run: impl Fn(Result<Value>) -> Result<()> + 'static) -> Off;
    pub fn stop(&self);
}
impl Job {
    pub fn progress(&self, part: f64, text: &str);
    /// True once someone pressed Stop.
    pub fn stopped(&self) -> bool;
}
```

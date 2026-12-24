# Web Preview and Devtools

```ts api
export interface PluginApis { preview: Preview }
export interface Preview {
  /** An address, or a path of the dev server. */
  open(address: string): Promise<void>;
  reload(): Promise<void>;
  readonly page: State<{ url: string; title: string; loading: boolean }>;
  /** Dev servers found in the project. */
  readonly servers: State<{ url: string; source?: string }[]>;
  resize(size: { width: number; height: number } | "fit"): void;
  /** Runs in the page, and gives what JSON can hold. */
  evaluate<T>(code: string): Promise<T>;
  /** Added to every page before its own scripts. */
  inject(what: { script?: string; css?: string }): Off;
  screenshot(options?: { full?: boolean }): Promise<Uint8Array>;
  onConsole(run: (line: { kind: "log" | "warn" | "error"; text: string; source?: string }) => void): Off;
  onRequest(run: (request: { method: string; url: string; status?: number; size?: number; time?: number }) => void): Off;
  /** Click, type and wait, as in a test. */
  click(selector: string): Promise<void>;
  type(selector: string, text: string): Promise<void>;
  waitFor(selector: string, seconds?: number): Promise<void>;
  /** Straight to Chrome's own protocol, for anything else. */
  chrome<T>(method: string, input?: object): Promise<T>;
  /** One more tab in Devtools. */
  addTab(tab: { id: string; title: string; render: ComponentType }): Off;
}
```

```rust api
impl Brisa { pub fn preview(&self) -> Result<Preview>; }
impl Preview {
    pub fn open(&self, address: &str) -> Result<()>;
    pub fn reload(&self) -> Result<()>;
    pub fn page(&self) -> State<WebPage>;
    pub fn servers(&self) -> State<Vec<String>>;
    /// `None` fits it to the panel.
    pub fn resize(&self, size: Option<(u32, u32)>);
    pub fn evaluate<T: DeserializeOwned>(&self, code: &str) -> Result<T>;
    pub fn inject(&self, script: &str, css: &str) -> Off;
    pub fn screenshot(&self, full: bool) -> Result<Vec<u8>>;
    pub fn on_console(&self, run: impl Fn(ConsoleLine) -> Result<()> + 'static) -> Off;
    pub fn on_request(&self, run: impl Fn(PageRequest) -> Result<()> + 'static) -> Off;
    pub fn click(&self, selector: &str) -> Result<()>;
    pub fn type_text(&self, selector: &str, text: &str) -> Result<()>;
    pub fn wait_for(&self, selector: &str, seconds: f64) -> Result<()>;
    pub fn chrome<T: DeserializeOwned>(&self, method: &str, input: Value) -> Result<T>;
    pub fn add_tab(&self, id: &str, title: &str, draw: impl Fn() -> View + 'static) -> Off;
}
pub struct WebPage { pub url: String, pub title: String, pub loading: bool }
pub struct ConsoleLine { pub kind: String, pub text: String, pub source: Option<String> }
pub struct PageRequest { pub method: String, pub url: String, pub status: Option<u16>, pub size: Option<u64>, pub time: Option<f64> }
```

`evaluate`, `inject` and `chrome` need the permission `"preview": "control"`, because the page can be one where people are signed in.

## Example: screenshots with a command

```rust
use brisa_api::prelude::*;

#[brisa_api::plugin]
fn start(brisa: Brisa) -> Result<()> {
    let host = brisa.clone();
    brisa.commands().add(Command::new("shot", "Save Screenshot of Page", move || {
        let picture = host.preview()?.screenshot(true)?;
        host.files().write("page.png", &picture)?;
        host.dialogs().toast("Saved page.png", Tone::Good);
        Ok(())
    }))?;
    Ok(())
}
```

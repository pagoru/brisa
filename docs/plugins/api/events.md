# Events and time

Most parts have their own `on…`. This is the rest, and what plugins tell each other.

```ts api
export interface Brisa { readonly events: Events; readonly time: Time }
export interface Events {
  on<N extends keyof EventTypes>(name: N, run: (data: EventTypes[N]) => void): Off;
  /** Tells other plugins. The plugin's id goes before the name. */
  emit(name: string, data?: unknown): void;
  /** One of another plugin: "bookmarks.changed". */
  onPlugin(name: string, run: (data: unknown) => void): Off;
}
export interface EventTypes {
  /** Everything is drawn, and nothing waits. */
  "ready": undefined;
  /** Nobody has typed for a second. */
  "quiet": undefined;
  "typing": undefined;
  "window.focus": boolean;
  "project.shown": boolean;
  "file.saved": { path: string };
  "settings.changed": { key: string };
  "theme.changed": { id: string };
  "online": boolean;
  "sleep": undefined;
  "wake": undefined;
  "quit": undefined;
}
export interface Time {
  every(seconds: number, run: () => void, options?: { hidden?: boolean }): Off;
  after(seconds: number, run: () => void): Off;
}
```

```rust api
impl Brisa {
    pub fn events(&self) -> Events;
    pub fn time(&self) -> Time;
}
impl Events {
    pub fn on<T: DeserializeOwned>(&self, name: &str, run: impl Fn(T) -> Result<()> + 'static) -> Off;
    pub fn emit(&self, name: &str, data: impl Serialize);
    pub fn on_plugin<T: DeserializeOwned>(&self, name: &str, run: impl Fn(T) -> Result<()> + 'static) -> Off;
}
impl Time {
    pub fn every(&self, seconds: f64, run: impl Fn() -> Result<()> + 'static) -> Off;
    pub fn after(&self, seconds: f64, run: impl FnOnce() -> Result<()> + 'static) -> Off;
}
```

- `time.every` stops while the project is not on screen, unless `hidden` is set. Prefer it to `setInterval`, which does not.
- `quit` has one second. What must not be lost is written when it changes, not then.

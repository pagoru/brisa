# Settings

A plugin's settings get a page of their own in Settings, with search, reset, sync and `settings.json`, and can be set per project in `brisa.json`.

```ts api
export interface Brisa { readonly settings: Settings }
export interface Settings {
  /** Adds the page. The keys are `<plugin id>.<name>`. */
  add<T extends Record<string, Setting>>(settings: T): Values<T>;
  /** Any setting of Brisa or of a plugin, such as "editor.fontSize". */
  get<T>(key: string): T;
  /** Those of others need the permission "settings": "write". */
  set(key: string, value: unknown): Promise<void>;
  onChange(key: string, run: (value: unknown) => void): Off;
  /** Something of your own on a page. Without `page`, on yours. */
  addPanel(render: ComponentType, options?: { page?: string }): Off;
  open(page?: string): void;
}
export type Setting = { label: string; about: string; group?: string } & (
  | { type: "switch"; default: boolean }
  | { type: "number"; default: number; min?: number; max?: number; unit?: string }
  | { type: "text"; default: string; secret?: boolean }
  | { type: "choice"; default: string; options: Record<string, string> }
  | { type: "color"; default: string }
  | { type: "list"; default: string[] }
);
/** Read with `.get()`, or `useValue` in a component. */
export type Values<T extends Record<string, Setting>> = { [K in keyof T]: State<T[K]["default"]> };
```

```rust api
impl Brisa { pub fn settings(&self) -> Settings; }
impl Settings {
    pub fn add(&self, setting: Setting) -> Result<Off>;
    pub fn get<T: DeserializeOwned>(&self, key: &str) -> Result<T>;
    pub fn set(&self, key: &str, value: impl Serialize) -> Result<()>;
    pub fn on_change(&self, key: &str, run: impl Fn(Value) -> Result<()> + 'static) -> Off;
    pub fn add_panel(&self, page: Option<&str>, draw: impl Fn() -> View + 'static) -> Off;
    pub fn open(&self, page: Option<&str>);
}
impl Setting {
    pub fn switch(name: &str, label: &str, default: bool) -> Self;
    pub fn number(name: &str, label: &str, default: f64) -> Self;
    pub fn text(name: &str, label: &str, default: &str) -> Self;
    pub fn choice(name: &str, label: &str, default: &str, options: &[(&str, &str)]) -> Self;
    pub fn color(name: &str, label: &str, default: &str) -> Self;
    pub fn list(name: &str, label: &str, default: &[&str]) -> Self;
    pub fn about(self, text: &str) -> Self;
    pub fn group(self, name: &str) -> Self;
    pub fn range(self, min: f64, max: f64) -> Self;
    pub fn unit(self, unit: &str) -> Self;
    pub fn secret(self) -> Self;
}
```

## Example

```tsx
import { plugin, useValue } from "@brisa/api";

export default plugin((brisa) => {
  const { city } = brisa.settings.add({
    city: { type: "text", label: "City", about: "Whose time shows in the header.", default: "Europe/Madrid" },
  });
  brisa.slots.add("header.right", () => <span>{new Date().toLocaleTimeString([], { timeZone: useValue(city) })}</span>);
});
```

A `text` that is `secret` is kept as in [storage.md](storage.md#secrets), never in `settings.json`.

# Other plugins

```ts api
export interface Brisa { readonly plugins: Plugins }
export type Plugins = {
  /** What another plugin offers. It must be in `requires`. */
  use<N extends keyof PluginApis>(id: N): PluginApis[N];
  /** The same for those in `optional`: undefined while it is not there. */
  maybe<N extends keyof PluginApis>(id: N): PluginApis[N] | undefined;
  /** What this one offers to others, or what makes it for each one that asks. */
  offer(api: object | ((to: Asker) => object)): Off;
  list(): { id: string; name: string; version: string; on: boolean }[];
  /** Asks, then installs. */
  install(id: string): Promise<boolean>;
  onChange(run: () => void): Off;
};
/** The plugin that asks for what another one offers. */
export type Asker = {
  id: string;
  /** Fails when its plugin.json does not ask for this permission. */
  need(permission: string, value?: string): void;
  /** Takes something back when it stops. */
  own(off: () => void): Off;
};
/** Each plugin with an API adds itself here. */
export interface PluginApis {}
```

```rust api
impl Brisa { pub fn plugins(&self) -> Plugins; }
impl Plugins {
    /// Calls something that another plugin offers.
    pub fn call<T: DeserializeOwned>(&self, id: &str, name: &str, input: impl Serialize) -> Result<T>;
    pub fn offer<I: DeserializeOwned, O: Serialize>(&self, name: &str, run: impl Fn(I) -> Result<O> + 'static) -> Off;
    pub fn has(&self, id: &str) -> bool;
    pub fn list(&self) -> Vec<PluginInfo>;
    pub fn install(&self, id: &str) -> Result<bool>;
    pub fn on_change(&self, run: impl Fn() -> Result<()> + 'static) -> Off;
}
pub struct PluginInfo { pub id: String, pub name: String, pub version: String, pub on: bool }
```

## Example: offering something

`bookmarks` lets others ask for its marks:

```tsx
import { plugin } from "@brisa/api";

export interface Bookmarks { all(): { path: string; line: number }[] }
declare module "@brisa/api" {
  interface PluginApis { bookmarks: Bookmarks }
}

export default plugin((brisa) => {
  const marks = brisa.storage.state<{ path: string; line: number }[]>("marks", []);
  brisa.plugins.offer({ all: () => marks.get() } satisfies Bookmarks);
});
```

Another one uses it, from either language:

```rust
use brisa_api::prelude::*;

#[derive(Deserialize)]
struct Mark {
    path: String,
    line: u32,
}

#[brisa_api::plugin]
fn start(brisa: Brisa) -> Result<()> {
    let marks: Vec<Mark> = brisa.plugins().call("bookmarks", "all", ())?;
    for mark in marks {
        brisa.log(format!("{}:{}", mark.path, mark.line));
    }
    Ok(())
}
```

- What crosses between plugins is what JSON can hold, unless both are in TypeScript.
- Offers of official plugins: [panels](../panels/README.md).
- A plugin that others need cannot be turned off alone: Brisa says which ones go with it.

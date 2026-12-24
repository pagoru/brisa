# Hooks

A hook gets in the way of something Brisa does: look at it, change it, stop it or do it another way. It works for what other plugins do, and for what people do in Brisa when it is one of these:

- `files.write`, `files.rename`, `files.trash`, `editor.open`, `tasks.run`
- `git.commit`, `git.push`, `git.checkout`
- `project.open`, `project.close`

The rest see only the calls of plugins. The Rust half of a plugin reads files straight from the disk, so `files.read` does not see those.

```ts api
export interface Brisa { readonly hooks: Hooks }
export type Hooks = {
  /** Before it happens. Throwing stops it, and the message is shown. */
  before<N extends keyof HookPoints>(name: N, run: (...input: Parameters<HookPoints[N]>) => void | Promise<void>): Off;
  /** After it went well. */
  after<N extends keyof HookPoints>(name: N, run: (result: Awaited<ReturnType<HookPoints[N]>>, ...input: Parameters<HookPoints[N]>) => void | Promise<void>): Off;
  /** In its place. Call `next` to go on, with the same input or another. */
  around<N extends keyof HookPoints>(name: N, run: (next: HookPoints[N], ...input: Parameters<HookPoints[N]>) => ReturnType<HookPoints[N]>): Off;
};
/** What can be hooked. Plugins add theirs by declaring it again. */
export interface HookPoints {
  "files.read": (path: string) => Promise<string>;
  "files.write": (path: string, text: string) => Promise<void>;
  "files.rename": (from: string, to: string) => Promise<void>;
  "files.trash": (path: string) => Promise<void>;
  "editor.open": (path: string, at?: Position) => Promise<void>;
  "editor.format": (path: string, text: string) => Promise<string>;
  "commands.run": (id: string, input?: unknown) => Promise<void>;
  "panels.open": (id: string, options?: OpenOptions) => Promise<void>;
  "tasks.run": (task: Task) => Promise<Run>;
  "terminal.open": (options: TerminalOptions) => Promise<TerminalRef>;
  "process.run": (program: string, args: string[], options?: RunOptions) => Promise<Output>;
  "git.commit": (commit: NewCommit) => Promise<string>;
  "git.push": (options: PushOptions) => Promise<void>;
  "git.checkout": (branch: string) => Promise<void>;
  "net.fetch": (url: string, init?: RequestInit) => Promise<Response>;
  "project.open": (folder: string) => Promise<void>;
  "project.close": (folder: string) => Promise<void>;
}
```

```rust api
impl Brisa { pub fn hooks(&self) -> Hooks; }
impl Hooks {
    /// `I` is the input as a tuple, `O` what it gives.
    pub fn before<I: DeserializeOwned>(&self, name: &str, run: impl Fn(I) -> Result<()> + 'static) -> Result<Off>;
    pub fn after<I: DeserializeOwned, O: DeserializeOwned>(&self, name: &str, run: impl Fn(O, I) -> Result<()> + 'static) -> Result<Off>;
    pub fn around<I: DeserializeOwned + Serialize, O: DeserializeOwned + Serialize>(&self, name: &str, run: impl Fn(Next<I, O>, I) -> Result<O> + 'static) -> Result<Off>;
}
impl<I: Serialize, O: DeserializeOwned> Next<I, O> { pub fn run(&self, input: I) -> Result<O>; }
```

- A hook must be named in `changes` of [plugin.json](../manifest.md), so that people see it before they install.
- It has 2 seconds, apart from what `next` takes. After that Brisa goes on without it and says so.
- When several plugins hook the same thing, the last one installed is asked first.

## Example: no commits to main

```tsx
import { plugin } from "@brisa/api";

export default plugin((brisa) => {
  brisa.hooks.before("git.commit", async () => {
    if ((await brisa.git.status()).branch === "main") throw new Error("Commit to a branch of your own");
  });
});
```
```rust
use brisa_api::prelude::*;

#[brisa_api::plugin]
fn start(brisa: Brisa) -> Result<()> {
    let host = brisa.clone();
    brisa.hooks().before("git.commit", move |_: (NewCommit,)| {
        if host.git().status()?.branch == "main" {
            return Err(Error::failed("Commit to a branch of your own"));
        }
        Ok(())
    })?;
    Ok(())
}
```

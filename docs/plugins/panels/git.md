# Changes and Log

Commits, branches and the rest of git: [git](../api/git.md).

```ts api
export interface PluginApis { changes: Changes; log: Log }
export interface Changes {
  /** The commit message being written, inside a component. */
  useMessage(): [message: string, set: (message: string) => void];
  readonly message: State<string>;
  /** The files whose box is ticked. */
  readonly ticked: State<string[]>;
  /** Shows the changes of a file beside each other. */
  openDiff(path: string, options?: { from?: string; to?: string }): Promise<void>;
  /** Opens the three-way merge of a file with conflicts. */
  openMerge(path: string): Promise<void>;
}
export interface Log {
  show(filter?: { branch?: string; path?: string; author?: string; text?: string }): Promise<void>;
  select(commit: string): Promise<void>;
  readonly selected: State<string | undefined>;
  /** One more column. Called for rows in sight only. */
  addColumn(column: { id: string; title: string; width?: number; text: (commit: Commit) => string | undefined }): Off;
}
```

```rust api
impl Brisa {
    pub fn changes(&self) -> Result<Changes>;
    pub fn log_panel(&self) -> Result<LogPanel>;
}
impl Changes {
    pub fn message(&self) -> State<String>;
    pub fn ticked(&self) -> State<Vec<String>>;
    pub fn open_diff(&self, path: &str) -> Result<()>;
    pub fn open_merge(&self, path: &str) -> Result<()>;
}
impl LogPanel {
    pub fn show(&self, filter: LogFilter) -> Result<()>;
    pub fn select(&self, commit: &str) -> Result<()>;
    pub fn selected(&self) -> State<Option<String>>;
    pub fn add_column(&self, id: &str, title: &str, text: impl Fn(&Commit) -> Option<String> + 'static) -> Off;
}
pub struct LogFilter { pub branch: Option<String>, pub path: Option<String>, pub author: Option<String>, pub text: Option<String> }
```

In Rust the panel is `log_panel`, because `log` writes to the log.

## Example: Commit Types

Buttons above the commit message.

```tsx
import { plugin, Segmented } from "@brisa/api";

const types = ["feat", "fix", "docs", "refactor", "test", "chore"];

export default plugin((brisa) => {
  const changes = brisa.plugins.use("changes");

  // The place above the commit message of the Changes panel.
  brisa.slots.add("changes.message.before", () => {
    const [message, setMessage] = changes.useMessage();
    const type = types.find((it) => message.startsWith(`${it}: `));
    const rest = type ? message.slice(type.length + 2) : message;
    return (
      <Segmented
        value={type}
        options={types}
        onChange={(next) => setMessage(next === type ? rest : `${next}: ${rest}`)}
      />
    );
  });
});
```

```rust
use brisa_api::prelude::*;

const TYPES: [(&str, &str); 3] = [("feat", "feat"), ("fix", "fix"), ("docs", "docs")];

#[brisa_api::plugin]
fn start(brisa: Brisa) -> Result<()> {
    let message = brisa.changes()?.message();
    brisa.slots().add("changes.message.before", move |_| {
        let now = message.get();
        let (kind, rest) = now.split_once(": ").unwrap_or(("", &now));
        let (message, rest) = (message.clone(), rest.to_string());
        ui::segmented(kind, &TYPES, move |next| {
            message.set(format!("{next}: {rest}"));
            Ok(())
        })
    })?;
    Ok(())
}
```

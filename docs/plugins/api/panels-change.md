# Changing panels

`panels.change` works on any panel by its id, also on those of other plugins. The ids of the official ones are in [the catalog](../catalog.md). If the panel is not there, nothing happens until it is.

```ts api
export interface PanelChange {
  title?: string;
  icon?: Icon;
  /** More buttons at the end of the tab bar. */
  actions?: Action[];
  /** More entries in the right-click menu of a row. `item` is the row's id. */
  menu?: (item: string) => MenuItem[];
  /** How a row of a list or tree looks. Called for rows in sight only, so keep it quick. */
  row?: (row: RowInfo) => RowChange | undefined;
  /** Above and below all of it. */
  before?: ComponentType<PanelProps>;
  after?: ComponentType<PanelProps>;
  /** Gets the panel and gives another one. The way to do anything else. */
  wrap?: (inner: ComponentType<PanelProps>) => ComponentType<PanelProps>;
  /** Draws it all instead. The last plugin that replaces wins. */
  replace?: ComponentType<PanelProps>;
  /** For this panel only. */
  css?: string;
}
export interface RowInfo { id: string; label: string; kind: "file" | "folder" | "item" }
export interface RowChange {
  label?: string;
  hint?: string;
  icon?: Icon;
  /** At the right edge. */
  end?: string;
  tone?: Tone;
  hidden?: boolean;
}
```

```rust api
impl PanelChange {
    pub fn new() -> Self;
    pub fn title(self, title: &str) -> Self;
    pub fn icon(self, icon: &str) -> Self;
    pub fn action(self, action: Action) -> Self;
    pub fn menu(self, items: impl Fn(&str) -> Vec<MenuItem> + 'static) -> Self;
    pub fn row(self, change: impl Fn(&RowInfo) -> Option<RowChange> + 'static) -> Self;
    pub fn before(self, draw: impl Fn(PanelProps) -> View + 'static) -> Self;
    pub fn after(self, draw: impl Fn(PanelProps) -> View + 'static) -> Self;
    pub fn replace(self, draw: impl Fn(PanelProps) -> View + 'static) -> Self;
    pub fn css(self, css: &str) -> Self;
}
pub struct RowInfo { pub id: String, pub label: String, pub kind: RowKind }
pub enum RowKind { File, Folder, Item }
pub struct RowChange {
    pub label: Option<String>,
    pub hint: Option<String>,
    pub icon: Option<String>,
    pub end: Option<String>,
    pub tone: Option<Tone>,
    pub hidden: bool,
}
```

`wrap` is TypeScript only, because it works on the component itself.

## Example: a warning over the log

```tsx
import { plugin, Notice } from "@brisa/api";

export default plugin((brisa) => {
  brisa.panels.change("log", {
    before: () => <Notice tone="warning">Releases go out on Thursday</Notice>,
    menu: (commit) => [{ label: "Copy Release Note", run: () => brisa.clipboard.write(`Fixes ${commit}`) }],
  });
});
```

```rust
use brisa_api::prelude::*;

#[brisa_api::plugin]
fn start(brisa: Brisa) -> Result<()> {
    let host = brisa.clone();
    brisa.panels().change(
        "log",
        PanelChange::new()
            .before(|_| ui::notice("Releases go out on Thursday").tone(Tone::Warning))
            .menu(move |commit| {
                let (host, note) = (host.clone(), format!("Fixes {commit}"));
                vec![MenuItem::new("Copy Release Note", move || host.clipboard().write(&note))]
            }),
    )?;
    Ok(())
}
```

# Slots

A slot is a named place inside the window or a panel where plugins draw. Several plugins can use one; they show in the order they were installed, or by `order`.

```ts api
export interface Brisa { readonly slots: Slots }
export type Slots = {
  add(slot: string, render: (props: SlotProps) => ReactNode, options?: { order?: number }): Off;
  /** Makes a slot in a panel of yours, for others. Draw it with <Slot name="…" />. */
  define(slot: string, about: string): Off;
  list(): { name: string; about: string; plugin: string }[];
};
/** What the slot is about, such as the path of the file. */
export type SlotProps = { data: Record<string, unknown>; width: number };
export function Slot(props: { name: string; data?: Record<string, unknown> }): ReactNode;
```

```rust api
impl Brisa { pub fn slots(&self) -> Slots; }
impl Slots {
    pub fn add(&self, slot: &str, draw: impl Fn(SlotProps) -> View + 'static) -> Result<Off>;
    pub fn define(&self, slot: &str, about: &str) -> Off;
    pub fn list(&self) -> Vec<SlotInfo>;
}
pub struct SlotProps { pub data: Value, pub width: u32 }
pub struct SlotInfo { pub name: String, pub about: String, pub plugin: String }
```

## The slots of Brisa

| Slot | Where | `data` |
| --- | --- | --- |
| `header.left`, `header.right` | Title bar, after the branch and before the search | |
| `header.path` | After the name of the open file | `path` |
| `rail.end` | Before Background Tasks | |
| `project.status` | The line below the Project panel | |
| `editor.top`, `editor.bottom` | Over and under the code | `path` |
| `editor.empty` | With no file open | |
| `tasks.item.end` | End of a task | `id` |
| `terminal.top` | Over a terminal | `id` |
| `changes.top` | Over the changed files | |
| `changes.message.before`, `changes.message.after` | Around the commit message | |
| `changes.buttons` | After Commit and Push | |
| `log.top`, `log.details` | Over the commits, under one's details | `commit` |
| `problems.top` | Over the list | |

A new slot costs one line in the panel, so ask for one with an issue, or send it with your plugin.

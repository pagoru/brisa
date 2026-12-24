# Slots

A slot is a named place inside the window or a panel where plugins draw. Several plugins can use one; they show in the order they were installed, or by `order`.

```ts api
export interface Brisa { readonly slots: Slots }
export interface Slots {
  add(slot: string, render: (props: SlotProps) => ReactNode, options?: { order?: number }): Off;
  /** Makes a slot in a panel of yours, for others. Draw it with <Slot name="…" />. */
  define(slot: string, about: string): Off;
  list(): { name: string; about: string; plugin: string }[];
}
/** What the slot is about, such as the path of the file. */
export interface SlotProps { data: Record<string, unknown>; width: number }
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
| `rail.bottom` | Above Background Tasks | |
| `welcome` | Below the recent projects, with none open | |
| `settings.<page>.after` | Below a page of Settings | |
| `new-project` | A tab of New Project | |
| `project.status` | The line below the Project panel | |
| `project.empty` | A project without files | |
| `editor.top`, `editor.bottom` | Over and under the code | `path` |
| `editor.corner` | Beside the problem counter | `path` |
| `editor.empty` | With no file open | |
| `tasks.item.end` | End of a task | `id` |
| `terminal.top` | Over a terminal | `id` |
| `changes.top` | Over the changed files | |
| `changes.message.before`, `changes.message.after` | Around the commit message | |
| `changes.buttons` | After Commit and Push | |
| `log.top`, `log.details` | Over the commits, under one's details | `commit` |
| `preview.bar` | End of the address bar | `url` |
| `problems.top` | Over the list | |
| `issues.details` | Under an issue | `id` |
| `http.request`, `http.response` | Under a request, under its answer | `id` |
| `database.kinds` | Where a connection starts | |
| `database.table.bar` | Over the rows of a table | `connection`, `table` |
| `docker.service.end` | End of a service | `name` |
| `s3.file.details` | Under the details of a file | `bucket`, `key` |

A new slot costs one line in the panel, so ask for one with an issue, or send it with your plugin.

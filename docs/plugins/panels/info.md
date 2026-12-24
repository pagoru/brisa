# Project, TODO, Statistics and System Usage

```ts api
export interface PluginApis { project: ProjectPanel; todo: Todo; stats: Stats; usage: Usage }
export interface ProjectPanel {
  readonly selected: State<string[]>;
  reveal(path: string): Promise<void>;
  /** Shows only this folder. Nothing shows all again. */
  filter(folder?: string): void;
  /** Hides files. The panel says how many. */
  hide(test: (path: string) => boolean): Off;
  /** Folders or groups that are not on the disk, over the files. */
  addRoot(root: { id: string; title: string; icon?: Icon; items: () => Promise<{ id: string; label: string; open?: () => void }[]> }): Off;
}
export interface Todo {
  /** Beside TODO and FIXME. */
  addWord(word: string, tone?: Tone): Off;
  list(): Promise<{ path: string; line: number; word: string; text: string }[]>;
}
export interface Stats {
  /** Lines by language. */
  count(): Promise<{ language: string; files: number; lines: number }[]>;
}
export interface Usage {
  /** Follows it only while someone listens. */
  readonly now: State<UsageNow>;
  /** One more bar beside CPU and memory. `read` gives 0 to 1. */
  addBar(bar: { id: string; title: string; read: () => Promise<{ part: number; text: string }> }): Off;
}
export interface UsageNow { cpu: number; gpu?: number; memory: number; memoryTotal: number; diskRead: number; diskWrite: number }
```

```rust api
impl Brisa {
    pub fn project_panel(&self) -> Result<ProjectPanel>;
    pub fn todo(&self) -> Result<Todo>;
    pub fn stats(&self) -> Result<Stats>;
    pub fn usage(&self) -> Result<Usage>;
}
impl ProjectPanel {
    pub fn selected(&self) -> State<Vec<String>>;
    pub fn reveal(&self, path: &str) -> Result<()>;
    pub fn filter(&self, folder: Option<&str>);
    pub fn hide(&self, test: impl Fn(&str) -> bool + 'static) -> Off;
    pub fn add_root(&self, id: &str, title: &str, items: impl Fn() -> Result<Vec<RootItem>> + 'static) -> Off;
}
impl RootItem { pub fn new(id: &str, label: &str, open: impl Fn() -> Result<()> + 'static) -> Self; }
impl Todo {
    pub fn add_word(&self, word: &str, tone: Tone) -> Off;
    pub fn list(&self) -> Result<Vec<TodoItem>>;
}
pub struct TodoItem { pub path: String, pub line: u32, pub word: String, pub text: String }
impl Stats { pub fn count(&self) -> Result<Vec<LanguageLines>>; }
pub struct LanguageLines { pub language: String, pub files: u32, pub lines: u64 }
impl Usage {
    pub fn now(&self) -> State<UsageNow>;
    pub fn add_bar(&self, id: &str, title: &str, read: impl Fn() -> Result<(f64, String)> + 'static) -> Off;
}
pub struct UsageNow { pub cpu: f64, pub gpu: Option<f64>, pub memory: u64, pub memory_total: u64, pub disk_read: u64, pub disk_write: u64 }
```

## Example

```tsx
import { plugin } from "@brisa/api";

export default plugin((brisa) => {
  brisa.plugins.use("todo").addWord("REVIEW", "accent");
  brisa.plugins.maybe("project")?.hide((path) => path.endsWith(".snap"));
});
```

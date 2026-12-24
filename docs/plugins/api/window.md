# Window

The title bar, the rail, views, and the clipboard. To draw in the title bar, use a [slot](slots.md).

```ts api
export interface Brisa {
  readonly window: Window;
  readonly rail: RailApi;
  readonly views: Views;
  readonly clipboard: Clipboard;
}
export type Window = {
  /** The title bar: hide parts of it, by name. */
  header(parts: Partial<Record<"logo" | "project" | "branch" | "path" | "views" | "tasks" | "search" | "settings", boolean>>): Off;
  /** Draws the whole title bar. The window buttons stay. */
  replaceHeader(render: ComponentType): Off;
  title(text: string): Off;
  maximize(on: boolean): Promise<void>;
  fullscreen(on: boolean): Promise<void>;
  readonly focused: State<boolean>;
  /** In the system's browser, or the program for that file. */
  openOutside(address: string): Promise<void>;
  /** A window of its own that shows one panel. */
  openPanel(id: string, size?: { width: number; height: number }): Promise<void>;
};
export type RailApi = {
  /** Where it is, or `off` while its plugin is. Setting it needs nothing. */
  readonly side: State<"right" | "left" | "bottom" | "off">;
  /** A button that is no panel. */
  add(button: { id: string; title: string; icon: Icon; run: () => void; end?: boolean }): Off;
  badge(id: string, badge?: number | "dot"): void;
  hide(id: string): Off;
  /** Draws the whole rail. */
  replace(render: ComponentType): Off;
};
export type Views = {
  list(): View[];
  current(): View | undefined;
  show(id: string): Promise<void>;
  save(name: string, options?: { icon?: string; everywhere?: boolean }): Promise<View>;
  remove(id: string): Promise<void>;
  /** The cards as they are, to keep and put back. */
  layout(): Layout;
  setLayout(layout: Layout): Promise<void>;
};
export type View = { id: string; name: string; icon: string; everywhere: boolean };
/** Panels side by side, below each other, or as tabs. */
export type Layout =
  | { row: Layout[]; size?: number }
  | { column: Layout[]; size?: number }
  | { tabs: { id: string; params?: Record<string, unknown> }[]; front?: number; size?: number };
export type Clipboard = { read(): Promise<string>; write(text: string): Promise<void> };
```

```rust api
impl Brisa {
    pub fn window(&self) -> Window;
    pub fn rail(&self) -> RailApi;
    pub fn views(&self) -> Views;
    pub fn clipboard(&self) -> Clipboard;
}
impl Window {
    pub fn header(&self, part: &str, shown: bool) -> Off;
    pub fn replace_header(&self, draw: impl Fn() -> View + 'static) -> Off;
    pub fn title(&self, text: &str) -> Off;
    pub fn maximize(&self, on: bool);
    pub fn fullscreen(&self, on: bool);
    pub fn focused(&self) -> bool;
    pub fn open_outside(&self, address: &str) -> Result<()>;
    pub fn open_panel(&self, id: &str, width: u32, height: u32) -> Result<()>;
}
impl RailApi {
    pub fn side(&self) -> String;
    pub fn set_side(&self, side: &str) -> Result<()>;
    pub fn add(&self, id: &str, title: &str, icon: &str, run: impl Fn() -> Result<()> + 'static) -> Off;
    pub fn badge(&self, id: &str, badge: Option<u32>);
    pub fn hide(&self, id: &str) -> Off;
    pub fn replace(&self, draw: impl Fn() -> View + 'static) -> Off;
}
impl Views {
    pub fn list(&self) -> Vec<SavedView>;
    pub fn current(&self) -> Option<SavedView>;
    pub fn show(&self, id: &str) -> Result<()>;
    pub fn save(&self, name: &str) -> Result<SavedView>;
    pub fn remove(&self, id: &str) -> Result<()>;
    pub fn layout(&self) -> Layout;
    pub fn set_layout(&self, layout: Layout) -> Result<()>;
}
pub struct SavedView { pub id: String, pub name: String, pub icon: String, pub everywhere: bool }
pub enum Layout { Row(Vec<Layout>), Column(Vec<Layout>), Tabs(Vec<String>) }
impl Clipboard {
    pub fn read(&self) -> Result<String>;
    pub fn write(&self, text: &str) -> Result<()>;
}
```

The rail is a plugin too (`rail`). While it is off, `brisa.rail` takes everything and shows it when it is back. Something that you draw in it fits a row as well as a column.

The clipboard needs the permission `clipboard` to be read. Writing to it does not.

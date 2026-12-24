# Panels

A panel is a card: it can be dragged, split, minimized and saved in views like any other. Changing the panels of others: [panels-change.md](panels-change.md). What to draw with: [ui.md](ui.md).

```ts api
export interface Brisa { readonly panels: Panels }
export type Panels = {
  add(panel: Panel): Off;
  open(id: string, options?: OpenOptions): Promise<void>;
  close(id: string): Promise<void>;
  /** An open one. */
  get(id: string): PanelRef | undefined;
  /** All there are, open or not. */
  list(): PanelInfo[];
  change(id: string, change: PanelChange): Off;
  /** One opened, closed or came to the front. */
  onChange(run: (all: PanelInfo[]) => void): Off;
};
export type Panel = {
  id: string;
  title: string;
  icon: Icon;
  render: (props: PanelProps) => ReactNode;
  /** One line for Settings > Rail. */
  about?: string;
  keys?: string;
  /** Where it opens the first time. "editor" is as a tab beside the files. */
  place?: "editor" | "left" | "right" | "bottom";
  /** Off leaves it out of the rail. */
  rail?: boolean;
  /** Can be open more than once, told apart by `params.key`. */
  many?: boolean;
  /** Buttons at the end of its tab bar. */
  actions?: Action[];
};
export type PanelProps = {
  params: Record<string, unknown>;
  /** False behind another tab or in a minimized card: stop what costs. */
  shown: boolean;
  /** In pixels, for narrow cards. */
  width: number;
  /** The card itself, of dockview-react. */
  card: import("dockview-react").IDockviewPanelProps<any>;
};
export type OpenOptions = { place?: Panel["place"]; params?: Record<string, unknown>; focus?: boolean };
export type PanelInfo = { id: string; title: string; plugin: string; open: boolean; shown: boolean };
export type PanelRef = PanelInfo & {
  setTitle(title: string): void;
  /** A count on the rail and the tab. Nothing takes it off. */
  setBadge(badge?: number | "dot"): void;
  /** Scrolls to a row and selects it, such as a path in "project". */
  reveal(item: string): Promise<void>;
  maximize(on: boolean): void;
  minimize(on: boolean): void;
  focus(): void;
};
```

```rust api
impl Brisa { pub fn panels(&self) -> Panels; }
impl Panels {
    pub fn add(&self, panel: Panel) -> Result<Off>;
    pub fn open(&self, id: &str, options: OpenOptions) -> Result<()>;
    pub fn close(&self, id: &str) -> Result<()>;
    pub fn get(&self, id: &str) -> Result<PanelRef>;
    pub fn list(&self) -> Vec<PanelInfo>;
    pub fn change(&self, id: &str, change: PanelChange) -> Result<Off>;
    pub fn on_change(&self, run: impl Fn(Vec<PanelInfo>) -> Result<()> + 'static) -> Off;
}
impl Panel {
    pub fn new(id: &str, title: &str) -> Self;
    /// Runs again when a `State` it read changes.
    pub fn render(self, draw: impl Fn(PanelProps) -> View + 'static) -> Self;
    pub fn icon(self, icon: &str) -> Self;
    pub fn about(self, text: &str) -> Self;
    pub fn keys(self, keys: &str) -> Self;
    pub fn place(self, place: Place) -> Self;
    pub fn rail(self, on: bool) -> Self;
    pub fn many(self) -> Self;
    pub fn action(self, action: Action) -> Self;
}
pub enum Place { Editor, Left, Right, Bottom }
pub struct PanelProps { pub params: Value, pub shown: bool, pub width: u32 }
pub struct OpenOptions { pub place: Option<Place>, pub params: Value, pub focus: bool }
pub struct PanelInfo { pub id: String, pub title: String, pub plugin: String, pub open: bool, pub shown: bool }
impl PanelRef {
    pub fn info(&self) -> PanelInfo;
    pub fn set_title(&self, title: &str);
    pub fn set_badge(&self, badge: Option<u32>);
    pub fn reveal(&self, item: &str) -> Result<()>;
    pub fn maximize(&self, on: bool);
    pub fn minimize(&self, on: bool);
    pub fn focus(&self);
}
```

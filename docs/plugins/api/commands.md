# Commands, keys and menus

A command shows in Search Everywhere (⇧⇧), can have keys, and can be put in menus. Give every button of a panel a command, so it also works with that button hidden.

```ts api
export interface Brisa { readonly commands: Commands; readonly menus: Menus }
export type Commands = {
  add(command: Command): Off;
  /** Any command, by its whole id: "bookmarks.toggle", "editor.save". */
  run(id: string, input?: unknown): Promise<void>;
  list(): { id: string; title: string; keys: string[] }[];
};
export type Command = {
  /** The plugin's id goes before it. */
  id: string;
  title: string;
  run: (input?: unknown) => void | Promise<void>;
  /** "Mod-Shift-B": Mod is ⌘ on macOS and Ctrl elsewhere. People can change them in Settings > Keymap. */
  keys?: string;
  /** Where the keys work. Everywhere without it. */
  in?: "editor" | "terminal" | "panel";
  /** Left out of the search and off while false. */
  when?: () => boolean;
  icon?: Icon;
};
export type Menus = {
  add(menu: MenuPlace, items: (target: string) => MenuItem[]): Off;
};
export type MenuPlace = "header.project" | "header.branch" | "rail" | "tab" | "project" | "terminal" | "changes" | "log" | "tasks";
export type MenuItem = "separator" | {
  label: string;
  run?: () => void | Promise<void>;
  /** At the right edge, such as its keys. */
  hint?: string;
  icon?: Icon;
  disabled?: boolean;
  checked?: boolean;
  items?: MenuItem[];
};
/** A button with an icon, in the tab bar of a panel. */
export type Action = { icon: Icon; title: string; run: () => void | Promise<void>; on?: boolean };
```

```rust api
impl Brisa {
    pub fn commands(&self) -> Commands;
    pub fn menus(&self) -> Menus;
}
impl Commands {
    pub fn add(&self, command: Command) -> Result<Off>;
    pub fn run(&self, id: &str, input: impl Serialize) -> Result<()>;
    pub fn list(&self) -> Vec<CommandInfo>;
}
pub struct CommandInfo { pub id: String, pub title: String, pub keys: Vec<String> }
impl Command {
    pub fn new(id: &str, title: &str, run: impl Fn() -> Result<()> + 'static) -> Self;
    pub fn keys(self, keys: &str) -> Self;
    pub fn only_in(self, place: KeyPlace) -> Self;
    pub fn when(self, on: impl Fn() -> bool + 'static) -> Self;
    pub fn icon(self, icon: &str) -> Self;
}
pub enum KeyPlace { Editor, Terminal, Panel }
impl Menus {
    /// `menu` as in TypeScript. The items get what was clicked: a path, a commit, a task.
    pub fn add(&self, menu: &str, items: impl Fn(&str) -> Vec<MenuItem> + 'static) -> Result<Off>;
}
impl MenuItem {
    pub fn new(label: &str, run: impl Fn() -> Result<()> + 'static) -> Self;
    pub fn separator() -> Self;
    pub fn hint(self, hint: &str) -> Self;
    pub fn icon(self, icon: &str) -> Self;
    pub fn disabled(self, off: bool) -> Self;
    pub fn checked(self, on: bool) -> Self;
    pub fn items(self, items: Vec<MenuItem>) -> Self;
}
impl Action { pub fn new(icon: &str, title: &str, run: impl Fn() -> Result<()> + 'static) -> Self; }
```

- `run` with a command of another plugin needs its id in `requires` or `optional`.
- Keys that another command has go to the one that had them first, and Settings > Keymap says so.
- `target` of a menu is the path in `project` and `tab`, the commit in `log`, the name in `tasks` and `header.branch`.

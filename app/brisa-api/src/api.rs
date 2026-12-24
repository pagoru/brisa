//! Everything after the basics, a page of `docs/plugins/api` at a time.
use std::collections::BTreeMap;

use serde::de::DeserializeOwned;
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};

use crate::host::{Bytes, Ref, call, draw, from, func, next, or_log, quick, tell, to};
use crate::{Brisa, Off, Result, State, Tone, View};

/// Something of `brisa`, by its name there.
macro_rules! spaces {
    ($($name:ident: $type:ident = $at:literal;)*) => {
        $(#[derive(Clone, Copy, Debug)]
        pub struct $type(());)*
        impl Brisa {
            $(pub fn $name(&self) -> $type { $type(()) })*
        }
        $(impl $type {
            #[allow(dead_code)]
            const AT: &str = $at;
            #[allow(dead_code)]
            fn ask<T: DeserializeOwned>(&self, name: &str, with: Vec<Value>) -> Result<T> {
                call(&format!("{}.{name}", Self::AT), with).and_then(from)
            }
            #[allow(dead_code)]
            fn off(&self, name: &str, with: Vec<Value>) -> Result<Off> {
                call(&format!("{}.{name}", Self::AT), with).and_then(Off::of)
            }
            #[allow(dead_code)]
            fn tells(&self, name: &str, with: Vec<Value>) {
                or_log(self.ask::<Value>(name, with).map(drop));
            }
            #[allow(dead_code)]
            fn does(&self, name: &str, with: Vec<Value>) -> Result<()> {
                self.ask::<Value>(name, with).map(drop)
            }
        })*
    };
}
spaces! {
    panels: Panels = "panels";
    slots: Slots = "slots";
    hooks: Hooks = "hooks";
    commands: Commands = "commands";
    menus: Menus = "menus";
    window: Window = "window";
    rail: RailApi = "rail";
    views: Views = "views";
    clipboard: Clipboard = "clipboard";
    dialogs: Dialogs = "dialogs";
    jobs: Jobs = "jobs";
    theme: Theme = "theme";
    editor: Editors = "editor";
    languages: Languages = "languages";
    problems: Problems = "problems";
    search: Search = "search";
    project: Project = "project";
    projects: Projects = "projects";
    files: Files = "files";
    git: Git = "git";
    process: Process = "process";
    terminal: Terminals = "terminal";
    tasks: Tasks = "tasks";
    net: Net = "net";
    settings: Settings = "settings";
    secrets: Secrets = "secrets";
    events: Events = "events";
    time: Time = "time";
    plugins: Plugins = "plugins";
    permissions: Permissions = "permissions";
}

/// What is made step by step: each step sets one of the keys that it has in TypeScript.
macro_rules! built {
    ($type:ident { $($(#[$doc:meta])* $name:ident($value:ident: $kind:ty) $key:literal = $what:expr;)* }) => {
        #[derive(Clone, Debug, Serialize)]
        #[serde(transparent)]
        pub struct $type(Value);
        impl $type {
            $($(#[$doc])* pub fn $name(mut self, $value: $kind) -> Self {
                self.0[$key] = to($what);
                self
            })*
        }
    };
}
/// Plain values, with the names of TypeScript when they go across.
macro_rules! plain {
    ($($(#[$doc:meta])* struct $type:ident { $($(#[$about:meta])* $name:ident: $kind:ty,)* })*) => {
        $($(#[$doc])*
        #[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
        #[serde(rename_all = "camelCase", default)]
        pub struct $type { $($(#[$about])* pub $name: $kind,)* })*
    };
}
macro_rules! words {
    ($($type:ident { $first:ident $(, $other:ident)* })*) => {
        $(#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
        #[serde(rename_all = "lowercase")]
        pub enum $type { #[default] $first, $($other,)* })*
    };
}
/// Leaves out what is not set, as `undefined` is no `null` in TypeScript.
fn trim(value: impl Serialize) -> Value {
    fn clean(value: Value) -> Value {
        match value {
            Value::Object(all) => Value::Object(all.into_iter().filter(|(_, it)| !it.is_null()).map(|(key, it)| (key, clean(it))).collect()),
            Value::Array(all) => Value::Array(all.into_iter().map(clean).collect()),
            other => other,
        }
    }
    clean(to(value))
}
fn click(run: impl Fn() -> Result<()> + 'static) -> Value {
    func(move |_| run())
}
fn hear<T: DeserializeOwned>(run: impl Fn(T) -> Result<()> + 'static) -> Value {
    func(move |mut input| run(next(&mut input)?))
}

// panels.md

words! { Place { Editor, Left, Right, Bottom } }
#[derive(Clone, Debug, Default, Serialize, Deserialize)]
pub struct PanelProps {
    pub params: Value,
    pub shown: bool,
    #[serde(deserialize_with = "whole")]
    pub width: u32,
}
fn whole<'de, D: serde::Deserializer<'de>>(from: D) -> std::result::Result<u32, D::Error> {
    f64::deserialize(from).map(|it| it.max(0.0) as u32)
}
plain! {
    struct OpenOptions { place: Option<Place>, params: Value, focus: bool, }
    struct PanelInfo { id: String, title: String, plugin: String, open: bool, shown: bool, }
}
fn drawing(run: impl Fn(PanelProps) -> View + 'static) -> Value {
    draw(move |mut input| Ok(run(next(&mut input)?)))
}
built! { Panel {
    icon(icon: &str) "icon" = icon;
    about(text: &str) "about" = text;
    keys(keys: &str) "keys" = keys;
    place(place: Place) "place" = place;
    rail(on: bool) "rail" = on;
    /// Runs again when a `State` it read changes.
    render(run: impl Fn(PanelProps) -> View + 'static) "render" = drawing(run);
} }
impl Panel {
    pub fn new(id: &str, title: &str) -> Self {
        Panel(json!({ "id": id, "title": title, "icon": "star" }))
    }
    pub fn many(mut self) -> Self {
        self.0["many"] = true.into();
        self
    }
    pub fn action(mut self, action: Action) -> Self {
        push(&mut self.0, "actions", action);
        self
    }
}
fn push(to_value: &mut Value, key: &str, it: impl Serialize) {
    if !to_value[key].is_array() {
        to_value[key] = json!([]);
    }
    to_value[key].as_array_mut().unwrap().push(to(it));
}
impl Panels {
    pub fn add(&self, panel: Panel) -> Result<Off> {
        self.off("add", vec![to(panel)])
    }
    pub fn open(&self, id: &str, options: OpenOptions) -> Result<()> {
        let mut options = trim(options);
        // A default is no wish to leave the focus where it is.
        if options["focus"] == false && options.get("params").is_none() {
            options.as_object_mut().unwrap().remove("focus");
        }
        self.does("open", vec![to(id), options])
    }
    pub fn close(&self, id: &str) -> Result<()> {
        self.does("close", vec![to(id)])
    }
    pub fn get(&self, id: &str) -> Result<PanelRef> {
        let it: Option<Ref> = self.ask("get", vec![to(id)])?;
        it.map(PanelRef).ok_or_else(|| crate::Error { kind: crate::ErrorKind::NotFound, message: format!("The panel “{id}” is not open") })
    }
    pub fn list(&self) -> Vec<PanelInfo> {
        or_log(self.ask("list", vec![]))
    }
    pub fn change(&self, id: &str, change: PanelChange) -> Result<Off> {
        self.off("change", vec![to(id), to(change)])
    }
    pub fn on_change(&self, run: impl Fn(Vec<PanelInfo>) -> Result<()> + 'static) -> Off {
        or_log(self.off("onChange", vec![hear(run)]))
    }
}

/// Something of Brisa with calls of its own.
macro_rules! handle {
    ($($type:ident),*) => {
        $(#[derive(Clone, Debug, Serialize, Deserialize)]
        #[serde(transparent)]
        pub struct $type(Ref);
        impl $type {
            #[allow(dead_code)]
            fn ask<T: DeserializeOwned>(&self, name: &str, with: Vec<Value>) -> Result<T> {
                self.0.call(name, with).and_then(from)
            }
            #[allow(dead_code)]
            fn does(&self, name: &str, with: Vec<Value>) -> Result<()> {
                self.0.call(name, with).map(drop)
            }
            #[allow(dead_code)]
            fn off(&self, name: &str, with: Vec<Value>) -> Off {
                Off::or_log(self.0.call(name, with))
            }
        })*
    };
}
handle!(PanelRef, OpenFile, Child, TerminalRef, JobRef, Close);
impl PanelRef {
    pub fn info(&self) -> PanelInfo {
        PanelInfo {
            id: or_log(self.ask("id", vec![])),
            title: or_log(self.ask("title", vec![])),
            plugin: or_log(self.ask("plugin", vec![])),
            open: or_log(self.ask("open", vec![])),
            shown: or_log(self.ask("shown", vec![])),
        }
    }
    pub fn set_title(&self, title: &str) {
        or_log(self.does("setTitle", vec![to(title)]));
    }
    pub fn set_badge(&self, badge: Option<u32>) {
        or_log(self.does("setBadge", badge.map(to).into_iter().collect()));
    }
    pub fn reveal(&self, item: &str) -> Result<()> {
        self.does("reveal", vec![to(item)])
    }
    pub fn maximize(&self, on: bool) {
        or_log(self.does("maximize", vec![to(on)]));
    }
    pub fn minimize(&self, on: bool) {
        or_log(self.does("minimize", vec![to(on)]));
    }
    pub fn focus(&self) {
        or_log(self.does("focus", vec![]));
    }
}

// panels-change.md

words! { RowKind { File, Folder, Item } }
plain! {
    struct RowInfo { id: String, label: String, kind: RowKind, }
    struct RowChange {
        label: Option<String>,
        hint: Option<String>,
        icon: Option<String>,
        end: Option<String>,
        tone: Option<Tone>,
        hidden: bool,
    }
}
built! { PanelChange {
    title(title: &str) "title" = title;
    icon(icon: &str) "icon" = icon;
    menu(items: impl Fn(&str) -> Vec<MenuItem> + 'static) "menu" = items_for(items);
    row(change: impl Fn(&RowInfo) -> Option<RowChange> + 'static) "row" = quick(move |mut input| Ok(change(&next(&mut input)?).map(trim)));
    before(run: impl Fn(PanelProps) -> View + 'static) "before" = drawing(run);
    after(run: impl Fn(PanelProps) -> View + 'static) "after" = drawing(run);
    replace(run: impl Fn(PanelProps) -> View + 'static) "replace" = drawing(run);
    css(css: &str) "css" = css;
} }
impl PanelChange {
    #[allow(clippy::new_without_default)]
    pub fn new() -> Self {
        PanelChange(json!({}))
    }
    pub fn action(mut self, action: Action) -> Self {
        push(&mut self.0, "actions", action);
        self
    }
}

// slots.md

#[derive(Clone, Debug, Default, Serialize, Deserialize)]
pub struct SlotProps {
    pub data: Value,
    #[serde(deserialize_with = "whole")]
    pub width: u32,
}
plain! { struct SlotInfo { name: String, about: String, plugin: String, } }
impl Slots {
    pub fn add(&self, slot: &str, run: impl Fn(SlotProps) -> View + 'static) -> Result<Off> {
        self.off("add", vec![to(slot), draw(move |mut input| Ok(run(next(&mut input)?)))])
    }
    pub fn define(&self, slot: &str, about: &str) -> Off {
        or_log(self.off("define", vec![to(slot), to(about)]))
    }
    pub fn list(&self) -> Vec<SlotInfo> {
        or_log(self.ask("list", vec![]))
    }
}

// hooks.md

impl Hooks {
    /// `I` is the input as a tuple, `O` what it gives.
    pub fn before<I: DeserializeOwned>(&self, name: &str, run: impl Fn(I) -> Result<()> + 'static) -> Result<Off> {
        self.off("before", vec![to(name), func(move |input| run(from(Value::Array(input))?))])
    }
    pub fn after<I: DeserializeOwned, O: DeserializeOwned>(&self, name: &str, run: impl Fn(O, I) -> Result<()> + 'static) -> Result<Off> {
        self.off("after", vec![to(name), func(move |mut input| run(next(&mut input)?, from(Value::Array(input))?))])
    }
    pub fn around<I: DeserializeOwned + Serialize, O: DeserializeOwned + Serialize>(&self, name: &str, run: impl Fn(Next<I, O>, I) -> Result<O> + 'static) -> Result<Off> {
        self.off("around", vec![to(name), func(move |mut input| run(Next(next(&mut input)?, std::marker::PhantomData), from(Value::Array(input))?))])
    }
}
/// What a hook is around.
#[derive(Clone, Debug)]
pub struct Next<I, O>(Ref, std::marker::PhantomData<(I, O)>);
impl<I: Serialize, O: DeserializeOwned> Next<I, O> {
    pub fn run(&self, input: I) -> Result<O> {
        let with = match to(input) {
            Value::Array(all) => all,
            one => vec![one],
        };
        self.0.call("", with).and_then(from)
    }
}

// commands.md

words! { KeyPlace { Editor, Terminal, Panel } }
plain! { struct CommandInfo { id: String, title: String, keys: Vec<String>, } }
built! { Command {
    keys(keys: &str) "keys" = keys;
    only_in(place: KeyPlace) "in" = place;
    when(on: impl Fn() -> bool + 'static) "when" = quick(move |_| Ok(on()));
    icon(icon: &str) "icon" = icon;
} }
impl Command {
    pub fn new(id: &str, title: &str, run: impl Fn() -> Result<()> + 'static) -> Self {
        Command(json!({ "id": id, "title": title, "run": click(run) }))
    }
}
impl Commands {
    pub fn add(&self, command: Command) -> Result<Off> {
        self.off("add", vec![to(command)])
    }
    pub fn run(&self, id: &str, input: impl Serialize) -> Result<()> {
        self.does("run", vec![to(id), to(input)])
    }
    pub fn list(&self) -> Vec<CommandInfo> {
        or_log(self.ask("list", vec![]))
    }
}
fn items_for(items: impl Fn(&str) -> Vec<MenuItem> + 'static) -> Value {
    func(move |mut input| Ok(items(&next::<String>(&mut input)?)))
}
impl Menus {
    /// `menu` as in TypeScript. The items get what was clicked: a path, a commit, a task.
    pub fn add(&self, menu: &str, items: impl Fn(&str) -> Vec<MenuItem> + 'static) -> Result<Off> {
        self.off("add", vec![to(menu), items_for(items)])
    }
}
built! { MenuItem {
    hint(hint: &str) "hint" = hint;
    icon(icon: &str) "icon" = icon;
    disabled(off: bool) "disabled" = off;
    checked(on: bool) "checked" = on;
    items(items: Vec<MenuItem>) "items" = items;
} }
impl MenuItem {
    pub fn new(label: &str, run: impl Fn() -> Result<()> + 'static) -> Self {
        MenuItem(json!({ "label": label, "run": click(run) }))
    }
    pub fn separator() -> Self {
        MenuItem("separator".into())
    }
}
built! { Action {
    /// Drawn as pressed.
    on(on: bool) "on" = on;
} }
impl Action {
    pub fn new(icon: &str, title: &str, run: impl Fn() -> Result<()> + 'static) -> Self {
        Action(json!({ "icon": icon, "title": title, "run": click(run) }))
    }
}

// window.md

fn plain_draw(run: impl Fn() -> View + 'static) -> Value {
    draw(move |_| Ok(run()))
}
impl Window {
    pub fn header(&self, part: &str, shown: bool) -> Off {
        or_log(self.off("header", vec![json!({ part: shown })]))
    }
    pub fn replace_header(&self, draw: impl Fn() -> View + 'static) -> Off {
        or_log(self.off("replaceHeader", vec![plain_draw(draw)]))
    }
    pub fn title(&self, text: &str) -> Off {
        or_log(self.off("title", vec![to(text)]))
    }
    pub fn maximize(&self, on: bool) {
        self.tells("maximize", vec![to(on)]);
    }
    pub fn fullscreen(&self, on: bool) {
        self.tells("fullscreen", vec![to(on)]);
    }
    pub fn focused(&self) -> bool {
        or_log(self.ask("focused.get", vec![]))
    }
    pub fn open_outside(&self, address: &str) -> Result<()> {
        self.does("openOutside", vec![to(address)])
    }
}
impl RailApi {
    pub fn side(&self) -> String {
        or_log(self.ask("side.get", vec![]))
    }
    pub fn set_side(&self, side: &str) -> Result<()> {
        self.does("side.set", vec![to(side)])
    }
    pub fn add(&self, id: &str, title: &str, icon: &str, run: impl Fn() -> Result<()> + 'static) -> Off {
        or_log(self.off("add", vec![json!({ "id": id, "title": title, "icon": icon, "run": click(run) })]))
    }
    pub fn badge(&self, id: &str, badge: Option<u32>) {
        self.tells("badge", [Some(to(id)), badge.map(to)].into_iter().flatten().collect());
    }
    pub fn hide(&self, id: &str) -> Off {
        or_log(self.off("hide", vec![to(id)]))
    }
    pub fn replace(&self, draw: impl Fn() -> View + 'static) -> Off {
        or_log(self.off("replace", vec![plain_draw(draw)]))
    }
}
plain! { struct SavedView { id: String, name: String, icon: String, everywhere: bool, } }
/// To keep and put back.
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
#[serde(transparent)]
pub struct Layout(pub Value);
impl Views {
    pub fn list(&self) -> Vec<SavedView> {
        or_log(self.ask("list", vec![]))
    }
    pub fn current(&self) -> Option<SavedView> {
        or_log(self.ask("current", vec![]))
    }
    pub fn show(&self, id: &str) -> Result<()> {
        self.does("show", vec![to(id)])
    }
    pub fn save(&self, name: &str) -> Result<SavedView> {
        self.ask("save", vec![to(name)])
    }
    pub fn remove(&self, id: &str) -> Result<()> {
        self.does("remove", vec![to(id)])
    }
    pub fn layout(&self) -> Layout {
        or_log(self.ask("layout", vec![]))
    }
    pub fn set_layout(&self, layout: Layout) -> Result<()> {
        self.does("setLayout", vec![to(layout)])
    }
}
impl Clipboard {
    pub fn read(&self) -> Result<String> {
        self.ask("read", vec![])
    }
    pub fn write(&self, text: &str) -> Result<()> {
        self.does("write", vec![to(text)])
    }
}

// dialogs.md

impl Dialogs {
    pub fn toast(&self, text: &str, tone: Tone) {
        self.tells("toast", vec![to(text), json!({ "tone": tone })]);
    }
    pub fn confirm(&self, title: &str, text: &str, ok: &str) -> Result<bool> {
        self.ask("confirm", vec![json!({ "title": title, "text": text, "ok": ok })])
    }
    pub fn prompt(&self, title: &str, first: &str) -> Result<Option<String>> {
        self.ask("prompt", vec![json!({ "title": title, "first": first })])
    }
    /// The place of the one picked.
    pub fn pick(&self, title: &str, items: &[&str]) -> Result<Option<usize>> {
        call("dialogs.$pick", vec![to(title), to(items)]).and_then(from)
    }
    pub fn open_file(&self, title: &str, types: &[&str]) -> Result<Vec<String>> {
        self.ask("openFile", vec![json!({ "title": title, "types": types })])
    }
    pub fn open_folder(&self, title: &str) -> Result<Option<String>> {
        let found: Vec<String> = self.ask("openFile", vec![json!({ "title": title, "folder": true })])?;
        Ok(found.into_iter().next())
    }
    pub fn save_file(&self, title: &str, name: &str) -> Result<Option<String>> {
        self.ask("saveFile", vec![json!({ "title": title, "name": name })])
    }
    /// `draw` gets what closes it.
    pub fn show(&self, title: &str, run: impl Fn(Close) -> View + 'static) -> Result<Option<Value>> {
        self.ask("show", vec![draw(move |mut input| Ok(run(next(&mut input)?))), json!({ "title": title })])
    }
}
impl Close {
    pub fn with(&self, result: impl Serialize) -> Result<()> {
        self.does("", vec![to(result)])
    }
}
impl Jobs {
    /// Runs a job of this plugin beside it, so panels keep working. See `#[brisa_api::job]` in rules.md.
    pub fn start(&self, title: &str, job: &str, input: impl Serialize) -> Result<JobRef> {
        call("jobs.$start", vec![to(title), to(job), to(input)]).and_then(from)
    }
}
impl JobRef {
    pub fn on_end(self, run: impl Fn(Result<Value>) -> Result<()> + 'static) -> Off {
        self.off("onEnd", vec![func(move |mut input| {
            let (value, error): (Value, Option<crate::Error>) = (next(&mut input)?, next(&mut input)?);
            run(error.map_or(Ok(value), Err))
        })])
    }
    pub fn stop(&self) {
        or_log(self.does("stop", vec![]));
    }
}
/// The job that runs now.
#[derive(Clone, Debug)]
pub struct Job(());
impl Job {
    pub(crate) fn here() -> Self {
        Job(())
    }
    pub fn progress(&self, part: f64, text: &str) {
        tell(json!({ "progress": [part, text] }));
    }
    /// True once someone pressed Stop.
    pub fn stopped(&self) -> bool {
        or_log(call("$stopped", vec![]).and_then(from))
    }
}

// theme.md

impl Theme {
    pub fn dark(&self) -> bool {
        or_log(self.ask::<Value>("current.get", vec![]))["dark"] == true
    }
    pub fn on_change(&self, run: impl Fn(String) -> Result<()> + 'static) -> Off {
        or_log(self.off("current.onChange", vec![hear(move |now: Value| run(now["id"].as_str().unwrap_or_default().into()))]))
    }
    pub fn add(&self, id: &str, name: &str, base: &str, colors: &[(&str, &str)]) -> Result<Off> {
        self.off("add", vec![json!({ "id": id, "name": name, "base": base, "colors": map(colors) })])
    }
    pub fn add_scheme(&self, id: &str, scheme: Value) -> Result<Off> {
        self.off("addScheme", vec![to(id), scheme])
    }
    pub fn add_icons(&self, icons: &[(&str, &str)]) -> Off {
        or_log(self.off("addIcons", vec![to(map(icons))]))
    }
    pub fn css(&self, css: &str) -> Off {
        or_log(self.off("css", vec![to(css)]))
    }
    pub fn color(&self, name: &str) -> String {
        or_log(self.ask("color", vec![to(name)]))
    }
}
fn map<'a>(pairs: &[(&'a str, &'a str)]) -> BTreeMap<&'a str, &'a str> {
    pairs.iter().copied().collect()
}

// editor.md

plain! {
    struct Position { line: u32, column: u32, }
    struct Range { from: Position, to: Position, }
    struct TextEdit {
        #[serde(flatten)]
        range: Range,
        text: String,
    }
}
impl Editors {
    pub fn active(&self) -> Option<OpenFile> {
        or_log(self.ask("active", vec![]))
    }
    pub fn all(&self) -> Vec<OpenFile> {
        or_log(self.ask("all", vec![]))
    }
    pub fn open(&self, path: &str, at: Option<Position>) -> Result<OpenFile> {
        self.ask("open", [Some(to(path)), at.map(to)].into_iter().flatten().collect())
    }
    pub fn open_text(&self, title: &str, text: &str, language: &str) -> Result<OpenFile> {
        self.ask("openText", vec![to(title), to(text), to(language)])
    }
    pub fn open_diff(&self, title: &str, before: &str, after: &str) -> Result<()> {
        self.does("openDiff", vec![to(title), to(before), to(after)])
    }
    pub fn on_open(&self, run: impl Fn(OpenFile) -> Result<()> + 'static) -> Off {
        or_log(self.off("onOpen", vec![hear(run)]))
    }
    pub fn on_close(&self, run: impl Fn(String) -> Result<()> + 'static) -> Off {
        or_log(self.off("onClose", vec![hear(run)]))
    }
    pub fn on_active(&self, run: impl Fn(Option<OpenFile>) -> Result<()> + 'static) -> Off {
        or_log(self.off("onActive", vec![hear(run)]))
    }
    pub fn on_change(&self, run: impl Fn(OpenFile, Vec<TextEdit>) -> Result<()> + 'static) -> Off {
        or_log(self.off("onChange", vec![func(move |mut input| run(next(&mut input)?, next(&mut input)?))]))
    }
    pub fn on_select(&self, run: impl Fn(OpenFile) -> Result<()> + 'static) -> Off {
        or_log(self.off("onSelect", vec![hear(run)]))
    }
    pub fn marks(&self, marks: impl Fn(&OpenFile) -> Vec<Mark> + 'static) -> Off {
        or_log(self.off("marks", vec![quick(move |mut input| Ok(marks(&next(&mut input)?)))]))
    }
}
impl OpenFile {
    pub fn path(&self) -> String {
        or_log(self.ask("path", vec![]))
    }
    pub fn language(&self) -> String {
        or_log(self.ask("language", vec![]))
    }
    pub fn dirty(&self) -> bool {
        or_log(self.ask("dirty", vec![]))
    }
    pub fn cursor(&self) -> Position {
        or_log(self.ask("cursor", vec![]))
    }
    pub fn selections(&self) -> Vec<Range> {
        or_log(self.ask("selections", vec![]))
    }
    pub fn line_count(&self) -> u32 {
        or_log(self.ask("lineCount", vec![]))
    }
    pub fn text(&self) -> String {
        or_log(self.ask("text", vec![]))
    }
    pub fn text_in(&self, range: Range) -> String {
        or_log(self.ask("text", vec![to(range)]))
    }
    pub fn line(&self, number: u32) -> String {
        or_log(self.ask("line", vec![to(number)]))
    }
    pub fn edit(&self, edits: Vec<TextEdit>) -> Result<()> {
        self.does("edit", vec![to(edits)])
    }
    pub fn insert(&self, text: &str) -> Result<()> {
        self.does("insert", vec![to(text)])
    }
    pub fn select(&self, ranges: Vec<Range>) {
        or_log(self.does("select", ranges.into_iter().map(to).collect()));
    }
    pub fn scroll_to(&self, at: Position) {
        or_log(self.does("scrollTo", vec![to(at)]));
    }
    pub fn save(&self) -> Result<()> {
        self.does("save", vec![])
    }
    pub fn format(&self) -> Result<()> {
        self.does("format", vec![])
    }
    pub fn close(&self) -> Result<()> {
        self.does("close", vec![])
    }
}
words! { Underline { Line, Wave, Dots } }
built! { Mark {
    gutter(icon: &str) "gutter" = icon;
    tone(tone: Tone) "tone" = tone;
    underline(kind: Underline) "underline" = kind;
    after(text: &str) "after" = text;
    above(run: impl Fn() -> View + 'static) "above" = plain_draw(run);
    hover(markdown: &str) "hover" = markdown;
    on_click(run: impl Fn() -> Result<()> + 'static) "onClick" = click(run);
} }
impl Mark {
    pub fn line(line: u32) -> Self {
        Mark(json!({ "line": line }))
    }
    pub fn range(range: Range) -> Self {
        Mark(json!({ "range": range }))
    }
}

// completion.md, languages.md, problems.md

plain! {
    struct Completion {
        label: String,
        insert: Option<String>,
        detail: Option<String>,
        docs: Option<String>,
        kind: Option<String>,
        score: i32,
        also: Vec<TextEdit>,
    }
    struct FilePlace { path: String, range: Range, }
    struct Fix { title: String, #[serde(with = "by_path")] edits: Vec<(String, TextEdit)>, }
    struct Problem {
        range: Range,
        message: String,
        kind: ProblemKind,
        code: Option<String>,
        link: Option<String>,
        fixes: Vec<Fix>,
    }
    struct Language {
        id: String,
        name: String,
        files: Vec<String>,
        icon: Option<String>,
        line_comment: Option<String>,
        block_comment: Option<(String, String)>,
        panel: Option<String>,
    }
}
words! { ProblemKind { Error, Warning, Hint } }
/// Edits of several files are an object by path in TypeScript.
mod by_path {
    use super::TextEdit;
    use serde::{Deserialize, Deserializer, Serialize, Serializer};
    use std::collections::BTreeMap;
    pub fn serialize<S: Serializer>(edits: &[(String, TextEdit)], to: S) -> Result<S::Ok, S::Error> {
        let mut all: BTreeMap<&str, Vec<&TextEdit>> = BTreeMap::new();
        for (path, edit) in edits {
            all.entry(path).or_default().push(edit);
        }
        all.serialize(to)
    }
    pub fn deserialize<'de, D: Deserializer<'de>>(from: D) -> Result<Vec<(String, TextEdit)>, D::Error> {
        let all = BTreeMap::<String, Vec<TextEdit>>::deserialize(from)?;
        Ok(all.into_iter().flat_map(|(path, edits)| edits.into_iter().map(move |edit| (path.clone(), edit))).collect())
    }
}
built! { Provider {
    complete(run: impl Fn(&OpenFile, Position) -> Result<Vec<Completion>> + 'static) "complete" = func(move |mut input| run(&next(&mut input)?, next(&mut input)?).map(trim));
    triggers(characters: &[&str]) "triggers" = characters;
    hover(run: impl Fn(&OpenFile, Position) -> Result<Option<String>> + 'static) "hover" = func(move |mut input| run(&next(&mut input)?, next(&mut input)?));
    definition(run: impl Fn(&OpenFile, Position) -> Result<Vec<FilePlace>> + 'static) "definition" = func(move |mut input| run(&next(&mut input)?, next(&mut input)?));
} }
impl Provider {
    #[allow(clippy::new_without_default)]
    pub fn new() -> Self {
        Provider(json!({}))
    }
}
impl Languages {
    pub fn add(&self, language: Language) -> Result<Off> {
        let Language { id, name, files, icon, line_comment, block_comment, panel } = language;
        self.off("add", vec![trim(json!({ "id": id, "name": name, "files": files, "icon": icon, "comments": { "line": line_comment, "block": block_comment }, "panel": panel }))])
    }
    pub fn of(&self, path: &str) -> Option<String> {
        or_log(self.ask("of", vec![to(path)]))
    }
    pub fn formatter(&self, languages: &[&str], format: impl Fn(String, &str) -> Result<String> + 'static) -> Off {
        or_log(self.off("formatter", vec![to(languages), func(move |mut input| format(next(&mut input)?, &next::<String>(&mut input)?))]))
    }
    pub fn provide(&self, languages: &[&str], provider: Provider) -> Off {
        or_log(self.off("provide", vec![to(languages), to(provider)]))
    }
}
impl Problems {
    pub fn check(&self, languages: &[&str], check: impl Fn(&OpenFile) -> Result<Vec<Problem>> + 'static) -> Off {
        or_log(self.off("check", vec![to(languages), func(move |mut input| check(&next(&mut input)?).map(trim))]))
    }
    /// `job` is a job of this plugin that gives the problems by path.
    pub fn scan(&self, name: &str, job: &str) -> Off {
        or_log(call("problems.$scan", vec![to(name), to(job)]).and_then(Off::of))
    }
    pub fn list(&self, path: Option<&str>) -> Vec<(String, Problem)> {
        #[derive(Deserialize)]
        struct At {
            path: String,
            #[serde(flatten)]
            problem: Problem,
        }
        let all: Vec<At> = or_log(self.ask("list", path.map(to).into_iter().collect()));
        all.into_iter().map(|it| (it.path, it.problem)).collect()
    }
    pub fn on_change(&self, run: impl Fn() -> Result<()> + 'static) -> Off {
        or_log(self.off("onChange", vec![click(run)]))
    }
}
built! { SearchResult {
    hint(hint: &str) "hint" = hint;
    icon(icon: &str) "icon" = icon;
} }
impl SearchResult {
    pub fn new(label: &str, open: impl Fn() -> Result<()> + 'static) -> Self {
        SearchResult(json!({ "label": label, "open": click(open) }))
    }
}
impl Search {
    pub fn add(&self, id: &str, title: &str, find: impl Fn(&str) -> Result<Vec<SearchResult>> + 'static) -> Off {
        or_log(self.off("add", vec![json!({ "id": id, "title": title, "find": func(move |mut input| find(&next::<String>(&mut input)?)) })]))
    }
    pub fn open(&self, tab: Option<&str>, text: &str) {
        self.tells("open", vec![trim(json!({ "tab": tab, "text": text }))]);
    }
}

// project.md

plain! {
    struct Toolchain { deno: Option<String>, node: Option<String>, typescript: Option<String>, prettier: Option<String>, }
    struct ProjectInfo { name: String, folder: String, }
    struct NewProject { name: String, folder: Option<String>, template: Option<String>, temporary: bool, }
}
impl Project {
    pub fn name(&self) -> String {
        or_log(self.ask("name", vec![]))
    }
    pub fn folder(&self) -> String {
        or_log(self.ask("folder", vec![]))
    }
    pub fn temporary(&self) -> bool {
        or_log(self.ask("temporary", vec![]))
    }
    pub fn shown(&self) -> bool {
        or_log(self.ask("shown.get", vec![]))
    }
    pub fn config<T: DeserializeOwned>(&self) -> Result<Option<T>> {
        self.ask("config", vec![])
    }
    pub fn set_config(&self, config: impl Serialize) -> Result<()> {
        self.does("setConfig", vec![to(config)])
    }
    pub fn toolchain(&self) -> Result<Toolchain> {
        self.ask("toolchain", vec![])
    }
    pub fn trusted(&self) -> bool {
        or_log(self.ask("trusted.get", vec![]))
    }
}
impl Projects {
    pub fn open(&self) -> Vec<ProjectInfo> {
        or_log(self.ask("open", vec![]))
    }
    pub fn recent(&self) -> Vec<ProjectInfo> {
        or_log(self.ask("recent", vec![]))
    }
    pub fn show(&self, folder: &str) -> Result<()> {
        self.does("show", vec![to(folder)])
    }
    pub fn close(&self, folder: &str) -> Result<()> {
        self.does("close", vec![to(folder)])
    }
    pub fn create(&self, project: NewProject) -> Result<String> {
        self.ask("create", vec![trim(project)])
    }
    pub fn clone_from(&self, address: &str, folder: Option<&str>) -> Result<String> {
        self.ask("clone", [Some(to(address)), folder.map(to)].into_iter().flatten().collect())
    }
}

// files.md

plain! {
    struct FileInfo { path: String, folder: bool, size: u64, changed: u64, ignored: bool, }
    struct Found { path: String, line: u32, column: u32, text: String, }
    struct FindOptions { regex: bool, case: bool, word: bool, #[serde(rename = "in")] within: String, limit: u32, }
}
built! { ListOptions {
    ignored(on: bool) "ignored" = on;
    limit(limit: u32) "limit" = limit;
} }
impl Default for ListOptions {
    fn default() -> Self {
        ListOptions(json!({}))
    }
}
impl Files {
    /// Straight from the disk, so also what is big comes fast.
    pub fn read_text(&self, path: &str) -> Result<String> {
        String::from_utf8(self.read_bytes(path)?).map_err(|_| crate::Error::failed(format!("{path} is no text")))
    }
    pub fn read_bytes(&self, path: &str) -> Result<Vec<u8>> {
        self.ask::<Bytes>("readBytes", vec![to(path)]).map(|it| it.0)
    }
    pub fn write(&self, path: &str, data: impl AsRef<[u8]>) -> Result<()> {
        let data = data.as_ref();
        let data = std::str::from_utf8(data).map_or_else(|_| to(Bytes(data.to_vec())), to);
        self.does("write", vec![to(path), data])
    }
    pub fn current(&self, path: &str) -> Result<String> {
        self.ask("current", vec![to(path)])
    }
    pub fn exists(&self, path: &str) -> bool {
        or_log(self.ask("exists", vec![to(path)]))
    }
    pub fn info(&self, path: &str) -> Result<FileInfo> {
        self.ask("info", vec![to(path)])
    }
    pub fn list(&self, pattern: &str, options: ListOptions) -> Result<Vec<FileInfo>> {
        self.ask("list", vec![to(pattern), to(options)])
    }
    pub fn folder(&self, path: &str) -> Result<Vec<FileInfo>> {
        self.ask("folder", vec![to(path)])
    }
    pub fn make_folder(&self, path: &str) -> Result<()> {
        self.does("makeFolder", vec![to(path)])
    }
    pub fn rename(&self, from: &str, to_path: &str) -> Result<()> {
        self.does("rename", vec![to(from), to(to_path)])
    }
    pub fn copy(&self, from: &str, to_path: &str) -> Result<()> {
        self.does("copy", vec![to(from), to(to_path)])
    }
    pub fn trash(&self, path: &str) -> Result<()> {
        self.does("trash", vec![to(path)])
    }
    pub fn reveal(&self, path: &str) -> Result<()> {
        self.does("reveal", vec![to(path)])
    }
    pub fn on_change(&self, run: impl Fn(Vec<String>) -> Result<()> + 'static) -> Off {
        or_log(self.off("onChange", vec![hear(run)]))
    }
    pub fn find(&self, text: &str, options: FindOptions) -> Result<Vec<Found>> {
        let mut options = to(options);
        let all = options.as_object_mut().unwrap();
        all.retain(|_, it| *it != 0 && *it != "");
        self.ask("find", vec![to(text), options])
    }
    pub fn open_with(&self, pattern: &str, panel: &str) -> Off {
        or_log(self.off("openWith", vec![to(pattern), to(panel)]))
    }
}

// git.md

plain! {
    struct GitStatus {
        branch: String,
        commit: String,
        upstream: Option<String>,
        ahead: u32,
        behind: u32,
        doing: Option<String>,
        changes: Vec<GitChange>,
    }
    struct GitChange { path: String, kind: String, staged: bool, }
    struct Commit {
        id: String,
        subject: String,
        message: String,
        author: String,
        email: String,
        time: u64,
        parents: Vec<String>,
        refs: Vec<String>,
    }
    struct Branch { name: String, remote: Option<String>, current: bool, upstream: Option<String>, }
    struct NewCommit { message: String, paths: Vec<String>, amend: bool, }
    struct PushOptions { branch: Option<String>, force: bool, }
}
impl Git {
    pub fn status(&self) -> Result<GitStatus> {
        self.ask("status", vec![])
    }
    pub fn diff(&self, path: &str) -> Result<String> {
        self.ask("diff", vec![to(path)])
    }
    pub fn diff_between(&self, path: &str, from: &str, to_commit: &str) -> Result<String> {
        self.ask("diff", vec![to(path), json!({ "from": from, "to": to_commit })])
    }
    pub fn show(&self, path: &str, commit: &str) -> Result<String> {
        self.ask("show", vec![to(path), to(commit)])
    }
    pub fn log(&self, limit: u32, path: Option<&str>) -> Result<Vec<Commit>> {
        self.ask("log", vec![trim(json!({ "limit": limit, "path": path }))])
    }
    pub fn blame(&self, path: &str) -> Result<Vec<(u32, Commit)>> {
        #[derive(Deserialize)]
        struct Line {
            line: u32,
            commit: Commit,
        }
        let all: Vec<Line> = self.ask("blame", vec![to(path)])?;
        Ok(all.into_iter().map(|it| (it.line, it.commit)).collect())
    }
    pub fn branches(&self) -> Result<Vec<Branch>> {
        self.ask("branches", vec![])
    }
    pub fn stage(&self, paths: &[&str], on: bool) -> Result<()> {
        self.does("stage", vec![to(paths), to(on)])
    }
    pub fn commit(&self, commit: NewCommit) -> Result<String> {
        self.ask("commit", vec![to(commit)])
    }
    pub fn checkout(&self, branch: &str, create: bool) -> Result<()> {
        self.does("checkout", vec![to(branch), json!({ "create": create })])
    }
    pub fn fetch(&self) -> Result<()> {
        self.does("fetch", vec![])
    }
    pub fn pull(&self) -> Result<()> {
        self.does("pull", vec![])
    }
    pub fn push(&self, options: PushOptions) -> Result<()> {
        self.does("push", vec![trim(options)])
    }
    pub fn merge(&self, branch: &str) -> Result<()> {
        self.does("merge", vec![to(branch)])
    }
    pub fn stash(&self, pop: bool) -> Result<()> {
        self.does("stash", vec![to(if pop { "pop" } else { "push" })])
    }
    pub fn run(&self, args: &[&str]) -> Result<String> {
        self.ask("run", args.iter().map(to).collect())
    }
    pub fn on_change(&self, run: impl Fn(GitStatus) -> Result<()> + 'static) -> Off {
        or_log(self.off("onChange", vec![hear(run)]))
    }
}

// run.md

#[derive(Clone, Debug, Default, PartialEq)]
pub struct RunOptions {
    pub cwd: Option<String>,
    pub env: Vec<(String, String)>,
    pub input: Option<String>,
    /// In seconds.
    pub timeout: Option<u64>,
}
impl RunOptions {
    fn sent(self) -> Value {
        let env: BTreeMap<_, _> = self.env.into_iter().collect();
        trim(json!({ "cwd": self.cwd, "env": env, "input": self.input, "timeout": self.timeout }))
    }
}
plain! {
    struct Output { code: i32, out: String, error: String, }
    struct Task { name: String, command: String, cwd: String, about: Option<String>, }
}
impl Process {
    pub fn run(&self, program: &str, args: &[&str], options: RunOptions) -> Result<Output> {
        self.ask("run", vec![to(program), to(args), options.sent()])
    }
    pub fn start(&self, program: &str, args: &[&str], options: RunOptions) -> Result<Child> {
        self.ask("start", vec![to(program), to(args), options.sent()])
    }
    pub fn find(&self, program: &str) -> Option<String> {
        or_log(self.ask("find", vec![to(program)]))
    }
}
impl Child {
    pub fn write(&self, text: &str) -> Result<()> {
        self.does("write", vec![to(text)])
    }
    pub fn on_out(&self, run: impl Fn(String) -> Result<()> + 'static) -> Off {
        self.off("onOut", vec![hear(run)])
    }
    pub fn on_error(&self, run: impl Fn(String) -> Result<()> + 'static) -> Off {
        self.off("onError", vec![hear(run)])
    }
    pub fn on_end(&self, run: impl Fn(i32) -> Result<()> + 'static) -> Off {
        self.off("$ended", vec![hear(run)])
    }
    pub fn stop(&self) {
        or_log(self.does("stop", vec![]));
    }
}
impl Terminals {
    pub fn open(&self, title: &str, command: Option<&str>) -> Result<TerminalRef> {
        self.ask("open", vec![trim(json!({ "title": title, "command": command }))])
    }
    pub fn all(&self) -> Vec<TerminalRef> {
        or_log(self.ask("all", vec![]))
    }
}
impl TerminalRef {
    pub fn id(&self) -> String {
        or_log(self.ask("id", vec![]))
    }
    pub fn write(&self, text: &str) {
        or_log(self.does("write", vec![to(text)]));
    }
    pub fn on_out(&self, run: impl Fn(String) -> Result<()> + 'static) -> Off {
        self.off("onOut", vec![hear(run)])
    }
    pub fn close(&self) {
        or_log(self.does("close", vec![]));
    }
}
impl Tasks {
    pub fn list(&self) -> Result<Vec<Task>> {
        self.ask("list", vec![])
    }
    pub fn run(&self, task: &Task) -> Result<()> {
        self.does("run", vec![trim(task)])
    }
    pub fn provide(&self, name: &str, files: &[&str], tasks: impl Fn(&str, &str) -> Vec<Task> + 'static) -> Off {
        let tasks = quick(move |mut input| Ok(trim(tasks(&next::<String>(&mut input)?, &next::<String>(&mut input)?))));
        or_log(self.off("provide", vec![json!({ "name": name, "files": files, "tasks": tasks })]))
    }
}

// net.md

#[derive(Clone, Debug, Default, PartialEq)]
pub struct Request {
    pub method: String,
    pub url: String,
    pub headers: Vec<(String, String)>,
    pub body: Vec<u8>,
}
#[derive(Clone, Debug, Default, PartialEq)]
pub struct Response {
    pub status: u16,
    pub headers: Vec<(String, String)>,
    pub body: Vec<u8>,
}
impl Response {
    pub fn text(&self) -> String {
        String::from_utf8_lossy(&self.body).into_owned()
    }
    pub fn json<T: DeserializeOwned>(&self) -> Result<T> {
        serde_json::from_slice(&self.body).map_err(Into::into)
    }
}
plain! { struct Port { port: u16, program: String, } }
impl Net {
    pub fn get(&self, url: &str) -> Result<Response> {
        self.fetch(Request { url: url.into(), ..Request::default() })
    }
    pub fn fetch(&self, request: Request) -> Result<Response> {
        #[derive(Deserialize)]
        struct Raw {
            status: u16,
            headers: Vec<(String, String)>,
            body: Bytes,
        }
        let Request { method, url, headers, body } = request;
        let mut init = json!({ "method": if method.is_empty() { "GET" } else { &method }, "headers": headers });
        if !body.is_empty() {
            init["body"] = to(Bytes(body));
        }
        let raw: Raw = call("net.$fetch", vec![to(url), init]).and_then(from)?;
        Ok(Response { status: raw.status, headers: raw.headers, body: raw.body.0 })
    }
    pub fn download(&self, url: &str, path: &str, sha256: Option<&str>) -> Result<()> {
        self.does("download", vec![to(url), to(path), trim(json!({ "sha256": sha256 }))])
    }
    pub fn ports(&self) -> Result<Vec<Port>> {
        self.ask("ports", vec![])
    }
}

// settings.md, storage.md

built! { Setting {
    about(text: &str) "about" = text;
    group(name: &str) "group" = name;
    unit(unit: &str) "unit" = unit;
} }
impl Setting {
    fn new(kind: &str, name: &str, label: &str, default: Value) -> Self {
        Setting(json!({ "name": name, "type": kind, "label": label, "about": "", "default": default }))
    }
    pub fn switch(name: &str, label: &str, default: bool) -> Self {
        Self::new("switch", name, label, to(default))
    }
    pub fn number(name: &str, label: &str, default: f64) -> Self {
        Self::new("number", name, label, to(default))
    }
    pub fn text(name: &str, label: &str, default: &str) -> Self {
        Self::new("text", name, label, to(default))
    }
    pub fn choice(name: &str, label: &str, default: &str, options: &[(&str, &str)]) -> Self {
        let mut it = Self::new("choice", name, label, to(default));
        it.0["options"] = to(map(options));
        it
    }
    pub fn color(name: &str, label: &str, default: &str) -> Self {
        Self::new("color", name, label, to(default))
    }
    pub fn list(name: &str, label: &str, default: &[&str]) -> Self {
        Self::new("list", name, label, to(default))
    }
    pub fn range(mut self, min: f64, max: f64) -> Self {
        self.0["min"] = to(min);
        self.0["max"] = to(max);
        self
    }
    pub fn secret(mut self) -> Self {
        self.0["secret"] = true.into();
        self
    }
}
impl Settings {
    /// Read it with `get`, by the name of the plugin and its own: `my-plugin.limit`.
    pub fn add(&self, setting: Setting) -> Result<Off> {
        call("settings.$add", vec![to(setting)]).and_then(Off::of)
    }
    pub fn get<T: DeserializeOwned>(&self, key: &str) -> Result<T> {
        self.ask("get", vec![to(key)])
    }
    pub fn set(&self, key: &str, value: impl Serialize) -> Result<()> {
        self.does("set", vec![to(key), to(value)])
    }
    pub fn on_change(&self, key: &str, run: impl Fn(Value) -> Result<()> + 'static) -> Off {
        or_log(self.off("onChange", vec![to(key), hear(run)]))
    }
    pub fn add_panel(&self, page: Option<&str>, draw: impl Fn() -> View + 'static) -> Off {
        or_log(self.off("addPanel", vec![plain_draw(draw), trim(json!({ "page": page }))]))
    }
    pub fn open(&self, page: Option<&str>) {
        self.tells("open", page.map(to).into_iter().collect());
    }
}
/// What a plugin keeps: for the project, for all of them, or on every computer.
#[derive(Clone, Copy, Debug)]
pub struct Store(&'static str);
impl Brisa {
    pub fn storage(&self) -> Store {
        Store("storage")
    }
    pub fn storage_everywhere(&self) -> Store {
        Store("storage.everywhere")
    }
    pub fn storage_synced(&self) -> Store {
        Store("storage.synced")
    }
}
impl Store {
    fn ask(&self, name: &str, with: Vec<Value>) -> Result<Value> {
        call(&format!("{}.{name}", self.0), with)
    }
    pub fn get<T: DeserializeOwned>(&self, key: &str) -> Option<T> {
        or_log(self.ask("get", vec![to(key)]).and_then(from))
    }
    pub fn set(&self, key: &str, value: impl Serialize) -> Result<()> {
        self.ask("set", vec![to(key), to(value)]).map(drop)
    }
    pub fn remove(&self, key: &str) {
        or_log(self.ask("remove", vec![to(key)]).map(drop));
    }
    pub fn keys(&self) -> Vec<String> {
        or_log(self.ask("keys", vec![]).and_then(from))
    }
    /// A state that is kept each time it changes.
    pub fn state<T: Clone + Serialize + DeserializeOwned + 'static>(&self, key: &str, first: T) -> State<T> {
        let state = State::new(self.get(key).unwrap_or(first));
        let (store, key) = (*self, key.to_owned());
        let _ = state.on_change(move |now| store.set(&key, now));
        state
    }
}
impl Secrets {
    pub fn get(&self, name: &str) -> Result<Option<String>> {
        self.ask("get", vec![to(name)])
    }
    pub fn set(&self, name: &str, value: &str) -> Result<()> {
        self.does("set", vec![to(name), to(value)])
    }
    pub fn remove(&self, name: &str) -> Result<()> {
        self.does("remove", vec![to(name)])
    }
}

// events.md

impl Events {
    pub fn on<T: DeserializeOwned>(&self, name: &str, run: impl Fn(T) -> Result<()> + 'static) -> Off {
        or_log(self.off("on", vec![to(name), hear(run)]))
    }
    pub fn emit(&self, name: &str, data: impl Serialize) {
        self.tells("emit", vec![to(name), to(data)]);
    }
    pub fn on_plugin<T: DeserializeOwned>(&self, name: &str, run: impl Fn(T) -> Result<()> + 'static) -> Off {
        or_log(self.off("onPlugin", vec![to(name), hear(run)]))
    }
}
impl Time {
    pub fn every(&self, seconds: f64, run: impl Fn() -> Result<()> + 'static) -> Off {
        or_log(self.off("every", vec![to(seconds), click(run)]))
    }
    pub fn after(&self, seconds: f64, run: impl FnOnce() -> Result<()> + 'static) -> Off {
        let run = std::cell::RefCell::new(Some(run));
        or_log(self.off("after", vec![to(seconds), click(move || run.take().map_or(Ok(()), |run| run()))]))
    }
}

// plugins.md

plain! { struct PluginInfo { id: String, name: String, version: String, on: bool, } }
impl Plugins {
    /// Calls something that another plugin offers.
    pub fn call<T: DeserializeOwned>(&self, id: &str, name: &str, input: impl Serialize) -> Result<T> {
        call("plugins.$call", vec![to(id), to(name), to(input)]).and_then(from)
    }
    pub fn offer<I: DeserializeOwned, O: Serialize>(&self, name: &str, run: impl Fn(I) -> Result<O> + 'static) -> Off {
        or_log(self.off("offer", vec![json!({ name: func(move |mut input| run(next(&mut input)?)) })]))
    }
    pub fn has(&self, id: &str) -> bool {
        self.list().iter().any(|it| it.on && it.id == id)
    }
    pub fn list(&self) -> Vec<PluginInfo> {
        or_log(self.ask("list", vec![]))
    }
    pub fn install(&self, id: &str) -> Result<bool> {
        self.ask("install", vec![to(id)])
    }
    pub fn on_change(&self, run: impl Fn() -> Result<()> + 'static) -> Off {
        or_log(self.off("onChange", vec![click(run)]))
    }
}
impl Permissions {
    /// Whether a permission is there, such as `has("run", Some("deno"))`.
    pub fn has(&self, name: &str, value: Option<&str>) -> bool {
        or_log(self.ask("has", [Some(to(name)), value.map(to)].into_iter().flatten().collect()))
    }
}

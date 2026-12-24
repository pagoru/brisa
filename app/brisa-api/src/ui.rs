//! What panels are drawn with: `docs/plugins/api/ui-rust.md`. Brisa draws it, so it only says what there is.
use std::fmt::Display;

use serde::{Deserialize, Serialize};
use serde_json::{Value, json};

use crate::host::{func, next, to};
use crate::{MenuItem, Result};

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Tone {
    #[default]
    Normal,
    Dim,
    Accent,
    Good,
    Warning,
    Bad,
}

/// A part of a panel: `is` says which, and the rest are its props in TypeScript.
#[derive(Clone, Debug, Serialize)]
#[serde(transparent)]
pub struct View(Value);

fn view(is: &str, props: Value) -> View {
    let mut it = json!({ "is": is });
    if let (Value::Object(all), Value::Object(props)) = (&mut it, props) {
        all.extend(props);
    }
    View(it)
}
fn when_clicked(run: impl Fn() -> Result<()> + 'static) -> Value {
    func(move |_| run())
}
fn when_changed<T: serde::de::DeserializeOwned>(run: impl Fn(T) -> Result<()> + 'static) -> Value {
    func(move |mut input| run(next(&mut input)?))
}

macro_rules! setters {
    ($($(#[$doc:meta])* $name:ident($value:ident: $type:ty) $key:literal = $what:expr;)*) => {
        $($(#[$doc])* pub fn $name(self, $value: $type) -> Self { self.with($key, to($what)) })*
    };
}
impl View {
    fn with(mut self, key: &str, value: Value) -> Self {
        self.0[key] = value;
        self
    }
    setters! {
        tone(tone: Tone) "tone" = tone;
        title(text: &str) "title" = text;
        icon(icon: &str) "icon" = icon;
        hint(text: impl Display) "hint" = text.to_string();
        /// At the right edge.
        end(text: impl Display) "end" = text.to_string();
        /// How far the bar behind a row goes, from 0 to 1.
        bar(part: f64) "bar" = part;
        depth(depth: u32) "depth" = depth;
        selected(on: bool) "selected" = on;
        disabled(on: bool) "disabled" = on;
        label(label: &str) "label" = label;
        placeholder(text: &str) "placeholder" = text;
        lines(count: u32) "lines" = count;
        error(text: &str) "error" = text;
        /// Keeps it the same one between draws, with its scroll and its text.
        key(key: &str) "key" = key;
        menu(items: Vec<MenuItem>) "menu" = items;
    }
    pub fn main(self) -> Self {
        self.with("main", true.into())
    }
    pub fn strong(self) -> Self {
        self.with("strong", true.into())
    }
    pub fn mono(self) -> Self {
        self.with("code", true.into())
    }
    pub fn secret(self) -> Self {
        self.with("secret", true.into())
    }
    pub fn on_click(self, run: impl Fn() -> Result<()> + 'static) -> Self {
        self.with("onClick", when_clicked(run))
    }
    /// Double-click or Enter.
    pub fn on_open(self, run: impl Fn() -> Result<()> + 'static) -> Self {
        self.with("onOpen", when_clicked(run))
    }
    pub fn on_enter(self, run: impl Fn() -> Result<()> + 'static) -> Self {
        self.with("onEnter", when_clicked(run))
    }
}

fn pairs(options: &[(&str, &str)]) -> Value {
    to(options)
}

pub fn text(text: impl Display) -> View {
    view("text", json!({ "text": text.to_string() }))
}
pub fn list(rows: impl IntoIterator<Item = View>) -> View {
    view("list", json!({ "in": rows.into_iter().collect::<Vec<_>>() }))
}
pub fn row(label: impl Display) -> View {
    view("row", json!({ "text": label.to_string() }))
}
/// `under` gives what is inside, or `None` for a leaf.
pub fn tree<T: Clone + 'static>(items: Vec<T>, id: impl Fn(&T) -> String + 'static, under: impl Fn(&T) -> Option<Vec<T>> + 'static, row: impl Fn(&T) -> View + 'static) -> View {
    struct Shape<'a, T> {
        id: &'a dyn Fn(&T) -> String,
        under: &'a dyn Fn(&T) -> Option<Vec<T>>,
        row: &'a dyn Fn(&T) -> View,
    }
    fn branch<T>(items: Vec<T>, shape: &Shape<T>) -> Vec<Value> {
        let one = |it: T| json!({ "id": (shape.id)(&it), "row": (shape.row)(&it), "under": (shape.under)(&it).map(|inside| branch(inside, shape)) });
        items.into_iter().map(one).collect()
    }
    view("tree", json!({ "items": branch(items, &Shape { id: &id, under: &under, row: &row }) }))
}
pub fn table(columns: &[&str], rows: Vec<Vec<View>>) -> View {
    view("table", json!({ "columns": columns, "rows": rows }))
}
pub fn button(label: &str, run: impl Fn() -> Result<()> + 'static) -> View {
    view("button", json!({ "text": label, "onClick": when_clicked(run) }))
}
pub fn field(value: &str, on_change: impl Fn(String) -> Result<()> + 'static) -> View {
    view("field", json!({ "value": value, "onChange": when_changed(on_change) }))
}
pub fn select(value: &str, options: &[(&str, &str)], on_change: impl Fn(String) -> Result<()> + 'static) -> View {
    view("select", json!({ "value": value, "options": pairs(options), "onChange": when_changed(on_change) }))
}
pub fn segmented(value: &str, options: &[(&str, &str)], on_change: impl Fn(String) -> Result<()> + 'static) -> View {
    view("segmented", json!({ "value": value, "options": pairs(options), "onChange": when_changed(on_change) }))
}
pub fn switch(label: &str, on: bool, on_change: impl Fn(bool) -> Result<()> + 'static) -> View {
    view("switch", json!({ "label": label, "on": on, "onChange": when_changed(on_change) }))
}
pub fn tabs(tabs: Vec<(&str, View)>) -> View {
    view("tabs", json!({ "tabs": tabs }))
}
pub fn split(first: View, second: Option<View>) -> View {
    view("split", json!({ "first": first, "second": second }))
}
pub fn toolbar(items: Vec<View>) -> View {
    view("toolbar", json!({ "in": items }))
}
pub fn section(label: &str, inside: Vec<View>) -> View {
    view("section", json!({ "label": label, "in": inside }))
}
/// One under the other.
pub fn column(items: Vec<View>) -> View {
    view("column", json!({ "in": items }))
}
pub fn notice(text: &str) -> View {
    view("notice", json!({ "text": text }))
}
pub fn empty(text: &str) -> View {
    view("empty", json!({ "text": text }))
}
pub fn loading(text: &str) -> View {
    view("loading", json!({ "text": text }))
}
pub fn code(text: &str, language: &str) -> View {
    view("code", json!({ "text": text, "language": language }))
}
pub fn markdown(text: &str) -> View {
    view("markdown", json!({ "text": text }))
}
pub fn image(path: &str) -> View {
    view("image", json!({ "path": path }))
}
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum ChartKind {
    #[default]
    Line,
    Bars,
}
pub fn chart(kind: ChartKind, series: Vec<(&str, Vec<f64>)>) -> View {
    view("chart", json!({ "kind": kind, "series": series }))
}
/// The slot of a panel of yours: see slots.md.
pub fn slot(name: &str, data: Value) -> View {
    view("slot", json!({ "name": name, "data": data }))
}
/// 1536 as "1.5 KB".
pub fn bytes(size: u64) -> String {
    let (mut size, mut unit) = (size as f64, 0);
    while size >= 1024.0 && unit < 4 {
        size /= 1024.0;
        unit += 1;
    }
    let unit = ["B", "KB", "MB", "GB", "TB"][unit];
    if unit == "B" || size >= 100.0 { format!("{size:.0} {unit}") } else { format!("{size:.1} {unit}") }
}
/// A time, in milliseconds since 1970, as "3 minutes ago".
pub fn ago(time: u64) -> String {
    let now = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map_or(0, |it| it.as_millis() as u64);
    let seconds = now.saturating_sub(time) / 1000;
    let units = [(31_536_000, "year"), (2_592_000, "month"), (86_400, "day"), (3600, "hour"), (60, "minute")];
    let Some((size, unit)) = units.into_iter().find(|(size, _)| seconds >= *size) else {
        return "just now".into();
    };
    let count = seconds / size;
    format!("{count} {unit}{} ago", if count == 1 { "" } else { "s" })
}

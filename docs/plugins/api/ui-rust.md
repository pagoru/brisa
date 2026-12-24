# Components in Rust

The same ones as in [ui.md](ui.md). Each function gives a `View`, and the rest is added to it.

```rust api ui
pub fn text(text: impl std::fmt::Display) -> View;
pub fn list(rows: impl IntoIterator<Item = View>) -> View;
pub fn row(label: impl std::fmt::Display) -> View;
/// `under` gives what is inside, or `None` for a leaf.
pub fn tree<T: Clone + 'static>(items: Vec<T>, id: impl Fn(&T) -> String + 'static, under: impl Fn(&T) -> Option<Vec<T>> + 'static, row: impl Fn(&T) -> View + 'static) -> View;
pub fn table(columns: &[&str], rows: Vec<Vec<View>>) -> View;
pub fn button(label: &str, run: impl Fn() -> Result<()> + 'static) -> View;
pub fn field(value: &str, on_change: impl Fn(String) -> Result<()> + 'static) -> View;
pub fn select(value: &str, options: &[(&str, &str)], on_change: impl Fn(String) -> Result<()> + 'static) -> View;
pub fn segmented(value: &str, options: &[(&str, &str)], on_change: impl Fn(String) -> Result<()> + 'static) -> View;
pub fn switch(label: &str, on: bool, on_change: impl Fn(bool) -> Result<()> + 'static) -> View;
pub fn tabs(tabs: Vec<(&str, View)>) -> View;
pub fn split(first: View, second: Option<View>) -> View;
pub fn toolbar(items: Vec<View>) -> View;
pub fn section(label: &str, inside: Vec<View>) -> View;
/// One under the other.
pub fn column(items: Vec<View>) -> View;
pub fn notice(text: &str) -> View;
pub fn empty(text: &str) -> View;
pub fn loading(text: &str) -> View;
pub fn code(text: &str, language: &str) -> View;
pub fn markdown(text: &str) -> View;
pub fn image(path: &str) -> View;
pub fn chart(kind: ChartKind, series: Vec<(&str, Vec<f64>)>) -> View;
/// The slot of a panel of yours: see slots.md.
pub fn slot(name: &str, data: Value) -> View;
pub fn bytes(size: u64) -> String;
pub fn ago(time: u64) -> String;
pub enum ChartKind { Line, Bars }
```

```rust api
impl View {
    pub fn tone(self, tone: Tone) -> Self;
    pub fn title(self, text: &str) -> Self;
    pub fn icon(self, icon: &str) -> Self;
    pub fn hint(self, text: impl std::fmt::Display) -> Self;
    /// At the right edge.
    pub fn end(self, text: impl std::fmt::Display) -> Self;
    /// How far the bar behind a row goes, from 0 to 1.
    pub fn bar(self, part: f64) -> Self;
    pub fn depth(self, depth: u32) -> Self;
    pub fn selected(self, on: bool) -> Self;
    pub fn disabled(self, on: bool) -> Self;
    pub fn main(self) -> Self;
    pub fn strong(self) -> Self;
    pub fn mono(self) -> Self;
    pub fn label(self, label: &str) -> Self;
    pub fn placeholder(self, text: &str) -> Self;
    pub fn lines(self, count: u32) -> Self;
    pub fn secret(self) -> Self;
    pub fn error(self, text: &str) -> Self;
    /// Keeps it the same one between draws, with its scroll and its text.
    pub fn key(self, key: &str) -> Self;
    pub fn menu(self, items: Vec<MenuItem>) -> Self;
    pub fn on_click(self, run: impl Fn() -> Result<()> + 'static) -> Self;
    /// Double-click or Enter.
    pub fn on_open(self, run: impl Fn() -> Result<()> + 'static) -> Self;
    pub fn on_enter(self, run: impl Fn() -> Result<()> + 'static) -> Self;
}
pub enum Tone { Normal, Dim, Accent, Good, Warning, Bad }
```

Brisa asks for the view when a `State` that it read changes, compares it with the last one and draws only what differs. A click runs the closure in the plugin and does not hold up the window.

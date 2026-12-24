# Problems and search

## Problems

Errors and warnings show in the editor, on the files of the Project panel and in the Problems panel.

```ts api
export interface Brisa { readonly problems: Problems; readonly search: Search }
export interface Problems {
  /** Checks a file when it opens and when it changes. */
  check(languages: string[], check: (file: OpenFile, signal: AbortSignal) => Promise<Problem[]> | Problem[]): Off;
  /** Checks the whole project in the background, while nobody types. */
  scan(name: string, scan: (signal: AbortSignal) => Promise<Record<string, Problem[]>>): Off;
  /** Those of everyone. */
  list(path?: string): (Problem & { path: string; from: string })[];
  onChange(run: () => void): Off;
}
export interface Problem {
  range: Range;
  message: string;
  kind: "error" | "warning" | "hint";
  /** A rule or code, with a page about it. */
  code?: string;
  link?: string;
  fixes?: Fix[];
}
/** Search Everywhere. */
export interface Search {
  /** Adds a tab, whose results also show under All. */
  add(source: { id: string; title: string; find: (text: string, signal: AbortSignal) => Promise<SearchResult[]> }): Off;
  open(options?: { tab?: string; text?: string }): void;
}
export interface SearchResult { label: string; hint?: string; icon?: Icon; score?: number; open: () => void | Promise<void> }
```

```rust api
impl Brisa {
    pub fn problems(&self) -> Problems;
    pub fn search(&self) -> Search;
}
impl Problems {
    pub fn check(&self, languages: &[&str], check: impl Fn(&OpenFile) -> Result<Vec<Problem>> + 'static) -> Off;
    /// `job` is a job of this plugin that gives the problems by path.
    pub fn scan(&self, name: &str, job: &str) -> Off;
    pub fn list(&self, path: Option<&str>) -> Vec<(String, Problem)>;
    pub fn on_change(&self, run: impl Fn() -> Result<()> + 'static) -> Off;
}
pub struct Problem {
    pub range: Range,
    pub message: String,
    pub kind: ProblemKind,
    pub code: Option<String>,
    pub link: Option<String>,
    pub fixes: Vec<Fix>,
}
pub enum ProblemKind { Error, Warning, Hint }
impl Search {
    pub fn add(&self, id: &str, title: &str, find: impl Fn(&str) -> Result<Vec<SearchResult>> + 'static) -> Off;
    pub fn open(&self, tab: Option<&str>, text: &str);
}
impl SearchResult {
    pub fn new(label: &str, open: impl Fn() -> Result<()> + 'static) -> Self;
    pub fn hint(self, hint: &str) -> Self;
    pub fn icon(self, icon: &str) -> Self;
}
```

## Example

```rust
use brisa_api::prelude::*;

#[brisa_api::plugin]
fn start(brisa: Brisa) -> Result<()> {
    brisa.problems().check(&["json"], |file| {
        Ok((1u32..)
            .zip(file.text().lines())
            .filter(|(_, text)| text.contains("http://"))
            .map(|(line, text)| Problem {
                range: Range {
                    from: Position { line, column: 1 },
                    to: Position { line, column: text.len() as u32 + 1 },
                },
                message: "Use https".into(),
                kind: ProblemKind::Warning,
                ..Default::default()
            })
            .collect())
    });
    Ok(())
}
```

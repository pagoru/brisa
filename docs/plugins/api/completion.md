# Completion, hover and quick fixes

For `languages.provide`. Give only the parts you have. Each gets the file and the place, and answers for the languages it was added for (`"*"` is all).

```ts api
type Answer<T> = T | undefined | Promise<T | undefined>;
export interface Provider {
  complete?: (file: OpenFile, at: Position, asked: { explicit: boolean; signal: AbortSignal }) => Answer<Completion[]>;
  /** Characters that open completion, such as "." */
  triggers?: string[];
  /** Markdown. */
  hover?: (file: OpenFile, at: Position) => Answer<string>;
  definition?: (file: OpenFile, at: Position) => Answer<Place[]>;
  usages?: (file: OpenFile, at: Position) => Answer<Place[]>;
  rename?: (file: OpenFile, at: Position, to: string) => Answer<Record<string, TextEdit[]>>;
  /** What fits the parameter that is being written. */
  signature?: (file: OpenFile, at: Position) => Answer<{ label: string; active: number; docs?: string }>;
  /** Quick fixes and refactors for a place or a selection. */
  fixes?: (file: OpenFile, range: Range) => Answer<Fix[]>;
  /** For Search Everywhere and the path of the code. */
  symbols?: (file: OpenFile) => Answer<Symbol[]>;
  /** Gray text after the cursor. Tab takes it. */
  inline?: (file: OpenFile, at: Position, signal: AbortSignal) => Answer<string>;
}
export interface Completion {
  label: string;
  /** What goes in, when it is not the label. */
  insert?: string;
  detail?: string;
  /** Markdown, asked for when the row is selected. */
  docs?: string | (() => Promise<string>);
  kind?: "function" | "variable" | "type" | "property" | "keyword" | "file" | "package" | "text";
  /** Higher shows first. 0 is usual. */
  score?: number;
  /** More edits, such as an import. */
  also?: TextEdit[];
}
export interface Place { path: string; range: Range }
export interface Fix { title: string; edits?: Record<string, TextEdit[]>; run?: () => void | Promise<void> }
export interface Symbol { name: string; kind: string; range: Range; under?: Symbol[] }
```

```rust api
impl Provider {
    pub fn new() -> Self;
    pub fn complete(self, run: impl Fn(&OpenFile, Position) -> Result<Vec<Completion>> + 'static) -> Self;
    pub fn triggers(self, characters: &[&str]) -> Self;
    pub fn hover(self, run: impl Fn(&OpenFile, Position) -> Result<Option<String>> + 'static) -> Self;
    pub fn definition(self, run: impl Fn(&OpenFile, Position) -> Result<Vec<FilePlace>> + 'static) -> Self;
    pub fn usages(self, run: impl Fn(&OpenFile, Position) -> Result<Vec<FilePlace>> + 'static) -> Self;
    pub fn rename(self, run: impl Fn(&OpenFile, Position, &str) -> Result<Vec<(String, TextEdit)>> + 'static) -> Self;
    pub fn signature(self, run: impl Fn(&OpenFile, Position) -> Result<Option<Signature>> + 'static) -> Self;
    pub fn fixes(self, run: impl Fn(&OpenFile, Range) -> Result<Vec<Fix>> + 'static) -> Self;
    pub fn symbols(self, run: impl Fn(&OpenFile) -> Result<Vec<Symbol>> + 'static) -> Self;
    pub fn inline(self, run: impl Fn(&OpenFile, Position) -> Result<Option<String>> + 'static) -> Self;
}
pub struct Completion {
    pub label: String,
    pub insert: Option<String>,
    pub detail: Option<String>,
    pub docs: Option<String>,
    pub kind: Option<String>,
    pub score: i32,
    pub also: Vec<TextEdit>,
}
pub struct FilePlace { pub path: String, pub range: Range }
pub struct Signature { pub label: String, pub active: u32, pub docs: Option<String> }
pub struct Fix { pub title: String, pub edits: Vec<(String, TextEdit)> }
pub struct Symbol { pub name: String, pub kind: String, pub range: Range, pub under: Vec<Symbol> }
```

An answer that takes over 400 ms is shown when it comes, below what others gave. One for a place that the cursor has left is thrown away, and `signal` stops.

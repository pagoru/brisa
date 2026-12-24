# Completion, hover and quick fixes

For `languages.provide`. Give only the parts you have. Each gets the file and the place, and answers for the languages it was added for (`"*"` is all).

```ts api
type Answer<T> = T | undefined | Promise<T | undefined>;
export type Provider = {
  complete?: (file: OpenFile, at: Position, asked: { explicit: boolean; signal: AbortSignal }) => Answer<Completion[]>;
  /** Characters that open completion, such as "." */
  triggers?: string[];
  /** Markdown. */
  hover?: (file: OpenFile, at: Position) => Answer<string>;
  definition?: (file: OpenFile, at: Position) => Answer<Place[]>;
};
export type Completion = {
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
};
export type Place = { path: string; range: Range };
export type Fix = { title: string; edits?: Record<string, TextEdit[]>; run?: () => void | Promise<void> };
```

```rust api
impl Provider {
    pub fn new() -> Self;
    pub fn complete(self, run: impl Fn(&OpenFile, Position) -> Result<Vec<Completion>> + 'static) -> Self;
    pub fn triggers(self, characters: &[&str]) -> Self;
    pub fn hover(self, run: impl Fn(&OpenFile, Position) -> Result<Option<String>> + 'static) -> Self;
    pub fn definition(self, run: impl Fn(&OpenFile, Position) -> Result<Vec<FilePlace>> + 'static) -> Self;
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
pub struct Fix { pub title: String, pub edits: Vec<(String, TextEdit)> }
```

An answer that takes over 400 ms is shown when it comes, below what others gave. One for a place that the cursor has left is thrown away, and `signal` stops.

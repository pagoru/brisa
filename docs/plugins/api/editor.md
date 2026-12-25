# Editor

Open files, their text and the cursor. Drawing on the code: [editor-marks.md](editor-marks.md). Completion, hover and the like: [languages.md](languages.md). Text needs the permission `files`.

```ts api
export interface Brisa { readonly editor: Editors }
export type Editors = {
  /** The one with the cursor, or the last that had it. */
  active(): OpenFile | undefined;
  all(): OpenFile[];
  open(path: string, at?: Partial<Position> & { select?: Range; split?: boolean; preview?: boolean }): Promise<OpenFile>;
  /** Text without a file, such as a result. */
  openText(title: string, text: string, language?: string): Promise<OpenFile>;
  /** Two texts side by side. */
  openDiff(title: string, before: string, after: string, language?: string): Promise<void>;
  onOpen(run: (file: OpenFile) => void): Off;
  onClose(run: (path: string) => void): Off;
  onActive(run: (file?: OpenFile) => void): Off;
  /** On each change, 100 ms after the last key. */
  onChange(run: (file: OpenFile, changes: TextEdit[]) => void): Off;
  onSelect(run: (file: OpenFile) => void): Off;
  marks(marks: (file: OpenFile) => Mark[]): Off;
  /** `old` puts it in the old side of comparisons too. */
  extend(extension: (file: OpenFile, where: { old: boolean }) => unknown, options?: { old?: boolean }): Off;
};
export type Position = { line: number; column: number };
export type Range = { from: Position; to: Position };
export type TextEdit = Range & { text: string };
export type OpenFile = {
  readonly path: string;
  readonly language: string;
  /** Has edits that are not on disk yet. */
  readonly dirty: boolean;
  readonly cursor: Position;
  readonly selections: Range[];
  readonly lineCount: number;
  text(range?: Range): string;
  line(number: number): string;
  /** All at once, as one step of undo. */
  edit(edits: TextEdit[]): void;
  /** Puts it in place of the selection. */
  insert(text: string): void;
  select(...ranges: Range[]): void;
  scrollTo(at: Position): void;
  save(): Promise<void>;
  format(): Promise<void>;
  close(): Promise<void>;
};
```

```rust api
impl Brisa { pub fn editor(&self) -> Editors; }
impl Editors {
    pub fn active(&self) -> Option<OpenFile>;
    pub fn all(&self) -> Vec<OpenFile>;
    pub fn open(&self, path: &str, at: Option<Position>) -> Result<OpenFile>;
    pub fn open_text(&self, title: &str, text: &str, language: &str) -> Result<OpenFile>;
    pub fn open_diff(&self, title: &str, before: &str, after: &str) -> Result<()>;
    pub fn on_open(&self, run: impl Fn(OpenFile) -> Result<()> + 'static) -> Off;
    pub fn on_close(&self, run: impl Fn(String) -> Result<()> + 'static) -> Off;
    pub fn on_active(&self, run: impl Fn(Option<OpenFile>) -> Result<()> + 'static) -> Off;
    pub fn on_change(&self, run: impl Fn(OpenFile, Vec<TextEdit>) -> Result<()> + 'static) -> Off;
    pub fn on_select(&self, run: impl Fn(OpenFile) -> Result<()> + 'static) -> Off;
    pub fn marks(&self, marks: impl Fn(&OpenFile) -> Vec<Mark> + 'static) -> Off;
}
pub struct Position { pub line: u32, pub column: u32 }
pub struct Range { pub from: Position, pub to: Position }
pub struct TextEdit { pub range: Range, pub text: String }
impl OpenFile {
    pub fn path(&self) -> String;
    pub fn language(&self) -> String;
    pub fn dirty(&self) -> bool;
    pub fn cursor(&self) -> Position;
    pub fn selections(&self) -> Vec<Range>;
    pub fn line_count(&self) -> u32;
    pub fn text(&self) -> String;
    pub fn text_in(&self, range: Range) -> String;
    pub fn line(&self, number: u32) -> String;
    pub fn edit(&self, edits: Vec<TextEdit>) -> Result<()>;
    pub fn insert(&self, text: &str) -> Result<()>;
    pub fn select(&self, ranges: Vec<Range>);
    pub fn scroll_to(&self, at: Position);
    pub fn save(&self) -> Result<()>;
    pub fn format(&self) -> Result<()>;
    pub fn close(&self) -> Result<()>;
}
```

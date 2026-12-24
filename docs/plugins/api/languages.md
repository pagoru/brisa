# Languages

Teach Brisa a language: its files, colors and formatter. What appears while typing: [completion.md](completion.md).

```ts api
export interface Brisa { readonly languages: Languages }
export type Languages = {
  add(language: Language): Off;
  /** The language of a file. */
  of(path: string): string | undefined;
  /** For Reformat Code and format on save. Gives the new text. */
  formatter(languages: string[], format: (text: string, path: string) => Promise<string>): Off;
  provide(languages: string[], provider: Provider): Off;
};
export type Language = {
  id: string;
  name: string;
  /** "*.lua", "Makefile". */
  files: string[];
  icon?: Icon;
  /** A CodeMirror language, such as `StreamLanguage.define({ … })` of `@codemirror/language`. */
  colors?: unknown;
  comments?: { line?: string; block?: [string, string] };
  /** Files of this language that open as something else: a panel instead of code. */
  panel?: string;
};
```

```rust api
impl Brisa { pub fn languages(&self) -> Languages; }
impl Languages {
    pub fn add(&self, language: Language) -> Result<Off>;
    pub fn of(&self, path: &str) -> Option<String>;
    pub fn formatter(&self, languages: &[&str], format: impl Fn(String, &str) -> Result<String> + 'static) -> Off;
    pub fn provide(&self, languages: &[&str], provider: Provider) -> Off;
}
pub struct Language {
    pub id: String,
    pub name: String,
    pub files: Vec<String>,
    pub icon: Option<String>,
    pub line_comment: Option<String>,
    pub block_comment: Option<(String, String)>,
    pub panel: Option<String>,
}
```


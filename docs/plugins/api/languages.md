# Languages

Teach Brisa a language: its files, colors, server, formatter and templates. What appears while typing: [completion.md](completion.md).

```ts api
export interface Brisa { readonly languages: Languages }
export interface Languages {
  add(language: Language): Off;
  /** The language of a file. */
  of(path: string): string | undefined;
  /** Starts a language server (LSP) when a project has one of `when`. */
  server(server: LanguageServer): Off;
  /** For Reformat Code and format on save. Gives the new text. */
  formatter(languages: string[], format: (text: string, path: string) => Promise<string>): Off;
  /** For New Project. */
  template(template: Template): Off;
  provide(languages: string[], provider: Provider): Off;
}
export interface Language {
  id: string;
  name: string;
  /** "*.lua", "Makefile". */
  files: string[];
  icon?: Icon;
  /** A CodeMirror language, or the path of a TextMate grammar in the plugin. */
  colors?: unknown | string;
  comments?: { line?: string; block?: [string, string] };
  brackets?: [string, string][];
  /** Files of this language that open as something else: a panel instead of code. */
  panel?: string;
}
export interface LanguageServer {
  id: string;
  languages: string[];
  /** Files at the root of a project that uses it, such as "Cargo.toml". */
  when: string[];
  command: string[];
  /** What it gets when it starts. */
  options?: Record<string, unknown>;
  /** How to get it, for the Install button in Settings > Languages. */
  install?: { from: "npm" | "cargo" | "github" | "pip"; name: string; version: string };
}
export interface Template {
  id: string;
  name: string;
  language: string;
  /** Path to text. {{name}} is the project's name. */
  files: Record<string, string>;
  /** Opened first. */
  open?: string;
}
```

```rust api
impl Brisa { pub fn languages(&self) -> Languages; }
impl Languages {
    pub fn add(&self, language: Language) -> Result<Off>;
    pub fn of(&self, path: &str) -> Option<String>;
    pub fn server(&self, server: LanguageServer) -> Result<Off>;
    pub fn formatter(&self, languages: &[&str], format: impl Fn(String, &str) -> Result<String> + 'static) -> Off;
    pub fn template(&self, template: Template) -> Result<Off>;
    pub fn provide(&self, languages: &[&str], provider: Provider) -> Off;
}
pub struct Language {
    pub id: String,
    pub name: String,
    pub files: Vec<String>,
    pub icon: Option<String>,
    /// The path of a TextMate grammar in the plugin.
    pub colors: Option<String>,
    pub line_comment: Option<String>,
    pub block_comment: Option<(String, String)>,
    pub panel: Option<String>,
}
pub struct LanguageServer {
    pub id: String,
    pub languages: Vec<String>,
    pub when: Vec<String>,
    pub command: Vec<String>,
    pub options: Value,
    pub install: Option<Install>,
}
pub struct Install { pub from: String, pub name: String, pub version: String }
pub struct Template {
    pub id: String,
    pub name: String,
    pub language: String,
    pub files: Vec<(String, String)>,
    pub open: Option<String>,
}
```

- A server needs its program in the permission `run`.
- Brisa starts it, speaks LSP with it and puts its answers with those of others. It runs in the toolchain of the project.

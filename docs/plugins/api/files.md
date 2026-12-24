# Files

```ts api
export interface Brisa { readonly files: Files }
export interface Files {
  readText(path: string): Promise<string>;
  readBytes(path: string): Promise<Uint8Array>;
  /** Makes the folders it needs. Text goes through an open editor, so undo works. */
  write(path: string, data: string | Uint8Array): Promise<void>;
  /** The newest text: unsaved edits, or what is on disk. */
  current(path: string): Promise<string>;
  exists(path: string): Promise<boolean>;
  info(path: string): Promise<FileInfo>;
  /** By pattern: "src/*.ts", and ** for any depth. Leaves out what git ignores, unless told otherwise. */
  list(pattern?: string, options?: { ignored?: boolean; limit?: number }): Promise<FileInfo[]>;
  folder(path: string): Promise<FileInfo[]>;
  makeFolder(path: string): Promise<void>;
  rename(from: string, to: string): Promise<void>;
  copy(from: string, to: string): Promise<void>;
  /** To the system's trash. */
  trash(path: string): Promise<void>;
  /** Shows it in the file manager. */
  reveal(path: string): Promise<void>;
  /** After a burst of changes ends, at most every 400 ms. */
  onChange(run: (paths: string[]) => void, pattern?: string): Off;
  /** Text in files, as in Find in Files. */
  find(text: string, options?: { regex?: boolean; case?: boolean; word?: boolean; in?: string; limit?: number }): Promise<Found[]>;
  /** Files that are somewhere else, under a name of their own: "mybox:/notes.md". */
  mount(name: string, source: FileSource): Off;
  /** Opens files by pattern in a panel of yours instead of the editor. */
  openWith(pattern: string, panel: string): Off;
}
export interface FileInfo { path: string; folder: boolean; size: number; changed: number; ignored: boolean }
export interface Found { path: string; line: number; column: number; text: string }
export interface FileSource {
  list(path: string): Promise<FileInfo[]>;
  read(path: string): Promise<Uint8Array>;
  write?(path: string, data: Uint8Array): Promise<void>;
  rename?(from: string, to: string): Promise<void>;
  remove?(path: string): Promise<void>;
}
```

```rust api
impl Brisa { pub fn files(&self) -> Files; }
impl Files {
    pub fn read_text(&self, path: &str) -> Result<String>;
    pub fn read_bytes(&self, path: &str) -> Result<Vec<u8>>;
    pub fn write(&self, path: &str, data: impl AsRef<[u8]>) -> Result<()>;
    pub fn current(&self, path: &str) -> Result<String>;
    pub fn exists(&self, path: &str) -> bool;
    pub fn info(&self, path: &str) -> Result<FileInfo>;
    pub fn list(&self, pattern: &str, options: ListOptions) -> Result<Vec<FileInfo>>;
    pub fn folder(&self, path: &str) -> Result<Vec<FileInfo>>;
    pub fn make_folder(&self, path: &str) -> Result<()>;
    pub fn rename(&self, from: &str, to: &str) -> Result<()>;
    pub fn copy(&self, from: &str, to: &str) -> Result<()>;
    pub fn trash(&self, path: &str) -> Result<()>;
    pub fn reveal(&self, path: &str) -> Result<()>;
    pub fn on_change(&self, run: impl Fn(Vec<String>) -> Result<()> + 'static) -> Off;
    pub fn find(&self, text: &str, options: FindOptions) -> Result<Vec<Found>>;
    pub fn mount(&self, name: &str, source: impl FileSource + 'static) -> Result<Off>;
    pub fn open_with(&self, pattern: &str, panel: &str) -> Off;
}
pub struct FileInfo { pub path: String, pub folder: bool, pub size: u64, pub changed: u64, pub ignored: bool }
pub struct Found { pub path: String, pub line: u32, pub column: u32, pub text: String }
pub struct FindOptions { pub regex: bool, pub case: bool, pub word: bool, pub within: String, pub limit: u32 }
impl ListOptions {
    pub fn ignored(self, on: bool) -> Self;
    pub fn limit(self, limit: u32) -> Self;
}
pub trait FileSource {
    fn list(&self, path: &str) -> Result<Vec<FileInfo>>;
    fn read(&self, path: &str) -> Result<Vec<u8>>;
    fn write(&self, path: &str, data: &[u8]) -> Result<()>;
    fn remove(&self, path: &str) -> Result<()>;
}
```

`std::fs` also works in Rust: the project is `/project`, and the plugin's own folder is `/data`. It does not see unsaved edits.

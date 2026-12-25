# Git

From the plugin `git`: name it in `requires`. Its panels have their own API: [Changes and Log](../panels/info.md).

```ts api
export interface Brisa { readonly git: Git }
export type Git = {
  status(): Promise<GitStatus>;
  /** Of what is not committed, or between two commits. */
  diff(path: string, options?: { from?: string; to?: string }): Promise<string>;
  /** A file as it was. */
  show(path: string, commit?: string): Promise<string>;
  log(options?: { limit?: number; path?: string; from?: string }): Promise<Commit[]>;
  blame(path: string): Promise<{ line: number; commit: Commit }[]>;
  branches(): Promise<Branch[]>;
  stage(paths: string[], on?: boolean): Promise<void>;
  /** Gives the new commit. */
  commit(commit: NewCommit): Promise<string>;
  checkout(branch: string, options?: { create?: boolean }): Promise<void>;
  fetch(): Promise<void>;
  pull(): Promise<void>;
  push(options?: PushOptions): Promise<void>;
  merge(branch: string): Promise<void>;
  stash(action: "push" | "pop"): Promise<void>;
  /** Any other git command. */
  run(...args: string[]): Promise<string>;
  /** Files, the branch or the remote changed. */
  onChange(run: (status: GitStatus) => void): Off;
};
export type GitStatus = {
  branch: string;
  commit: string;
  upstream?: string;
  ahead: number;
  behind: number;
  doing?: "merge" | "rebase" | "cherry-pick" | "revert";
  changes: { path: string; kind: "added" | "modified" | "deleted" | "renamed" | "untracked" | "conflict"; staged: boolean }[];
};
export type Commit = { id: string; subject: string; message: string; author: string; email: string; time: number; parents: string[]; refs: string[] };
export type Branch = { name: string; remote?: string; current: boolean; upstream?: string };
export type NewCommit = { message: string; paths: string[]; amend?: boolean };
export type PushOptions = { branch?: string; force?: boolean };
```

```rust api
impl Brisa { pub fn git(&self) -> Git; }
impl Git {
    pub fn status(&self) -> Result<GitStatus>;
    pub fn diff(&self, path: &str) -> Result<String>;
    pub fn diff_between(&self, path: &str, from: &str, to: &str) -> Result<String>;
    pub fn show(&self, path: &str, commit: &str) -> Result<String>;
    pub fn log(&self, limit: u32, path: Option<&str>) -> Result<Vec<Commit>>;
    pub fn blame(&self, path: &str) -> Result<Vec<(u32, Commit)>>;
    pub fn branches(&self) -> Result<Vec<Branch>>;
    pub fn stage(&self, paths: &[&str], on: bool) -> Result<()>;
    pub fn commit(&self, commit: NewCommit) -> Result<String>;
    pub fn checkout(&self, branch: &str, create: bool) -> Result<()>;
    pub fn fetch(&self) -> Result<()>;
    pub fn pull(&self) -> Result<()>;
    pub fn push(&self, options: PushOptions) -> Result<()>;
    pub fn merge(&self, branch: &str) -> Result<()>;
    pub fn stash(&self, pop: bool) -> Result<()>;
    pub fn run(&self, args: &[&str]) -> Result<String>;
    pub fn on_change(&self, run: impl Fn(GitStatus) -> Result<()> + 'static) -> Off;
}
pub struct GitStatus {
    pub branch: String,
    pub commit: String,
    pub upstream: Option<String>,
    pub ahead: u32,
    pub behind: u32,
    pub doing: Option<String>,
    pub changes: Vec<GitChange>,
}
pub struct GitChange { pub path: String, pub kind: String, pub staged: bool }
pub struct Commit {
    pub id: String,
    pub subject: String,
    pub message: String,
    pub author: String,
    pub email: String,
    pub time: u64,
    pub parents: Vec<String>,
    pub refs: Vec<String>,
}
pub struct Branch { pub name: String, pub remote: Option<String>, pub current: bool, pub upstream: Option<String> }
pub struct NewCommit { pub message: String, pub paths: Vec<String>, pub amend: bool }
pub struct PushOptions { pub branch: Option<String>, pub force: bool }
```

Reading works with the permission `"git": "read"`; the rest needs `"write"`, and `run` also `"run": ["git"]`.

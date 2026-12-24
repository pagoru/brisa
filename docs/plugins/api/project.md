# Project

```ts api
export interface Brisa { readonly project: Project; readonly projects: Projects }
export interface Project {
  readonly name: string;
  /** The whole path of its folder. */
  readonly folder: string;
  readonly temporary: boolean;
  /** Whether it is the one on screen. */
  readonly shown: State<boolean>;
  /** Your part of brisa.json: `plugins.<id>` when it is an object. */
  config<T>(): Promise<T | undefined>;
  setConfig(config: unknown): Promise<void>;
  /** The Deno and Node versions, and the environment that tasks and terminals get. */
  toolchain(): Promise<Toolchain>;
  /** Adds variables to that environment. */
  env(variables: Record<string, string>): Off;
  /** False until someone trusts it: then do not run its programs. */
  readonly trusted: State<boolean>;
}
export interface Toolchain { deno?: string; node?: string; typescript?: string; prettier?: string; env: Record<string, string> }
export interface Projects {
  open(): { name: string; folder: string }[];
  recent(): { name: string; folder: string }[];
  show(folder: string, options?: { newWindow?: boolean }): Promise<void>;
  close(folder: string): Promise<void>;
  /** From a template of any plugin. */
  create(options: { name: string; folder?: string; template?: string; temporary?: boolean }): Promise<string>;
  clone(address: string, folder?: string): Promise<string>;
}
```

```rust api
impl Brisa {
    pub fn project(&self) -> Project;
    pub fn projects(&self) -> Projects;
}
impl Project {
    pub fn name(&self) -> String;
    pub fn folder(&self) -> String;
    pub fn temporary(&self) -> bool;
    pub fn shown(&self) -> bool;
    pub fn config<T: DeserializeOwned>(&self) -> Result<Option<T>>;
    pub fn set_config(&self, config: impl Serialize) -> Result<()>;
    pub fn toolchain(&self) -> Result<Toolchain>;
    pub fn env(&self, name: &str, value: &str) -> Off;
    pub fn trusted(&self) -> bool;
}
pub struct Toolchain {
    pub deno: Option<String>,
    pub node: Option<String>,
    pub typescript: Option<String>,
    pub prettier: Option<String>,
    pub env: Vec<(String, String)>,
}
impl Projects {
    pub fn open(&self) -> Vec<ProjectInfo>;
    pub fn recent(&self) -> Vec<ProjectInfo>;
    pub fn show(&self, folder: &str) -> Result<()>;
    pub fn close(&self, folder: &str) -> Result<()>;
    pub fn create(&self, project: NewProject) -> Result<String>;
    pub fn clone_from(&self, address: &str, folder: Option<&str>) -> Result<String>;
}
pub struct ProjectInfo { pub name: String, pub folder: String }
pub struct NewProject { pub name: String, pub folder: Option<String>, pub template: Option<String>, pub temporary: bool }
```

`projects` needs the permission `projects`, because it reaches further than the project the plugin runs for.

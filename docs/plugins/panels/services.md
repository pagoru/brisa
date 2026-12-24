# Docker and S3 Buckets

## Docker

```ts api
export interface PluginApis { docker: Docker; s3: S3 }
export interface Docker {
  /** Services of the Compose files of the project. */
  readonly services: State<DockerService[]>;
  up(...services: string[]): Promise<void>;
  stop(...services: string[]): Promise<void>;
  restart(...services: string[]): Promise<void>;
  /** Opens its logs in a terminal. */
  logs(service: string): Promise<void>;
  exec(service: string, command: string[]): Promise<Output>;
}
export interface DockerService { name: string; file: string; state: "running" | "stopped" | "starting" | "failed"; health?: string; ports: number[] }
/** Asks as the panel does before it changes something in production. */
export interface S3 {
  connections(): Promise<{ id: string; name: string; stage: "local" | "staging" | "production"; readOnly: boolean }[]>;
  buckets(connection: string): Promise<string[]>;
  list(at: S3Place, next?: string): Promise<{ folders: string[]; files: { key: string; size: number; modified: number }[]; next?: string }>;
  read(file: S3Place): Promise<Uint8Array>;
  write(file: S3Place, data: Uint8Array | string, options?: { type?: string }): Promise<void>;
  remove(files: S3Place[]): Promise<void>;
  /** An address that works for a while without a key. */
  share(file: S3Place, seconds: number): Promise<string>;
  open(place: S3Place): Promise<void>;
}
/** `key` ends with "/" for a folder. */
export interface S3Place { connection: string; bucket: string; key: string }
```

```rust api
impl Brisa {
    pub fn docker(&self) -> Result<Docker>;
    pub fn s3(&self) -> Result<S3>;
}
impl Docker {
    pub fn services(&self) -> State<Vec<DockerService>>;
    pub fn up(&self, services: &[&str]) -> Result<()>;
    pub fn stop(&self, services: &[&str]) -> Result<()>;
    pub fn restart(&self, services: &[&str]) -> Result<()>;
    pub fn logs(&self, service: &str) -> Result<()>;
    pub fn exec(&self, service: &str, command: &[&str]) -> Result<Output>;
}
pub struct DockerService { pub name: String, pub file: String, pub state: String, pub health: Option<String>, pub ports: Vec<u16> }
impl S3 {
    pub fn connections(&self) -> Result<Vec<S3Connection>>;
    pub fn buckets(&self, connection: &str) -> Result<Vec<String>>;
    pub fn list(&self, at: &S3Place, next: Option<&str>) -> Result<S3Listing>;
    pub fn read(&self, file: &S3Place) -> Result<Vec<u8>>;
    pub fn write(&self, file: &S3Place, data: &[u8]) -> Result<()>;
    pub fn remove(&self, files: &[S3Place]) -> Result<()>;
    pub fn share(&self, file: &S3Place, seconds: u32) -> Result<String>;
    pub fn open(&self, place: &S3Place) -> Result<()>;
}
pub struct S3Place { pub connection: String, pub bucket: String, pub key: String }
pub struct S3Connection { pub id: String, pub name: String, pub stage: String, pub read_only: bool }
pub struct S3File { pub key: String, pub size: u64, pub modified: u64 }
pub struct S3Listing { pub folders: Vec<String>, pub files: Vec<S3File>, pub next: Option<String> }
```

A plugin never gets the keys of a connection, only what they open. The first use of a connection by a plugin asks people for it, by name.

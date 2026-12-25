# Storage and secrets

```ts api
export interface Brisa { readonly storage: Storage; readonly secrets: Secrets }
/** Kept on this computer for each project. */
export type Storage = Store & {
  /** The same in every project. */
  readonly everywhere: Store;
  /** The same on every computer with settings sync on. At most 100 KB in all. */
  readonly synced: Store;
};
export type Store = {
  get<T>(key: string): T | undefined;
  set(key: string, value: unknown): void;
  remove(key: string): void;
  keys(): string[];
  /** A state that is kept. */
  state<T>(key: string, first: T): State<T>;
};
/** In the system's keychain, or in Brisa's encrypted file where there is none. */
export type Secrets = {
  get(name: string): Promise<string | undefined>;
  set(name: string, value: string): Promise<void>;
  remove(name: string): Promise<void>;
};
```

```rust api
impl Brisa {
    pub fn storage(&self) -> Store;
    pub fn storage_everywhere(&self) -> Store;
    pub fn storage_synced(&self) -> Store;
    pub fn secrets(&self) -> Secrets;
}
impl Store {
    pub fn get<T: DeserializeOwned>(&self, key: &str) -> Option<T>;
    pub fn set(&self, key: &str, value: impl Serialize) -> Result<()>;
    pub fn remove(&self, key: &str);
    pub fn keys(&self) -> Vec<String>;
    pub fn state<T: Clone + Serialize + DeserializeOwned + 'static>(&self, key: &str, first: T) -> State<T>;
}
impl Secrets {
    pub fn get(&self, name: &str) -> Result<Option<String>>;
    pub fn set(&self, name: &str, value: &str) -> Result<()>;
    pub fn remove(&self, name: &str) -> Result<()>;
}
```

- Values are what JSON can hold. For more than 1 MB, write files in the plugin's data folder: `/data` in Rust, `data:/` with `brisa.files` in both.
- Each key is written by itself, so two windows keep the changes of both, and hear of them.
- A plugin sees only its own. Settings > Storage shows how much each one keeps, with a button to clear it.

## Secrets

- They need the permission `secrets`, and are read when used, not at the start: on macOS the system may ask.
- They are not synced, not logged and not in `settings.json`.

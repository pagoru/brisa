# Issues, GitHub, Chat and Workflows

```ts api
export interface PluginApis { issues: Issues; github: GitHub; chat: Chat; workflows: Workflows }
export interface Issues {
  list(filter?: { open?: boolean; text?: string }): Promise<Issue[]>;
  create(issue: { title: string; body: string; labels?: string[] }): Promise<string>;
  update(id: string, change: Partial<Omit<Issue, "id">>): Promise<void>;
  open(id: string): Promise<void>;
  /** Issues from another place, such as Linear or Jira. */
  addSource(source: IssueSource): Off;
}
export interface Issue { id: string; title: string; body: string; open: boolean; labels: string[]; people: string[]; url?: string }
export interface IssueSource {
  id: string;
  name: string;
  list(): Promise<Issue[]>;
  create?(issue: { title: string; body: string }): Promise<string>;
  update?(id: string, change: Partial<Issue>): Promise<void>;
}
export interface GitHub {
  readonly user: State<{ login: string; name?: string } | undefined>;
  signIn(): Promise<void>;
  /** The repository of the project's remote. */
  repository(): Promise<{ owner: string; name: string } | undefined>;
  /** GitHub's REST API, with the account of the person. */
  request<T>(method: string, path: string, body?: unknown): Promise<T>;
}
export interface Chat {
  /** Puts text in the message being written. It never sends by itself. */
  draft(person: string, text: string): Promise<void>;
  /** Another way to show some messages, such as a link to a design. */
  addCard(pattern: RegExp, render: ComponentType<{ match: string }>): Off;
}
export interface Workflows {
  list(): Promise<{ path: string; name: string; state?: "running" | "done" | "failed" }[]>;
  run(path: string, job?: string): Promise<void>;
}
```

```rust api
impl Brisa {
    pub fn issues(&self) -> Result<Issues>;
    pub fn github(&self) -> Result<GitHub>;
    pub fn chat(&self) -> Result<Chat>;
    pub fn workflows(&self) -> Result<Workflows>;
}
impl Issues {
    pub fn list(&self, text: &str) -> Result<Vec<Issue>>;
    pub fn create(&self, title: &str, body: &str, labels: &[&str]) -> Result<String>;
    pub fn update(&self, issue: &Issue) -> Result<()>;
    pub fn open(&self, id: &str) -> Result<()>;
    pub fn add_source(&self, id: &str, name: &str, list: impl Fn() -> Result<Vec<Issue>> + 'static) -> Off;
}
pub struct Issue { pub id: String, pub title: String, pub body: String, pub open: bool, pub labels: Vec<String>, pub people: Vec<String>, pub url: Option<String> }
impl GitHub {
    pub fn user(&self) -> State<Option<String>>;
    pub fn sign_in(&self) -> Result<()>;
    pub fn repository(&self) -> Result<Option<(String, String)>>;
    pub fn request<T: DeserializeOwned>(&self, method: &str, path: &str, body: Value) -> Result<T>;
}
impl Chat { pub fn draft(&self, person: &str, text: &str) -> Result<()>; }
impl Workflows {
    pub fn list(&self) -> Result<Vec<Workflow>>;
    pub fn run(&self, path: &str, job: Option<&str>) -> Result<()>;
}
pub struct Workflow { pub path: String, pub name: String, pub state: Option<String> }
```

- `github.request` needs the permission `"github": "read"` or `"write"`. The token itself is never given.
- Chat is encrypted between two people, so plugins cannot read messages. `addCard` gets only the part that matched.

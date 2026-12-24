# Database

The panel, tables, queries and the asking before changes in production come from the plugin `database`. Each kind of database is a plugin that answers a few questions, as `mysql` and `sqlite` do.

```ts api
export interface PluginApis { database: Database }
export interface Database {
  connections(): Promise<Connection[]>;
  addConnection(connection: Omit<Connection, "id">, password?: string): Promise<string>;
  /** Asks first when it changes something in production. */
  query(connection: string, text: string, values?: unknown[]): Promise<Rows>;
  openTable(connection: string, table: string, options?: { filter?: string }): Promise<void>;
  openQuery(connection: string, text?: string): Promise<void>;
  addKind(kind: DatabaseKind): Off;
}
export interface Connection { id: string; name: string; kind: string; stage: "local" | "staging" | "production"; readOnly: boolean; options: Record<string, string> }
export interface Rows { columns: { name: string; type?: string }[]; rows: unknown[][]; changed?: number; more?: boolean }
export interface DatabaseKind {
  id: string;
  name: string;
  icon: Icon;
  /** What the form asks for. */
  fields: Record<string, Setting>;
  /** Connections found in the project, such as those of a .env file. */
  find?: () => Promise<Omit<Connection, "id">[]>;
  open(options: Record<string, string>, password?: string): Promise<DatabaseSession>;
}
export interface DatabaseSession {
  tables(): Promise<{ name: string; group?: string; rows?: number; view?: boolean }[]>;
  columns(table: string): Promise<{ name: string; type: string; key?: boolean; null?: boolean; points?: string }[]>;
  rows(table: string, page: { from: number; count: number; filter?: string; sort?: string; down?: boolean }): Promise<Rows>;
  /** Without them the table is read only. */
  insert?(table: string, row: Record<string, unknown>): Promise<void>;
  update?(table: string, key: Record<string, unknown>, row: Record<string, unknown>): Promise<void>;
  remove?(table: string, keys: Record<string, unknown>[]): Promise<void>;
  /** Without it there is no query editor. */
  query?(text: string, values: unknown[], signal: AbortSignal): Promise<Rows>;
  close(): Promise<void>;
}
```

```rust api
impl Brisa { pub fn database(&self) -> Result<Database>; }
impl Database {
    pub fn connections(&self) -> Result<Vec<Connection>>;
    pub fn query(&self, connection: &str, text: &str, values: &[Value]) -> Result<Rows>;
    pub fn open_table(&self, connection: &str, table: &str) -> Result<()>;
    pub fn open_query(&self, connection: &str, text: &str) -> Result<()>;
    pub fn add_kind(&self, id: &str, name: &str, icon: &str, fields: Vec<Setting>, kind: impl DatabaseKind + 'static) -> Result<Off>;
}
pub struct Connection { pub id: String, pub name: String, pub kind: String, pub stage: String, pub read_only: bool, pub options: Vec<(String, String)> }
pub struct Rows { pub columns: Vec<String>, pub rows: Vec<Vec<Value>>, pub changed: Option<u64>, pub more: bool }
pub struct Table { pub name: String, pub group: Option<String>, pub rows: Option<u64>, pub view: bool }
pub struct Column { pub name: String, pub kind: String, pub key: bool, pub null: bool, pub points: Option<String> }
pub struct Page { pub from: u64, pub count: u32, pub filter: Option<String>, pub sort: Option<String>, pub down: bool }
pub trait DatabaseKind {
    fn open(&self, options: &[(String, String)], password: Option<&str>) -> Result<Box<dyn DatabaseSession>>;
    fn find(&self) -> Result<Vec<Connection>> { Ok(vec![]) }
}
pub trait DatabaseSession {
    fn tables(&self) -> Result<Vec<Table>>;
    fn columns(&self, table: &str) -> Result<Vec<Column>>;
    fn rows(&self, table: &str, page: Page) -> Result<Rows>;
    fn query(&self, text: &str, values: &[Value]) -> Result<Rows>;
}
```

An example of a kind: [database-kind.md](database-kind.md).

# Docker, S3 Buckets and databases

```ts api
export interface PluginApis { docker: Docker; s3: S3; database: Database }
export type Docker = {
  /** The services of the Compose files of the project. */
  services(): Promise<DockerService[]>;
  up(service: string): Promise<void>;
  stop(service: string): Promise<void>;
  restart(service: string): Promise<void>;
  /** Opens its logs in a terminal. */
  logs(service: string): Promise<void>;
};
export type DockerService = { name: string; file: string; state: string; health?: string };
/** `connection` is an id or a name. */
export type S3 = {
  connections(): Promise<{ id: string; name: string; stage: "local" | "staging" | "production"; readOnly: boolean }[]>;
  buckets(connection: string): Promise<string[]>;
  list(at: S3Place, next?: string): Promise<{ folders: string[]; files: { key: string; size: number; modified: number }[]; next?: string }>;
  readText(file: S3Place): Promise<string>;
  write(file: S3Place, text: string): Promise<void>;
  remove(file: S3Place): Promise<void>;
  /** An address that works for a while without a key. */
  share(file: S3Place, seconds: number): Promise<string>;
};
/** `key` ends with "/" for a folder. */
export type S3Place = { connection: string; bucket: string; key: string };
/** The connections of the Database panel. `connection` is an id or a name. */
export type Database = {
  connections(): Promise<{ id: string; name: string; kind: string; database: string }[]>;
  /** People are asked when it changes something. */
  query(connection: string, text: string): Promise<DatabaseRows>;
  openTable(connection: string, table: string, database?: string): Promise<void>;
  openQuery(connection: string, text?: string): Promise<void>;
};
export type DatabaseRows = { columns: string[]; rows: (string | null)[][]; changed?: number; more: boolean };
```

- What a panel does not allow, a plugin cannot do either: a read-only bucket stays read only, and people are asked before something in production changes.
- A plugin never gets passwords or keys, only what they open. A connection whose password Brisa does not keep has to be opened in the panel first.
- New kinds of databases cannot be added yet.

## Example: rows of a table in a panel

```tsx
import { Notice, plugin, Table } from "@brisa/api";
import type { DatabaseRows } from "@brisa/api";
import { useEffect, useState } from "react";

export default plugin((brisa) => {
  const Users = () => {
    const [found, setFound] = useState<DatabaseRows>();
    const [error, setError] = useState("");
    useEffect(() => {
      brisa.plugins.use("database").query("shop", "SELECT id, email FROM users LIMIT 20").then(setFound, (e) => setError(e.message));
    }, []);
    if (error) return <Notice tone="bad">{error}</Notice>;
    return found ? <Table {...found} /> : null;
  };
  brisa.panels.add({ id: "users", title: "Users", icon: "star", render: () => <Users /> });
});
```

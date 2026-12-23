/** The database commands of `app/core/src/db`, and what they answer. */
import { invoke } from "../invoke";
import { withVault } from "../vault";

export type Ssh = { host: string; port: number | null; user: string; key: string };
/** Where its passwords are: nowhere, in the system's keychain or in Brisa's encrypted file. */
export type Keep = "none" | "keychain" | "file";
export type Connection = {
  id: string;
  name: string;
  kind: "mysql" | "krv";
  /** What a Deno KRV connection has in place of a host. */
  krv?: import("./krv/api").Krv;
  host: string;
  port: number;
  user: string;
  database: string;
  tls: "off" | "on" | "verify";
  ca: string;
  ssh: Ssh | null;
  keep: Keep;
  /** Databases that show though they are the server's own, and others that do not. */
  shown?: string[];
  hidden?: string[];
};
/** Absent ones come from where the connection keeps them. */
export type Secrets = { password?: string; ssh?: string };

export type Failure =
  | { kind: "message" | "lost"; message: string }
  | { kind: "password"; secret: "database" | "ssh"; message: string }
  | { kind: "hostKey"; host: string; fingerprint: string }
  | { kind: "writes" }
  | { kind: "cancelled" };

export type Cell = null | string | { text: string; size: number; binary: boolean };
export type Head = { name: string; number: boolean; editable: boolean; hint?: string };
export type Rows = {
  columns: Head[];
  rows: Cell[][];
  more: boolean;
  affected: number | null;
  took: number;
  /** What tells each row apart, where they can be changed. */
  keys: string[];
  /** Why the rows of a table cannot be changed. */
  fixed: string | null;
};
export type Whole = { text: string; size: number; binary: boolean; cut: boolean };
export type Page = { schema: string; table: string; filter: string; order: string; offset: number };
export type Schema = { name: string; system: boolean };
/** Tables with their columns. */
export type Names = [string, string[]][];
export type Change = { key: string; cells: { column: string; value: string | null; before?: string }[] };
export type SavedQuery = { schema: string; name: string };
export type DbObject = { name: string; view: boolean; rows: number | null; comment: string };
export type Column = { name: string; type: string; nullable: boolean; default: string | null; key: boolean; extra: string; comment: string };
export type Table = {
  columns: Column[];
  indexes: { name: string; unique: boolean; kind: string; columns: string[] }[];
  foreign_keys: { name: string; columns: string[]; schema: string; table: string; references: string[]; on_update: string; on_delete: string }[];
  create: string;
};
export type Lane = "browse" | "query";

export const dbConnections = (root: string) => invoke<Connection[]>("db_connections", { root });
/** Why the system's keychain cannot be used, if so. */
export const dbKeychain = () => invoke<Failure | null>("db_keychain");
/** Answers why the password could not be saved, if so. */
export const dbSave = (root: string, connection: Connection, secrets: Secrets) =>
  withVault(() => invoke<Failure | null>("db_save", { root, connection, secrets }));
export const dbRemove = (root: string, id: string) => invoke<void>("db_remove", { root, id });
export const dbTest = (root: string, connection: Connection, secrets: Secrets, trusted: string[]) =>
  withVault(() => invoke<void>("db_test", { root, connection, secrets, trusted }));
/** With `keep`, the typed secrets are saved there. Answers why they could not be, if so. */
export const dbOpen = (root: string, id: string, secrets: Secrets, trusted: string[], keep?: Keep) =>
  withVault(() => invoke<Failure | null>("db_open", { root, id, secrets, trusted, keep }));
export const dbClose = (id: string) => invoke<void>("db_close", { id });
export const dbOpened = () => invoke<string[]>("db_opened");
export const dbSchemas = (id: string) => invoke<Schema[]>("db_schemas", { id });
export const dbShowSchema = (root: string, id: string, schema: string, visible: boolean) => invoke<void>("db_show_schema", { root, id, schema, visible });
export const dbNames = (id: string, schema: string) => invoke<Names>("db_names", { id, schema });
export const dbObjects = (id: string, schema: string) => invoke<DbObject[]>("db_objects", { id, schema });
export const dbTable = (id: string, schema: string, table: string) => invoke<Table>("db_table", { id, schema, table });
/** `key` names the rows for `dbCell`, until `dbForget`. */
export const dbPage = (id: string, key: string, page: Page) => invoke<Rows>("db_page", { id, key, page });
/** Without `cursor` the text must be one statement. */
export const dbQuery = (id: string, key: string, schema: string, text: string, cursor: number | null, write: boolean) =>
  invoke<Rows>("db_query", { id, key, schema, text, cursor, write });
/** The part of a text that `dbQuery` would run. */
export const dbOutline = (text: string, cursor: number | null) => invoke<[number, number] | null>("db_outline", { text, cursor });
/** The page as a query, to go on from there. */
export const dbPageText = (id: string, page: Page) => invoke<string>("db_page_text", { id, page });
/** Remembers a row as it is now. `dbApply` refuses to change one that is no longer so. */
export const dbHold = (id: string, key: string, row: string) => invoke<void>("db_hold", { id, key, row });
export const dbRelease = (id: string, key: string) => invoke<void>("db_release", { id, key });
/** All changes or none. Answers in how many rows. */
export const dbApply = (id: string, key: string, changes: Change[]) => invoke<number>("db_apply", { id, key, changes });
export type Format = "csv" | "tsv" | "json" | "object" | "sql";
/** Rows as text, with their long values whole. Found by `keys` where there are any. `columns` has the chosen ones of each row, or nothing for all. */
export const dbExport = (id: string, key: string, rows: number[], keys: string[], columns: number[][], format: Format) =>
  invoke<string>("db_export", { id, key, rows, keys, columns, format });
export type Joined = { end: number | null; from: number; text: string };
/** Where a query goes after the others of a text. */
export const dbQueryJoin = (text: string, more: string) => invoke<Joined>("db_query_join", { text, more });
/** The query of a database that was written last. */
export const dbQueryLatest = (id: string, schema: string) => invoke<string | null>("db_query_latest", { id, schema });
export const dbQueries = (id: string) => invoke<SavedQuery[]>("db_queries", { id });
export const dbQueryCreate = (id: string, schema: string, name: string, text: string) => invoke<string>("db_query_create", { id, schema, name, text });
export const dbQueryRead = (id: string, schema: string, name: string) => invoke<string>("db_query_read", { id, schema, name });
export const dbQueryWrite = (id: string, schema: string, name: string, text: string) => invoke<void>("db_query_write", { id, schema, name, text });
export const dbQueryRename = (id: string, schema: string, name: string, to: string, next: string) =>
  invoke<string>("db_query_rename", { id, schema, name, to, new: next });
export const dbQueryRemove = (id: string, schema: string, name: string) => invoke<void>("db_query_remove", { id, schema, name });
export const dbCell = (id: string, key: string, row: number, column: number) => invoke<Whole>("db_cell", { id, key, row, column });
export const dbForget = (id: string, key: string) => invoke<void>("db_forget", { id, key });
export const dbCancel = (id: string, lane: Lane) => invoke<void>("db_cancel", { id, lane });

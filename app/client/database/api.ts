/** The database commands of `app/core/src/db`, and what they answer. */
import { invoke } from "@tauri-apps/api/core";
import { withVault } from "../vault";

export type Ssh = { host: string; port: number | null; user: string; key: string };
/** Where its passwords are: nowhere, in the system's keychain or in Brisa's encrypted file. */
export type Keep = "none" | "keychain" | "file";
export type Connection = {
  id: string;
  name: string;
  kind: "mysql";
  host: string;
  port: number;
  user: string;
  database: string;
  tls: "off" | "on" | "verify";
  ca: string;
  ssh: Ssh | null;
  keep: Keep;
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
export type Head = { name: string; number: boolean };
export type Rows = { columns: Head[]; rows: Cell[][]; more: boolean; affected: number | null; took: number };
export type Whole = { text: string; size: number; binary: boolean; cut: boolean };
export type Order = { column: string; descending: boolean };
export type Page = { schema: string; table: string; filter: string; order: Order | null; offset: number };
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
export const dbSchemas = (id: string) => invoke<string[]>("db_schemas", { id });
export const dbObjects = (id: string, schema: string) => invoke<DbObject[]>("db_objects", { id, schema });
export const dbTable = (id: string, schema: string, table: string) => invoke<Table>("db_table", { id, schema, table });
/** `key` names the rows for `dbCell`, until `dbForget`. */
export const dbPage = (id: string, key: string, page: Page) => invoke<Rows>("db_page", { id, key, page });
/** Without `cursor` the text must be one statement. */
export const dbQuery = (id: string, key: string, schema: string, text: string, cursor: number | null, write: boolean) =>
  invoke<Rows>("db_query", { id, key, schema, text, cursor, write });
export const dbCell = (id: string, key: string, row: number, column: number) => invoke<Whole>("db_cell", { id, key, row, column });
export const dbForget = (id: string, key: string) => invoke<void>("db_forget", { id, key });
export const dbCancel = (id: string, lane: Lane) => invoke<void>("db_cancel", { id, lane });

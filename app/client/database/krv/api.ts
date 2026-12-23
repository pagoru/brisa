/** The commands of a Deno KRV connection, and how its values read. */
import { invoke } from "../../invoke";
import type { Cell } from "../api";

export type Krv = { file: string; name: string; where: "file" | "url" | "default"; path: string; url: string; secrets: "file" | "saved" | "env"; migrations: string };
export type KrvField = {
  name: string;
  type: string;
  /** The character of its transform, or nothing. */
  stored: string;
  optional: boolean;
  key: boolean;
  ref?: string;
  options?: string[];
  plain: "string" | "number" | "boolean" | "option" | "json" | "time";
  /** Why it cannot be written. */
  fixed: string;
};
export type KrvTableInfo = {
  name: string;
  key: string[];
  count: number;
  deleted: number;
  fields: KrvField[];
  indexes: { name: string; fields: string[]; unique: boolean; using: string }[];
  incoming: { table: string; field: string; unset: string }[];
};
export type KrvPage = { table: string; where: string; filter: string; reverse: boolean; deleted: boolean; offset: number };
export type KrvRowData = { key: (string | number)[]; values: Record<string, unknown>; version: string };
export type KrvRows = { rows: KrvRowData[]; more: boolean; took: number; how: string; fixed: string | null };
export type KrvMigrationInfo = { name: string; file: string; at: number | null; took: number | null };
export type KrvRef = { table: string; field: string; count: number; required: boolean };
export type KrvChange = { key: KrvRowData["key"]; version: string; cells: Record<string, string | null> };
type Of = { id: string };

export const krvFind = (root: string) => invoke<{ file: string; name: string; tables: number }[]>("krv_find", { root });
export const krvTables = (id: string) => invoke<KrvTableInfo[]>("krv_tables", { id });
export const krvMigrations = (id: string) => invoke<KrvMigrationInfo[]>("krv_migrations", { id });
export const krvMigrate = (id: string) => invoke<void>("krv_migrate", { id });
export const krvRows = (id: string, page: KrvPage) => invoke<KrvRows>("krv_rows", { id, page });
export const krvSave = (id: string, table: string, changes: KrvChange[]) => invoke<void>("krv_save", { id, table, changes });
export const krvInsert = (id: string, table: string, cells: Record<string, string | null>) => invoke<KrvRowData["key"]>("krv_insert", { id, table, cells });
export const krvRefs = (id: string, table: string, key: KrvRowData["key"]) => invoke<KrvRef[]>("krv_refs", { id, table, key });
export const krvDelete = (a: Of & { key: KrvRowData["key"]; options: { soft?: number; cascade?: boolean | "unset" } }) => invoke<void>("krv_delete", a);
export const krvRestore = (id: string, key: KrvRowData["key"]) => invoke<void>("krv_restore", { id, key });
export const krvCompare = (id: string, key: KrvRowData["key"], field: string, plain: string) => invoke<boolean>("krv_compare", { id, key, field, plain });
export const krvPurge = (id: string) => invoke<number>("krv_purge", { id });
export const krvBackup = (id: string, path: string, password: string, restore: boolean) => invoke<void>("krv_backup", { id, path, password, restore });
export const krvNames = (id: string, table: string) => invoke<{ id: string; name: string }[]>("krv_names", { id, table });
export const krvRun = (id: string, name: string, text: string, write: boolean) =>
  invoke<{ rows: Record<string, unknown>[]; took: number; empty: string }>("krv_run", { id, name, text, write });

export const STORED: Record<string, string> = { "&": "encrypted", "*": "bcrypt", "#": "hashed", "~": "lowercase" };
const two = (n: number) => String(n).padStart(2, "0");
export const time = (at: number) => {
  const d = new Date(at);
  return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())} ${two(d.getHours())}:${two(d.getMinutes())}`;
};
export const cellOf = (value: unknown, plain?: KrvField["plain"]): Cell =>
  value === undefined ? null : plain === "time" ? time(value as number) : typeof value === "string" ? value : JSON.stringify(value) ?? null;
/** `{ status: "paid" }`, as someone would write it. */
export const whereOf = (field: string, value: string) => `{ ${field}: ${JSON.stringify(value)} }`;
export const literalOf = (table: string) => `[${table.split(".").map((p) => JSON.stringify(p)).join(", ")}]`;
/** Tells every card of a connection to read again. */
export const changed = (id: string) => void dispatchEvent(new CustomEvent("brisa:krv", { detail: id }));

// The diagram, which is the `krv` folder of the project.
import type { Model } from "./model";
export type KrvProject = { model: Model; validators: string[]; migrations: KrvMigrationInfo[]; undo: boolean; database: string; host: string; remote: boolean; loose: boolean; /** It is the one that the project's own code opens. */ main: boolean; /** The project has tables of its own. */ own: boolean };
export const krvProject = (id: string) => invoke<KrvProject>("krv_project", { id });
/** Where the tables are drawn: `krv/diagram.json`. */
export const krvPlace = (id: string, places: Record<string, [number, number]>) => invoke<void>("krv_place", { id, places });
export type KrvApply = { id: string; model: Model; name: string; code: string };
/** Writes the files, copies the database and runs the migration on it. All or nothing. */
export const krvApply = (a: KrvApply) => invoke<{ took: number }>("krv_apply", a);
export const krvUndo = (id: string) => invoke<void>("krv_undo", { id });
/** For each step, how many rows it changes, and the ones that need an answer with a few of their values. */
export const krvCheck = (id: string, model: Model) => invoke<Record<string, { rows: number; bad: number; values: string[] }>>("krv_check", { id, model });

export type KrvDatabase = { id: string; name: string; detail: string; remote: boolean };
/** What a file that was chosen turned out to be: `loose` when its tables are not the project's. */
export type KrvChosen = { id: string; loose: boolean };
export type KrvChoice = { path: string } | { create: string } | { url: string; token: string; key: string; pepper: string };
/** The database files in the project, and the ones opened before on this computer. */
export const krvDatabases = (id: string) => invoke<KrvDatabase[]>("krv_databases", { id });
export const krvChoose = (id: string, choice: KrvChoice) => invoke<KrvChosen>("krv_choose", { id, choice });
/** Makes the tables that were worked out from a file's rows the project's. */
export const krvAdopt = (id: string) => invoke<void>("krv_adopt", { id });
/** The database that `krv/mod.ts` opens. */
export const krvDefault = (id: string) => invoke<void>("krv_default", { id });

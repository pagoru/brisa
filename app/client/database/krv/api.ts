/** The commands of the Deno KRV databases, and how their values read. */
import { invoke } from "../../invoke";
import type { Cell } from "../api";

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

/** Whether the project imports deno-krv, and its version. */
export const krvFind = (root: string) => invoke<{ version: string } | null>("krv_find", { root });
export const krvTables = (id: string) => invoke<KrvTableInfo[]>("krv_tables", { id });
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
export type KrvAnswer = {
  rows: Record<string, unknown>[];
  /** What the last expression gives, as it is. */
  json: string;
  took: number;
  empty: string;
  log: string[];
  /** The tables that it read or changed. */
  used: Record<string, "read" | "changed">;
};
/** Runs a file of `krv/calls` where `db` of `krv/mod.ts` is this database. */
export const krvRun = (id: string, name: string, text: string, write: boolean) => invoke<KrvAnswer>("krv_run", { id, name, text, write });
/** Where `queries.ts` keeps the calls: one list for the project, for any of its databases. */
export const CALLS = "krv";
export const IMPORT = 'import { db } from "../mod.ts";\n\n';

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
export type KrvProject = { model: Model; validators: string[]; migrations: KrvMigrationInfo[]; undo: boolean; database: string; host: string; remote: boolean; loose: boolean; /** It is the one that the project's own code opens. */ main: boolean; /** The project has tables of its own. */ own: boolean; /** The database that it is a copy of. */ copy?: string; /** Tables changed on the copy, that the project does not have. */ ahead: boolean; paths: KrvPaths; options: KrvOptions };
export const krvProject = (id: string) => invoke<KrvProject>("krv_project", { id });
/** Where the tables are drawn: `krv/diagram.json`. */
export const krvPlace = (id: string, places: Record<string, [number, number]>) => invoke<void>("krv_place", { id, places });
export type KrvApply = { id: string; model: Model; name: string; code: string };
/** Writes the files, copies the database and runs the migration on it. All or nothing. */
export const krvApply = (a: KrvApply) => invoke<{ took: number }>("krv_apply", a);
export const krvUndo = (id: string) => invoke<void>("krv_undo", { id });
/** For each step, how many rows it changes, and the ones that need an answer with a few of their values. */
export const krvCheck = (id: string, model: Model) => invoke<Record<string, { rows: number; bad: number; values: string[] }>>("krv_check", { id, model });

export type KrvDatabase = { id: string; name: string; detail: string; remote: boolean; main: boolean; copy: boolean; /** Without tables: plain Deno KV. */ plain?: boolean };
/** What a file that was chosen turned out to be: `loose` when its tables are not the project's. */
export type KrvChosen = { id: string; loose: boolean };
export type KrvChoice = { path: string } | { create: string } | { url: string; token: string; key: string; pepper: string };
/** The database files in the project, and the ones opened before on this computer. */
export const krvDatabases = (root: string) => invoke<KrvDatabase[]>("krv_databases", { root });
/** Forgets one that was opened, or deletes a copy. */
export const krvForget = (id: string) => invoke<void>("krv_forget", { id });
export const krvChoose = (id: string, choice: KrvChoice) => invoke<KrvChosen>("krv_choose", { id, choice });
/** Makes the tables that were worked out from a file's rows the project's. */
export const krvAdopt = (id: string) => invoke<void>("krv_adopt", { id });
/** The database that `krv/mod.ts` opens. */
export const krvDefault = (id: string) => invoke<void>("krv_default", { id });

/** A copy to try things on: of the database, or of one of its backups. It touches neither the database nor the files of the project. */
export const krvCopy = (id: string, backup?: string) => invoke<string>("krv_copy", { id, backup });
/** Gives the project the tables and migrations that were made on a copy. Answers the database that it is a copy of. */
export const krvKeep = (id: string) => invoke<string>("krv_keep", { id });

/** `since`: how many rows changed after it. */
export type KrvSaved = { name: string; at: number; why: string; size: number; rows: number; since: number };
export const krvBackups = (id: string) => invoke<KrvSaved[]>("krv_backups", { id });
export const krvSnapshot = (id: string) => invoke<void>("krv_snapshot", { id });
/** The database as it was. How it is now is backed up first. */
export const krvReturn = (id: string, name: string) => invoke<void>("krv_return", { id, name });
export const krvDrop = (id: string, name: string) => invoke<void>("krv_drop", { id, name });

export type KrvCheck = { name: string; state: "good" | "bad" | "off"; text: string; rows: { table: string; where: string; text: string }[] };
/** Reads all of the database and changes nothing. */
export const krvTest = (id: string) => invoke<KrvCheck[]>("krv_test", { id });
/** Adds made-up rows that fit the tables. Answers how many. */
export const krvFill = (id: string, tables: string[], count: number) => invoke<number>("krv_fill", { id, tables, count });

/** What each database keeps for itself. Without a value it goes by Settings > Databases. */
export type KrvOptions = {
  /** In the list, in place of its file. */
  name: string;
  readOnly: boolean;
  confirm: "" | "on" | "off";
  before: "" | "on" | "off";
  daily: "" | "on" | "off";
  keep: number | null;
  /** Where the key and the pepper come from: the file next to the database, variables, or typed and kept in the keychain. */
  secrets: "file" | "env" | "typed";
  keyName: string;
  pepperName: string;
};
export const krvSet = (id: string, options: Partial<KrvOptions>) => invoke<void>("krv_set", { id, options });
/** Where the project has its code, from its root. In brisa.json, when it is not the krv folder. */
export type KrvPaths = { tables: string; migrations: string; app: string };
/** Whether a file or folder is already there. */
export const krvThere = (root: string, path: string) => invoke<boolean>("krv_there", { root, path });
/** Uses other files, or moves the ones there are, with what imports them. */
export const krvPaths = (id: string, paths: Partial<KrvPaths>) => invoke<void>("krv_paths", { id, paths });
/** Moves the file of a database, with its secrets. */
export const krvMove = (id: string, path: string) => invoke<void>("krv_move", { id, path });
/** Deletes every row, or the whole database. A backup is made first. */
export const krvEmpty = (id: string) => invoke<void>("krv_empty", { id });
export const krvRemoveFile = (id: string) => invoke<void>("krv_remove_file", { id });
/** The folder of a path, with its slash. */
export const folderOf = (path: string) => path.slice(0, path.lastIndexOf("/") + 1);
export const callFile = (paths: KrvPaths, name: string) => `${folderOf(paths.app)}calls/${name}.ts`;
/** Next to its file. */
export const backupsOf = (project: KrvProject) => `${folderOf(project.database)}backups`;

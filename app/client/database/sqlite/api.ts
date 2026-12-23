/** The commands of the SQLite databases, and how their values read. */
import { invoke } from "../../invoke";
import type { Cell, Rows } from "../api";
import { literalText } from "./language";
import type { Model, View } from "./model";

export type LiteField = {
  name: string;
  type: string;
  optional: boolean;
  key: boolean;
  /** The table and column that it refers to. */
  ref?: { table: string; field: string };
  options?: string[];
  /** Shown as a placeholder when a row is made. */
  default?: string;
  plain: "text" | "number" | "boolean" | "option" | "json" | "date" | "blob";
};
export type LiteTableInfo = {
  name: string;
  /** It only reads others. */
  view: boolean;
  count: number;
  fields: LiteField[];
  incoming: { table: string; field: string; column: string; onDelete: string }[];
};
export type LitePage = { table: string; where: string; order: string; offset: number };
/** `key`: the values of the key, or the number that SQLite gives each row, as JSON. */
export type LiteRow = { key: string; values: Record<string, Cell> };
export type LiteRows = { rows: LiteRow[]; more: boolean; took: number; /** How SQLite finds them. */ how: string; fixed: string | null; sql: string };
export type LiteMigration = { name: string; file: string; at: number | null };
export type LiteRef = { table: string; field: string; count: number; where: string };
export type LiteChange = { key: string; cells: { column: string; value: string | null; before: Cell }[] };

/** An SQLite file in the project, if there is one. */
export const liteFind = (root: string) => invoke<{ file: string } | null>("sqlite_find", { root });
export const liteTables = (id: string) => invoke<LiteTableInfo[]>("sqlite_tables", { id });
export const liteMigrate = (id: string) => invoke<void>("sqlite_migrate", { id });
export const liteRows = (id: string, page: LitePage) => invoke<LiteRows>("sqlite_rows", { id, page });
export const liteSave = (id: string, table: string, changes: LiteChange[]) => invoke<void>("sqlite_save", { id, table, changes });
/** Answers the key of the row. Columns that are not given get their default. */
export const liteInsert = (id: string, table: string, cells: Record<string, string | null>) => invoke<string>("sqlite_insert", { id, table, cells });
export const liteRefs = (id: string, table: string, key: string) => invoke<LiteRef[]>("sqlite_refs", { id, table, key });
/** What a delete takes along. It is tried in a transaction that is taken back. */
export type LiteTried = { gone: { table: string; count: number }[]; emptied: { table: string; count: number }[]; stopped: string };
export const liteTry = (id: string, table: string, key: string) => invoke<LiteTried>("sqlite_try_delete", { id, table, key });
export const liteDelete = (id: string, table: string, key: string) => invoke<void>("sqlite_delete", { id, table, key });
export const liteNames = (id: string, table: string) => invoke<{ id: string; name: string }[]>("sqlite_names", { id, table });

/** A line of the plan, as SQLite tells it and in plain words. */
export type LitePlan = { depth: number; text: string; about: string; slow: boolean };
export type LiteAnswer = {
  rows: Rows | null;
  json: string;
  /** Rows changed, for what gives no rows. */
  changed: number;
  took: number;
  plan: LitePlan[];
  used: Record<string, "read" | "changed">;
};
/** Runs one statement, or several and answers the last. In one transaction, so all of them or none. */
export const liteRun = (id: string, text: string, values: Record<string, string>, write: boolean) => invoke<LiteAnswer>("sqlite_run", { id, text, values, write });
/** Where `queries.ts` keeps the queries: one list for the project, for any of its databases. */
export const QUERIES = "sqlite";

const two = (n: number) => String(n).padStart(2, "0");
export const time = (at: number) => {
  const d = new Date(at);
  return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())} ${two(d.getHours())}:${two(d.getMinutes())}`;
};
export const plainOf = (cell: Cell) => (cell !== null && typeof cell === "object" ? cell.text : cell);
export const whereOf = (field: string, value: string) => literalText(field, value);
/** Tells every card of a database to read again. */
export const changed = (id: string) => void dispatchEvent(new CustomEvent("brisa:sqlite", { detail: id }));

export type LiteProject = {
  model: Model;
  views: View[];
  migrations: LiteMigration[];
  undo: boolean;
  database: string;
  host: string;
  /** Not made by this project's migrations. Its tables are changed directly. */
  loose: boolean;
  /** The project's own code opens it. */
  main: boolean;
  /** The project has migrations. */
  own: boolean;
  copy?: string;
  /** Migrations made on the copy, that the project does not have. */
  ahead: boolean;
  paths: LitePaths;
  options: LiteOptions;
  /** Its size, and how much of it is free. */
  size: number;
  free: number;
  version: string;
};
export const liteProject = (id: string) => invoke<LiteProject>("sqlite_project", { id });
/** Where the tables are drawn: `db/diagram.json`. */
export const litePlace = (id: string, places: Record<string, [number, number]>) => invoke<void>("sqlite_place", { id, places });
/** Backs up, writes the migration and runs it. All or nothing. */
export const liteApply = (a: { id: string; name: string; code: string; places: Record<string, [number, number]> }) => invoke<{ took: number }>("sqlite_apply", a);
export const liteUndo = (id: string) => invoke<void>("sqlite_undo", { id });
/** For each step, the rows of its table, and those that need an answer with a few of their values. */
export const liteCheck = (id: string, model: Model) => invoke<Record<string, { rows: number; bad: number; values: string[] }>>("sqlite_check", { id, model });

export type LiteDatabase = { id: string; name: string; detail: string; main: boolean; copy: boolean };
export const liteDatabases = (root: string) => invoke<LiteDatabase[]>("sqlite_databases", { root });
export const liteForget = (id: string) => invoke<void>("sqlite_forget", { id });
export const liteChoose = (id: string, choice: { path: string } | { create: string }) => invoke<{ id: string }>("sqlite_choose", { id, choice });
/** Writes the tables of a file as the project's first migration. */
export const liteAdopt = (id: string) => invoke<void>("sqlite_adopt", { id });
export const liteDefault = (id: string) => invoke<void>("sqlite_default", { id });
/** A copy to try things on: of the database, or of one of its backups. */
export const liteCopy = (id: string, backup?: string) => invoke<string>("sqlite_copy", { id, backup });
export const liteKeep = (id: string) => invoke<string>("sqlite_keep", { id });

export type LiteSaved = { name: string; at: number; why: string; size: number; rows: number; since: number };
export const liteBackups = (id: string) => invoke<LiteSaved[]>("sqlite_backups", { id });
export const liteSnapshot = (id: string) => invoke<void>("sqlite_snapshot", { id });
export const liteReturn = (id: string, name: string) => invoke<void>("sqlite_return", { id, name });
export const liteDrop = (id: string, name: string) => invoke<void>("sqlite_drop", { id, name });

export type LiteProblem = { name: string; state: "good" | "bad" | "off"; text: string; rows: { table: string; where: string; text: string }[] };
/** Reads all of the database and changes nothing. */
export const liteTest = (id: string) => invoke<LiteProblem[]>("sqlite_test", { id });
export const liteFill = (id: string, tables: string[], count: number) => invoke<number>("sqlite_fill", { id, tables, count });
/** Writes the file again without its free space. Answers how many bytes it lost. */
export const liteCompact = (id: string) => invoke<number>("sqlite_compact", { id });

/** What each database keeps for itself. Without a value it goes by Settings > Databases. */
export type LiteOptions = {
  name: string;
  readOnly: boolean;
  foreignKeys: boolean;
  journal: "wal" | "delete";
  /** Milliseconds to wait while another program writes. */
  wait: number;
  confirm: "" | "on" | "off";
  before: "" | "on" | "off";
  daily: "" | "on" | "off";
  keep: number | null;
};
export const liteSet = (id: string, options: Partial<LiteOptions>) => invoke<void>("sqlite_set", { id, options });
/** Where the project has its code, from its root. In brisa.json, when it is not the db folder. */
export type LitePaths = { migrations: string; app: string };
export const liteThere = (root: string, path: string) => invoke<boolean>("sqlite_there", { root, path });
export const litePaths = (id: string, paths: Partial<LitePaths>) => invoke<void>("sqlite_paths", { id, paths });
export const liteMove = (id: string, path: string) => invoke<void>("sqlite_move", { id, path });
export const liteEmpty = (id: string) => invoke<void>("sqlite_empty", { id });
export const liteRemoveFile = (id: string) => invoke<void>("sqlite_remove_file", { id });
export const folderOf = (path: string) => path.slice(0, path.lastIndexOf("/") + 1);
export const queryFile = (paths: LitePaths, name: string) => `${folderOf(paths.app)}queries/${name}.sql`;
export const backupsOf = (project: LiteProject) => `${folderOf(project.database)}backups`;

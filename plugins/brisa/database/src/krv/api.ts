/** The commands of the Deno KRV databases, and how their values read. */
import { invoke } from "@brisa/parts/invoke";
import { setting } from "@brisa/parts/settings/store";
import { withVault } from "@brisa/parts/vault";
import type { Cell, Format, Keep } from "@brisa/parts/database/api";

export type KrvField = {
  name: string;
  type: string;
  /** The character of its transform, or nothing. */
  stored: string;
  optional: boolean;
  key: boolean;
  ref?: string;
  options?: string[];
  plain: "string" | "number" | "boolean" | "option" | "json" | "time" | "date" | "bigint";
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

// A database is named by its project and its key there: a path, or what the service made up for a copy or a remote one.
const idOf = (root: string, key: string) => `${root}\0${key}`;
const cut = (id: string) => ({ root: id.slice(0, id.indexOf("\0")), key: id.slice(id.indexOf("\0") + 1) });
/** What Settings > Databases says. A database may have its own. */
const general = () => ({ before: setting("database.krv.backupBeforeMigration"), daily: setting("database.krv.dailyBackup"), keep: setting("database.krv.keepBackups") });
/** Asks the service of app/core/krv. */
const ask = <T>(id: string, method: string, args: object = {}) => withVault(() => invoke<T>("krv", { service: "krv", ...cut(id), method, args: { ...args, general: general() } }));

/** How the project imports deno-krv, if it does. */
export const krvFind = (root: string) => invoke<string | null>("krv_find", { root });
/** When its project closes. Those of plain Deno KV too. */
export const krvClose = (root: string) => invoke<void>("krv_stop", { root });
export const krvTables = (id: string) => ask<KrvTableInfo[]>(id, "tables");
/** Runs what is pending, or only up to a migration. Backs up first, and puts everything back when one fails. */
export const krvMigrate = (id: string, upTo?: string) => ask<{ took: number; backup: string }>(id, "migrate", { upTo });
export const krvRows = (id: string, page: KrvPage) => ask<KrvRows>(id, "rows", { page });
export const krvSave = (id: string, table: string, changes: KrvChange[]) => ask<void>(id, "save", { table, changes });
export const krvInsert = (id: string, table: string, cells: Record<string, string | null>) => ask<KrvRowData["key"]>(id, "insert", { table, cells });
export const krvRefs = (id: string, table: string, key: KrvRowData["key"]) => ask<KrvRef[]>(id, "refs", { table, key });
export const krvDelete = (id: string, key: KrvRowData["key"], options: { soft?: number; cascade?: boolean | "unset" }) => ask<void>(id, "delete", { key, options });
export const krvRestore = (id: string, key: KrvRowData["key"]) => ask<void>(id, "restore", { key });
export const krvCompare = (id: string, key: KrvRowData["key"], field: string, plain: string) => ask<boolean>(id, "compare", { key, field, plain });
export const krvPurge = (id: string) => ask<number>(id, "purge");
/** Makes a backup file with a password, or puts the database back as one has it. */
export const krvBackup = (id: string, path: string, password: string, restore: boolean) => withVault(() => invoke<void>("krv_file", { ...cut(id), path, password, restore, general: general() }));
export const krvNames = (id: string, table: string) => ask<{ id: string; name: string }[]>(id, "names", { table });
/** Rows as text. `columns` are the chosen ones of each row, or nothing for all. */
export const krvText = (names: string[], rows: unknown[][], columns: number[][], format: Format) => {
  const used = columns.length ? names.map((_, i) => i).filter((i) => columns.some((c) => c.includes(i))) : names.map((_, i) => i);
  // In a list of its own, as nothing at all is another thing.
  return invoke<string>("krv_text", { names: used.map((i) => names[i]), rows: rows.map((row, n) => used.map((i) => (!columns.length || columns[n].includes(i) ? [row[i] ?? null] : null))), format });
};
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
/** Runs a call where the `openKRV` of the project gives this database. */
export const krvRun = (id: string, name: string, text: string, write: boolean) => ask<KrvAnswer>(id, "run", { name, text, write });
/** Ends the call that runs. */
export const krvEnd = (id: string) => ask<void>(id, "stop");
/** The file with `openKRV` of each project, from the last answer. */
const apps: Record<string, string> = {};
/** Where `queries.ts` keeps the calls: a folder of the project, for any of its databases. */
export const rootOf = (id: string) => id.slice(0, id.indexOf("\0"));
export const callsIn = (root: string) => `krv:${root}/${folderOf(apps[root] ?? "krv/mod.ts")}calls`;
/** What a new call starts with. */
export const importIn = (root: string) => `import { db } from "../${(apps[root] ?? "krv/mod.ts").split("/").at(-1)}";\n\n`;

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
import type { Model } from "@brisa/core/krv/model";
export type KrvProject = {
  model: Model;
  validators: string[];
  migrations: KrvMigrationInfo[];
  /** Ran here, but not in the list of the project: of another environment, or deleted. */
  others: { name: string; at: number; took: number }[];
  /** Tables that are not as they were when this database was opened last. */
  changed: string[];
  undo: boolean;
  /** Nothing, when there is none yet. */
  database: string;
  remote: boolean;
  /** Its tables are not the project's: they were worked out from the rows. */
  loose: boolean;
  /** It is the one that the project's own code opens. */
  main: boolean;
  /** The project has tables of its own. */
  own: boolean;
  /** Where the project's code expects it. */
  suggested: string;
  /** The database that it is a copy of. */
  copy?: string;
  /** Tables changed on the copy, that the project does not have. */
  ahead: boolean;
  paths: KrvPaths;
  options: KrvOptions;
  /** Its app has a list of migrations for each, such as development and production. Empty when it has one. */
  environments: { all: string[]; now: string };
};
export const krvProject = async (id: string) => {
  const project = await ask<KrvProject>(id, "project");
  apps[cut(id).root] = project.paths.app;
  return project;
};
/** Changes when the files that its tables come from do. */
/** Before everything is read again: what other programs did to the database, such as migrations that the app ran, counts from now on. */
export const krvRefresh = (id: string) => ask<void>(id, "refresh");
/** Another one after each change of the database, whoever makes it. Nothing for a remote one. */
export const krvVersion = (id: string) => ask<string | null>(id, "version");
export const krvStamp = (id: string) => ask<string>(id, "stamp");
/** Where the tables are drawn: `diagram.json`, next to them. */
export const krvPlace = (id: string, places: Record<string, [number, number]>) => ask<void>(id, "place", { places });
export type KrvApply = { model: Model; name: string; code: string };
/** Writes the files, copies the database and runs the migration on it. All or nothing. */
export const krvApply = (id: string, a: KrvApply) => ask<{ took: number }>(id, "apply", a);
/** The file with the tables, as it will be. */
export const krvPreview = (id: string, model: Model) => ask<string>(id, "preview", { model });
export const krvUndo = (id: string) => ask<void>(id, "undo");
/** For each step, how many rows it changes, and the ones that need an answer with a few of their values. */
export const krvCheck = (id: string, model: Model) => ask<Record<string, { rows: number; bad: number; values: string[] }>>(id, "check", { model });

export type KrvDatabase = { id: string; name: string; detail: string; remote: boolean; main: boolean; copy: boolean; /** Its setup was done. */ ready: boolean; /** The project has tables, but no database here yet. */ none: boolean };
/** What was chosen turned out to be: `loose` when its tables are not the project's. */
export type KrvChosen = { id: string; loose: boolean };
export type KrvSecrets = { key: string; pepper: string; token: string };
export type KrvChoice = { path: string } | { create: string } | { url: string; secrets: KrvSecrets; keep: Keep };
/** The database files in the project, and the ones opened before on this computer. */
export const krvDatabases = async (root: string): Promise<KrvDatabase[]> => {
  const { app, all } = await ask<{ app: string; all: KrvDatabase[] }>(idOf(root, ""), "databases");
  apps[root] = app;
  return all.map((d) => ({ ...d, id: idOf(root, d.id), none: d.id === "none" }));
};
/** Forgets one that was opened, or deletes a copy. */
export const krvForget = (id: string) => ask<void>(id, "forget");
export const krvChoose = async (root: string, choice: KrvChoice): Promise<KrvChosen> => {
  const { id, loose } = await withVault(() => invoke<KrvChosen>("krv_choose", { service: "krv", root, choice, general: general() }));
  return { id: idOf(root, id), loose };
};
/** What the setup of a database asks, with what was found in the project. */
export type KrvSetup = {
  database: string;
  remote: boolean;
  main: boolean;
  suggested: string;
  options: KrvOptions;
  /** Files and folders that could be each one. */
  found: Record<keyof KrvPaths, string[]>;
  paths: KrvPaths;
  /** The file with the tables is there, with these. */
  there: boolean;
  tables: string[];
  error: string;
  /** Whether the database has other tables than the project, and how many migrations it lacks. Nothing when it cannot be read yet. */
  fits?: { loose: boolean; pending: number };
  /** The app has a list of its own of its migrations, so their folder is not asked. */
  listed: boolean;
  migrations: number;
  environments: KrvProject["environments"];
};
/** The one of a database, or of a new one. */
export const newIn = (root: string) => idOf(root, "none");
export const krvSetup = (id: string, paths: Partial<KrvPaths>, environment?: string) => ask<KrvSetup>(id, "setup", { paths, environment });
/** Keeps what was answered. `create` makes the database. Answers its id. */
export const krvReady = async (id: string, a: { paths: Partial<KrvPaths>; options: Partial<KrvOptions>; create?: string }) => idOf(cut(id).root, await ask<string>(id, "ready", a));
/** What was typed for a database. An empty one stays as it was. */
export const krvSecrets = (id: string, secrets: KrvSecrets, keep: Keep) => withVault(() => invoke<void>("krv_secrets", { service: "krv", ...cut(id), secrets, keep }));
export const isRemote = (id: string) => cut(id).key.startsWith("r:");
/** Makes the tables that were worked out from a file's rows the project's. */
export const krvAdopt = (id: string) => ask<void>(id, "adopt");
/** The database that the project's code opens. */
export const krvDefault = (id: string) => ask<void>(id, "default");

/** A copy to try things on: of the database, or of one of its backups. It touches neither the database nor the files of the project. */
export const krvCopy = async (id: string, backup?: string) => idOf(cut(id).root, await ask<string>(id, "copy", { backup }));
/** Gives the project the tables and migrations that were made on a copy. Answers the database that it is a copy of. */
export const krvKeep = async (id: string) => idOf(cut(id).root, await ask<string>(id, "keep"));

/** `since`: how many rows changed after it. */
export type KrvSaved = { name: string; at: number; why: string; size: number; rows: number; since: number };
export const krvBackups = (id: string) => ask<KrvSaved[]>(id, "backups");
export const krvSnapshot = (id: string) => ask<void>(id, "snapshot");
/** The database as it was. How it is now is backed up first. */
export const krvReturn = (id: string, name: string) => ask<void>(id, "return", { name });
export const krvDrop = (id: string, name: string) => ask<void>(id, "drop", { name });

export type KrvCheck = { name: string; state: "good" | "bad" | "off"; text: string; rows: { table: string; where: string; text: string }[] };
/** Reads all of the database and changes nothing. */
export const krvTest = (id: string) => ask<KrvCheck[]>(id, "test");
/** Adds made-up rows that fit the tables. Answers how many. */
export const krvFill = (id: string, tables: string[], count: number) => ask<number>(id, "fill", { tables, count });

/** What each database keeps for itself. Without a value it goes by Settings > Databases. */
export type KrvOptions = {
  /** Which list of migrations it has. Empty is the one it ran. */
  environment: string;
  /** In the list, in place of its file. */
  name: string;
  readOnly: boolean;
  confirm: "" | "on" | "off";
  before: "" | "on" | "off";
  daily: "" | "on" | "off";
  keep: number | null;
  /** Seconds between looks at what other programs changed. 0 is never, and `null` as Settings says. */
  refresh: number | null;
  /** Where the key and the pepper come from: the file next to the database, variables, or typed. */
  secrets: "file" | "env" | "typed";
  keyName: string;
  pepperName: string;
};
export const krvSet = (id: string, options: Partial<KrvOptions>) => ask<void>(id, "set", { options });
/** Where the project has its code, from its root. In brisa.json, when it was chosen. */
export type KrvPaths = { tables: string; migrations: string; app: string };
/** Whether a file or folder is already there. */
export const krvThere = (root: string, path: string) => ask<boolean>(idOf(root, ""), "there", { path });
/** Uses other files, or moves the ones there are, with what imports them. */
export const krvPaths = (id: string, paths: Partial<KrvPaths>) => ask<void>(id, "paths", { paths });
/** Moves the file of a database, with its secrets. Answers its new id. */
export const krvMove = async (id: string, path: string) => idOf(cut(id).root, await ask<string>(id, "move", { path }));
/** Deletes every row, or the whole database. */
export const krvEmpty = (id: string) => ask<void>(id, "empty");
export const krvRemoveFile = (id: string) => ask<void>(id, "remove_file");
/** The folder of a path, with its slash. */
export const folderOf = (path: string) => path.slice(0, path.lastIndexOf("/") + 1);
export const callFile = (paths: KrvPaths, name: string) => `${folderOf(paths.app)}calls/${name}.ts`;
/** Next to its file. */
export const backupsOf = (project: KrvProject) => `${folderOf(project.database)}backups`;

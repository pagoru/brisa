/** What the card asks of the SQLite databases (app/core/src/sqlite), and how their values read. */
import { invoke } from "@brisa/parts/invoke";
import { setting } from "@brisa/parts/settings/store";
import { krvText } from "../krv/api";
import type { Cell, Format, Rows } from "@brisa/parts/database/api";
import { literalText } from "./language";
import { lit, q, type Model, type Step, type Trigger, type View } from "./model";
import { infosOf, isSql, keySql, modelOf, type Places, type RawSchema } from "./schema";
import { fillFor } from "./fill";
import { problemsOf, type RawTest } from "./problems";
import { planOf, type LitePlan } from "./plan";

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
  /** Worked out from others. */
  generated?: boolean;
  plain: "text" | "number" | "boolean" | "option" | "json" | "date" | "blob";
};
export type LiteTableInfo = {
  name: string;
  /** It only reads others. */
  view: boolean;
  /** Nothing when it takes too long. */
  count: number | null;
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


// A database is named by its project and its key there: a path, `c:1` for a copy, or `none` before there is one.
const MARK = "sqlite\0";
const idOf = (root: string, key: string) => `${MARK}${root}\0${key}`;
const cut = (id: string) => { const [, root, key] = id.split("\0"); return { root, key }; };
export const rootOf = (id: string) => cut(id).root;
/** What Settings > Databases says. A database may have its own. */
const general = () => ({ before: setting("database.sqlite.backupBeforeMigration"), daily: setting("database.sqlite.dailyBackup"), keep: setting("database.sqlite.keepBackups") });
export const ask = <T>(id: string, method: string, args?: object) => invoke<T>("sqlite", { ...cut(id), ask: args ? { method, args } : { method }, general: general() });

/** Something of SQLite in the project, if there is. */
export const liteFind = (root: string) => ask<string | null>(idOf(root, ""), "find");
const read = (id: string) => ask<{ schema: RawSchema; counts: Record<string, number | null> }>(id, "tables");
export const liteTables = async (id: string) => { const { schema, counts } = await read(id); return infosOf(schema, counts); };
/** Runs what is pending, or only up to a migration. Backs up first. All of it or nothing. */
export const liteMigrate = (id: string, upTo?: string) => ask<{ took: number; backup: string }>(id, "migrate", { upTo: upTo ?? null });
export const liteRows = async (id: string, page: LitePage): Promise<LiteRows> => {
  const { plan, ...rows } = await ask<Omit<LiteRows, "how"> & { plan: string | null }>(id, "rows", { page });
  const index = /^SEARCH .* USING (?:COVERING )?INDEX (\S+)/.exec(plan ?? "")?.[1];
  return { ...rows, how: !plan ? "" : /PRIMARY KEY/.test(plan) || index?.startsWith("sqlite_autoindex") ? "by key" : index ? `index ${index}` : /^SCAN/.test(plan) ? "reads every row" : "" };
};
export const liteSave = (id: string, table: string, changes: LiteChange[]) => ask<void>(id, "save", { table, changes });
/** Answers the key of the row. Columns that are not given get their default. */
export const liteInsert = (id: string, table: string, cells: Record<string, string | null>) => ask<string>(id, "insert", { table, cells });
type Probed = { rows: number; found: number; values: string[]; at: string[] };
/** Counts rows, each time by a condition in SQL. */
export const probe = (id: string, asked: { id: string; table: string; where: string | null; value: string | null }[]) => ask<Record<string, Probed>>(id, "probe", { asked });
/** The rows that refer to one. */
export const liteRefs = async (id: string, table: LiteTableInfo, key: string): Promise<LiteRef[]> => {
  const [value, ...more] = JSON.parse(key) as unknown[];
  if (more.length || !table.incoming.length) return [];
  const all = table.incoming.map((r) => ({ table: r.table, field: r.field, where: isSql(r.field, value) }));
  const found = await probe(id, all.map((r, i) => ({ id: String(i), table: r.table, where: r.where, value: null })));
  return all.map((r, i) => ({ ...r, count: found[i].found }));
};
/** What a delete takes along. It is tried in a transaction that is taken back. */
export type LiteTried = { gone: { table: string; count: number }[]; emptied: { table: string; count: number }[]; stopped: string };
export const liteTry = async (id: string, table: LiteTableInfo, key: string): Promise<LiteTried> => {
  const { stopped, gone, changed } = await ask<{ stopped: boolean; gone: Record<string, number>; changed: Record<string, number> }>(id, "tryDelete", { table: table.name, key });
  const list = (all: Record<string, number>) => Object.entries(all).map(([table, count]) => ({ table, count }));
  if (!stopped) return { gone: list(gone), emptied: list(changed), stopped: "" };
  const holds = (await liteRefs(id, table, key)).filter((r) => r.count && !/CASCADE|SET NULL/.test(table.incoming.find((i) => i.table === r.table && i.field === r.field)!.onDelete));
  return {
    gone: [], emptied: [],
    stopped: holds.length ? `It cannot be deleted while ${holds.map((r) => `${r.count} ${r.count === 1 ? "row needs" : "rows need"} it, by ${r.table}.${r.field}`).join(", and ")}. The relation says so, and you can change it in the diagram.` : "It cannot be deleted, because a row that would go with it is needed by another.",
  };
};
export const liteDelete = (id: string, table: string, key: string) => ask<void>(id, "delete", { table, key });
export const liteNames = (id: string, table: string) => ask<{ id: string; name: string }[]>(id, "names", { table });

export type { LitePlan };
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
export const liteRun = async (id: string, text: string, values: Record<string, string>, write: boolean): Promise<LiteAnswer> => {
  const { plan, ...answer } = await ask<Omit<LiteAnswer, "plan"> & { plan: { depth: number; text: string }[] }>(id, "run", { text, values, write });
  return { ...answer, plan: planOf(plan, text) };
};
/** Ends the query that runs. */
export const liteStop = (id: string) => ask<void>(id, "stop");
/** The file that opens the database of each project, from the last answer. */
const apps: Record<string, string> = {};
/** Where `queries.ts` keeps the queries: a folder of the project, for any of its databases. */
export const queriesIn = (root: string) => `sqlite:${root}/${folderOf(apps[root] ?? "db/mod.ts")}queries`;

/** Rows as text. `columns` are the chosen ones of each row, or nothing for all. */
export const liteText = (rows: Pick<Rows, "columns">, cells: Cell[][], columns: number[][], format: Format, table?: string) => {
  if (cells.flat().some((c) => c !== null && typeof c === "object" && (!c.binary || c.size > 32))) throw { kind: "message", message: "A value is too long to copy from here. Choose fewer cells." };
  if (format === "sql" && table) {
    return Promise.resolve(cells.map((row, n) => {
      const used = rows.columns.map((c, i) => ({ c, i })).filter(({ i }) => !columns.length || columns[n].includes(i));
      const value = (cell: Cell, number: boolean) => (cell === null ? "NULL" : typeof cell === "object" ? `x'${cell.text.slice(2)}'` : number && cell !== "" && !Number.isNaN(Number(cell)) ? cell : lit(cell));
      return `INSERT INTO ${q(table)} (${used.map(({ c }) => q(c.name)).join(", ")}) VALUES (${used.map(({ c, i }) => value(row[i], c.number)).join(", ")});`;
    }).join("\n"));
  }
  // Big whole numbers stay as they are only as text.
  return krvText(rows.columns.map((c) => c.name), cells.map((row) => row.map((cell, i) => { const text = plainOf(cell); return text !== null && rows.columns[i].number && text !== "" && String(Number(text)) === text ? Number(text) : text; })), columns, format);
};

const two = (n: number) => String(n).padStart(2, "0");
export const today = () => { const d = new Date(); return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`; };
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
  triggers: Trigger[];
  /** Why the migrations do not run, not even in an empty database. */
  error: string;
  migrations: LiteMigration[];
  /** Ran here, but not in the project: of another branch, or deleted. */
  others: { name: string; at: number }[];
  undo: boolean;
  /** Nothing, when there is none yet. */
  database: string;
  /** Not made by this project's migrations. Its tables are changed directly. */
  loose: boolean;
  /** The project's own code opens it. */
  main: boolean;
  /** The project has migrations. */
  own: boolean;
  /** Where the project's code expects it. */
  suggested: string;
  copy?: string;
  /** Migrations made on the copy, that the project does not have. */
  ahead: boolean;
  /** The project's code runs the migrations when it opens the database. */
  runs: boolean;
  paths: LitePaths;
  options: LiteOptions;
  /** Its size, and how much of it is free. */
  size: number;
  free: number;
  version: string;
};
export const liteProject = async (id: string): Promise<LiteProject> => {
  const { schema, places, copy, ...project } = await ask<Omit<LiteProject, "model" | "views" | "triggers"> & { schema: RawSchema; places: Places }>(id, "project");
  apps[rootOf(id)] = project.paths.app;
  return { ...project, copy: copy ?? undefined, model: modelOf(schema, places), views: schema.views, triggers: schema.triggers };
};
/** Another one after each change of the database, whoever makes it. */
export const liteVersion = (id: string) => ask<string | null>(id, "version");
/** Changes when the files that its tables come from do. */
export const liteStamp = (id: string) => ask<string>(id, "stamp");
/** Where the tables are drawn: `diagram.json`, next to the file that the app imports. */
export const litePlace = (id: string, places: Places) => ask<void>(id, "place", { places });
/** Backs up, writes the migration and runs it. All or nothing. */
export const liteApply = (id: string, a: { name: string; code: string; places: Places }) => ask<{ took: number }>(id, "apply", a);
export const liteUndo = (id: string) => ask<void>(id, "undo");
/** For each step, the rows of its table, and those that need an answer with a few of their values. */
export const liteCheck = async (id: string, steps: Step[]) => {
  const found = await probe(id, steps.filter((s) => s.rowsOf).map((s) => ({ id: s.id, table: s.rowsOf!, where: s.bad ?? null, value: s.value ?? null })));
  return Object.fromEntries(steps.map((s) => [s.id, { rows: found[s.id]?.rows ?? 0, bad: found[s.id]?.found ?? 0, values: found[s.id]?.values ?? [] }]));
};

export type LiteDatabase = { id: string; name: string; detail: string; main: boolean; copy: boolean; /** Its setup was done. */ ready: boolean; loose: boolean; /** The project has migrations, but no database here yet. */ none: boolean };
export const liteDatabases = async (root: string): Promise<LiteDatabase[]> => {
  const { paths, all } = await ask<{ paths: LitePaths; all: Omit<LiteDatabase, "none">[] }>(idOf(root, ""), "databases");
  apps[root] = paths.app;
  return all.map((d) => ({ ...d, id: idOf(root, d.id), none: d.id === "none" }));
};
/** Forgets one that was opened, or deletes a copy. */
export const liteForget = (id: string) => ask<void>(id, "forget");
export const liteChoose = async (root: string, path: string) => idOf(root, await ask<string>(idOf(root, ""), "choose", { path }));
/** Writes the tables of a file as the project's first migration. */
export const liteAdopt = (id: string, model: Model) => ask<void>(id, "adopt", { name: `${today()}--001--first`, places: Object.fromEntries(model.map((t) => [t.name, [t.x, t.y]])) });
/** The database that the project's code opens. */
export const liteDefault = (id: string) => ask<void>(id, "default");
/** A copy to try things on: of the database, or of one of its backups. */
export const liteCopy = async (id: string, backup?: string) => idOf(rootOf(id), await ask<string>(id, "copy", { backup: backup ?? null }));
/** Gives the project the migrations that were made on a copy. Answers the database that it is a copy of. */
export const liteKeep = async (id: string) => idOf(rootOf(id), await ask<string>(id, "keep"));

/** What the setup of a database asks, with what was found in the project. */
export type LiteSetup = {
  database: string;
  main: boolean;
  suggested: string;
  options: LiteOptions;
  found: Record<keyof LitePaths, string[]>;
  paths: LitePaths;
  /** The file that the app imports is there. */
  there: boolean;
  runs: boolean;
  migrations: number;
  /** Those that the migrations make. */
  tables: string[];
  error: string;
  /** Whether the database has other tables than the project, how many migrations it lacks, and its tables. Nothing for a new one. */
  fits: { loose: boolean; pending: number; tables: string[] } | null;
};
/** The one of a database, or of a new one. */
export const newIn = (root: string) => idOf(root, "none");
export const liteSetup = (id: string, paths: Partial<LitePaths>) => ask<LiteSetup>(id, "setup", { paths });
/** Keeps what was answered. `create` makes the database. Answers its id. */
export const liteReady = async (id: string, a: { paths: Partial<LitePaths>; options: Partial<LiteOptions>; create?: string }) => idOf(rootOf(id), await ask<string>(id, "ready", { create: null, ...a }));

/** `since`: how many rows changed after it. Nothing when the file is too big to compare. */
export type LiteSaved = { name: string; at: number; why: string; size: number; rows: number; since: number | null };
export const liteBackups = (id: string) => ask<LiteSaved[]>(id, "backups");
export const liteSnapshot = (id: string) => ask<void>(id, "snapshot");
/** The database as it was. How it is now is backed up first. */
export const liteReturn = (id: string, name: string) => ask<void>(id, "return", { name });
export const liteDrop = (id: string, name: string) => ask<void>(id, "drop", { name });

export type LiteProblem = { name: string; state: "good" | "bad" | "off"; text: string; rows: { table: string; where: string; text: string }[] };
/** Reads all of the database and changes nothing. */
export const liteTest = async (id: string): Promise<LiteProblem[]> => {
  const [test, { schema }] = await Promise.all([ask<RawTest>(id, "test"), read(id)]);
  return problemsOf(test, modelOf(schema, {}), (asked) => probe(id, asked));
};
/** Adds made-up rows that fit the tables. Answers how many. */
export const liteFill = async (id: string, tables: string[], count: number) => {
  const model = modelOf((await read(id)).schema, {});
  return fillFor(model, tables, count, (table) => liteNames(id, table).then((all) => all.map((n) => n.id)), (table, rows) => ask<number>(id, "fill", { table, rows, want: count }));
};
/** Writes the file again without its free space. Answers how many bytes it lost. */
export const liteCompact = (id: string) => ask<number>(id, "compact");

/** What each database keeps for itself. Without a value it goes by Settings > Databases. */
export type LiteOptions = {
  /** In the list, in place of its file. */
  name: string;
  readOnly: boolean;
  foreignKeys: boolean;
  /** How the file itself is written, which every program follows. */
  journal: string;
  /** Milliseconds to wait while another program writes. */
  wait: number;
  confirm: "" | "on" | "off";
  before: "" | "on" | "off";
  daily: "" | "on" | "off";
  keep: number | null;
  /** Seconds between looks at what other programs changed. 0 is never. */
  refresh: number | null;
};
export const liteSet = (id: string, options: Partial<LiteOptions>) => ask<void>(id, "set", { options });
/** Where the project has its code, from its root. In brisa.json, when it was chosen. */
export type LitePaths = { migrations: string; app: string };
export const liteThere = (root: string, path: string) => ask<boolean>(idOf(root, ""), "there", { path });
/** Uses other files, or moves the ones there are. */
export const litePaths = (id: string, paths: Partial<LitePaths>) => ask<void>(id, "paths", { paths });
/** Moves the file of a database. Answers its new id. */
export const liteMove = async (id: string, path: string) => idOf(rootOf(id), await ask<string>(id, "move", { to: path }));
/** Deletes everything, so that its migrations run again. */
export const liteClear = (id: string) => ask<void>(id, "clear");
/** Deletes every row. */
export const liteEmpty = (id: string) => ask<void>(id, "empty");
export const liteRemoveFile = (id: string) => ask<void>(id, "removeFile");
/** The folder of a path, with its slash. */
export const folderOf = (path: string) => path.slice(0, path.lastIndexOf("/") + 1);
export const queryFile = (paths: LitePaths, name: string) => `${folderOf(paths.app)}queries/${name}.sql`;
/** Next to its file. */
export const backupsOf = (project: LiteProject) => `${folderOf(project.database)}backups`;
export { keySql };

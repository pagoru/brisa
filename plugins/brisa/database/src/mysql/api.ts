/** The commands of the MySQL databases (app/core/src/db/mysql/studio.rs), and how their values read. */
import { readFile, writeFile } from "@brisa/parts/backend";
import { edit, read as readConfig } from "@brisa/parts/settings/projectConfig";
import { setting } from "@brisa/parts/settings/store";
import { invoke } from "@brisa/parts/invoke";
import { withVault } from "@brisa/parts/vault";
import { dbHold, type Cell, type Change, type Connection, type Keep, type Rows, type Ssh } from "@brisa/parts/database/api";
import { failure } from "@brisa/parts/database/format";
import { literalText, statements } from "./language";
import { diff, type Model, type View } from "./model";
import { infoOf, modelOf, viewsOf, type Places, type Structure } from "./structure";

export type MyField = {
  name: string;
  type: string;
  optional: boolean;
  key: boolean;
  /** The table and column that it refers to. */
  ref?: { table: string; field: string };
  options?: string[];
  /** Shown as a placeholder when a row is made. */
  default?: string;
  /** The server works it out. */
  fixed?: boolean;
  /** The server gives the next number. */
  auto?: boolean;
  /** No two rows have the same. */
  once?: boolean;
  plain: "text" | "number" | "boolean" | "option" | "json" | "date" | "blob";
};
export type MyTableInfo = {
  name: string;
  /** It only reads others. */
  view: boolean;
  count: number;
  /** The count is an estimate. */
  about: boolean;
  fields: MyField[];
  incoming: { table: string; field: string; column: string; onDelete: string }[];
};
export type MyPage = { table: string; where: string; order: string; offset: number };
/** `how`: how MySQL finds them. */
export type MyRows = Rows & { how: string };
/** `file` is its whole path. */
export type MyMigration = { name: string; file: string; /** When it ran here. */ at: number | null; took: number | null };
export type MyRef = { table: string; field: string; count: number; where: string };

/** The connection of a database, for the commands of `../api`. */
export const connectionOf = (id: string) => id.replace(/^my-/, "").replace(/:.*$/s, "");
/** The backend opens a connection again if it was lost, which may need the passwords. */
const ask = <T>(name: string, args: object) => withVault(() => invoke<T>(`mysql_${name}`, args as Record<string, unknown>));
/** What Settings > Databases says about backups. */
const general = () => ({ before: setting("database.mysql.backupBeforeMigration"), daily: setting("database.mysql.dailyBackup"), keep: setting("database.mysql.keepBackups") });
const today = () => { const d = new Date(); return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`; };

/** What the project already says about its servers, in its Compose files or `.env`. */
export type MyFound = { id: string; name: string; from: string; detail: string; act: string };
export const myFind = (root: string) => invoke<MyFound[]>("mysql_find", { root });
/** Whether the project works with MySQL, also while that is off. */
export const myUsed = async (root: string) => (await myFind(root)).length > 0 || (await myDatabases(root)).length > 0;
/** Adds one of them, and starts its container if it has one. Answers its database. */
export const myChoose = (root: string, found: string) => ask<string>("choose", { root, found, id: crypto.randomUUID() });
export const myTables = async (id: string) => (await read(id)).tables;
/** Runs the missing ones, or only up to one of them. */
export const myMigrate = (id: string, upTo?: string) => ask<{ took: number; backup: boolean }>("migrate", { id, upTo, general: general() });
/** `key` names them for `dbCell` and the rest, with the connection. */
export const myRows = (id: string, key: string, { where, ...page }: MyPage) => ask<MyRows>("rows", { id, key, filter: where, ...page });
/** Before the first change of a row, so that saving can tell whether someone else changed it. */
export const myHold = (id: string, key: string, row: string) => dbHold(connectionOf(id), key, row);
/** All of them, or none. */
export const mySave = (id: string, key: string, changes: Change[]) => ask<number>("save", { id, key, changes });
/** Answers the key of the row, if it has one. Columns that are not given get their default. */
export const myInsert = (id: string, table: string, cells: Record<string, string | null>) => ask<string | null>("insert", { id, table, cells });
export const myRefs = (id: string, table: string, key: string) => ask<MyRef[]>("refs", { id, table, key });
/** What a delete takes along. It is tried in a transaction that is taken back. */
export type MyTried = { gone: { table: string; count: number }[]; emptied: { table: string; count: number }[]; stopped: string };
export const myTry = (id: string, table: string, key: string) => ask<MyTried>("try_delete", { id, table, key });
export const myDelete = (id: string, table: string, key: string) => ask<void>("delete", { id, table, key });
export const myNames = (id: string, table: string) => ask<{ id: string; name: string }[]>("names", { id, table });

/** A line of the plan, as MySQL tells it and in plain words. */
export type MyPlan = { depth: number; text: string; about: string; slow: boolean };
export type MyAnswer = {
  rows: Rows | null;
  json: string;
  /** Rows changed, for what gives no rows. */
  changed: number;
  /** The number that a new row got. */
  last: number | null;
  took: number;
  plan: MyPlan[];
  used: Record<string, "read" | "changed">;
};
const plainly = (text: string) => text.replace(/'(?:[^'\\]|''|\\[^])*'|"(?:[^"\\]|""|\\[^])*"/g, "''").replace(/\/\*[^]*?\*\/|--\s.*|#.*/g, " ").replaceAll("`", "");
const verb = (sql: string) => { const t = plainly(sql).trim(), first = /^\w+/.exec(t)?.[0].toUpperCase() ?? ""; return first === "WITH" ? /\b(UPDATE|DELETE)\b/i.exec(t)?.[0].toUpperCase() ?? "SELECT" : first; };
const READS = /^(SELECT|WITH|SHOW|DESCRIBE|DESC|EXPLAIN|TABLE|VALUES|SET)$/;

/** What a statement of the plan does, in words. */
export function planOf(line: string, tables: Pick<MyTableInfo, "name" | "count">[], sql: string): MyPlan {
  const [, space = "", text = line] = /^(\s*)(?:-> )?(.*)$/s.exec(line) ?? [], m = (r: RegExp) => r.exec(text), rows = Number(/rows=([\d.e+]+)/.exec(text)?.[1] ?? 0);
  const scan = m(/^Table scan on (\S+)/), found = m(/^(?:Covering index|Index) lookup on (\S+) using (\S+)/), one = m(/^Single-row (?:covering )?index lookup on (\S+) using (\S+)/), range = m(/^(?:Covering index|Index) range scan on (\S+) using (\S+)/), whole = m(/^(?:Covering index|Index) scan on (\S+) using (\S+)/);
  const own = scan && tables.find((t) => t.name === scan[1]), many = Math.max(rows, own?.count ?? 0);
  const about = scan ? (/^</.test(scan[1]) ? "Reads what it kept for a moment" : `Reads every row of ${scan[1]}`)
    : one ? `Finds one row of ${one[1]}, by ${one[2] === "PRIMARY" ? "its key" : `the index ${one[2]}`}`
    : found ? `Finds rows of ${found[1]}, by ${found[2] === "PRIMARY" ? "its key" : `the index ${found[2]}`}`
    : range ? `Reads a part of ${range[1]}, by ${range[2] === "PRIMARY" ? "its key" : `the index ${range[2]}`}`
    : whole ? `Reads ${whole[1]} in the order of ${whole[2] === "PRIMARY" ? "its key" : `the index ${whole[2]}`}`
    : m(/^Rows fetched before/) ? "Finds one row by its key, before anything else"
    : m(/^Filter/) ? "Keeps the rows that fit" : m(/^Limit/) ? "Stops once it has enough" : m(/^Sort/) ? "Sorts them, as no index has this order"
    : m(/^(Nested loop|Inner hash|Left hash|Hash)/) ? "Puts the rows of both together" : m(/temporary table/i) ? "Keeps them for a moment, to count or compare" : m(/^(Group )?[Aa]ggregate/) ? "Counts or adds them up" : m(/^Zero rows/) ? "Knows that there are none" : "";
  return { depth: Math.round(space.length / 4), text, about, slow: !!scan && many >= 1000 && /\b(WHERE|JOIN)\b/i.test(plainly(sql)) };
}
/** The tables that statements name, and whether they change them. */
export function usedBy(all: string[], tables: Pick<MyTableInfo, "name">[]) {
  const used: MyAnswer["used"] = {};
  for (const sql of all) {
    const text = plainly(sql), kind = verb(sql), to = /^(?:INSERT|REPLACE)\b.*?\bINTO\s+([\w$.]+)|^UPDATE\s+(?:LOW_PRIORITY\s+|IGNORE\s+)*([\w$.]+)|\bDELETE\b.*?\bFROM\s+([\w$.]+)/is.exec(text.trim())?.slice(1).find(Boolean)?.split(".").at(-1);
    for (const { name } of tables) if (new RegExp(`(?<![\\w$])${name.replace(/\W/g, "\\$&")}(?![\\w$])`).test(text)) {
      if (!READS.test(kind) && name === to) used[name] = "changed";
      else used[name] ??= "read";
    }
  }
  return used;
}
/** Runs one statement, or several and answers the last. In one transaction, so all of them or none. Fails with `writes`, `call` and `every` when it needs `write`. */
export async function myRun(id: string, key: string, text: string, values: Record<string, string>, write: boolean, tables: MyTableInfo[]): Promise<MyAnswer> {
  const all = statements(text).map((s) => text.slice(s.from, s.to));
  try {
    const { plan, ...rest } = await ask<Omit<MyAnswer, "plan" | "used"> & { plan: string[] }>("run", { id, key, text, values, write });
    return { ...rest, plan: plan.filter((line) => !line.includes("<not executable")).map((line) => planOf(line, tables, all.at(-1) ?? "")), used: usedBy(all, tables) };
  } catch (e) {
    if (failure(e).kind !== "writes") throw e;
    throw { kind: "writes", call: all.map(verb).find((v) => !READS.test(v)) ?? "a statement", every: all.some((s) => /^(UPDATE|DELETE)$/.test(verb(s)) && !/\bWHERE\b/i.test(plainly(s))) };
  }
}
/** Ends the query that runs. */
export const myEnd = (id: string) => ask<void>("end", { id });
/** The file that opens the database of each project, from the last answer. */
const apps: Record<string, string> = {};
/** Where `queries.ts` keeps the queries: a folder of the project, for any of its databases. */
export const queriesIn = (root: string) => `mysql:${root}/${folderOf(apps[root] ?? "db/mod.ts")}queries`;

const two = (n: number) => String(n).padStart(2, "0");
export const time = (at: number) => {
  const d = new Date(at);
  return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())} ${two(d.getHours())}:${two(d.getMinutes())}`;
};
export const plainOf = (cell: Cell) => (cell !== null && typeof cell === "object" ? cell.text : cell);
export const whereOf = (field: string, value: string) => literalText(field, value);
/** Tells every card of a database to read again. */
export const changed = (id: string) => { reading.delete(id); dispatchEvent(new CustomEvent("brisa:mysql", { detail: id })); };

export type Env = "local" | "staging" | "production";
/** Brisa stopped in a migration: what ran before stays, since MySQL cannot take it back. */
export type MyStopped = { name: string; at: number; of: number; sql: string; error: string };
export type MyProject = {
  model: Model;
  tables: MyTableInfo[];
  views: View[];
  maria: boolean;
  /** Of new tables, if nothing else is said. */
  collation: string;
  migrations: MyMigration[];
  /** Ran here, but not in the project: of another branch, or deleted. */
  elsewhere: { name: string; at: number; took: number | null }[];
  undo: boolean;
  database: string;
  /** The others of its server. */
  others: string[];
  server: { host: string; port: number; user: string; tls: string; ssh: Ssh | null; name: string; version: string; keep: Keep };
  /** Not made by this project's migrations. Its tables are changed directly. */
  loose: boolean;
  /** The project's own code opens it. */
  main: boolean;
  /** The project has migrations. */
  own: boolean;
  copy: string | null;
  /** Migrations made on the copy, that the project does not have. */
  ahead: boolean;
  stopped: MyStopped | null;
  paths: MyPaths;
  options: MyOptions;
  size: number;
  /** The folder of its backups. */
  backups: string;
};
const TLS: Record<Connection["tls"], string> = { off: "not encrypted", on: "encrypted", verify: "encrypted, and its certificate is checked" };
type Told = Omit<MyProject, "model" | "tables" | "views" | "maria" | "collation"> & { structure: Structure; places: Places };
/** The list and the page ask for the same at once. */
const reading = new Map<string, Promise<MyProject>>();
function read(id: string) {
  const now = reading.get(id);
  if (now) return now;
  const next = ask<Told>("project", { id, general: general() }).then(({ structure: s, places, ...p }): MyProject => {
    const model = modelOf(s, places);
    return { ...p, model, tables: infoOf(s, model), views: viewsOf(s, p.database), maria: s.maria, collation: s.collation, server: { ...p.server, tls: TLS[p.server.tls as Connection["tls"]] } };
  });
  reading.set(id, next);
  const end = () => void (reading.get(id) === next && reading.delete(id));
  next.then(end, end);
  return next;
}
export const myProject = async (root: string, id: string) => {
  const project = await read(id);
  apps[root] = project.paths.app;
  return project;
};

/** What the setup starts from. */
export type MyGuess = {
  /** Of its connection. */
  server: string;
  host: string;
  version: string;
  /** Its database was chosen before. */
  ready: boolean;
  database: string;
  /** On the server, with how many tables each has. */
  databases: { name: string; tables: number }[];
  options: MyOptions;
  paths: MyPaths;
  /** How many migrations the project has. */
  migrationsIn: number;
  /** Paths of the project that look right. */
  found: Record<keyof MyPaths, string[]>;
  /** The app uses a database that is not of this server. */
  taken: boolean;
  /** The app can use it too. */
  reachable: boolean;
};
/** What is asked when a connection has no settings yet, answered with what was found. */
export type MySetup = {
  database: string;
  /** Made with the setup, as it is not on the server yet. */
  create: boolean;
  /** Whether the project's migrations change it, or only its own tables. */
  way: "migrations" | "adopt" | "direct";
  paths: MyPaths;
  /** Writes DATABASE_URL to .env, which the app reads. */
  use: boolean;
  options: MyOptions;
};
export const myGuess = (id: string) => ask<MyGuess>("guess", { id });
export const mySetup = async (root: string, id: string, setup: MySetup) => {
  await ask<void>("setup", { id, setup: { ...setup, day: today() } });
  if (setup.way !== "direct") await writePaths(root, setup.paths);
};
/** Another database of the same server, which joins the list. */
export const myOther = (id: string, database: string) => ask<string>("other", { id, database });
export type MyServer = {
  version: string;
  up: number;
  connections: number;
  most: number;
  tables: { name: string; rows: number; data: number; index: number }[];
  running: { id: number; user: string; from: string; what: string; seconds: number; state: string; mine: boolean }[];
};
export const myServer = (id: string) => ask<MyServer>("server", { id });
export const myStop = (id: string, query: number) => ask<void>("stop", { id, query });
/** Changes when the rows or the tables do, as far as the server tells. */
export const myVersion = (id: string) => invoke<string>("mysql_version", { id });
/** Changes when the files that its migrations come from do. */
export const myStamp = (id: string) => invoke<string>("mysql_stamp", { id });
/** Where the tables are drawn: `db/diagram.json`. */
export const myPlace = (id: string, places: Places) => ask<void>("place", { id, places });
/** Tries it on an empty copy, backs up, writes the migration and runs it, one statement after another. `stopped` says why only a part of it ran. */
export const myApply = (a: { id: string; name: string; code: string; places: Places }) => ask<{ took: number; stopped: string | null; file: string | null }>("apply", { ...a, general: general() });
export const myUndo = (id: string) => ask<void>("undo", { id, general: general() });
/** For each step, the rows of its table, and those that need an answer with a few of their values. */
export const myCheck = async (id: string, base: Model, model: Model) => {
  const questions = diff(base, model).flatMap((s) => (s.rowsOf ? [{ id: s.id, table: s.rowsOf, bad: s.bad, cut: s.cut, value: s.value }] : []));
  return ask<Record<string, { rows: number; bad: number; cut: number; values: string[] }>>("check", { id, questions });
};

export type MyDatabase = { id: string; connection: string; name: string; detail: string; database: string; main: boolean; copy: boolean; env: Env; /** Its server is not connected. */ closed: boolean; /** It was set up. */ ready: boolean };
export const myDatabases = (root: string) => invoke<MyDatabase[]>("mysql_databases", { root });
export const myForget = (id: string) => ask<void>("forget", { id });
/** Writes the tables of a database as the project's first migration. */
export const myAdopt = (id: string) => ask<void>("adopt", { id, day: today() });
export const myDefault = (id: string) => ask<void>("default", { id });
/** A copy to try things on: of the database, or of one of its backups. */
export const myCopy = (id: string, backup?: string) => ask<string>("copy", { id, backup });
/** Gives the project the migrations of a copy, which goes. Answers what it was a copy of. */
export const myKeep = (id: string) => ask<string>("keep", { id });

/** `since`: how many tables changed after it. `null` where telling would read too much. */
export type MySaved = { name: string; at: number; why: string; size: number; rows: number; since: number | null };
export const myBackups = (id: string) => ask<MySaved[]>("backups", { id });
export const mySnapshot = (id: string) => ask<string>("snapshot", { id, general: general() });
export const myReturn = (id: string, name: string) => ask<void>("return", { id, name, general: general() });
/** One file that any MySQL can load, or back from one. */
export const myFile = (id: string, path: string, restore: boolean) => ask<void>("file", { id, path, restore, general: general() });
export const myDrop = (id: string, name: string) => ask<void>("drop", { id, name });

export type MyProblem = { name: string; state: "good" | "bad" | "off"; text: string; rows: { table: string; where: string; text: string }[] };
/** Reads all of the database and changes nothing. */
export const myTest = (id: string) => ask<MyProblem[]>("test", { id });
/** Adds rows to a table, but those that do not fit. Answers how many. */
export const myFill = (id: string, table: string, rows: Record<string, string | null>[]) => ask<number>("fill", { id, table, rows });
/** What each database keeps for itself. Without a value it goes by Settings > Databases. */
export type MyOptions = {
  name: string;
  env: Env;
  readOnly: boolean;
  /** Asks to type its name before anything changes it. */
  askName: boolean;
  /** Seconds after which a query that only reads is stopped. */
  limit: number;
  /** Seconds between looks at what other programs changed. */
  refresh: number | null;
  /** Seconds that a change of tables waits for others. */
  wait: number;
  confirm: "" | "on" | "off";
  before: "" | "on" | "off";
  daily: "" | "on" | "off";
  keep: number | null;
  /** Megabytes. A bigger database is not backed up by itself. */
  most: number;
};
/** `keep` moves the passwords of its connection. */
export const mySet = (id: string, options: MyOptions, keep?: Keep) => ask<void>("set", { id, options, keep });
/** Where the project has its code, from its root. In brisa.json, when it is not the db folder. */
export type MyPaths = { migrations: string; app: string };
const USUAL: MyPaths = { migrations: "db/migrations", app: "db/mod.ts" };
/** How many `.sql` files a folder has. `null` when nothing is there. */
export const myThere = (root: string, path: string) => invoke<number | null>("mysql_there", { root, path });
/** Moves the project's files, unless there are others at the new paths. */
export const myPaths = async (root: string, paths: MyPaths) => {
  await ask<void>("paths", { root, paths });
  await writePaths(root, paths);
};
async function writePaths(root: string, paths: MyPaths) {
  const file = `${root}/brisa.json`, old = await myThere(root, "brisa.json") === null ? "" : await readFile(file);
  if (readConfig(old).broken) throw { kind: "message", message: "brisa.json is not valid JSON, so the paths were not saved there." };
  const keys = Object.keys(paths) as (keyof MyPaths)[], text = keys.reduce((text, key) => edit(text, ["mysql", key], paths[key] === USUAL[key] ? undefined : paths[key]), old);
  if (text.trim() !== (old.trim() || "{}")) await writeFile(file, text);
}
/** Drops every table. The migrations can run again. */
export const myClear = (id: string) => ask<void>("clear", { id, general: general() });
export const myDropDatabase = (id: string) => ask<void>("drop_database", { id, general: general() });
export const folderOf = (path: string) => path.slice(0, path.lastIndexOf("/") + 1);
export const queryFile = (paths: MyPaths, name: string) => `${folderOf(paths.app)}queries/${name}.sql`;
/** `Local / shop`. */
export const whereIs = (p: MyProject) => (p.copy ? `the copy of ${p.copy}` : `${p.options.name || p.server.name} / ${p.database}`);

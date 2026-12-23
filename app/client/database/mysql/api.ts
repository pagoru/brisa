/** The commands of the MySQL databases, and how their values read. */
import { invoke } from "../../invoke";
import type { Cell, Connection, Keep, Rows, Ssh } from "../api";
import { literalText } from "./language";
import type { Model, View } from "./model";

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
  plain: "text" | "number" | "boolean" | "option" | "json" | "date" | "blob";
};
export type MyTableInfo = {
  name: string;
  /** It only reads others. */
  view: boolean;
  count: number;
  fields: MyField[];
  incoming: { table: string; field: string; column: string; onDelete: string }[];
};
export type MyPage = { table: string; where: string; order: string; offset: number };
/** `key`: the values of the key, as JSON. */
export type MyRow = { key: string; values: Record<string, Cell> };
export type MyRows = { rows: MyRow[]; more: boolean; took: number; /** How MySQL finds them. */ how: string; fixed: string | null; sql: string };
export type MyMigration = { name: string; file: string; /** When it ran here. */ at: number | null; took: number | null };
export type MyRef = { table: string; field: string; count: number; where: string };
export type MyChange = { key: string; cells: { column: string; value: string | null; before: Cell }[] };

/** What the project already says about its servers: in compose.yml, .env or the settings of another tool. */
export type MyFound = { id: string; name: string; from: string; detail: string; act: string; connection: Pick<Connection, "host" | "port" | "user" | "database">; off?: boolean };
export const myFind = (root: string) => invoke<MyFound[]>("mysql_find", { root });
export const myTables = (id: string) => invoke<MyTableInfo[]>("mysql_tables", { id });
/** Runs the missing ones, or only up to one of them. */
export const myMigrate = (id: string, upTo?: string) => invoke<{ took: number; backup: boolean }>("mysql_migrate", { id, upTo });
export const myRows = (id: string, page: MyPage) => invoke<MyRows>("mysql_rows", { id, page });
export const mySave = (id: string, table: string, changes: MyChange[]) => invoke<void>("mysql_save", { id, table, changes });
/** Answers the key of the row. Columns that are not given get their default. */
export const myInsert = (id: string, table: string, cells: Record<string, string | null>) => invoke<string>("mysql_insert", { id, table, cells });
export const myRefs = (id: string, table: string, key: string) => invoke<MyRef[]>("mysql_refs", { id, table, key });
/** What a delete takes along. It is tried in a transaction that is taken back. */
export type MyTried = { gone: { table: string; count: number }[]; emptied: { table: string; count: number }[]; stopped: string };
export const myTry = (id: string, table: string, key: string) => invoke<MyTried>("mysql_try_delete", { id, table, key });
export const myDelete = (id: string, table: string, key: string) => invoke<void>("mysql_delete", { id, table, key });
export const myNames = (id: string, table: string) => invoke<{ id: string; name: string }[]>("mysql_names", { id, table });

/** A line of the plan, as MySQL tells it and in plain words. */
export type MyPlan = { depth: number; text: string; about: string; slow: boolean };
export type MyAnswer = {
  rows: Rows | null;
  json: string;
  /** Rows changed, for what gives no rows. */
  changed: number;
  /** The number that a new row got. */
  last?: number;
  took: number;
  plan: MyPlan[];
  used: Record<string, "read" | "changed">;
};
/** Runs one statement, or several and answers the last. In one transaction, so all of them or none. */
export const myRun = (id: string, text: string, values: Record<string, string>, write: boolean) => invoke<MyAnswer>("mysql_run", { id, text, values, write });
/** Ends the query that runs. */
export const myEnd = (id: string) => invoke<void>("mysql_end", { id });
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
export const changed = (id: string) => void dispatchEvent(new CustomEvent("brisa:mysql", { detail: id }));

export type Env = "local" | "staging" | "production";
/** Brisa stopped in a migration: what ran before stays, since MySQL cannot take it back. */
export type MyStopped = { name: string; at: number; of: number; sql: string; error: string };
export type MyProject = {
  model: Model;
  views: View[];
  migrations: MyMigration[];
  /** Ran here, but not in the project: of another branch, or deleted. */
  elsewhere: { name: string; at: number; took: number }[];
  undo: boolean;
  database: string;
  /** The others of its server. */
  others: string[];
  server: { host: string; port: number; user: string; tls: string; ssh: Ssh | null; name: string; version: string; keep: Keep; from: string };
  /** It needs its password to open. */
  locked?: boolean;
  /** Not made by this project's migrations. Its tables are changed directly. */
  loose: boolean;
  /** The project's own code opens it. */
  main: boolean;
  /** The project has migrations. */
  own: boolean;
  copy?: string;
  /** Migrations made on the copy, that the project does not have. */
  ahead: boolean;
  stopped?: MyStopped;
  paths: MyPaths;
  options: MyOptions;
  size: number;
};
/** What is asked when a connection has no settings yet, answered with what was found. */
export type MySetup = {
  /** Of its connection. */
  server: string;
  host: string;
  version: string;
  /** It was set up before, so its database stays. */
  again: boolean;
  name: string;
  env: Env;
  database: string;
  /** Made with the setup, as it is not on the server yet. */
  create: boolean;
  /** Whether the project's migrations change it, or only its own tables. */
  way: "migrations" | "adopt" | "direct";
  migrations: string;
  app: string;
  /** Writes DATABASE_URL to .env, which the app reads. */
  use: boolean;
  readOnly: boolean;
  confirm: "" | "on" | "off";
  before: "" | "on" | "off";
  daily: "" | "on" | "off";
  /** On the server, with how many tables each has. */
  databases: { name: string; tables: number }[];
  /** How many migrations the project has. */
  migrationsIn: number;
  /** Paths of the project that look right. */
  found: Record<keyof MyPaths, string[]>;
};
export const myGuess = (id: string) => invoke<MySetup>("mysql_guess", { id });
export const mySetup = (id: string, setup: MySetup) => invoke<void>("mysql_setup", { id, setup });
export const myOpen = (id: string, password: string, keep: Keep) => invoke<void>("mysql_open", { id, password, keep });
/** Another database of the same server, which joins the list. */
export const myOther = (id: string, name: string, create = false) => invoke<string>("mysql_other", { id, name, create });
export type MyServer = {
  version: string;
  up: number;
  connections: number;
  most: number;
  tables: { name: string; rows: number; data: number; index: number }[];
  running: { id: number; user: string; from: string; what: string; seconds: number; state: string; mine: boolean }[];
};
export const myServer = (id: string) => invoke<MyServer>("mysql_server", { id });
export const myStop = (id: string, query: number) => invoke<void>("mysql_stop", { id, query });
export const myProject = async (root: string, id: string) => {
  const project = await invoke<MyProject>("mysql_project", { id });
  apps[root] = project.paths.app;
  return project;
};
/** Changes when the rows or the tables do, as far as the server tells. */
export const myVersion = (id: string) => invoke<string>("mysql_version", { id });
/** Changes when the files that its migrations come from do. */
export const myStamp = (id: string) => invoke<string>("mysql_stamp", { id });
export const myRefresh = (id: string) => invoke<void>("mysql_refresh", { id });
/** Where the tables are drawn: `db/diagram.json`. */
export const myPlace = (id: string, places: Record<string, [number, number]>) => invoke<void>("mysql_place", { id, places });
/** Tries it on an empty copy, backs up, writes the migration and runs it, one statement after another. */
export const myApply = (a: { id: string; name: string; code: string; model: Model; answers: Record<string, string>; places: Record<string, [number, number]> }) => invoke<{ took: number }>("mysql_apply", a);
export const myUndo = (id: string) => invoke<void>("mysql_undo", { id });
/** For each step, the rows of its table, and those that need an answer with a few of their values. */
export const myCheck = (id: string, model: Model) => invoke<Record<string, { rows: number; bad: number; cut: number; values: string[] }>>("mysql_check", { id, model });

export type MyDatabase = { id: string; name: string; detail: string; main: boolean; copy: boolean; env: Env; /** It asks for its password. */ closed: boolean; /** It was set up. */ ready: boolean };
export const myDatabases = (root: string) => invoke<MyDatabase[]>("mysql_databases", { root });
export const myForget = (id: string) => invoke<void>("mysql_forget", { id });
export const myChoose = (found: string) => invoke<{ id: string }>("mysql_choose", { found });
/** Writes the tables of a database as the project's first migration. */
export const myAdopt = (id: string) => invoke<void>("mysql_adopt", { id });
export const myDefault = (id: string) => invoke<void>("mysql_default", { id });
/** A copy to try things on: of the database, or of one of its backups. */
export const myCopy = (id: string, backup?: string) => invoke<string>("mysql_copy", { id, backup });
export const myKeep = (id: string) => invoke<string>("mysql_keep", { id });

export type MySaved = { name: string; at: number; why: string; size: number; rows: number; since: number };
export const myBackups = (id: string) => invoke<MySaved[]>("mysql_backups", { id });
export const mySnapshot = (id: string) => invoke<void>("mysql_snapshot", { id });
export const myReturn = (id: string, name: string) => invoke<void>("mysql_return", { id, name });
/** One file that any MySQL can load, or back from one. */
export const myFile = (id: string, path: string, restore: boolean) => invoke<void>("mysql_file", { id, path, restore });
export const myDrop = (id: string, name: string) => invoke<void>("mysql_drop", { id, name });

export type MyProblem = { name: string; state: "good" | "bad" | "off"; text: string; rows: { table: string; where: string; text: string }[] };
/** Reads all of the database and changes nothing. */
export const myTest = (id: string) => invoke<MyProblem[]>("mysql_test", { id });
export const myFill = (id: string, tables: string[], count: number) => invoke<number>("mysql_fill", { id, tables, count });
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
export const mySet = (id: string, options: Partial<MyOptions> & { keepIn?: Keep }) => invoke<void>("mysql_set", { id, options });
/** Where the project has its code, from its root. In brisa.json, when it is not the db folder. */
export type MyPaths = { migrations: string; app: string };
export const myThere = (root: string, path: string) => invoke<boolean>("mysql_there", { root, path });
export const myPaths = (id: string, paths: Partial<MyPaths>) => invoke<void>("mysql_paths", { id, paths });
/** Drops every table. The migrations can run again. */
export const myClear = (id: string) => invoke<void>("mysql_clear", { id });
export const myDropDatabase = (id: string) => invoke<void>("mysql_drop_database", { id });
export const folderOf = (path: string) => path.slice(0, path.lastIndexOf("/") + 1);
export const queryFile = (paths: MyPaths, name: string) => `${folderOf(paths.app)}queries/${name}.sql`;
export const backupsOf = (project: MyProject) => `${folderOf(project.paths.app)}backups`;
/** `Local / shop`. */
export const whereIs = (p: MyProject) => (p.copy ? `the copy of ${p.copy}` : `${p.options.name || p.server.name} / ${p.database}`);

/** The commands of plain Deno KV databases. Keys and values travel as text, since JSON has no dates, bytes or bigints. */
import { invoke } from "@brisa/parts/invoke";
import { setting } from "@brisa/parts/settings/store";
import { withVault } from "@brisa/parts/vault";
import type { Format, Keep, Rows } from "@brisa/parts/database/api";
import { folderOf, krvText, rootOf, type KrvDatabase } from "../krv/api";
import type { Kind } from "@brisa/core/kv/value";

/** A database, as the list has it. */
export type KvDatabase = KrvDatabase & { /** deno-krv keeps tables in it. */ tables: boolean };
export type KvOptions = {
  /** In the list, in place of its file. */
  name: string;
  readOnly: boolean;
  confirm: "" | "on" | "off";
  daily: "" | "on" | "off";
  keep: number | null;
  /** Seconds between looks at what other programs changed. 0 is never, and `null` as Settings says. */
  refresh: number | null;
};
export type KvInfo = {
  /** Nothing, when there is none yet. */
  database: string;
  /** Of its file, from the project, with its slash. */
  folder: string;
  /** The one that Deno keeps for the project, which `Deno.openKv()` opens. */
  own: boolean;
  remote: boolean;
  /** The one that the project's own code opens. */
  main: boolean;
  copy?: string;
  /** The file that opens it, and whether it does. */
  app: string;
  there: boolean;
  /** The file that the code expects. */
  suggested: string;
  /** What a new call starts with. */
  start: string;
  options: KvOptions;
};
/** Entries that begin with the same parts. */
export type KvNode = {
  /** The parts, as text: `["orders", "01J…"]`. */
  prefix: string;
  /** The last part. */
  name: string;
  count: number;
  /** There is an entry with just these parts. */
  entry: boolean;
  /** Its entries have more parts to go into. */
  deeper: boolean;
};
export type KvTree = { nodes: KvNode[]; /** Those that are not in the list. */ more: number; /** There may be others. */ cut: boolean };
export type KvField = { text: string; kind: Kind; cut?: boolean };
export type KvEntry = {
  key: string;
  /** The parts after the prefix. */
  rest: string;
  kind: Kind;
  /** On one line, and cut when it is long. */
  value: string;
  /** Those of an object. */
  fields?: Record<string, KvField>;
  size: number;
  expires: number | null;
  version: string;
};
export type KvPage = { prefix: string; filter: string; reverse: boolean; offset: number };
export type KvEntries = {
  entries: KvEntry[];
  more: boolean;
  took: number;
  fixed: string | null;
  /** The fields that other entries are found by, such as `email` by `["users_by_email", email]`. */
  indexes: Record<string, string>;
};
export type KvFull = { key: string; value: string; kind: Kind; size: number; expires: number | null; version: string; /** For bytes that are one. */ image?: string };
/** Another entry with the last part of a key in its own key or value. `index` when its value is just that. */
export type KvRelated = { key: string; index: boolean; where: string };
export type KvSave = {
  /** What it was called, or nothing when it is new. */
  old?: string;
  key: string;
  value: string;
  /** Without it, the entry keeps the time that it has. */
  expires?: number | null;
  /** Fails when the entry is not this version any more. */
  version: string | null;
};

// A database is named by its project and its key there: a path, or what the service made up for a copy or a remote one.
const MARK = "\0kv\0";
const idOf = (root: string, key: string) => root + MARK + key;
const cut = (id: string) => ({ root: rootOf(id), key: id.slice(id.indexOf(MARK) + MARK.length) });
/** Not one of Deno KRV. */
export const isKv = (id: string) => id.includes(MARK);
export const isRemote = (id: string) => cut(id).key.startsWith("r:");
/** The one of a new database. */
export const newIn = (root: string) => idOf(root, "none");
/** What Settings > Databases says. A database may have its own. */
const general = () => ({ daily: setting("database.kv.dailyBackup"), keep: setting("database.kv.keepBackups"), step: setting("database.kv.keepIndexes") });
/** Asks the service of app/core/kv. */
const ask = <T>(id: string, method: string, args: object = {}) => withVault(() => invoke<T>("krv", { service: "kv", ...cut(id), method, args: { ...args, general: general() } }));

/** The file that opens the database of each project, from the last answer. */
const apps: Record<string, string> = {};
/** Where `queries.ts` keeps the calls: a folder of the project, for any of its databases. */
export const callsIn = (root: string) => `krv:${root}/${folderOf(apps[root] ?? "kv/mod.ts")}calls`;

/** Whether the project opens Deno KV itself. */
export const kvFind = (root: string) => invoke<boolean>("kv_find", { root });
export const kvDatabases = async (root: string): Promise<KvDatabase[]> => {
  const { app, all } = await ask<{ app: string; all: KvDatabase[] }>(idOf(root, ""), "databases");
  apps[root] = app;
  return all.map((d) => ({ ...d, id: idOf(root, d.id), none: d.id === "none" }));
};
export type KvChoice = { path: string } | { create: string } | { own: true } | { url: string; secrets: { token: string }; keep: Keep };
/** Answers its id. */
export const kvChoose = async (root: string, choice: KvChoice) => idOf(root, (await withVault(() => invoke<{ id: string }>("krv_choose", { service: "kv", root, choice, general: general() }))).id);
/** The access token of a remote one. */
export const kvToken = (id: string, token: string, keep: Keep) => withVault(() => invoke<void>("krv_secrets", { service: "kv", ...cut(id), secrets: { token }, keep }));
/** What the setup of a database asks, with what was found in the project. */
export type KvSetup = Pick<KvInfo, "database" | "own" | "remote" | "main" | "suggested" | "app" | "there" | "options"> & {
  /** For a new one, a path that nothing has. */
  free: string;
  /** What the file calls the database, if it exports it. */
  name: string;
  /** Files that open one. */
  found: string[];
  entries: number | null;
  error: string;
};
export const kvSetup = (id: string, app?: string) => ask<KvSetup>(id, "setup", { app, file: setting("database.kv.file") });
/** Keeps what was answered. `create` makes the database. Answers its id. */
export const kvReady = async (id: string, a: { app?: string; options: Partial<KvOptions>; create?: string }) => idOf(cut(id).root, await ask<string>(id, "ready", a));
/** Forgets one that was opened, or deletes a copy. */
export const kvForget = (id: string) => ask<void>(id, "forget");
/** Has the project's code open it. */
export const kvDefault = (id: string) => ask<void>(id, "default");
/** A copy to try things on: of the database, or of one of its backups. */
export const kvCopy = async (id: string, backup?: string) => idOf(cut(id).root, await ask<string>(id, "copy", { backup }));
export const kvInfo = async (id: string) => {
  const info = await ask<KvInfo>(id, "info");
  apps[cut(id).root] = info.app;
  return info;
};
export const kvSet = (id: string, options: Partial<KvOptions>) => ask<void>(id, "set", { options });
/** Moves its file. Answers its new id. */
export const kvMove = async (id: string, path: string) => idOf(cut(id).root, await ask<string>(id, "move", { path }));
/** Another file of the project opens it. In brisa.json, for everyone. */
export const kvApp = (id: string, path: string) => ask<void>(id, "app", { path });
export const kvRemoveFile = (id: string) => ask<void>(id, "remove_file");
/** Before everything is read again: what other programs did to the database counts from now on. */
export const kvRefresh = (id: string) => ask<void>(id, "refresh");
/** Another one after each change of the database, whoever makes it. Nothing for a remote one. */
export const kvVersion = (id: string) => ask<string | null>(id, "version");

export const kvTree = (id: string, prefix: string) => ask<KvTree>(id, "tree", { prefix });
export const kvList = (id: string, page: KvPage) => ask<KvEntries>(id, "list", { page });
/** How many begin with a prefix. Nothing for a remote one. */
export const kvCount = (id: string, prefix: string) => ask<number | null>(id, "count", { prefix });
export const kvGet = (id: string, entry: string) => ask<KvFull | null>(id, "get", { entry });
export const kvSave = (id: string, entry: KvSave) => ask<{ key: string }>(id, "save", { entry });
/** Fields of objects, as text. Each keeps the kind that it had. */
export const kvCells = (id: string, changes: { key: string; version: string; cells: Record<string, string | null> }[]) => ask<void>(id, "cells", { changes });
export const kvDelete = (id: string, keys: string[]) => ask<void>(id, "delete", { keys });
/** Deletes what begins with a prefix, or all with `[]`. A file is backed up first. Answers how many went. */
export const kvClear = (id: string, prefix: string) => ask<number>(id, "clear", { prefix });
/** `cut` when the database is too big to look at all of it. */
export const kvRelated = (id: string, entry: string) => ask<{ found: KvRelated[]; cut: boolean }>(id, "related", { entry });
/** A new entry like the others of a prefix: a key with an id of the same kind, and their fields without values. */
export const kvDraft = (id: string, prefix: string, like?: string) => ask<{ key: string; value: string; like: string }>(id, "draft", { prefix, like });

export type KvAnswer = { rows: Record<string, unknown>[]; json: string; took: number; empty: string; log: string[]; used: Record<string, "read" | "changed"> };
/** Runs a call where any `Deno.openKv` gives this database. */
export const kvRun = (id: string, name: string, text: string, write: boolean) => ask<KvAnswer>(id, "run", { name, text, write });
/** Ends the call that runs. */
export const kvEnd = (id: string) => ask<void>(id, "stop");

/** `since`: how many entries changed after it. */
export type KvSaved = { name: string; at: number; why: string; size: number; rows: number; since: number };
export const kvBackups = (id: string) => ask<KvSaved[]>(id, "backups");
export const kvSnapshot = (id: string) => ask<void>(id, "snapshot");
/** The database as it was. How it is now is backed up first. */
export const kvReturn = (id: string, name: string) => ask<void>(id, "return", { name });
export const kvDrop = (id: string, name: string) => ask<void>(id, "drop", { name });

export type KvCheck = { name: string; state: "good" | "bad" | "off"; text: string; rows: { key: string; text: string }[] };
/** Reads all of the database and changes nothing. */
export const kvTest = (id: string) => ask<KvCheck[]>(id, "test");
/** Adds made-up entries like the ones there are. Answers how many. */
export const kvFill = (id: string, prefix: string, count: number) => ask<number>(id, "fill", { prefix, count });

/** What a grid shows, as text to copy. */
export const textOfRows = ({ columns, rows }: Rows) => (chosen: number[], of: number[][], format: Format) =>
  krvText(columns.map((c) => c.title ?? c.name), chosen.map((i) => rows[i].map((cell, n) => { const text = typeof cell === "object" && cell ? cell.text : cell; return text === null ? undefined : columns[n].number ? Number(text) : text; })), of, format);

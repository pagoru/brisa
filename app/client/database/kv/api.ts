/** The commands of plain Deno KV databases. Keys and values travel as text, since JSON has no dates, bytes or bigints. */
import { invoke } from "../../invoke";
import type { KrvDatabase } from "../krv/api";
import type { Kind } from "./value";

/** Those of the list: the same as for Deno KRV, whose files are Deno KV too. */
export type KvDatabase = KrvDatabase;
export type KvOptions = {
  /** In the list, in place of its file. */
  name: string;
  readOnly: boolean;
  confirm: "" | "on" | "off";
  daily: "" | "on" | "off";
  keep: number | null;
};
export type KvInfo = {
  database: string;
  remote: boolean;
  /** The one that the project's own code opens. */
  main: boolean;
  copy?: string;
  /** The file that opens it, which calls import. */
  app: string;
  entries: number;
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
export type KvField = { text: string; kind: Kind };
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
  expires: number | null;
  /** Fails when the entry is not this version any more. */
  version: string | null;
};

export const kvFind = (root: string) => invoke<{ file: string } | null>("kv_find", { root });
export const kvDatabases = (root: string) => invoke<KvDatabase[]>("kv_databases", { root });
export const kvChoose = (choice: { path: string } | { create: string } | { url: string; token: string } | { own: true }) => invoke<{ id: string }>("kv_choose", { choice });
export const kvForget = (id: string) => invoke<void>("kv_forget", { id });
export const kvDefault = (id: string) => invoke<void>("kv_default", { id });
export const kvCopy = (id: string, backup?: string) => invoke<string>("kv_copy", { id, backup });
export const kvInfo = (id: string) => invoke<KvInfo>("kv_info", { id });
export const kvSet = (id: string, options: Partial<KvOptions>) => invoke<void>("kv_set", { id, options });
export const kvMove = (id: string, path: string) => invoke<void>("kv_move", { id, path });
export const kvApp = (id: string, path: string) => invoke<void>("kv_app", { id, path });
export const kvRemoveFile = (id: string) => invoke<void>("kv_remove_file", { id });

export const kvTree = (id: string, prefix: string) => invoke<{ nodes: KvNode[]; more: number }>("kv_tree", { id, prefix });
export const kvList = (id: string, page: KvPage) => invoke<KvEntries>("kv_list", { id, page });
export const kvGet = (id: string, key: string) => invoke<KvFull | null>("kv_get", { id, key });
export const kvSave = (id: string, entry: KvSave) => invoke<{ key: string }>("kv_save", { id, entry });
/** Fields of objects, as text. Each keeps the kind that it had. */
export const kvCells = (id: string, changes: { key: string; version: string; cells: Record<string, string | null> }[]) => invoke<void>("kv_cells", { id, changes });
export const kvDelete = (id: string, keys: string[]) => invoke<void>("kv_delete", { id, keys });
/** Answers how many are gone. They are backed up first. */
export const kvClear = (id: string, prefix: string) => invoke<number>("kv_clear", { id, prefix });
export const kvRelated = (id: string, key: string) => invoke<KvRelated[]>("kv_related", { id, key });
/** A new entry like the others of a prefix: a key with an id of the same kind, and their fields without values. */
export const kvDraft = (id: string, prefix: string, like?: string) => invoke<{ key: string; value: string; like: string }>("kv_draft", { id, prefix, like });
/** While it is on, a change by the app shows at once. */
export const kvWatch = (id: string, key: string, on: boolean) => invoke<void>("kv_watch", { id, key, on });

export type KvAnswer = { rows: Record<string, unknown>[]; json: string; took: number; empty: string; log: string[]; used: Record<string, "read" | "changed"> };
/** Runs a file of `kv/calls` where `kv` is this database. */
export const kvRun = (id: string, name: string, text: string, write: boolean) => invoke<KvAnswer>("kv_run", { id, name, text, write });
export const KV_CALLS = "kv";
export const KV_IMPORT = 'import { kv } from "../mod.ts";\n\n';

export type KvSaved = { name: string; at: number; why: string; size: number; rows: number; since: number };
export const kvBackups = (id: string) => invoke<KvSaved[]>("kv_backups", { id });
export const kvSnapshot = (id: string) => invoke<void>("kv_snapshot", { id });
export const kvReturn = (id: string, name: string) => invoke<void>("kv_return", { id, name });
export const kvDrop = (id: string, name: string) => invoke<void>("kv_drop", { id, name });

export type KvCheck = { name: string; state: "good" | "bad" | "off"; text: string; rows: { key: string; text: string }[] };
export const kvTest = (id: string) => invoke<KvCheck[]>("kv_test", { id });
/** Adds made-up entries like the ones there are. */
export const kvFill = (id: string, prefix: string, count: number) => invoke<number>("kv_fill", { id, prefix, count });

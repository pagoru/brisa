/** Storage that speaks S3: what the S3 panel asks of the app. */
import { invoke } from "../invoke";
import type { Keep } from "../database/api";

export type Kind = "aws" | "r2" | "spaces" | "b2" | "other";
export type Stage = "local" | "staging" | "production";
export type Where = "all" | "project" | "team";
export type SignIn = "env" | "profile" | "typed";

export type Connection = {
  id: string;
  name: string;
  kind: Kind;
  /** Empty is AWS's own. */
  endpoint: string;
  region: string;
  /** The bucket's name goes in the path, not in the host. */
  pathStyle: boolean;
  signIn: SignIn;
  /** The variables of `.env` with the key and its secret. */
  keyName: string;
  secretName: string;
  /** Of `~/.aws/config`. */
  profile: string;
  keep: Keep;
  /** The only ones to list, for keys that cannot list them. Empty is all. */
  buckets: string[];
  stage: Stage;
  readOnly: boolean;
  /** In every project of this computer, only in this one, or in its brisa.json for the team, without its keys. */
  where: Where;
  /** Seconds. Null is what Settings says. */
  refresh: number | null;
  /** The address that people see, by bucket. */
  sites: Record<string, string>;
  /** The server's name, as `MinIO`, when these keys may manage all of it. */
  server?: string;
  /** Where it was found, until it is set up. */
  found?: string;
};

export type Bucket = { name: string; region: string; created: number };
export type Entry = { key: string; size: number; modified: number; storage: string; /** It was deleted, and an older version is kept. */ gone?: boolean };
/** One level of a bucket. S3 has no folders: they are what the names have before a slash. */
export type Listing = { folders: string[]; files: Entry[]; /** Asks for the next part. */ next?: string };
export type Version = { id: string; size: number; modified: number; latest: boolean; gone: boolean };
export type Head = Entry & { type: string; cache: string; attachment: boolean; meta: [string, string][]; etag: string; versions: Version[] | null };
export type Preview = { kind: "image"; url: string } | { kind: "text"; text: string; etag: string } | { kind: "none" };
export type Cors = { origins: string[]; methods: string[] };
export type Expiry = { prefix: string; days: number; /** Only versions that were replaced or deleted. */ old: boolean };
export type Unfinished = { key: string; id: string; started: number; size: number };
export type Details = { region: string; created: number; versions: "on" | "off" | "none"; public: "private" | "public" | "elsewhere"; cors: Cors[]; expiry: Expiry[]; unfinished: Unfinished[] };
export type Place = { id: string; bucket: string; prefix: string };
export type SyncJob = { folder: string; bucket: string; prefix: string; remove: boolean; cache: string };
export type SyncChange = { path: string; what: "new" | "changed" | "gone"; size: number };

export const connections = (root: string) => invoke<Connection[]>("s3_connections", { root });
/** What the project uses already: variables of `.env`, services of a Compose file, profiles of AWS. */
export const findAll = (root: string) => invoke<Connection[]>("s3_find", { root });
export const save = (root: string, connection: Connection, typed?: { key: string; secret: string }) => invoke<string>("s3_save", { root, connection, typed });
export const remove = (root: string, id: string) => invoke<void>("s3_remove", { root, id });
/** The buckets that it sees, without saving it. */
export const test = (connection: Connection, typed?: { key: string; secret: string }) => invoke<string[]>("s3_test", { connection, typed });
export const signIn = (id: string) => invoke<void>("s3_sign_in", { id });

export const buckets = (id: string) => invoke<Bucket[]>("s3_buckets", { id });
export const createBucket = (id: string, name: string, region: string, versions: boolean) => invoke<void>("s3_bucket_create", { id, name, region, versions });
export const removeBucket = (id: string, bucket: string) => invoke<void>("s3_bucket_remove", { id, bucket });
export const details = (id: string, bucket: string) => invoke<Details>("s3_bucket", { id, bucket });
export const setDetails = (id: string, bucket: string, part: Partial<Details>) => invoke<void>("s3_bucket_set", { id, bucket, part });
/** Reads every name of the bucket. */
export const count = (id: string, bucket: string) => invoke<{ files: number; size: number }>("s3_count", { id, bucket });
export const abort = (id: string, bucket: string, uploads: string[]) => invoke<void>("s3_abort", { id, bucket, uploads });

export const list = (at: Place, gone: boolean, next?: string) => invoke<Listing>("s3_list", { ...at, gone, next });
/** Every file below, by a part of its name. */
export const search = (at: Place, text: string) => invoke<{ files: Entry[]; looked: number }>("s3_search", { ...at, text });
export const head = (id: string, bucket: string, key: string) => invoke<Head>("s3_head", { id, bucket, key });
export const setHead = (id: string, bucket: string, keys: string[], part: Partial<Pick<Head, "type" | "cache" | "attachment" | "meta">>) => invoke<void>("s3_head_set", { id, bucket, keys, part });
export const preview = (id: string, bucket: string, key: string, version?: string) => invoke<Preview>("s3_preview", { id, bucket, key, version });
/** `etag` is what was read: another one in the bucket means that somebody changed the file. */
export const write = (id: string, bucket: string, key: string, text: string, etag?: string) => invoke<void>("s3_write", { id, bucket, key, text, etag });
export const restore = (id: string, bucket: string, key: string, version?: string) => invoke<void>("s3_restore", { id, bucket, key, version });
export const makeFolder = (at: Place) => invoke<void>("s3_folder", { ...at });
/** Names with a slash at the end are folders, with all in them. */
export const copy = (from: Place, names: string[], to: Place, move: boolean) => invoke<void>("s3_copy", { from, names, to, move });
export const rename = (id: string, bucket: string, from: string, to: string) => invoke<void>("s3_rename", { id, bucket, from, to });
export const measure = (id: string, bucket: string, keys: string[]) => invoke<{ files: number; size: number }>("s3_measure", { id, bucket, keys });
export const removeKeys = (id: string, bucket: string, keys: string[]) => invoke<void>("s3_delete", { id, bucket, keys });
export const share = (id: string, bucket: string, key: string, seconds: number, upload: boolean, download: boolean) => invoke<{ url: string; until: number; /** The sign-in ends before. */ early: boolean }>("s3_share", { id, bucket, key, seconds, upload, download });

export type Sent = { path: string; key: string; size: number; exists: boolean };
/** The files that these paths of the computer hold, and which names are taken. */
export const plan = (at: Place, paths: string[]) => invoke<Sent[]>("s3_plan", { ...at, paths });
/** Reports with `s3-transfer` events. */
export const send = (job: string, id: string, bucket: string, files: Sent[], atOnce: number) => invoke<void>("s3_upload", { job, id, bucket, files, atOnce });
export const download = (job: string, id: string, bucket: string, keys: string[], folder: string) => invoke<void>("s3_download", { job, id, bucket, keys, folder });
export const cancel = (job: string) => invoke<void>("s3_cancel", { job });

export const syncJobs = (root: string, id: string) => invoke<SyncJob[]>("s3_sync_jobs", { root, id });
export const saveSync = (root: string, id: string, jobs: SyncJob[]) => invoke<void>("s3_sync_save", { root, id, jobs });
export const compare = (root: string, id: string, job: SyncJob) => invoke<{ changes: SyncChange[]; same: number }>("s3_sync_compare", { root, id, job });
export const sync = (run: string, root: string, id: string, job: SyncJob, paths: string[]) => invoke<void>("s3_sync", { run, root, id, job, paths });

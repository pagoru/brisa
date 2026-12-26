/** The server itself, where it can be told what to do: the admin API of MinIO, which RustFS has too. Amazon and Cloudflare keep this in other services. */
import { cancel, invoke } from "./api";

export type User = { name: string; on: boolean; policies: string[]; groups: string[] };
export type Group = { name: string; on: boolean; policies: string[]; members: string[] };
/** An access key. It does what its user does, or less. */
export type Key = { id: string; user: string; name: string; about: string; on: boolean; until: number | null; /** Its own policy. Null is all that its user may. */ policy: string | null };
export type Policy = { name: string; text: string; /** It comes with the server. */ own: boolean };
export type Drive = { path: string; state: "ok" | "offline" | "healing"; used: number; total: number };
export type Node = { address: string; on: boolean; uptime: number; drives: Drive[] };
/** What runs there. */
export type Server = "minio" | "rustfs";
export const SERVERS: Record<Server, string> = { minio: "MinIO", rustfs: "RustFS" };
export type Info = { server: Server; version: string; region: string; admin: string; nodes: Node[]; /** Drives of a set that may fail without losing files. */ spare: number; files: number; versions: number; counted: number | null };
export type BucketUse = { name: string; files: number; size: number; quota: number | null; versions: boolean; public: boolean };
export type Setting = { key: string; value: string; about: string; /** The variable that sets it, so it cannot change here. */ env: string | null; secret: boolean };
export type Section = { id: string; about: string; settings: Setting[] };
export type Tier = { name: string; kind: string; address: string; bucket: string; files: number; size: number };
export type Call = { at: number; what: string; path: string; status: number; ms: number; bytes: number; from: string };
/** Who the keys of a connection are for the server. */
export type Me = { server: Server; /** May manage it. */ admin: boolean; name: string; /** What its user may, and what the key itself may, when that is less. None when the server does not tell. */ policies: string[] };

/** Fails when the server is neither MinIO nor RustFS. */
export const me = (id: string) => invoke<Me>("s3_admin_me", { id });
export const info = (id: string) => invoke<Info>("s3_admin_info", { id });
export const uses = (id: string) => invoke<BucketUse[]>("s3_admin_buckets", { id });
/** Null takes the limit away. */
export const setQuota = (id: string, bucket: string, quota: number | null) => invoke<void>("s3_admin_quota", { id, bucket, quota });
export const users = (id: string) => invoke<User[]>("s3_admin_users", { id });
export const addUser = (id: string, name: string, secret: string, policies: string[]) => invoke<void>("s3_admin_user_add", { id, name, secret, policies });
export const setUser = (id: string, name: string, part: { on?: boolean; secret?: string; policies?: string[]; groups?: string[] }) => invoke<void>("s3_admin_user_set", { id, name, part });
export const removeUser = (id: string, name: string) => invoke<void>("s3_admin_user_remove", { id, name });
export const groups = (id: string) => invoke<Group[]>("s3_admin_groups", { id });
/** Makes it when there is none. */
export const setGroup = (id: string, name: string, part: Partial<Omit<Group, "name">>) => invoke<void>("s3_admin_group_set", { id, name, part });
export const removeGroup = (id: string, name: string) => invoke<void>("s3_admin_group_remove", { id, name });
export const keys = (id: string) => invoke<Key[]>("s3_admin_keys", { id });
/** The secret is only told now. */
export const addKey = (id: string, key: Omit<Key, "id" | "on">) => invoke<{ id: string; secret: string }>("s3_admin_key_add", { id, key });
export const setKey = (id: string, key: string, part: Partial<Pick<Key, "on" | "until" | "policy" | "about">>) => invoke<void>("s3_admin_key_set", { id, key, part });
export const removeKey = (id: string, key: string) => invoke<void>("s3_admin_key_remove", { id, key });
export const policies = (id: string) => invoke<Policy[]>("s3_admin_policies", { id });
export const setPolicy = (id: string, name: string, text: string) => invoke<void>("s3_admin_policy_set", { id, name, text });
export const removePolicy = (id: string, name: string) => invoke<void>("s3_admin_policy_remove", { id, name });
export const sections = (id: string) => invoke<Section[]>("s3_admin_config", { id });
/** True when it waits for a restart. */
export const setSection = (id: string, section: string, values: Record<string, string>) => invoke<boolean>("s3_admin_config_set", { id, section, values });
export const tiers = (id: string) => invoke<Tier[]>("s3_admin_tiers", { id });
export const addTier = (id: string, tier: Omit<Tier, "files" | "size">, key: string, secret: string) => invoke<void>("s3_admin_tier_add", { id, tier, key, secret });
export const removeTier = (id: string, name: string) => invoke<void>("s3_admin_tier_remove", { id, name });
export const restart = (id: string) => invoke<void>("s3_admin_restart", { id });
/** Looks for damaged files, and makes them again from the other drives. */
export const heal = (id: string) => invoke<{ looked: number; healed: number }>("s3_admin_heal", { id });
/** Users, groups, keys and permissions, with their secrets. */
export const exportAll = (id: string, path: string) => invoke<void>("s3_admin_export", { id, path });
export const importAll = (id: string, path: string) => invoke<void>("s3_admin_import", { id, path });
/** Tells the requests with `s3-call` events, until `unwatch` with the same job. */
export const watch = (id: string, job: string) => invoke<void>("s3_admin_watch", { id, job });
export const unwatch = cancel;
/** Adds variables to the project's .env. */
export const toEnv = (root: string, values: Record<string, string>) => invoke<void>("s3_env_put", { root, values: Object.entries(values) });

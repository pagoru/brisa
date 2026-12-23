// A MinIO server kept in memory: what its admin API would answer.
import type { BucketUse, Call, Group, Info, Key, Policy, Section, Tier, User } from "../s3/admin";
import { policyOf } from "../s3/rights";
import { bucketsOf, isReadOnly } from "./s3";
const now = Date.now(), DAY = 864e5;
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
const oops = (message: string): never => { throw { kind: "message", message }; };
let emit: (event: string, payload: unknown) => void = () => {}, env: (text: string) => void = () => {};
export const start = (e: typeof emit) => void (emit = e);
export const onEnv = (f: typeof env) => void (env = f);
const letters = (n: number) => Array.from({ length: n }, () => "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"[Math.floor(Math.random() * 32)]).join("");
const g = (bucket: string, does: string, folder = "") => ({ bucket, folder, read: does.includes("r"), write: does.includes("w"), remove: does.includes("d") });
const json = (...Statement: object[]) => `${JSON.stringify({ Version: "2012-10-17", Statement }, null, 2)}\n`;
const all = (Action: string[], Effect = "Allow") => ({ Effect, Action, Resource: ["arn:aws:s3:::*"] });

type State = { info: Info; users: User[]; groups: Group[]; keys: Key[]; policies: Policy[]; sections: Section[]; tiers: Tier[]; quotas: Record<string, number | null> };
const BUILT: Policy[] = [
  { name: "consoleAdmin", own: true, text: json({ Effect: "Allow", Action: ["admin:*"] }, { Effect: "Allow", Action: ["kms:*"] }, all(["s3:*"])) },
  { name: "readwrite", own: true, text: json(all(["s3:*"])) },
  { name: "readonly", own: true, text: json(all(["s3:GetBucketLocation", "s3:GetObject"]), all(["admin:CreateUser"], "Deny")) },
  { name: "writeonly", own: true, text: json(all(["s3:PutObject"])) },
  { name: "diagnostics", own: true, text: json(all(["admin:Profiling", "admin:ServerTrace", "admin:ConsoleLog", "admin:ServerInfo", "admin:TopLocksInfo", "admin:OBDInfo", "admin:BandwidthMonitor", "admin:Prometheus"])) },
];
const settings = (): Section[] => [
  { id: "region", name: "Region", about: "Where the server says it is.", restart: true, settings: [{ key: "name", value: "us-east-1", about: "Apps have to use the same name to sign their requests." }] },
  { id: "browser", name: "Web page", about: "The console that people open in a browser.", restart: true, settings: [{ key: "enable", value: "on", about: "Off closes the page. The S3 side goes on.", env: "MINIO_BROWSER" }] },
  { id: "api", name: "Requests", about: "How many at a time, and from where.", restart: false, settings: [{ key: "requests_max", value: "0", about: "The most at the same time. 0 lets the server choose by its memory." }, { key: "cors_allow_origin", value: "*", about: "Sites whose pages may use it. * is all of them." }, { key: "stale_uploads_expiry", value: "24h", about: "Large uploads that stopped halfway are deleted after this time." }] },
  { id: "compression", name: "Compression", about: "Keeps text files smaller on the drives.", restart: false, settings: [{ key: "enable", value: "off", about: "Only for files that are uploaded from then on." }, { key: "extensions", value: ".txt,.log,.csv,.json,.tar,.xml,.bin", about: "Kinds of files to make smaller." }] },
  { id: "scanner", name: "Counting", about: "How fast it counts sizes and applies the rules that delete files.", restart: false, settings: [{ key: "speed", value: "default", about: "slowest, slow, default, fast or fastest. Faster uses the drives more." }] },
  { id: "logger_webhook", name: "Log", about: "Sends its errors to an address.", restart: true, settings: [{ key: "enable", value: "off", about: "" }, { key: "endpoint", value: "", about: "It gets a POST with JSON for each one." }, { key: "auth_token", value: "", about: "Sent with each one.", secret: true }] },
  { id: "notify_webhook", name: "Tell an app", about: "Calls an address when files are added or deleted.", restart: true, settings: [{ key: "enable", value: "off", about: "" }, { key: "endpoint", value: "", about: "Such as http://localhost:8000/hooks/files." }] },
  { id: "identity_openid", name: "Sign in with another service", about: "People use their account of Google, Keycloak and others.", restart: true, settings: [{ key: "enable", value: "off", about: "" }, { key: "config_url", value: "", about: "Ends in /.well-known/openid-configuration." }, { key: "client_id", value: "", about: "" }, { key: "client_secret", value: "", about: "", secret: true }] },
];
const drive = (path: string, share: number, total: number, state: "ok" | "offline" | "healing" = "ok") => ({ path, state, used: Math.round(total * share), total });
const make = (up: string, site: string, backups: string, big: boolean): State => ({
  info: {
    version: "RELEASE.2025-09-07T16-13-09Z", region: "us-east-1", admin: "local", spare: big ? 2 : 0, files: 0, versions: 0, used: 0, counted: now - 4 * 6e4,
    nodes: big ? [1, 2].map((n) => ({ address: `files-${n}.my-shop.example:9000`, state: "online" as const, uptime: 41 * 86400, drives: [1, 2, 3, 4].map((d) => drive(`/mnt/disk${d}`, 0.61 + d / 100, 4e12, n === 2 && d === 3 ? "offline" : "ok")) })) : [{ address: "localhost:9000", state: "online", uptime: 5 * 3600, drives: [drive("/data", 0.37, 494e9)] }],
  },
  policies: [...BUILT, { name: "app-pictures", own: false, text: policyOf([g(up, "rwd", "products/"), g(up, "r", "avatars/")]) }, { name: "look-invoices", own: false, text: policyOf([g(up, "r", "invoices/")]) }, { name: "deploy-site", own: false, text: policyOf([g(site, "rwd")]) }],
  groups: [{ name: "designers", on: true, policies: ["app-pictures"], members: ["ana", "bo"] }, { name: "accounting", on: true, policies: ["look-invoices"], members: ["chloe"] }],
  users: [{ name: "ana", on: true, policies: ["deploy-site"], groups: ["designers"], changed: now - 90 * DAY }, { name: "bo", on: true, policies: [], groups: ["designers"], changed: now - 60 * DAY }, { name: "chloe", on: true, policies: [], groups: ["accounting"], changed: now - 200 * DAY }, { name: "dev", on: false, policies: ["readwrite"], groups: [], changed: now - 12 * DAY }, { name: "monitor", on: true, policies: ["diagnostics"], groups: [], changed: now - 300 * DAY }],
  keys: [
    { id: "SHOPWEB7K2M4QX9PLTA", user: "local", name: "shop-website", about: "Pictures and invoices of the web shop", on: true, until: null, policy: policyOf([g(up, "rwd")]) },
    { id: "BACKUP3VN8R5TZ1HWQE", user: "local", name: "nightly-backup", about: "Puts the database dump there at 3:00", on: true, until: null, policy: policyOf([g(backups, "rw")]) },
    { id: "ANADEPLOY5C6Y2JU8SD", user: "ana", name: "deploy", about: "GitHub Actions, sends the built site", on: true, until: now + 9 * DAY, policy: null },
    { id: "OLDSHOP1X4F7G9B2NMK", user: "dev", name: "old-import", about: "", on: false, until: now - 20 * DAY, policy: null },
  ],
  sections: settings(),
  tiers: big ? [{ name: "COLD", kind: "S3", address: "https://s3.amazonaws.com", bucket: "my-shop-archive", files: 18_204, size: 912e9 }] : [],
  quotas: { [backups]: 50e6, [up]: big ? 2e12 : 500e6 },
});
let states: Record<string, State> = {};
export const resetAdmin = () => void (states = { local: make("shop-uploads", "shop-site", "shop-backups", false), files: make("customer-files", "shop-site", "nightly-backups", true) });
resetAdmin();
const of = (id: string) => states[id] ??= make("shop-uploads", "shop-site", "shop-backups", false);
const may = (id: string) => { if (isReadOnly(id)) oops("It is read only."); return of(id); };
const uses = (id: string): BucketUse[] => bucketsOf(id).map((b) => ({ ...b, quota: of(id).quotas[b.name] ?? null }));
const find = <T extends { name: string }>(all: T[], name: string) => all.find((o) => o.name === name) ?? oops(`There is no ${name}.`);

const watching: Record<string, ReturnType<typeof setInterval>> = {};
let turn = 0;
const call = (id: string): Call => {
  const [up, , backups] = id === "files" ? ["customer-files", "", "nightly-backups"] : ["shop-uploads", "", "shop-backups"];
  const kinds: [string, string, number, number, number][] = [["GetObject", `/${up}/products/mugs/mug-blue.png`, 200, 208_900, 4], ["GetObject", `/${up}/avatars/ana.jpg`, 200, 18_000, 2], ["ListObjectsV2", `/${up}/?prefix=products/`, 200, 2_100, 6], ["PutObject", `/${up}/invoices/2026/12/invoice-1051.pdf`, 200, 48_200, 19], ["GetObject", `/${up}/products/mugs/mug-red.png`, 304, 0, 1], ["PutObject", `/${backups}/shop-2026-12-23.sql.gz`, 403, 0, 1], ["HeadObject", `/${up}/shop.json`, 200, 0, 1], ["GetObject", `/${up}/products/mugs/mug-pink.png`, 404, 0, 1], ["DeleteObject", `/${up}/exports/orders-2026-10.csv`, 204, 0, 5]];
  const [what, path, status, bytes, ms] = kinds[turn++ % kinds.length];
  return { at: Date.now(), what, path, status, bytes, ms: ms + (turn % 4), from: turn % 3 ? "172.18.0.4" : "172.18.0.7" };
};

export const calls: Record<string, (a: any) => unknown> = {
  s3_admin_probe: async ({ connection: c, typed }) => { await wait(150); return /localhost:9000|files\.my-shop/.test(c.endpoint) && typed?.key !== "app" ? "MinIO" : ""; },
  s3_admin_info: async ({ id }) => { await wait(60); const all = uses(id), s = of(id); return { ...structuredClone(s.info), files: all.reduce((n, b) => n + b.files, 0), versions: all.reduce((n, b) => n + b.files, 0) + (id === "files" ? 40_211 : 3), used: all.reduce((n, b) => n + b.size, 0) }; },
  s3_admin_buckets: ({ id }) => uses(id),
  s3_admin_quota: ({ id, bucket, quota }) => void (may(id).quotas[bucket] = quota),
  s3_admin_users: ({ id }) => structuredClone(of(id).users),
  s3_admin_user_add: async ({ id, name, secret, policies, groups }) => { await wait(200); const s = may(id); if (s.users.some((u) => u.name === name) || name === s.info.admin) oops(`There is a user ${name} already.`); if (secret.length < 8) oops("The password needs at least 8 letters."); s.users.push({ name, on: true, policies, groups, changed: Date.now() }); },
  s3_admin_user_set: async ({ id, name, part }) => { await wait(60); const s = may(id), { secret: _, ...rest } = part; Object.assign(find(s.users, name), rest, { changed: Date.now() }); if (part.groups) for (const o of s.groups) o.members = part.groups.includes(o.name) ? [...new Set([...o.members, name])] : o.members.filter((m) => m !== name); },
  s3_admin_user_remove: ({ id, name }) => { const s = may(id); s.users = s.users.filter((u) => u.name !== name); s.keys = s.keys.filter((k) => k.user !== name); for (const o of s.groups) o.members = o.members.filter((m) => m !== name); },
  s3_admin_groups: ({ id }) => structuredClone(of(id).groups),
  s3_admin_group_set: async ({ id, name, part }) => { await wait(60); const s = may(id); let o = s.groups.find((o) => o.name === name); if (!o) s.groups.push(o = { name, on: true, policies: [], members: [] }); Object.assign(o, part); if (part.members) for (const u of s.users) u.groups = part.members.includes(u.name) ? [...new Set([...u.groups, name])] : u.groups.filter((n) => n !== name); },
  s3_admin_group_remove: ({ id, name }) => { const s = may(id); if (find(s.groups, name).members.length) oops("The group still has users."); s.groups = s.groups.filter((o) => o.name !== name); },
  s3_admin_keys: ({ id }) => structuredClone(of(id).keys),
  s3_admin_key_add: async ({ id, key }) => { await wait(200); const s = may(id), made = { ...key, id: letters(20), on: true }; s.keys.unshift(made); return { id: made.id, secret: letters(20) + letters(20).toLowerCase() }; },
  s3_admin_key_set: async ({ id, key, part }) => { await wait(60); Object.assign(may(id).keys.find((k) => k.id === key) ?? oops("That key is gone."), part); },
  s3_admin_key_remove: ({ id, key }) => { const s = may(id); s.keys = s.keys.filter((k) => k.id !== key); },
  s3_admin_policies: ({ id }) => structuredClone(of(id).policies),
  s3_admin_policy_set: async ({ id, name, text }) => { await wait(120); const s = may(id), old = s.policies.find((p) => p.name === name); if (old) old.text = text; else s.policies.push({ name, text, own: false }); },
  s3_admin_policy_remove: ({ id, name }) => { const s = may(id); if ([...s.users, ...s.groups].some((o) => o.policies.includes(name))) oops("Somebody uses it."); s.policies = s.policies.filter((p) => p.name !== name); },
  s3_admin_config: ({ id }) => structuredClone(of(id).sections),
  s3_admin_config_set: async ({ id, section, values }) => { await wait(150); const s = may(id).sections.find((s) => s.id === section)!; for (const o of s.settings) if (o.key in values) o.value = values[o.key]; return { restart: s.restart }; },
  s3_admin_tiers: ({ id }) => structuredClone(of(id).tiers),
  s3_admin_tier_add: async ({ id, tier }) => { await wait(400); const s = may(id); if (s.tiers.some((t) => t.name === tier.name)) oops("There is one with that name."); s.tiers.push({ ...tier, files: 0, size: 0 }); },
  s3_admin_tier_remove: ({ id, name }) => { const s = may(id); s.tiers = s.tiers.filter((t) => t.name !== name); },
  s3_admin_restart: async ({ id }) => { await wait(1500); for (const n of may(id).info.nodes) n.uptime = 2; },
  s3_admin_heal: async ({ id }) => { may(id); await wait(1500); return { looked: uses(id).reduce((n, b) => n + b.files, 0), healed: 0 }; },
  s3_admin_export: () => wait(300), s3_admin_import: () => wait(500),
  s3_admin_watch: ({ id, on }) => { clearInterval(watching[id]); if (on) watching[id] = setInterval(() => emit("s3-call", { id, call: call(id) }), 700); },
  s3_env_put: ({ values }) => env(Object.entries(values).map(([k, v]) => `${k}=${v}`).join("\n")),
};

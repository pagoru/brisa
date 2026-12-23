// Object storage kept in memory: what the Rust side would answer.
import type { Bucket, Connection, Details, Entry, Place, Preview, Sent, SyncChange, SyncJob, Version } from "../s3/api";
import { empty } from "../s3/kinds";
const now = Date.now(), DAY = 864e5, HOUR = 36e5;
type Kept = { id: string; size: number; modified: number; gone?: boolean; text?: string; img?: string };
type Obj = { versions: Kept[]; type: string; cache: string; attachment: boolean; meta: [string, string][]; storage: string };
type Store = { info: Details; objects: Map<string, Obj> };
let emit: (event: string, payload: unknown) => void = () => {};
export const start = (e: typeof emit) => void (emit = e);
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
let ids = 0;
const newId = () => (++ids * 7919 + 4e8).toString(36) + Math.random().toString(36).slice(2, 8);
const oops = (message: string, kind = "message") => { throw { kind, message }; };

// Pictures of the shop's products.
const INK = "#22252b";
const shapes: Record<string, (c: string) => string> = {
  mug: (c) => `<g transform="translate(-14 -12)"><path d="M140 80h32a26 26 0 0 1 0 64h-32" fill="none" stroke="${c}" stroke-width="13"/><path d="M52 56h96v88a24 24 0 0 1-24 24H76a24 24 0 0 1-24-24z" fill="${c}"/><ellipse cx="100" cy="56" rx="48" ry="9" fill="${INK}" opacity=".5"/><path d="M66 74v66" stroke="#fff" stroke-width="7" stroke-linecap="round" opacity=".35"/></g>`,
  tote: (c) => `<path d="M72 78c0-54 56-54 56 0" fill="none" stroke="${c}" stroke-width="8"/><path d="M46 76h108l10 98H36z" fill="${c}"/><circle cx="100" cy="124" r="20" fill="#fff" opacity=".8"/><path d="M92 124l6 7 12-14" fill="none" stroke="${INK}" stroke-width="5"/>`,
  tee: (c) => `<path d="M72 36l-46 26 16 34 18-8v80h80V88l18 8 16-34-46-26c-6 16-50 16-56 0z" fill="${c}"/><path d="M80 104h40M80 118h26" stroke="#fff" stroke-width="7" opacity=".75"/>`,
  poster: (c) => `<rect x="50" y="26" width="100" height="146" fill="#f3efe6"/><circle cx="100" cy="78" r="30" fill="${c}"/><path d="M50 172v-40l32-28 24 22 18-14 26 24v36z" fill="${INK}"/>`,
};
const BACK: Record<string, string> = { "#e2574c": "#f6dcd3", "#3f7fd1": "#d5e4f5", "#e9b44c": "#f7ecd0", "#4aa57a": "#d6ecdf", "#8468c4": "#e4dcf3", "#d9d4c7": "#8b9096", "#8fd6bd": "#25453c", "#d8b48a": "#4a3b2c" };
const pic = (shape: string, c: string) => `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="400" height="400" viewBox="0 0 200 200"><rect width="200" height="200" fill="${BACK[c] ?? "#ddd"}"/>${shapes[shape](c)}</svg>`)}`;
const face = (c: string, skin: string) => `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="256" height="256" viewBox="0 0 100 100"><rect width="100" height="100" fill="${c}"/><circle cx="50" cy="40" r="17" fill="${skin}"/><path d="M18 100c0-46 64-46 64 0z" fill="${INK}"/></svg>`)}`;

const TYPES: Record<string, string> = { png: "image/png", jpg: "image/jpeg", svg: "image/svg+xml", pdf: "application/pdf", csv: "text/csv", json: "application/json", md: "text/markdown", html: "text/html", css: "text/css", js: "text/javascript", mp4: "video/mp4", gz: "application/gzip", log: "text/plain", txt: "text/plain", zip: "application/zip", webmanifest: "application/manifest+json" };
const typeOf = (key: string) => TYPES[key.slice(key.lastIndexOf(".") + 1).toLowerCase()] ?? "application/octet-stream";
const obj = (key: string, v: Partial<Kept>, more: Partial<Obj> = {}): Obj => ({ versions: [{ id: newId(), modified: now - 20 * DAY, ...v, size: v.size ?? v.text?.length ?? 0 }], type: typeOf(key), cache: "", attachment: false, meta: [], storage: "STANDARD", ...more });
const details = (o: Partial<Details> = {}): Details => ({ region: "us-east-1", created: now - 300 * DAY, versions: "off", public: "private", cors: [], expiry: [], unfinished: [], ...o });

const CONFIG = `{\n  "currency": "EUR",\n  "freeShippingFrom": 60,\n  "banner": {\n    "text": "New mugs for spring",\n    "until": "2027-01-15"\n  },\n  "countries": ["ES", "PT", "FR", "DE"]\n}\n`;
const orders = Array.from({ length: 60 }, (_, i) => `${1042 + i},2026-12-${String(1 + (i % 22)).padStart(2, "0")},${["sent", "paid", "new"][i % 3]},${(12.5 + ((i * 37) % 90)).toFixed(2)}`);
const uploads = (o: Partial<Details>, old: boolean): Store => {
  const objects = new Map<string, Obj>();
  const put = (key: string, v: Partial<Kept>, more?: Partial<Obj>) => objects.set(key, obj(key, v, more));
  const products: [string, string, string, number][] = [["mugs/mug-red.png", "mug", "#e2574c", 214_300], ["mugs/mug-blue.png", "mug", "#3f7fd1", 208_900], ["mugs/mug-yellow.png", "mug", "#e9b44c", 199_200], ["mugs/mug-green.png", "mug", "#4aa57a", 221_800], ["mugs/mug-violet.png", "mug", "#8468c4", 210_400],
    ["totes/tote-natural.png", "tote", "#d9d4c7", 312_000], ["totes/tote-red.png", "tote", "#e2574c", 305_600], ["totes/tote-green.png", "tote", "#4aa57a", 309_100],
    ["shirts/tee-blue.png", "tee", "#3f7fd1", 402_700], ["shirts/tee-yellow.png", "tee", "#e9b44c", 398_300], ["posters/sunrise.png", "poster", "#e2574c", 1_240_000], ["posters/moon.png", "poster", "#e9b44c", 1_180_000]];
  products.forEach(([key, shape, c, size], i) => put(`products/${key}`, { img: pic(shape, c), size, modified: now - (i * 1.7 + 2) * DAY }, { cache: "public, max-age=31536000, immutable", meta: [["product", key.replace(/.*\/|\.png/g, "")]] }));
  [["ana", "#e9b44c", "#e8b894"], ["bo", "#3f7fd1", "#f1cfb4"], ["chloe", "#4aa57a", "#8d5a3b"], ["dev", "#e2574c", "#a9714b"], ["emma", "#8468c4", "#f1cfb4"]].forEach(([n, c, s], i) => put(`avatars/${n}.jpg`, { img: face(c, s), size: 18_000 + i * 1377, modified: now - (30 + i * 9) * DAY }));
  for (let i = 0; i < 9; i++) put(`invoices/2026/12/invoice-${1042 + i}.pdf`, { size: 48_200 + i * 913, modified: now - (i + 1) * 0.8 * DAY }, { attachment: true });
  for (let i = 0; i < 6; i++) put(`invoices/2026/11/invoice-${1020 + i}.pdf`, { size: 47_100 + i * 700, modified: now - (32 + i) * DAY }, { attachment: true });
  put("exports/orders-2026-12.csv", { text: `id,day,status,total\n${orders.join("\n")}\n`, modified: now - 5 * HOUR });
  put("exports/orders-2026-11.csv", { text: `id,day,status,total\n${orders.slice(0, 40).join("\n").replaceAll("2026-12", "2026-11")}\n`, modified: now - 30 * DAY });
  put("shop.json", { text: CONFIG, modified: now - 3 * HOUR }, { cache: "no-cache" });
  put("README.md", { text: "# Uploads of the shop\n\n- `products/` pictures, kept by browsers for a year\n- `avatars/` of the people who buy\n- `invoices/` by year and month\n- `exports/` made each night\n", modified: now - 120 * DAY });
  put("catalog-2026.pdf", { size: 14_800_000, modified: now - 64 * DAY });
  put("launch.mp4", { size: 86_400_000, modified: now - 15 * DAY });
  if (old) {
    const shop = objects.get("shop.json")!;
    shop.versions.push({ id: newId(), modified: now - 6 * DAY, text: CONFIG.replace("60", "75"), size: CONFIG.length }, { id: newId(), modified: now - 40 * DAY, text: CONFIG.replace("60", "90").replace("New mugs for spring", "Free socks in November"), size: CONFIG.length + 3 });
    const text = "Winter sale until Sunday.\n";
    objects.set("sale.txt", { ...obj("sale.txt", { text }), versions: [{ id: newId(), modified: now - 2 * DAY, size: 0, gone: true }, { id: newId(), modified: now - 25 * DAY, text, size: text.length }] });
  }
  return { info: details(o), objects };
};
const backups = (): Store => ({ info: details({ expiry: [{ prefix: "", days: 90, old: false }] }), objects: new Map(Array.from({ length: 14 }, (_, i) => { const key = `shop-${new Date(now - i * DAY).toISOString().slice(0, 10)}.sql.gz`; return [key, obj(key, { size: 3_100_000 - i * 21_000, modified: now - i * DAY - 3 * HOUR }, { storage: i > 6 ? "STANDARD_IA" : "STANDARD" })] as const; })) });
const site = (o: Partial<Details>): Store => {
  const s: Store = { info: details(o), objects: new Map() };
  for (const [key, text] of [["index.html", "<!doctype html>\n<html lang=\"en\">\n  <head>\n    <title>My shop</title>\n    <link rel=\"stylesheet\" href=\"/assets/app-4f1c.css\">\n  </head>\n  <body>\n    <main id=\"app\"></main>\n    <script type=\"module\" src=\"/assets/app-91ab.js\"></script>\n  </body>\n</html>\n"], ["assets/app-4f1c.css", ":root { --ink: #22252b; }\nbody { color: var(--ink); }\n"], ["assets/app-91ab.js", "console.log(\"my shop\");\n"], ["robots.txt", "User-agent: *\nAllow: /\n"], ["old/christmas.html", "<!doctype html>\n<title>Christmas</title>\n"]]) s.objects.set(key, obj(key, { text, modified: now - 9 * DAY }));
  return s;
};
const logs = (): Store => ({ info: details({ region: "eu-south-2", expiry: [{ prefix: "", days: 30, old: false }] }), objects: new Map(Array.from({ length: 2600 }, (_, i) => { const key = `requests-${String(i).padStart(5, "0")}.log.gz`; return [key, obj(key, { size: 9000 + ((i * 7717) % 90_000), modified: now - i * 0.01 * DAY })] as const; })) });

const LOCAL: Connection = { ...empty(), id: "local", name: "Local", kind: "other", endpoint: "http://localhost:9000", pathStyle: true, signIn: "env", stage: "local", where: "team", server: "MinIO" };
const make = (): Connection[] => [
  { ...LOCAL },
  { ...empty(), id: "files", name: "Files server", kind: "other", endpoint: "https://files.my-shop.example", pathStyle: true, signIn: "typed", stage: "production", readOnly: true, server: "MinIO" },
  { ...empty(), id: "staging", name: "Staging", kind: "r2", endpoint: "https://4b1f0c9d7e2a4b1f0c9d7e2a4b1f0c9d.r2.cloudflarestorage.com", region: "auto", signIn: "typed", stage: "staging" },
  { ...empty(), id: "production", name: "Shop", kind: "aws", region: "eu-south-2", signIn: "profile", profile: "shop", stage: "production", readOnly: true, where: "team", sites: { "my-shop-uploads": "https://cdn.my-shop.example" } },
  { ...empty(), id: "blog", name: "Old blog", kind: "aws", region: "eu-west-1", signIn: "profile", profile: "blog", stage: "staging" },
];
const world = (): Record<string, Record<string, Store>> => ({
  local: { "shop-uploads": uploads({ versions: "on", cors: [{ origins: ["http://localhost:8000"], methods: ["GET", "PUT"] }] }, true), "shop-site": site({ public: "public" }), "shop-backups": backups(), "scratch": { info: details(), objects: new Map() } },
  files: { "customer-files": uploads({ versions: "on" }, true), "shop-site": site({ public: "public" }), "nightly-backups": backups() },
  staging: { "shop-uploads-staging": uploads({ versions: "none", public: "elsewhere", region: "auto", cors: [{ origins: ["https://staging.my-shop.example"], methods: ["GET", "HEAD"] }], unfinished: [{ key: "launch.mp4", id: "u1", started: now - 12 * DAY, size: 41_900_000 }, { key: "catalog-2026.pdf", id: "u2", started: now - 5 * DAY, size: 10_500_000 }] }, false), "shop-site-staging": site({ versions: "none", public: "elsewhere", region: "auto" }) },
  production: { "my-shop-uploads": uploads({ versions: "on", region: "eu-south-2", expiry: [{ prefix: "", days: 60, old: true }] }, true), "my-shop-site": site({ public: "public", versions: "on", region: "eu-south-2" }), "my-shop-logs": logs() },
  blog: { "blog-pictures": uploads({ region: "eu-west-1" }, false) },
});
let list = make(), data = world(), signed = false, jobs: Record<string, SyncJob[]> = {}, found: Connection[] = [];
const FOUND: Connection[] = [
  { ...LOCAL, found: "compose.yml and .env" },
  { ...empty(), id: "aws-shop", name: "shop", kind: "aws", region: "eu-south-2", signIn: "profile", profile: "shop", stage: "production", readOnly: true, found: "Profile of ~/.aws/config" },
];
/** For the admin side. The numbers of the large server are made up. */
export const bucketsOf = (id: string) => Object.entries(data[id] ?? {}).map(([name, s]) => { const all = live(s), k = id === "files" ? 9000 : 1; return { name, files: all.length * k, size: all.reduce((n, [, o]) => n + o.versions[0].size, 0) * k, versions: s.info.versions === "on", public: s.info.public === "public" }; });
export const isReadOnly = (id: string) => !!list.find((c) => c.id === id)?.readOnly;
export function reset(scene: string) {
  data = world();
  signed = false;
  found = scene === "project" ? FOUND.map((c) => ({ ...c })) : [];
  list = make().filter((c) => scene !== "project" || c.where === "all");
  if (scene === "writable") for (const c of list) c.readOnly = false;
  jobs = { local: [{ folder: "dist", bucket: "shop-site", prefix: "", remove: true, cache: "hashed" }], staging: [{ folder: "dist", bucket: "shop-site-staging", prefix: "", remove: false, cache: "hashed" }], production: [{ folder: "dist", bucket: "my-shop-site", prefix: "", remove: true, cache: "hashed" }] };
}
reset("");

const of = (id: string) => data[id] ??= {};
const store = (id: string, bucket: string) => of(id)[bucket] ?? oops(`There is no bucket ${bucket}.`) as never;
const entry = (key: string, o: Obj): Entry => { const v = o.versions[0]; return { key, size: v.size, modified: v.modified, storage: o.storage, ...(v.gone && { gone: true }) }; };
const live = (s: Store) => [...s.objects].filter(([, o]) => !o.versions[0].gone);
const under = (s: Store, names: string[]) => live(s).filter(([key]) => names.some((n) => (n.endsWith("/") ? key.startsWith(n) : key === n)));
const put = (s: Store, key: string, v: Omit<Kept, "id" | "modified">, more: Partial<Obj> = {}) => {
  const kept: Kept = { ...v, id: newId(), modified: Date.now() }, old = s.objects.get(key);
  s.objects.set(key, { ...(old ?? obj(key, {})), ...more, versions: old && s.info.versions === "on" ? [kept, ...old.versions] : [kept] });
};
const drop = (s: Store, key: string) => {
  const o = s.objects.get(key);
  if (!o) return;
  if (s.info.versions === "on" && !key.endsWith("/")) o.versions.unshift({ id: newId(), modified: Date.now(), size: 0, gone: true });
  else s.objects.delete(key);
};
const may = (id: string) => { if (list.find((c) => c.id === id)?.readOnly) oops("It is read only."); };
const stopped = new Set<string>();
/** Sends made-up bytes, and says so as it goes. */
async function run(job: string, files: { name: string; size: number; done: () => void }[], speed = 26_000_000) {
  let bytes = 0;
  for (const [i, f] of files.entries()) {
    for (let left = f.size; left > 0;) {
      if (stopped.has(job)) return emit("s3-transfer", { job, doneFiles: i, bytes, now: "", state: "cancelled" });
      const part = Math.min(left, speed / 10);
      await wait(files.length > 1 && f.size < part ? 110 : 100);
      left -= part;
      bytes += part;
      emit("s3-transfer", { job, doneFiles: i, bytes, now: f.name, state: "running" });
    }
    f.done();
  }
  emit("s3-transfer", { job, doneFiles: files.length, bytes, now: "", state: "done" });
}
const SPRING: Record<string, [string, string, number]> = { "mug-mint.png": ["mug", "#8fd6bd", 212_000], "mug-sand.png": ["mug", "#d8b48a", 198_000], "mug-red.png": ["mug", "#e2574c", 188_000], "tote-mint.png": ["tote", "#8fd6bd", 301_000], "tee-sand.png": ["tee", "#d8b48a", 388_000], "dawn.png": ["poster", "#8468c4", 1_190_000] };
const DIST: Record<string, string> = { "index.html": "<!doctype html>\n<html lang=\"en\">\n  <head>\n    <title>My shop</title>\n    <link rel=\"stylesheet\" href=\"/assets/app-4f1c.css\">\n  </head>\n  <body>\n    <main id=\"app\"></main>\n    <script type=\"module\" src=\"/assets/app-c07e.js\"></script>\n  </body>\n</html>\n", "assets/app-4f1c.css": ":root { --ink: #22252b; }\nbody { color: var(--ink); }\n", "assets/app-c07e.js": "console.log(\"my shop, in spring\");\n", "robots.txt": "User-agent: *\nAllow: /\n", "manifest.webmanifest": "{ \"name\": \"My shop\" }\n" };
const contents = new Map<string, Omit<Kept, "id" | "modified">>();
async function filesOf(path: string): Promise<[string, Omit<Kept, "id" | "modified">][]> {
  const name = path.slice(path.lastIndexOf("/") + 1);
  if (path === "dist") return Object.entries(DIST).map(([n, text]) => [`dist/${n}`, { text, size: text.length }]);
  if (path.endsWith("/spring")) return Object.entries(SPRING).map(([n, [shape, c, size]]) => [`spring/${n}`, { img: pic(shape, c), size }]);
  if (SPRING[name]) return [[name, { img: pic(SPRING[name][0], SPRING[name][1]), size: SPRING[name][2] }]];
  const own: File | undefined = (window as any).dropped?.[path];
  if (!own) return [[name, { size: 86_400_000 }]];
  if (own.type.startsWith("image/")) return [[name, { size: own.size, img: await new Promise<string>((r) => { const f = new FileReader(); f.onload = () => r(String(f.result)); f.readAsDataURL(own); }) }]];
  return [[name, { size: own.size, ...(own.size < 2e6 && !/\.(zip|pdf|gz)$/i.test(name) && { text: await own.text() }) }]];
}
const target = (job: SyncJob, path: string) => job.prefix + path;
const compared = (id: string, job: SyncJob) => {
  const s = store(id, job.bucket), mine = job.folder === "dist" ? DIST : oops(`There is no folder ${job.folder} in the project.`) as never;
  const there = under(s, job.prefix ? [job.prefix] : []).concat(job.prefix ? [] : live(s));
  const changes: SyncChange[] = [
    ...Object.entries(mine as Record<string, string>).flatMap(([path, text]): SyncChange[] => { const o = s.objects.get(target(job, path)), v = o?.versions[0]; return !v || v.gone ? [{ path, what: "new" as const, size: text.length }] : v.text !== text ? [{ path, what: "changed" as const, size: text.length }] : []; }),
    ...there.filter(([key]) => !(key.slice(job.prefix.length) in mine)).map(([key, o]) => ({ path: key.slice(job.prefix.length), what: "gone" as const, size: o.versions[0].size })),
  ];
  return { changes, same: Object.keys(mine).length - changes.filter((c) => c.what !== "gone").length };
};
const PAGE = 1000;

export const calls: Record<string, (a: any) => unknown> = {
  s3_connections: () => list.map((c) => ({ ...c })),
  s3_find: () => found.filter((f) => !list.some((c) => c.id === f.id)),
  s3_test: async ({ connection: c, typed }: { connection: Connection; typed?: { key: string } }) => {
    await wait(700);
    if (c.kind === "r2" && !/\/\/[0-9a-f]{32}\./.test(c.endpoint)) oops("Cloudflare knows no such account.");
    if (c.kind === "other" && !/localhost:9000|files\.my-shop/.test(c.endpoint)) oops(`Nothing answers at ${c.endpoint || "that address"}. Is it running?`);
    if (typed?.key === "wrong") oops("The access key is not known there.");
    return c.buckets.length ? c.buckets : Object.keys(data[c.id] ?? (c.kind === "aws" ? data.production : c.kind === "r2" ? data.staging : data.local));
  },
  s3_save: ({ connection: c }: { connection: Connection }) => {
    const id = c.id || `c${newId()}`, saved = { ...c, id };
    delete saved.found;
    if (!data[id]) data[id] = c.buckets.length ? Object.fromEntries(c.buckets.map((b) => [b, uploads({}, false)])) : world()[c.kind === "aws" ? "production" : c.kind === "r2" ? "staging" : "local"];
    const at = list.findIndex((o) => o.id === id);
    if (at < 0) list.push(saved); else list[at] = saved;
    return id;
  },
  s3_remove: ({ id }) => void (list = list.filter((c) => c.id !== id)),
  s3_sign_in: async () => { await wait(1500); signed = true; },
  s3_buckets: async ({ id }): Promise<Bucket[]> => {
    await wait(id === "local" ? 20 : 180);
    if (id === "blog" && !signed) oops("The sign-in of the profile blog is over.", "secrets");
    const only = list.find((c) => c.id === id)?.buckets ?? [];
    return Object.entries(of(id)).filter(([name]) => !only.length || only.includes(name)).map(([name, s]) => ({ name, region: s.info.region, created: s.info.created }));
  },
  s3_bucket_create: async ({ id, name, region, versions }) => { await wait(400); may(id); if (of(id)[name] || name === "uploads") oops("Another account or you have a bucket with that name."); of(id)[name] = { info: details({ region, created: Date.now(), versions: versions ? "on" : list.find((c) => c.id === id)?.kind === "r2" ? "none" : "off" }), objects: new Map() }; },
  s3_bucket_remove: async ({ id, bucket }) => { await wait(300); may(id); delete of(id)[bucket]; },
  s3_bucket: ({ id, bucket }) => structuredClone(store(id, bucket).info),
  s3_bucket_set: async ({ id, bucket, part }) => { await wait(150); may(id); Object.assign(store(id, bucket).info, part); },
  s3_count: async ({ id, bucket }) => { await wait(900); const all = live(store(id, bucket)); return { files: all.length, size: all.reduce((n, [, o]) => n + o.versions[0].size, 0) }; },
  s3_abort: ({ id, bucket, uploads }) => { may(id); const i = store(id, bucket).info; i.unfinished = i.unfinished.filter((u) => !uploads.includes(u.id)); },
  s3_list: async ({ id, bucket, prefix, gone, next }) => {
    await wait(id === "local" ? 15 : 160);
    const s = store(id, bucket), folders = new Set<string>(), files: Entry[] = [];
    for (const [key, o] of [...s.objects].sort(([a], [b]) => (a < b ? -1 : 1))) {
      if (!key.startsWith(prefix) || key === prefix || (o.versions[0].gone && !gone)) continue;
      const cut = key.indexOf("/", prefix.length);
      if (cut >= 0) folders.add(key.slice(0, cut + 1)); else files.push(entry(key, o));
    }
    const from = Number(next ?? 0);
    return { folders: from ? [] : [...folders], files: files.slice(from, from + PAGE), ...(files.length > from + PAGE && { next: String(from + PAGE) }) };
  },
  s3_search: async ({ id, bucket, prefix, text }) => { await wait(350); const all = live(store(id, bucket)).filter(([k]) => k.startsWith(prefix) && !k.endsWith("/")); return { looked: all.length, files: all.filter(([k]) => k.slice(prefix.length).toLowerCase().includes(text.toLowerCase())).slice(0, PAGE).map(([k, o]) => entry(k, o)) }; },
  s3_head: async ({ id, bucket, key }) => {
    await wait(id === "local" ? 10 : 120);
    const s = store(id, bucket), o = s.objects.get(key) ?? oops("It is not there any more.") as never;
    return { ...entry(key, o), type: o.type, cache: o.cache, attachment: o.attachment, meta: o.meta, etag: o.versions[0].id, versions: s.info.versions === "on" || o.versions.length > 1 ? o.versions.map((v, i): Version => ({ id: v.id, size: v.size, modified: v.modified, latest: !i, gone: !!v.gone })) : null };
  },
  s3_head_set: async ({ id, bucket, keys, part }) => { await wait(120); may(id); for (const k of keys) Object.assign(store(id, bucket).objects.get(k)!, part); },
  s3_preview: async ({ id, bucket, key, version }): Promise<Preview> => {
    await wait(id === "local" ? 10 : 140);
    const o = store(id, bucket).objects.get(key), v = version ? o?.versions.find((v) => v.id === version) : o?.versions[0];
    return v?.img ? { kind: "image", url: v.img } : v?.text !== undefined ? { kind: "text", text: v.text, etag: v.id } : { kind: "none" };
  },
  s3_write: async ({ id, bucket, key, text, etag }) => { await wait(300); may(id); const s = store(id, bucket), v = s.objects.get(key)?.versions[0]; if (etag && v?.id !== etag) oops("It changed.", "changed"); put(s, key, { text, size: new Blob([text]).size }); },
  s3_restore: ({ id, bucket, key, version }) => { may(id); const s = store(id, bucket), o = s.objects.get(key)!; const v = version ? o.versions.find((v) => v.id === version)! : o.versions.find((v) => !v.gone)!; if (version) o.versions.unshift({ ...v, id: newId(), modified: Date.now() }); else while (o.versions[0].gone) o.versions.shift(); },
  s3_folder: ({ id, bucket, prefix }) => { may(id); store(id, bucket).objects.set(prefix, obj(prefix, {})); },
  s3_copy: async ({ from, names, to, move }: { from: Place; names: string[]; to: Place; move: boolean }) => {
    await wait(200);
    may(to.id);
    const a = store(from.id, from.bucket), b = store(to.id, to.bucket);
    for (const name of names) {
      const cut = name.lastIndexOf("/", name.length - 2) + 1;
      for (const [key, o] of under(a, [name])) {
        let next = to.prefix + key.slice(cut);
        if (next === key && a === b) next = key.replace(/(\.[^./]*)?$/, "-copy$1");
        const { id: _, modified: __, ...v } = o.versions[0];
        put(b, next, v, { type: o.type, cache: o.cache, attachment: o.attachment, meta: o.meta, storage: o.storage });
        if (move) drop(a, key);
      }
    }
  },
  s3_rename: async ({ id, bucket, from, to }) => { await wait(150); may(id); const s = store(id, bucket); if (under(s, [to]).length) oops("That name is taken."); for (const [key, o] of under(s, [from])) { const { id: _, modified: __, ...v } = o.versions[0]; put(s, to + key.slice(from.length), v, { type: o.type, cache: o.cache, attachment: o.attachment, meta: o.meta }); drop(s, key); } },
  s3_measure: async ({ id, bucket, keys }) => { const all = under(store(id, bucket), keys).filter(([k]) => !k.endsWith("/")); return { files: all.length, size: all.reduce((n, [, o]) => n + o.versions[0].size, 0) }; },
  s3_delete: async ({ id, bucket, keys }) => { await wait(150); may(id); const s = store(id, bucket); for (const [k] of under(s, keys)) drop(s, k); },
  s3_share: async ({ id, bucket, key, seconds, upload, download }) => {
    await wait(60);
    const c = list.find((c) => c.id === id)!, end = c.signIn === "profile" ? Math.min(seconds, 8 * 3600) : seconds, d = new Date().toISOString().replace(/[-:]|\.\d+/g, "");
    const base = c.pathStyle ? `${c.endpoint}/${bucket}` : c.kind === "aws" ? `https://${bucket}.s3.${c.region}.amazonaws.com` : c.endpoint.replace("://", `://${bucket}.`);
    return { until: Date.now() + end * 1000, early: end < seconds, url: `${base}/${key.split("/").map(encodeURIComponent).join("/")}?X-Amz-Algorithm=AWS4-HMAC-SHA256&X-Amz-Credential=EXAMPLE%2F${d.slice(0, 8)}%2F${c.region}%2Fs3%2Faws4_request&X-Amz-Date=${d}&X-Amz-Expires=${end}&X-Amz-SignedHeaders=host${download ? "&response-content-disposition=attachment" : ""}${upload ? "&x-id=PutObject" : ""}&X-Amz-Signature=made-up-in-this-mock` };
  },
  s3_plan: async ({ id, bucket, prefix, paths }): Promise<Sent[]> => {
    const s = store(id, bucket);
    return (await Promise.all(paths.map(filesOf))).flat().map(([name, v]: [string, any]) => { const key = prefix + name, o = s.objects.get(key); contents.set(name, v); return { path: name, key, size: v.size, exists: !!o && !o.versions[0].gone }; });
  },
  s3_upload: ({ job, id, bucket, files }) => { may(id); void run(job, files.map((f: Sent) => ({ name: f.key, size: f.size || 1, done: () => put(store(id, bucket), f.key, contents.get(f.path)!) }))); },
  s3_download: ({ job, id, bucket, keys }) => void run(job, under(store(id, bucket), keys).map(([name, o]) => ({ name, size: o.versions[0].size || 1, done: () => {} }))),
  s3_cancel: ({ job }) => void stopped.add(job),
  s3_sync_jobs: ({ id }) => structuredClone(jobs[id] ?? []),
  s3_sync_save: ({ id, jobs: next }) => void (jobs[id] = next),
  s3_sync_compare: async ({ id, job }) => { await wait(500); return compared(id, job); },
  s3_sync: ({ run: name, id, job, paths }) => { may(id); const s = store(id, job.bucket), all = compared(id, job).changes.filter((c) => paths.includes(c.path)); void run(name, all.map((c) => ({ name: c.path, size: c.what === "gone" ? 1 : c.size, done: () => c.what === "gone" ? drop(s, target(job, c.path)) : put(s, target(job, c.path), { text: DIST[c.path], size: c.size }, { cache: job.cache === "hashed" ? (/-[0-9a-f]{4,}\./.test(c.path) ? "public, max-age=31536000, immutable" : "no-cache") : job.cache }) }))); },
};

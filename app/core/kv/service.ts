/** The plain Deno KV databases of one project: which there are, and everything that the panel asks of them. */
import { dirname, isAbsolute, join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import * as backups from "../krv/backups.ts";
import { envOf, exists, ignore, isKv, makeFolder, moveDatabase, readText, remove, removeDatabase, replace, snapshot, versionOf, writeText } from "../krv/disk.ts";
import { Failure, wrong } from "../krv/failure.ts";
import { Host, job } from "../krv/host.ts";
import { databaseFiles, denoConfig, folder, Place, sources } from "../krv/project.ts";
import { cells, clear, count, type Db, draft, fill, get, list, type Page, related, remove as removeEntries, type Save, save, test, tree } from "./entries.ts";
import { expiringOf, hasTables } from "./file.ts";
import type { Start } from "./runner.ts";
import { type Key, keyOf } from "./value.ts";

/** What Settings > Databases says, for a database that has no wish of its own. */
export type General = { daily: boolean; keep: number; step: boolean };
export type Options = {
  /** Its setup was done, here. */
  ready: boolean;
  /** In the list, in place of its file. */
  name: string;
  readOnly: boolean;
  confirm: string;
  daily: string;
  keep: number | null;
  /** Seconds between looks at what changed. 0 is never. */
  refresh: number | null;
};
const OPTIONS: Options = { ready: false, name: "", readOnly: false, confirm: "", daily: "", keep: null, refresh: null };
type Copy = { of: string; name: string; ofName: string };
type State = {
  /** Files opened or made here, from the root or absolute. */
  files: string[];
  hidden: string[];
  remotes: Record<string, string>;
  copies: Record<string, Copy>;
  options: Record<string, Partial<Options>>;
};
type Base = { key: string; /** A file, or the address of a remote one. */ path: string; shown: string; remote: boolean; copy?: Copy; options: Options };
/** Where the project opens its database: `file` is in it. */
type App = { file: string; there: boolean; /** What the file calls it, if it exports it. */ name?: string; main: string | null };
const source = () => import("../krv/source.ts");
const RUNNER = new URL("./runner.ts", import.meta.url);
const APP = "kv/mod.ts", OWN = "Deno's own";
const moduleUrl = (code: string) => `data:application/typescript;charset=utf-8,${encodeURIComponent(code)}`;
/** The file that Deno makes when it opens one without a path. */
const isOwn = (path: string) => /[\\/]location_data[\\/][\da-f]{64}[\\/]kv\.sqlite3$/.test(path);

export class Service {
  #home: Place;
  #file: string;
  #state: State;
  #open = new Map<string, { db: Db; ino: unknown; path: string }>();
  #runs = new Map<string, Host>();
  /** The last change of each database that cannot run with others. */
  #busy = new Map<string, Promise<unknown>>();
  /** Opening reads the token from the environment, which is one for all. */
  #opening: Promise<unknown> = Promise.resolve();
  #tokens = new Map<string, string>();
  #found?: { stamp: string; at: number; app: App };
  /** What was worked out by running code of the project, by its text. */
  #seen = new Map<string, string | null>();

  /** `own` has the file that Deno keeps for each `deno.json`. */
  constructor(root: string, readonly dir: string, readonly own: Record<string, string>) {
    this.#home = new Place(root, JSON.parse(readText(join(dir, "imports.json")) ?? "{}"));
    this.#file = join(dir, "state.json");
    this.#state = { files: [], hidden: [], remotes: {}, copies: {}, options: {}, ...JSON.parse(readText(this.#file) ?? "{}") };
    this.#env("");
  }
  #env(folder: string) {
    for (const [name, value] of Object.entries(envOf(this.#home.at(join(folder, ".env"))))) if (Deno.env.get(name) === undefined) Deno.env.set(name, value);
  }
  #save = () => writeText(this.#file, `${JSON.stringify(this.#state, null, 2)}\n`);
  #optionsOf = (key: string): Options => ({ ...OPTIONS, ...this.#state.options[key] });
  #copyDir = (key: string) => join(this.dir, "copies", key.slice(2));

  /** Every file that calls `Deno.openKv`, the nearest to the root first. */
  #scan(): string[] {
    const all = [...sources(this.#home.root)].filter((f) => (exists(f)?.size ?? 0) < 500_000 && readText(f)?.includes("Deno.openKv")).map(this.#home.rel).filter((f) => !/(^|\/)calls\/[^/]+$/.test(f));
    return all.sort((a, b) => a.split("/").length - b.split("/").length || a.localeCompare(b));
  }
  async #said(): Promise<string | undefined> {
    const text = this.#home.read("brisa.json"), app = text && (await import("jsonc-parser")).parse(text)?.kv?.app;
    return typeof app === "string" && app && !isAbsolute(app) && !app.split("/").includes("..") ? app : undefined;
  }
  async #app(): Promise<App> {
    const at = (f: string) => { const s = exists(this.#home.at(f)); return `${f} ${s?.mtime?.getTime()} ${s?.size}`; }, now = this.#found;
    const stamp = (app: string) => [at("brisa.json"), at(app)].join("|");
    if (now && now.stamp === stamp(now.app.file) && (now.app.there || Date.now() - now.at < 5000)) return now.app;
    const { opensKv } = await source(), said = await this.#said(), all = said ? [] : this.#scan().filter((f) => opensKv(this.#home.files, f));
    const file = said ?? (all.includes(APP) ? APP : all[0] ?? APP);
    const app = await this.#appAt(file);
    this.#found = { stamp: stamp(file), at: Date.now(), app };
    return app;
  }
  async #appAt(file: string): Promise<App> {
    const { kvNameOf, opensKv } = await source();
    this.#env(this.#home.folderOf(file));
    const there = opensKv(this.#home.files, file);
    return { file, there, name: there ? kvNameOf(this.#home.files, file) : undefined, main: there ? await this.#mainOf(file) : null };
  }
  /** The folder that paths of the app are from. */
  #from(file: string, path: string) {
    const from = this.#home.folderOf(file);
    return !exists(this.#home.at(join(from, path))) && exists(this.#home.at(path)) ? "" : from;
  }
  /** The key of the file that the project's own code opens, whether it is there or not. */
  async #mainOf(file: string): Promise<string | null> {
    const { kvPathIn, kvPathOf } = await source();
    let path = kvPathOf(this.#home.files, file, (name) => Deno.env.get(name));
    if (path === undefined) {
      const made = kvPathIn(this.#home.files, file, this.#home.target);
      if (!made) return null;
      if (!this.#seen.has(made.code)) this.#seen.set(made.code, await this.#look(made.code));
      path = this.#seen.get(made.code)!;
      if (path === null) return null;
    }
    if (path === null || path === "") return this.#ownOf(file) ?? null;
    if (path.startsWith("file:")) path = fileURLToPath(path);
    if (/^(https?:|:memory:$)/.test(path)) return null;
    return this.#home.rel(isAbsolute(path) ? path : this.#home.at(join(this.#from(file, path), path)));
  }
  #ownOf(file: string): string | undefined {
    for (let dir = dirname(file);; dir = dirname(dir)) {
      for (const name of ["deno.json", "deno.jsonc"]) { const it = this.own[this.#home.at(join(dir, name))]; if (it) return it; }
      if (dir === "." || isAbsolute(dir)) return this.own[""];
    }
  }
  /** Runs a piece of the app's code in a worker of its own. `null` when it fails or takes too long. */
  async #look(code: string): Promise<string | null> {
    const host = new Host(RUNNER), late = setTimeout(() => host.close(), 10_000);
    try { return await host.call("path", { url: moduleUrl(code) }); } catch { return null; } finally { clearTimeout(late); host.close(); }
  }
  /** How the app names a file. `null` for the one of Deno. */
  #named = (app: App, key: string) => isOwn(key) ? null : isAbsolute(key) ? key : `./${relative(this.#home.at(this.#home.folderOf(app.file)), this.#home.at(key)).replaceAll("\\", "/")}`.replace("./../", "../");

  #base(key: string): Base {
    const { remotes, copies } = this.#state, options = this.#optionsOf(key);
    if (key.startsWith("c:")) {
      const copy = copies[key] ?? wrong("This copy was deleted.");
      return { key, path: join(this.#copyDir(key), "copy.db"), shown: copy.name, remote: false, copy, options };
    }
    if (key.startsWith("r:")) {
      const url = remotes[key] ?? wrong("This database is not in the list any more.");
      return { key, path: url, shown: new URL(url).host, remote: true, options };
    }
    return { key, path: key === "none" ? "" : this.#home.at(key), shown: key === "none" ? "" : isOwn(key) ? OWN : key, remote: false, options };
  }
  #token(b: Base) {
    if (!b.remote) return;
    return this.#tokens.get(b.key) || (() => { throw new Failure({ kind: "secrets", key: b.key }); })();
  }

  async #db(key: string): Promise<Db> {
    await this.#busy.get(key);
    return await this.#now(key);
  }
  /** The open database, anew when another file took its place. */
  async #now(key: string): Promise<Db> {
    const b = this.#base(key);
    if (key === "none") wrong("There is no database yet.");
    const next = this.#opening.catch(() => {}).then(async () => {
      const file = b.remote ? undefined : exists(b.path), had = this.#open.get(key);
      if (!b.remote && !file) { this.#close(key); wrong(`${b.shown} is not there any more.`); }
      if (had && had.ino === file?.ino && had.path === b.path) return had.db;
      this.#close(key);
      const token = this.#token(b), before = Deno.env.get("DENO_KV_ACCESS_TOKEN");
      if (token) Deno.env.set("DENO_KV_ACCESS_TOKEN", token);
      try {
        const db: Db = { kv: await Deno.openKv(b.path), ...(!b.remote && { file: b.path }) };
        this.#open.set(key, { db, ino: file?.ino, path: b.path });
        return db;
      } finally {
        if (token) before === undefined ? Deno.env.delete("DENO_KV_ACCESS_TOKEN") : Deno.env.set("DENO_KV_ACCESS_TOKEN", before);
      }
    });
    this.#opening = next;
    return await next;
  }
  #close(key: string) {
    try { this.#open.get(key)?.db.kv.close(); } catch { /* It was. */ }
    this.#open.delete(key);
  }
  /** Work that must be alone with the database. */
  #alone<T>(key: string, work: () => T | Promise<T>): Promise<T> {
    const next = (this.#busy.get(key) ?? Promise.resolve()).then(work);
    const quiet = next.catch(() => {}).then(() => { if (this.#busy.get(key) === quiet) this.#busy.delete(key); });
    this.#busy.set(key, quiet);
    return next;
  }

  #wants = (o: Options, general: General) => ({ daily: o.daily ? o.daily === "on" : general.daily, keep: o.keep ?? general.keep });
  #backUp = (b: Base, why: string, general: General, auto = true) => backups.make(b.path, why, auto, this.#wants(b.options, general).keep);
  #isFile = (b: Base): Base => (b.remote ? wrong("This is for files, not for remote databases.") : b.key === "none" ? wrong("There is no database yet.") : b);
  #fixed = (b: Base) => (b.options.readOnly ? "This database is read only. Its Settings change that." : "");
  #mayWrite = (b: Base): Base => (b.options.readOnly ? wrong(this.#fixed(b)) : b);

  async databases() {
    const s = this.#state, { file: app, main, there } = await this.#app();
    const found = databaseFiles(this.#home).filter((f) => { try { return !hasTables(this.#home.at(f)); } catch { return false; } });
    const files = [...new Set([...(main ? [main] : []), ...found, ...s.files])].filter((f) => (f === main || !s.hidden.includes(f)) && exists(this.#home.at(f)));
    const name = (key: string, usual: string) => this.#optionsOf(key).name || usual;
    const all = [
      ...(there && main && !files.includes(main) ? [{ id: "none", name: isOwn(main) ? OWN : main, detail: "not created yet", remote: false, copy: false, main: false }] : []),
      ...files.map((f) => ({ id: f, name: name(f, isOwn(f) ? OWN : f), detail: isOwn(f) ? "Deno.openKv()" : isAbsolute(f) ? "outside the project" : "", remote: false, copy: false, main: f === main })),
      ...Object.entries(s.remotes).map(([id, url]) => ({ id, name: name(id, new URL(url).host), detail: "remote", remote: true, copy: false, main: false })),
      ...Object.entries(s.copies).map(([id, c]) => ({ id, name: c.name, detail: "copy", remote: false, copy: true, main: false })),
    ];
    // The setup is for what is on this computer to stay: not for copies, or before there is one.
    return { app, all: all.map((d) => ({ ...d, tables: s.files.includes(d.id) && !found.includes(d.id), ready: d.copy || d.id === "none" || this.#optionsOf(d.id).ready })) };
  }
  /** Forgets what was worked out before, as the app may have changed the database since. */
  refresh(key: string) {
    const it = this.#open.get(key);
    if (it) it.db.rules = undefined;
    this.#found = undefined;
    this.#seen.clear();
  }
  /** Tells whether anything changed a database, without opening it. `null` when that takes reading it, as with a remote one. */
  version(key: string): string | null {
    const b = this.#base(key);
    return b.remote || key === "none" || !exists(b.path) ? null : versionOf(b.path);
  }

  /** The first lines of a new call: what the project exports, or else what opens it. */
  #start(app: App, key: string) {
    const to = `../${app.file.split("/").at(-1)}`, path = key === "none" || key.startsWith("r:") || key.startsWith("c:") ? app.main ?? "" : key;
    return !app.name ? `const kv = await Deno.openKv(${path && !isOwn(path) ? JSON.stringify(this.#named(app, path)) : ""});\n\n`
      : `import ${app.name === "default" ? "kv" : app.name === "kv" ? "{ kv }" : `{ ${app.name} as kv }`} from ${JSON.stringify(to)};\n\n`;
  }
  async info(key: string, general: General) {
    const b = this.#base(key), app = await this.#app();
    if (key !== "none") await this.#db(key);
    if (!b.remote && !b.copy && key !== "none" && this.#wants(b.options, general).daily) try { if (backups.due(b.path)) await this.#alone(key, () => this.#backUp(b, "Once a day", general)); } catch { /* It opens without one too. */ }
    return { database: b.shown, folder: key === "none" || b.remote || b.copy ? "" : folder(key.replaceAll("\\", "/")), own: isOwn(key), remote: b.remote, main: key === app.main, copy: b.copy?.ofName, app: app.file, there: app.there, suggested: app.main && !isOwn(app.main) ? app.main : "", start: this.#start(app, key), options: b.options };
  }

  async choose(choice: { path?: string; create?: string; own?: boolean; url?: string; token?: string }) {
    const s = this.#state;
    if (choice.url) {
      const url = URL.parse(choice.url), key = `r:${crypto.randomUUID()}`;
      if (!url || (url.protocol !== "https:" && !/^(localhost|127\.0\.0\.1)$/.test(url.hostname))) return wrong("The address starts with https://");
      s.remotes[key] = choice.url;
      // What is far away may be what others use.
      s.options[key] = { readOnly: true };
      this.#tokens.set(key, choice.token || Deno.env.get("DENO_KV_ACCESS_TOKEN") || "");
      try {
        await tree(await this.#now(key), []);
        this.#save();
        return { id: key };
      } catch (e) {
        this.#close(key);
        delete s.remotes[key];
        delete s.options[key];
        throw e;
      }
    }
    if (choice.own) {
      const key = this.#ownOf((await this.#app()).file) ?? wrong("Deno keeps one for a project with a deno.json, and there is none.");
      if (!exists(key)) makeFolder(key), (await Deno.openKv(key)).close();
      this.#show(key);
      return { id: key };
    }
    if (choice.create !== undefined) {
      const name = choice.create.trim().replaceAll("\\", "/"), key = this.#home.rel(this.#home.at(name)), path = this.#home.at(key);
      if (!name || isAbsolute(key)) return wrong("Give it a path inside the project.");
      if (exists(path)) return wrong(`${key} already exists. Open it from the menu.`);
      makeFolder(path);
      (await Deno.openKv(path)).close();
      ignore(path);
      this.#show(key);
      return { id: key };
    }
    const path = choice.path!, key = this.#home.rel(path);
    if (!exists(path)) return wrong(`${path} is not there.`);
    if (!isKv(path)) return wrong(`${path} is not a Deno KV database.`);
    this.#show(key);
    return { id: key };
  }
  #show(key: string) {
    const s = this.#state;
    s.hidden = s.hidden.filter((f) => f !== key);
    if (!s.files.includes(key)) s.files.push(key);
    this.#save();
  }
  #within(app: string) {
    if (!/^[\w@-][\w.@-]*(\/[\w@-][\w.@-]*)*$/.test(app)) wrong(`${app} is not a path inside the project.`);
    if (!/\.(tsx?|mts|jsx?|mjs)$/.test(app)) wrong("This has to be a .ts file.");
  }
  /** What the setup of a database asks, answered with what was found. `chosen` is the file that was chosen so far. */
  /** `first` is what Settings calls a new database. */
  async setup(key: string, chosen?: string, first = "kv/local.db") {
    if (chosen) this.#within(chosen);
    const b = this.#base(key), app = chosen ? await this.#appAt(chosen) : await this.#app(), { opensKv } = await source();
    let error = "", entries: number | null = null;
    if (key !== "none") try { entries = await count(await this.#db(key), []); } catch (e) { if (!(e instanceof Failure) || e.value.kind !== "secrets") error = (e as Error).message; }
    const suggested = app.main && !isOwn(app.main) ? app.main : "";
    let free = suggested || first;
    if (exists(this.#home.at(free))) free = first;
    for (let n = 2; exists(this.#home.at(free)); n++) free = first.replace(/(\.[^./]*)?$/, `-${n}$1`);
    return { database: b.shown, own: isOwn(key), remote: b.remote, main: key !== "none" && key === app.main, suggested, free, app: app.file, there: app.there, name: app.name ?? "", found: this.#scan().filter((f) => opensKv(this.#home.files, f)), entries, error, options: b.options };
  }
  /** Ends the setup: keeps what was answered, and makes the database when it is a new one. */
  async ready(key: string, { app, options, create }: { app?: string; options: Partial<Options>; create?: string }) {
    if (app && app !== (await this.#app()).file) await this.app(app);
    if (create === undefined) return this.set(key, { ...options, ready: true }), key;
    const { id } = await this.choose({ create });
    this.set(id, { ...options, ready: true });
    return id;
  }
  /** Which file opens the database, for everyone who has the project. */
  async app(app: string) {
    this.#within(app);
    const { applyEdits, modify } = await import("jsonc-parser"), text = this.#home.read("brisa.json") ?? "{}\n";
    writeText(this.#home.at("brisa.json"), applyEdits(text, modify(text, ["kv", "app"], app, { formattingOptions: { insertSpaces: true, tabSize: 2 } })));
    this.#found = undefined;
  }
  /** The database that the project's code opens. Writes that code when there is none. */
  async default(key: string) {
    const b = this.#base(key), app = await this.#app(), path = this.#named(app, key);
    if (b.copy) wrong("This is a copy. Restore the backup that it comes from, or use the database itself.");
    this.#isFile(b);
    const { setKvPath } = await source();
    if (!app.there && this.#home.read(app.file) !== undefined) wrong(`${app.file} has no Deno.openKv. Its Settings choose another file.`);
    const files = app.there ? setKvPath(this.#home.files, app.file, path) : { [app.file]: `/** The database of the app. */\nexport const kv = await Deno.openKv(${path === null ? "" : `Deno.env.get("KV_PATH") ?? ${JSON.stringify(path)}`});\n`, ...await denoConfig(this.#home, false) };
    for (const [file, text] of Object.entries(files)) writeText(this.#home.at(file), text);
    this.#found = undefined;
  }

  forget = (key: string) => this.#alone(key, () => {
    const s = this.#state;
    this.#close(key);
    if (key.startsWith("c:")) remove(this.#copyDir(key)), delete s.copies[key], delete s.options[key];
    else if (key.startsWith("r:")) delete s.remotes[key], delete s.options[key], this.#tokens.delete(key);
    else s.files = s.files.filter((f) => f !== key), s.hidden.push(key);
    this.#save();
  });
  copy = (key: string, backup?: string) => this.#alone(key, async () => {
    const s = this.#state, b = this.#base(key);
    if (key === "none") wrong("There is no database to copy yet.");
    const made = `c:${1 + Math.max(0, ...Object.keys(s.copies).map((k) => Number(k.slice(2))))}`, dir = this.#copyDir(made), to = join(dir, "copy.db");
    remove(dir);
    Deno.mkdirSync(dir, { recursive: true });
    if (b.remote) {
      const { kv } = await this.#now(key), target = await Deno.openKv(to);
      try {
        for await (const e of kv.list({ prefix: [] }, { batchSize: 500 })) await target.set(e.key, e.value);
      } finally {
        target.close();
      }
    } else await snapshot(backup ? backups.pathOf(b.path, backup) : b.path, to);
    const name = b.options.name || b.shown, when = backup && backups.list(b.path).find((x) => x.name === backup)?.at;
    s.copies[made] = { of: b.copy?.of ?? key, ofName: b.copy?.ofName ?? name, name: when ? `${name}, ${new Date(when).toLocaleDateString("en-US", { month: "short", day: "numeric" })}` : `Copy of ${name}` };
    this.#save();
    return made;
  });

  async backups(key: string) { const b = this.#base(key); return b.remote || key === "none" ? [] : (await this.#busy.get(key), backups.shown(b.path)); }
  snapshot = (key: string, general: General) => this.#alone(key, async () => void await this.#backUp(this.#isFile(this.#base(key)), "By hand", general, false));
  back = (key: string, name: string, general: General) => this.#alone(key, async () => {
    const b = this.#mayWrite(this.#isFile(this.#base(key))), spare = join(this.dir, `back-${crypto.randomUUID().slice(0, 8)}.db`);
    this.#close(key);
    // The backup that is made first may push this one out.
    await snapshot(backups.pathOf(b.path, name), spare);
    try {
      await this.#backUp(b, "Before a restore", general);
      await replace(b.path, spare);
    } finally {
      remove(spare);
    }
  });
  drop = (key: string, name: string) => this.#alone(key, () => backups.drop(this.#base(key).path, name));

  removeFile = (key: string) => this.#alone(key, async () => {
    const b = this.#mayWrite(this.#isFile(this.#base(key)));
    if (key === (await this.#app()).main) wrong("The app uses it. Choose another one for the app first.");
    this.#close(key);
    removeDatabase(b.path);
    this.#rename(key);
  });
  move = (key: string, to: string) => this.#alone(key, async () => {
    const b = this.#isFile(this.#base(key)), app = await this.#app(), next = this.#home.rel(this.#home.at(to));
    if (isOwn(key)) wrong("Deno decides where this one is.");
    if (!to || exists(this.#home.at(next))) wrong(`${to || "Nothing"} cannot be its name: there is one already.`);
    if (isAbsolute(next)) wrong("Give it a path inside the project.");
    const files = key === app.main ? (await source()).setKvPath(this.#home.files, app.file, this.#named(app, next)) : {};
    this.#close(key);
    moveDatabase(b.path, this.#home.at(next));
    for (const [file, text] of Object.entries(files)) writeText(this.#home.at(file), text);
    ignore(this.#home.at(next));
    this.#rename(key, next);
    return next;
  });
  /** A new name for a database in what is remembered of it, or none. */
  #rename(from: string, to?: string) {
    const s = this.#state;
    s.files = s.files.filter((f) => f !== from && f !== to);
    if (to) s.files.push(to), s.options[to] = s.options[from] ?? {};
    delete s.options[from];
    if (to) for (const c of Object.values(s.copies)) if (c.of === from) c.of = to;
    this.#found = undefined;
    this.#save();
  }
  set(key: string, options: Partial<Options>) {
    this.#state.options[key] = { ...this.#state.options[key], ...options };
    this.#save();
  }
  /** The one of a remote database, which the app keeps. */
  secrets(key: string, { token }: { token: string }) {
    this.#tokens.set(key, token);
    this.#close(key);
  }

  tree = async (key: string, prefix: string) => (key === "none" ? { nodes: [], more: 0, cut: false } : tree(await this.#db(key), keyOf(prefix, true)));
  list = async (key: string, page: Page) => ({ ...await list(await this.#db(key), page), fixed: this.#optionsOf(key).readOnly ? "Read only" : null });
  /** Nothing for a remote one, which would have to be read. */
  count = async (key: string, prefix: string) => count(await this.#db(key), keyOf(prefix, true));
  get = async (key: string, entry: string) => get(await this.#db(key), entry);
  related = async (key: string, entry: string) => related(await this.#db(key), entry);
  draft = async (key: string, prefix: string, like?: string) => draft(await this.#db(key), prefix, like);
  async test(key: string) {
    const b = this.#base(key), all = await test(await this.#db(key)), dying = b.remote ? 0 : expiringOf(b.path);
    return [...all, b.remote ? { name: "Expiring", state: "off", text: "A remote database does not tell.", rows: [] } : { name: "Expiring", state: "good", text: `${dying || "No"} ${dying === 1 ? "entry goes away by itself" : "entries go away by themselves"}.`, rows: [] }];
  }
  /** Changes, one after the other. */
  #write = <T>(key: string, work: (db: Db, b: Base) => Promise<T>) => this.#alone(key, async () => { const b = this.#mayWrite(this.#base(key)); return await work(await this.#now(key), b); });
  save = (key: string, entry: Save, general: General) => this.#write(key, (db) => save(db, entry, general.step));
  cells = (key: string, changes: Parameters<typeof cells>[1], general: General) => this.#write(key, (db) => cells(db, changes, general.step));
  remove = (key: string, keys: string[]) => this.#write(key, (db) => removeEntries(db, keys.map((k) => keyOf(k))));
  fill = (key: string, prefix: string, n: number) => this.#write(key, (db) => fill(db, prefix, n));
  clear = (key: string, text: string, general: General) => this.#write(key, async (db, b) => {
    const prefix: Key = keyOf(text, true);
    if (!b.remote && !b.copy) await this.#backUp(b, prefix.length ? `Before ${text} was cleared` : "Before it was cleared", general);
    return await clear(db, prefix);
  });

  async run(key: string, name: string, text: string, write: boolean) {
    const b = this.#base(key), app = await this.#app(), at = `${folder(app.file)}calls/${name}.ts`;
    if (key === "none") wrong("There is no database yet.");
    if (!b.remote && !exists(b.path)) wrong(`${b.shown} is not there any more.`);
    const { moduleOf, takesOnly } = await source();
    // The app does more than open its database, such as serve. Nothing of it runs for a call that only takes that.
    const own = app.name && moduleUrl(app.name === "default" ? "export default await Deno.openKv();" : `export const ${app.name} = await Deno.openKv();`);
    const code = moduleOf(text, (s) => (own && this.#home.files.resolve(at, s) === app.file && takesOnly(text, s, app.name!) ? own : this.#home.target(at, s)));
    await this.#busy.get(key);
    this.#runs.get(key)?.close();
    const start: Start = { path: b.path, token: this.#token(b), fixed: this.#fixed(b) };
    return await job(start, "run", { url: moduleUrl(code), write }, (host) => this.#runs.set(key, host), RUNNER);
  }
  stop(key: string) { this.#runs.get(key)?.close(); }
}

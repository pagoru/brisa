/** The databases of one project: which there are, and everything that the panel asks of them. */
import { Buffer } from "node:buffer";
import { dirname, isAbsolute, join, relative } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import * as backups from "./backups.ts";
import { envOf, exists, ignore, isKv, makeFolder, moveDatabase, readText, remove, removeDatabase, replace, secretsOf, snapshot, versionOf, writeText } from "./disk.ts";
import type { Secrets, Start } from "./engine.ts";
import { Failure, failureOf, wrong } from "./failure.ts";
import { Closed, Host, job } from "./host.ts";
import { diff, type Model } from "./model.ts";
import { type Copy, denoConfig, diagramText, findPaths, firstFiles, folder, OPTIONS, type Options, type Paths, Place, savePaths, scan, type State } from "./project.ts";
import type { Any, Places } from "./shape.ts";
import type { Files, List, Made } from "./source.ts";

/** What Settings > Databases says, for a database that has no wish of its own. */
export type General = { before: boolean; daily: boolean; keep: number };
type Base = { key: string; place: Place; /** A file, or the address of a remote one. */ path: string; shown: string; remote: boolean; copy?: Copy; options: Options };
type Undo = { files: Record<string, string | undefined>; written: Record<string, string>; backup: string };
const source = () => import("./source.ts");
/** What is stored of a migration that ran, from its file. */
const idOf = (file: string) => file.replace(/^.*\//, "").slice(0, 15);
const moduleUrl = (code: string) => `data:application/typescript;charset=utf-8,${encodeURIComponent(code)}`;
const SKIP = /^(node_modules|vendor|dist|build|target|coverage|backups|\..*)$/;

export class Service {
  #home: Place;
  #file: string;
  #state: State;
  #hosts = new Map<string, { host: Host; signature: string; ready: Promise<Any> }>();
  #runs = new Map<string, Host>();
  /** The last change of each database that cannot run with others. */
  #busy = new Map<string, Promise<unknown>>();
  #undo = new Map<string, Undo>();
  #typed = new Map<string, Secrets>();
  #paths?: { at: number; stamp: string; paths: Paths };
  /** The file of the app, and the folder that its path is from. */
  #main?: { signature: string; path: string | null; from: string };
  /** The files that say which migrations there are, by the folder of the project or copy. */
  #naming = new Map<string, Set<string>>();
  /** Which list of migrations a database has run, by its key. */
  #lists = new Map<string, string>();
  /** What was worked out of code in functions, by its text. */
  #seen = new Map<string, Any>();

  constructor(root: string, readonly dir: string) {
    this.#home = new Place(root, JSON.parse(readText(join(dir, "imports.json")) ?? "{}"));
    this.#file = join(dir, "state.json");
    this.#state = { files: [], hidden: [], remotes: {}, copies: {}, options: {}, places: {}, ...JSON.parse(readText(this.#file) ?? "{}") };
    this.#env("");
  }
  #env(folder: string) {
    for (const [name, value] of Object.entries(envOf(this.#home.at(join(folder, ".env"))))) if (Deno.env.get(name) === undefined) Deno.env.set(name, value);
  }
  #save = () => writeText(this.#file, `${JSON.stringify(this.#state, null, 2)}\n`);
  #optionsOf = (key: string): Options => ({ ...OPTIONS, ...(key in this.#state.remotes && { secrets: "typed" }), ...this.#state.options[key] });
  #copyDir = (key: string) => join(this.dir, "copies", key.slice(2));

  async #pathsOf(): Promise<Paths> {
    const stamp = String(exists(this.#home.at("brisa.json"))?.mtime?.getTime()), now = this.#paths;
    if (now && now.stamp === stamp && (Date.now() - now.at < 5000 || (exists(this.#home.at(now.paths.tables)) && exists(this.#home.at(now.paths.app))))) return now.paths;
    const paths = await findPaths(this.#home);
    this.#env(this.#home.folderOf(paths.app));
    this.#paths = { at: Date.now(), stamp, paths };
    await this.#prepare(this.#home, paths);
    // Where the app's own list has them, when the usual folder has none.
    const first = this.#home.listed?.[0];
    if (first && !this.#home.listed!.some((f) => folder(f) === `${paths.migrations}/`)) paths.migrations = folder(first).slice(0, -1);
    return paths;
  }

  /** Something that depends on a file and what it imports, worked out once. */
  async #once<T>(what: string, place: Place, files: Iterable<string>, work: () => T | Promise<T>): Promise<T> {
    const stamp = [...files].map((f) => { const s = exists(place.at(f)); return `${f}:${s?.mtime?.getTime()}:${s?.size}`; }).join("|"), key = `${what} ${place.root}`, had = this.#seen.get(key);
    if (had?.stamp === stamp) return had.value;
    const value = await work();
    this.#seen.set(key, { stamp, value });
    return value;
  }
  /**
   * An app may have a list of migrations for development and another for production. A database is of the one that it ran
   * most of, unless its settings name another. A new one gets the one that was chosen while there was none, then what the
   * app would choose here, or else the one for development.
   */
  async #listOf(b: Base, lists: List[], names: string[], chosen: string[] | undefined): Promise<string[]> {
    const wanted = (o: Options) => lists[names.indexOf(o.environment)]?.files;
    const said = wanted(b.options) ?? (b.copy && wanted(this.#optionsOf(b.copy.of)));
    if (said) return said;
    const stamp = JSON.stringify(lists), had = this.#lists.get(b.key);
    const applied: string[] = b.key === "none" || had?.startsWith(stamp) ? [] : await this.#look("applied", { path: b.path, token: this.#secretsOf(b).token }) ?? [];
    if (had?.startsWith(stamp)) return lists[Number(had.slice(stamp.length))].files;
    const ran = (l: List) => l.files.filter((f) => applied.includes(idOf(f))).length, most = Math.max(...lists.map(ran));
    if (!most) return wanted(this.#optionsOf("none")) ?? chosen ?? (lists.find((l) => /dev/i.test(l.name)) ?? lists.find((l) => l.files.some((f) => /\bdev/i.test(f))) ?? lists[0]).files;
    const best = lists.filter((l) => ran(l) === most).sort((x, y) => x.files.length - y.files.length)[0];
    this.#lists.set(b.key, stamp + lists.indexOf(best));
    return best.files;
  }
  /** Runs a piece of the app's code, or something else, in a worker of its own. `undefined` when it fails or takes too long. */
  async #look(method: string, args: Any): Promise<Any> {
    const host = new Host(), late = setTimeout(() => host.close(), 10_000);
    try {
      return await host.call(method, args);
    } catch { /* The app may need more than there is here. */ } finally {
      clearTimeout(late);
      host.close();
    }
  }
  /** Finds what a place has in functions, which nothing here runs, and in lists of its own. */
  async #prepare(place: Place, paths: Paths, b?: Base): Promise<Made | undefined> {
    const { configIn, environmentsOf, migrationsElsewhere, migrationLists, optionIn } = await source();
    await this.#mirror(place);
    const config = await this.#once("config", place, [paths.tables], () => configIn(place.files, paths.tables, place.target));
    place.only = config ? { [paths.tables]: config.uses } : {};
    // The app does more than its database: only what its options need is looked at.
    const app = await this.#once("app", place, [paths.app], () => {
      const inside = configIn(place.files, paths.app, place.target);
      return inside && { uses: [...inside.uses, ...["path", "migrations"].flatMap((o) => optionIn(place.files, paths.app, o as "path", place.target)?.uses ?? [])] };
    });
    const named = this.#naming.get(place.root) ?? new Set([paths.app]);
    const lists = await this.#once("lists", place, named, () => {
      const read = new Set([paths.app]);
      this.#naming.set(place.root, read);
      return migrationLists({ ...place.files, read: (f) => (read.add(f), place.read(f)) }, paths.app);
    });
    if (app && !(paths.app === paths.tables && !config)) place.only[paths.app] = [...new Set([...app.uses, ...this.#naming.get(place.root) ?? [], ...place.only[paths.app] ?? []])].filter((f) => f !== paths.app);
    if (place.read(paths.app) !== undefined && migrationsElsewhere(place.files, paths.app)) {
      place.listed = undefined;
      const files = [...place.graph(paths.app).keys()];
      place.listed = await this.#once("migrations", place, files, async () => {
        const made = optionIn(place.files, paths.app, "migrations", place.target), all: string[] | undefined = made && await this.#look("migrations of", { url: moduleUrl(made.code) });
        const from = new Place(place.run), rel = (url: string) => { const f = from.rel(fileURLToPath(url)); return isAbsolute(f) ? this.#home.rel(f) : f; };
        return all?.every((u) => u.startsWith("file:")) ? all.map(rel) : undefined;
      });
      if (lists.length > 1) {
        const all = environmentsOf(lists), listed = b ? await this.#listOf(b, lists, all, place.listed) : lists.flatMap((l) => l.files), same = (l: List) => JSON.stringify([...l.files].sort()) === JSON.stringify([...listed].sort());
        place.listed = listed;
        place.environments = { all, now: all[lists.findIndex(same)] ?? "" };
      } else place.listed ??= lists[0]?.files;
    } else place.listed = undefined;
    return config;
  }
  /** The code of a copy, where what it names in full is the copy's too. */
  async #mirror(place: Place) {
    if (!place.of) return;
    const { reimport } = await source();
    const walk = (dir: string) => {
      for (const e of Deno.readDirSync(place.at(dir))) {
        const file = dir ? `${dir}/${e.name}` : e.name;
        if (e.isDirectory) { walk(file); continue; }
        const text = place.read(file)!, to = join(place.run, file);
        const next = /\.\w*[jt]sx?$/.test(file) ? reimport(text, (s) => (s.startsWith(".") && place.read(place.files.resolve(file, s) ?? "") !== undefined ? s : place.target(file, s)), true) : text;
        if (readText(to) !== next) writeText(to, next);
      }
    };
    walk("");
  }

  /** The file that the project's own code opens. */
  async #mainOf(paths: Paths): Promise<string | null> {
    await this.#prepare(this.#home, paths);
    const signature = this.#home.signature(paths);
    if (this.#main?.signature === signature) return this.#main.path;
    let path = (await source()).pathOf(this.#home.files, paths.app, (name) => Deno.env.get(name));
    if (path === undefined && exists(this.#home.at(paths.app))) {
      const made = this.#home.only[paths.app] && (await source()).optionIn(this.#home.files, paths.app, "path", this.#home.target);
      if (made) path = await this.#look("path of", { url: moduleUrl(made.code) });
      else if (!this.#home.only[paths.app]) {
        const host = new Host();
        path = await host.call("path", { url: pathToFileURL(this.#home.at(paths.app)).href }).catch(() => null);
        host.close();
      }
    }
    let from = this.#home.folderOf(paths.app);
    if (path?.startsWith("file:")) path = fileURLToPath(path);
    if (path && !/^(https?:|:memory:$)/.test(path)) {
      if (!isAbsolute(path) && !exists(this.#home.at(join(from, path))) && exists(this.#home.at(path))) from = "";
      path = this.#home.rel(isAbsolute(path) ? path : this.#home.at(join(from, path)));
    } else path = null;
    this.#main = { signature, path, from };
    return path;
  }
  /** The files that say what a database is: its tables, migrations and what lists them. */
  async #filesOf(place: Place, paths: Paths): Promise<Map<string, string>> {
    // With every list, as the code of a copy is that of the project.
    await this.#prepare(place, paths);
    const all = new Map([...place.graph(paths.tables), ...place.migrations(paths).flatMap((m) => [...place.graph(m.file)]), ...(place.listed ? place.graph(paths.app) : [])]);
    for (const file of [paths.app, place.diagram(paths)]) { const text = place.read(file); if (text !== undefined) all.set(file, text); }
    return all;
  }
  /** How the app names a file. */
  async #named(paths: Paths, key: string) {
    await this.#mainOf(paths);
    return isAbsolute(key) ? key : `./${relative(this.#main?.from || ".", key).replaceAll("\\", "/")}`.replace("./../", "../");
  }

  #base(key: string): Base {
    const { remotes, copies } = this.#state, options = this.#optionsOf(key);
    if (key.startsWith("c:")) {
      const copy = copies[key] ?? wrong("This copy was deleted.");
      return { key, place: new Place(join(this.#copyDir(key), "files"), this.#home.map, this.#home, join(this.#copyDir(key), "run")), path: join(this.#copyDir(key), "copy.db"), shown: copy.name, remote: false, copy, options };
    }
    if (key.startsWith("r:")) {
      const url = remotes[key] ?? wrong("This database is not in the list any more.");
      return { key, place: new Place(this.#home.root, this.#home.map), path: url, shown: new URL(url).host, remote: true, options };
    }
    return { key, place: new Place(this.#home.root, this.#home.map), path: key === "none" ? ":memory:" : this.#home.at(key), shown: key === "none" ? "" : key, remote: false, options };
  }

  #secretsOf(b: Base): Secrets {
    // A copy opens with the file that was copied along.
    const { secrets: from, keyName, pepperName } = b.copy ? { ...b.options, ...this.#optionsOf(b.copy.of) } : b.options;
    if (b.key === "none") return {};
    const typed = () => this.#typed.get(b.copy?.of ?? b.key) ?? (() => { throw new Failure({ kind: "secrets", key: b.copy?.of ?? b.key }); })();
    const token = b.remote ? typed().token || Deno.env.get("DENO_KV_ACCESS_TOKEN") : undefined;
    if (from === "typed") return { ...typed(), token };
    return { ...(from === "env" ? { key: Deno.env.get(keyName), pepper: Deno.env.get(pepperName) } : secretsOf(b.path)), token };
  }

  async #start(b: Base, paths: Paths): Promise<Start> {
    if (!b.remote && b.key !== "none" && !exists(b.path)) wrong(`${b.shown} is not there any more.`);
    const made = await this.#prepare(b.place, paths, b);
    return {
      made: !!made,
      path: b.path, secrets: this.#secretsOf(b), copy: !!b.copy, fixed: b.options.readOnly ? "This database is read only. Its Settings change that." : "",
      tables: made ? moduleUrl(made.code) : exists(b.place.at(paths.tables)) ? b.place.url(paths.tables) : undefined,
      migrations: b.place.migrations(paths).map((m) => ({ name: m.name, url: b.place.url(m.file) })),
    };
  }

  /** The worker of a database, anew when what it depends on changed. */
  async #host(key: string): Promise<Host> {
    const paths = await this.#pathsOf(), b = this.#base(key), start = await this.#start(b, paths);
    const signature = JSON.stringify([start, b.place.signature(paths), b.remote ? 0 : exists(b.path)?.ino]);
    let it = this.#hosts.get(key);
    if (it?.signature !== signature || it.host.closed) {
      it?.host.close();
      const host = new Host();
      it = { host, signature, ready: host.call("start", start) };
      it.ready.catch(() => {});
      this.#hosts.set(key, it);
    }
    await it.ready;
    return it.host;
  }
  #close(key: string) {
    this.#hosts.get(key)?.host.close();
    this.#hosts.delete(key);
    this.#runs.get(key)?.close();
  }
  async #ask(key: string, method: string, args: Any = {}): Promise<Any> {
    await this.#busy.get(key);
    try {
      return await (await this.#host(key)).call(method, args);
    } catch (e) {
      // Something else closed it, such as a change of the tables. Nothing is written twice.
      if (!(e instanceof Closed) || !/^(state|tables|rows|refs|compare|names|check|test)$/.test(method)) throw e;
      await this.#busy.get(key);
      return (await this.#host(key)).call(method, args);
    }
  }
  /** Work that must be alone with the database. */
  #alone<T>(key: string, work: () => Promise<T>): Promise<T> {
    const next = (this.#busy.get(key) ?? Promise.resolve()).then(work);
    const quiet = next.catch(() => {}).then(() => { if (this.#busy.get(key) === quiet) this.#busy.delete(key); });
    this.#busy.set(key, quiet);
    return next;
  }

  #wants = (o: Options, general: General) => ({ before: o.before ? o.before === "on" : general.before, daily: o.daily ? o.daily === "on" : general.daily, keep: o.keep ?? general.keep });
  #backUp = (b: Base, why: string, general: General, auto = true) => backups.make(b.path, why, auto, this.#wants(b.options, general).keep);
  #isFile = (b: Base): Base => (b.remote ? wrong("This is for files, not for remote databases.") : b.key === "none" ? wrong("There is no database yet.") : b);
  #mayWrite = (b: Base): Base => (b.options.readOnly ? wrong("This database is read only. Its Settings change that.") : b);

  /**
   * Runs what is pending. A file is copied first and put back when it fails; the copy stays as a backup if those are wanted.
   * Answers how long it took and the name of that backup.
   */
  async #migrate(b: Base, paths: Paths, general: General, why: string, upTo?: string): Promise<{ took: number; backup: string }> {
    const start = await this.#start(b, paths);
    this.#close(b.key);
    if (b.remote) return { took: await job(start, "migrate", { upTo }), backup: "" };
    const keep = !b.copy && this.#wants(b.options, general).before, spare = join(this.dir, `before-${crypto.randomUUID().slice(0, 8)}.db`);
    const backup = keep ? await this.#backUp(b, why, general) : "", from = backup ? backups.pathOf(b.path, backup) : spare;
    if (!backup) await snapshot(b.path, spare);
    try {
      return { took: await job(start, "migrate", { upTo }), backup };
    } catch (e) {
      await replace(b.path, from);
      throw e;
    } finally {
      if (!backup) for (const part of ["", ".secrets"]) remove(spare + part);
    }
  }

  /** Writes files, and gives back what they had. */
  #write(place: Place, files: Record<string, string>): Record<string, string | undefined> {
    const before = Object.fromEntries(Object.keys(files).map((f) => [f, place.read(f)]));
    for (const [file, text] of Object.entries(files)) writeText(place.at(file), text);
    return before;
  }
  #writeBack(place: Place, before: Record<string, string | undefined>) {
    for (const [file, text] of Object.entries(before)) text === undefined ? remove(place.at(file)) : writeText(place.at(file), text);
  }

  /** The files of the project with other tables. */
  async #edited(place: Place, paths: Paths, old: Model, now: Model, database: string, migration?: { name: string; code: string }): Promise<Record<string, string>> {
    const { addMigration, changeTables } = await source(), out: Record<string, string> = {};
    // Each change goes on top of the ones before.
    const files: Files = { read: (f) => out[f] ?? place.read(f), resolve: place.files.resolve };
    if (files.read(paths.tables) === undefined) Object.assign(out, firstFiles(place, paths, now, database), await denoConfig(place));
    else Object.assign(out, changeTables(files, paths.tables, old, now));
    if (migration?.code) {
      const put = (dir = paths.migrations) => {
        const file = `${dir}/${migration.name}.ts`;
        if (!/^\d{4}-\d{2}-\d{2}--\d{3}--[a-z0-9-]+$/.test(migration.name) || place.read(file) !== undefined) wrong(`${file} is there already.`);
        out[file] = migration.code;
        return file;
      };
      const lists = addMigration(files, paths.app, (from, dir) => place.specifier(from, put(dir)));
      if (!Object.keys(lists).length) put();
      Object.assign(out, lists);
    }
    out[place.diagram(paths)] = diagramText(Object.fromEntries(now.map((t) => [t.name, [t.x, t.y]])));
    return out;
  }

  async #change(b: Base, paths: Paths, files: Record<string, string>, general: General, why: string): Promise<{ took: number }> {
    const before = this.#write(b.place, files);
    try {
      const { took, backup } = await this.#migrate(b, paths, general, why);
      this.#undo.delete(b.key);
      if (backup) this.#undo.set(b.key, { files: before, written: files, backup });
      return { took };
    } catch (e) {
      this.#writeBack(b.place, before);
      throw e;
    }
  }

  /** A new name for a database in what is remembered of it. */
  #rename(from: string, to: string) {
    const s = this.#state;
    s.files = s.files.filter((f) => f !== from && f !== to);
    if (to) s.files.push(to);
    for (const of of [s.options, s.places] as Record<string, Any>[]) if (from in of) { if (to) of[to] = of[from]; delete of[from]; }
    for (const c of Object.values(s.copies)) if (c.of === from && to) c.of = c.ofName = to;
    this.#undo.delete(from);
    this.#save();
  }

  #found(): string[] {
    const out: string[] = [];
    const walk = (dir: string, depth: number) => {
      let all: Deno.DirEntry[];
      try { all = [...Deno.readDirSync(dir)]; } catch { return; }
      for (const e of all) {
        if (e.isFile && /^[^.]+$|\.(db|sqlite3?|kv)$/.test(e.name) && isKv(join(dir, e.name))) out.push(this.#home.rel(join(dir, e.name)));
        if (e.isDirectory && depth < 5 && !SKIP.test(e.name)) walk(join(dir, e.name), depth + 1);
      }
    };
    walk(this.#home.root, 0);
    return out;
  }

  async databases() {
    const s = this.#state, paths = await this.#pathsOf(), main = await this.#mainOf(paths);
    const there = [...new Set([...(main ? [main] : []), ...this.#found(), ...s.files])].filter((f) => (f === main || !s.hidden.includes(f)) && exists(this.#home.at(f)));
    const name = (key: string, usual: string) => this.#optionsOf(key).name || usual;
    const files = there.map((f) => ({ id: f, name: name(f, f), detail: isAbsolute(f) ? "outside the project" : "", remote: false, copy: false, main: f === main }));
    const first = exists(this.#home.at(paths.tables)) && (main ? !there.includes(main) : !there.length) ? [{ id: "none", name: main ?? "No database yet", detail: "not created yet", remote: false, copy: false, main: false }] : [];
    const all = [
      ...first, ...files,
      ...Object.entries(s.remotes).map(([id, url]) => ({ id, name: name(id, new URL(url).host), detail: "remote", remote: true, copy: false, main: false })),
      ...Object.entries(s.copies).map(([id, c]) => ({ id, name: c.name, detail: "copy", remote: false, copy: true, main: false })),
    ];
    // The setup is for what is on this computer to stay: not for copies, or before there is one.
    return { app: paths.app, all: all.map((d) => ({ ...d, ready: d.copy || d.id === "none" || this.#optionsOf(d.id).ready })) };
  }
  /** Forgets what was worked out before, as the app may have changed the database since. Calls that run go on. */
  refresh = (key: string) => this.#alone(key, () => {
    this.#hosts.get(key)?.host.leave();
    this.#hosts.delete(key);
    this.#paths = undefined;
    this.#seen.clear();
    this.#lists.clear();
    return Promise.resolve();
  });
  /** Tells whether anything changed a database, without opening it. `null` when that takes reading it, as with a remote one. */
  version(key: string): string | null {
    const b = this.#base(key);
    return b.remote || key === "none" || !exists(b.path) ? null : versionOf(b.path);
  }
  async stamp(key: string) { const paths = await this.#pathsOf(), b = this.#base(key), { place } = b; await this.#prepare(place, paths, b); return `${JSON.stringify(paths)} ${place.signature(paths)}`; }

  async project(key: string, general: General) {
    const paths = await this.#pathsOf(), b = this.#base(key), main = await this.#mainOf(paths), _ = await this.#prepare(b.place, paths, b), text = b.place.read(paths.tables);
    let state = await this.#ask(key, "state", { places: b.place.places(paths), fixed: {} });
    if (!state.loose && text !== undefined && state.model.length) {
      const fixed = (await source()).fixedIn(b.place.files, paths.tables, state.model.map((t: { name: string }) => t.name));
      if (Object.keys(fixed).length) state = await this.#ask(key, "state", { places: b.place.places(paths), fixed });
    } else if (state.loose) state = await this.#ask(key, "state", { places: this.#state.places[key] ?? {}, fixed: {} });
    const file = !b.remote && !b.copy && key !== "none";
    if (file && this.#wants(b.options, general).daily) try { if (backups.due(b.path)) await this.#alone(key, () => this.#backUp(b, "Once a day", general)); } catch { /* It opens without one too. */ }
    const undo = this.#undo.get(key);
    return {
      model: state.model, validators: state.validators, loose: state.loose, changed: state.changed,
      undo: !!undo && Object.entries(undo.written).every(([f, t]) => b.place.read(f) === t),
      database: b.shown, host: "", remote: b.remote, main: file && key === main, copy: b.copy?.ofName, ahead: !!b.copy?.ahead, own: text !== undefined, suggested: main ?? "",
      // Each environment has a folder of its own.
      paths: b.place.environments.all.length && b.place.listed?.length ? { ...paths, migrations: folder(b.place.listed.at(-1)!).slice(0, -1) } : paths, options: b.options, environments: state.loose ? { all: [], now: "" } : b.place.environments,
      // Those that ran and are not in the list, as the ones of another environment.
      others: state.loose ? [] : Object.entries(state.applied as Record<string, { name: string; at: number; took: number }>).filter(([id]) => !b.place.migrations(paths).some((m) => idOf(m.name) === id)).map(([, m]) => ({ ...m, name: idOf(m.name) === m.name ? m.name : m.name.replace(/\.\w+$/, "") })),
      migrations: state.loose ? [] : b.place.migrations(paths).map((m) => { const at = state.applied[m.name.slice(0, 15)]; return { ...m, at: at?.at ?? (state.pending.includes(m.name) || key === "none" ? null : 0), took: at?.took ?? null }; }),
    };
  }

  async place(key: string, places: Places) {
    const b = this.#base(key), paths = await this.#pathsOf();
    if (b.place.read(paths.tables) === undefined || (await this.#ask(key, "state", { places: {}, fixed: {} })).loose) {
      this.#state.places[key] = places;
      return this.#save();
    }
    const text = diagramText(places);
    if (b.place.read(b.place.diagram(paths)) !== text) writeText(b.place.at(b.place.diagram(paths)), text);
  }

  async #ready(key: string): Promise<{ b: Base; paths: Paths; model: Model }> {
    const b = this.#mayWrite(this.#base(key)), paths = await this.#pathsOf();
    if (key === "none") wrong("Choose a database first.");
    const state = await (await this.#host(key)).call("state", { places: b.place.places(paths), fixed: {} });
    if (state.loose) wrong(`${b.shown} is not of this project, so its tables stay as they are.`);
    if (state.pending.length || state.changed.length) wrong("Run what is pending first, so the tables and the rows match.");
    return { b, paths, model: state.model };
  }
  apply = (key: string, a: { model: Model; name: string; code: string }, general: General) => this.#alone(key, async () => {
    const { b, paths, model } = await this.#ready(key);
    const files = await this.#edited(b.place, paths, model, a.model, b.remote || b.copy ? "krv/local.db" : key, a);
    const done = await this.#change(b, paths, files, general, a.code ? `Before ${a.name.slice(17)}` : "Before a change of the tables");
    if (b.copy) b.copy.ahead = true, this.#save();
    return done;
  });
  /** What the file of the tables will be. */
  async preview(key: string, now: Model) {
    const b = this.#base(key), paths = await this.#pathsOf(), { model } = await this.#ask(key, "state", { places: {}, fixed: {} });
    return (await this.#edited(b.place, paths, model, now, key))[paths.tables] ?? b.place.read(paths.tables) ?? "";
  }
  check = async (key: string, model: Model) => this.#ask(key, "check", { model, steps: diff((await this.#ask(key, "state", { places: {}, fixed: {} })).model, model).map(({ code: _, ...s }) => s) });
  undo = (key: string, general: General) => this.#alone(key, async () => {
    const it = this.#undo.get(key), b = this.#mayWrite(this.#base(key));
    if (!it) return wrong("There is nothing to undo.");
    this.#close(key);
    await this.#backUp(b, "Before an undo", { ...general, keep: general.keep + 1 });
    await replace(b.path, backups.pathOf(b.path, it.backup));
    this.#writeBack(b.place, it.files);
    this.#undo.delete(key);
  });
  migrate = (key: string, general: General, upTo?: string) => this.#alone(key, async () => {
    const b = this.#mayWrite(this.#base(key)), paths = await this.#pathsOf();
    if (key === "none") wrong("Choose a database first.");
    return await this.#migrate(b, paths, general, upTo ? `Before ${upTo.slice(17) || upTo}` : "Before a migration", upTo);
  });

  async choose(choice: { path?: string; create?: string; url?: string; secrets?: Secrets }) {
    const s = this.#state;
    if (choice.url) {
      const url = URL.parse(choice.url), key = `r:${crypto.randomUUID()}`;
      if (!url || (url.protocol !== "https:" && !/^(localhost|127\.0\.0\.1)$/.test(url.hostname))) return wrong("The address starts with https://");
      s.remotes[key] = choice.url;
      s.options[key] = { secrets: choice.secrets?.key ? "typed" : "env" };
      this.#typed.set(key, choice.secrets ?? {});
      try {
        const { loose } = await this.#ask(key, "state", { places: {}, fixed: {} });
        this.#save();
        return { id: key, loose };
      } catch (e) {
        this.#close(key);
        delete s.remotes[key];
        delete s.options[key];
        throw e;
      }
    }
    if (choice.create !== undefined) {
      const name = choice.create.trim().replaceAll("\\", "/"), key = this.#home.rel(this.#home.at(name)), path = this.#home.at(key);
      if (!name || isAbsolute(key)) return wrong("Give it a path inside the project.");
      if (exists(path)) return wrong(`${key} already exists. Open it from the menu.`);
      makeFolder(path);
      (await Deno.openKv(path)).close();
      try {
        // Nothing can be lost: its tables and migrations run at once.
        if (exists(this.#home.at((await this.#pathsOf()).tables))) await this.#migrate(this.#base(key), await this.#pathsOf(), { before: false, daily: false, keep: 1 }, "");
      } catch (e) {
        this.#close(key);
        removeDatabase(path);
        throw e;
      }
      ignore(path);
      this.#show(key);
      return { id: key, loose: false };
    }
    const path = choice.path!, key = this.#home.rel(path);
    if (!exists(path)) return wrong(`${path} is not there.`);
    if (!isKv(path)) return wrong(`${path} is not a Deno KV database.`);
    this.#show(key);
    return { id: key, loose: (await this.#ask(key, "state", { places: {}, fixed: {} })).loose };
  }
  #within(paths: Partial<Paths>) {
    for (const [name, p] of Object.entries(paths)) {
      if (!/^[\w@-][\w.@-]*(\/[\w@-][\w.@-]*)*$/.test(p)) wrong(`${p} is not a path inside the project.`);
      if (name !== "migrations" && !/\.(ts|mts|js|mjs)$/.test(p)) wrong("This has to be a .ts file.");
    }
  }
  /** What the setup of a database asks, answered with what was found. `paths` and `environment` are what was chosen so far. */
  async setup(key: string, { paths: chosen = {}, environment }: { paths?: Partial<Paths>; environment?: string }) {
    this.#within(chosen);
    const now = await this.#pathsOf(), paths = { ...now, ...chosen }, b = this.#base(key), found = scan(this.#home), main = await this.#mainOf(now);
    if (environment !== undefined) b.options = { ...b.options, environment };
    const made = await this.#prepare(b.place, paths, b), there = b.place.read(paths.tables) !== undefined;
    const tables = made ? moduleUrl(made.code) : there ? b.place.url(paths.tables) : undefined;
    const start: Start = { path: ":memory:", made: !!made, tables, migrations: [], secrets: {}, fixed: "", copy: false };
    const state = (start: Start) => job(start, "state", { places: {}, fixed: {} });
    let error = "", names: string[] = [];
    if (tables) try { names = (await state(start)).model.map((t: { name: string }) => t.name); } catch (e) { error = failureOf(e).message ?? "Its tables cannot be read."; }
    let fits: { loose: boolean; pending: number } | undefined;
    if (key !== "none" && !error) try { const s = await state(await this.#start(b, paths)); fits = { loose: s.loose, pending: s.pending.length }; } catch { /* It may need its secrets first. */ }
    const listed = b.place.listed?.length ? folder(b.place.listed.at(-1)!).slice(0, -1) : "";
    return {
      database: b.shown, remote: b.remote, main: key !== "none" && key === main, suggested: main ?? "", options: b.options, found, there, tables: names, error, fits,
      paths: listed ? { ...paths, migrations: listed } : paths, listed: !!listed, migrations: b.place.migrations(paths).length, environments: b.place.environments,
    };
  }
  /** Ends the setup: keeps what was answered, and makes the database when it is a new one. */
  async ready(key: string, { paths, options, create }: { paths: Partial<Paths>; options: Partial<Options>; create?: string }) {
    const now = await this.#pathsOf(), other = Object.fromEntries(Object.entries(paths).filter(([k, p]) => p !== now[k as keyof Paths]));
    this.#within(other);
    if (Object.keys(other).length) {
      for (const key of [...this.#hosts.keys()]) this.#close(key);
      await savePaths(this.#home, { ...now, ...other });
      this.#paths = undefined;
    }
    if (create === undefined) return this.set(key, { ...options, ready: true }), key;
    const file = this.#home.rel(this.#home.at(create.trim().replaceAll("\\", "/"))), had = this.#state.options[file];
    if (!exists(this.#home.at(file))) this.set(file, { ...options, ready: true });
    try {
      return (await this.choose({ create })).id;
    } catch (e) {
      if (had) this.#state.options[file] = had; else if (!exists(this.#home.at(file))) delete this.#state.options[file];
      this.#save();
      throw e;
    }
  }
  #show(key: string) {
    const s = this.#state;
    s.hidden = s.hidden.filter((f) => f !== key);
    if (!s.files.includes(key)) s.files.push(key);
    this.#save();
  }
  forget = (key: string) => this.#alone(key, async () => {
    const s = this.#state;
    this.#close(key);
    if (key.startsWith("c:")) remove(this.#copyDir(key)), delete s.copies[key], delete s.options[key];
    else if (key.startsWith("r:")) delete s.remotes[key], delete s.options[key], this.#typed.delete(key);
    else s.files = s.files.filter((f) => f !== key), s.hidden.push(key);
    this.#save();
    await Promise.resolve();
  });

  /** The tables that were worked out from a file become the project's. */
  adopt = (key: string, general: General) => this.#alone(key, async () => {
    const b = this.#mayWrite(this.#isFile(this.#base(key))), paths = await this.#pathsOf();
    if (b.place.read(paths.tables) !== undefined) wrong(`The project has tables already, in ${paths.tables}.`);
    const { model } = await (await this.#host(key)).call("state", { places: this.#state.places[key] ?? {}, fixed: {} });
    const bad = (model as Model).find((t) => t.fixed);
    if (bad) wrong(`${bad.name}: ${bad.fixed} Its table has to be written by hand.`);
    await this.#change(b, paths, await this.#edited(b.place, paths, [], model, key), general, "Before its tables were made");
    ignore(b.path);
  });
  async default(key: string) {
    const b = this.#isFile(this.#base(key)), paths = await this.#pathsOf(), path = await this.#named(paths, key);
    if (b.place.read(paths.app) === undefined) writeText(b.place.at(paths.app), firstFiles(b.place, paths, [], key)[paths.app]);
    else for (const [file, text] of Object.entries((await source()).setPath(b.place.files, paths.app, path))) writeText(b.place.at(file), text);
  }

  copy = (key: string, backup?: string) => this.#alone(key, async () => {
    const s = this.#state, b = this.#base(key), paths = await this.#pathsOf();
    if (key === "none") wrong("There is no database to copy yet.");
    const made = `c:${1 + Math.max(0, ...Object.keys(s.copies).map((k) => Number(k.slice(2))))}`, dir = this.#copyDir(made), files: Record<string, string> = {};
    remove(dir);
    const to = join(dir, "copy.db");
    if (b.remote) Deno.mkdirSync(dir, { recursive: true }), await (await this.#host(key)).call("dump", { to });
    else await snapshot(backup ? backups.pathOf(b.path, backup) : b.path, to);
    for (const [file, text] of await this.#filesOf(b.place, paths)) files[file] = text;
    for (const [file, text] of Object.entries(files)) if (!isAbsolute(file)) writeText(join(dir, "files", file), text);
    const name = b.options.name || b.shown, when = backup && backups.list(b.path).find((x) => x.name === backup)?.at;
    s.copies[made] = { of: b.copy?.of ?? key, ofName: b.copy?.ofName ?? b.shown, name: when ? `${name}, ${new Date(when).toLocaleDateString("en-US", { month: "short", day: "numeric" })}` : `Copy of ${name}`, ahead: false, files };
    s.places[made] = s.places[key] ?? {};
    this.#save();
    return made;
  });
  /** Gives the project the files that were changed in a copy. */
  async keep(key: string) {
    const b = this.#base(key), copy = b.copy ?? wrong("This is not a copy."), paths = await this.#pathsOf(), out: Record<string, string> = {};
    for (const [file, text] of await this.#filesOf(b.place, paths)) if (copy.files[file] !== text) out[file] = text;
    const other = Object.keys(out).find((f) => f !== b.place.diagram(paths) && this.#home.read(f) !== copy.files[f] && this.#home.read(f) !== out[f]);
    if (other) wrong(`${other} changed in the project since this copy was made. Make a new copy to keep both.`);
    this.#write(this.#home, out);
    for (const [file, text] of Object.entries(out)) copy.files[file] = text;
    copy.ahead = false;
    this.#save();
    return copy.of in this.#state.remotes || exists(this.#home.at(copy.of)) ? copy.of : key;
  }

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
      for (const part of ["", ".secrets"]) remove(spare + part);
    }
    this.#undo.delete(key);
  });
  drop = (key: string, name: string) => this.#alone(key, () => Promise.resolve(backups.drop(this.#base(key).path, name)));
  async export(key: string, password: string) {
    const bytes: Uint8Array = await this.#alone(key, async () => job(await this.#start(this.#isFile(this.#base(key)), await this.#pathsOf()), "export", { password }));
    return Buffer.from(bytes).toString("base64");
  }
  import = (key: string, data: string, password: string, general: General) => this.#alone(key, async () => {
    const b = this.#mayWrite(this.#isFile(this.#base(key))), start = await this.#start(b, await this.#pathsOf());
    this.#close(key);
    await this.#backUp(b, "Before an import", general);
    await job(start, "import", { bytes: new Uint8Array(Buffer.from(data, "base64")), password });
    this.#undo.delete(key);
  });

  /** As a new one: without rows, and with its migrations still to run. */
  empty = (key: string, general: General) => this.#alone(key, async () => {
    const b = this.#mayWrite(this.#base(key));
    if (key === "none") wrong("Choose a database first.");
    const state = async () => (await this.#host(key)).call("state", { places: {}, fixed: {} }), { loose } = await state();
    // What ran tells which environment it is of, so that is noted before it goes.
    const { all, now } = (await this.#start(b, await this.#pathsOf()), b.place.environments);
    if (all.length && !b.options.environment && !loose) this.set(key, { environment: now });
    if (!b.remote && !b.copy) await this.#backUp(this.#isFile(b), "Before it was cleared", general);
    this.#undo.delete(key);
    await (await this.#host(key)).call("empty", {});
    this.#close(key);
    // Without migrations there is nothing to wait for.
    if (!loose && !(await state()).pending.length) {
      this.#close(key);
      await job(await this.#start(b, await this.#pathsOf()), "migrate", {});
    }
  });
  removeFile = (key: string) => this.#alone(key, async () => {
    const b = this.#mayWrite(this.#isFile(this.#base(key)));
    if (key === await this.#mainOf(await this.#pathsOf())) wrong("The app uses it. Choose another one for the app first.");
    this.#close(key);
    removeDatabase(b.path);
    this.#rename(key, "");
  });
  move = (key: string, to: string) => this.#alone(key, async () => {
    const b = this.#isFile(this.#base(key)), paths = await this.#pathsOf(), next = this.#home.rel(this.#home.at(to));
    if (!to || exists(this.#home.at(next))) wrong(`${to || "Nothing"} cannot be its name: there is one already.`);
    if (isAbsolute(next)) wrong("Give it a path inside the project.");
    const main = key === await this.#mainOf(paths), files = main ? (await source()).setPath(this.#home.files, paths.app, await this.#named(paths, next)) : {};
    this.#close(key);
    moveDatabase(b.path, this.#home.at(next));
    this.#write(this.#home, files);
    ignore(this.#home.at(next));
    this.#rename(key, next);
    return next;
  });
  set(key: string, options: Partial<Options>) {
    this.#state.options[key] = { ...this.#state.options[key], ...options };
    this.#save();
  }
  /** Typed ones, which the app keeps. */
  secrets(key: string, secrets: Secrets) {
    this.#typed.set(key, secrets);
    this.#close(key);
  }
  there(path: string) { return !!exists(this.#home.at(path)); }

  /** Uses other files, or moves the ones there are. */
  async paths(part: Partial<Paths>) {
    const now = await this.#pathsOf(), next = { ...now, ...part }, { reimport } = await source();
    this.#within(part);
    const calls = (p: Paths) => { try { return [...Deno.readDirSync(this.#home.at(`${folder(p.app)}calls`))].filter((e) => e.isFile).map((e) => e.name); } catch { return []; } };
    const moved = new Map<string, string>(), put = (from: string, to: string) => { if (from !== to && exists(this.#home.at(from)) && !exists(this.#home.at(to))) moved.set(from, to); };
    if (now.tables !== next.tables && !this.there(next.tables)) {
      put(now.tables, next.tables);
      if (now.app === now.tables && !part.app) next.app = next.tables;
      put(this.#home.diagram(now), this.#home.diagram(next));
    }
    if (now.app !== next.app) {
      if (!this.there(next.app)) put(now.app, next.app);
      for (const c of calls(now)) put(`${folder(now.app)}calls/${c}`, `${folder(next.app)}calls/${c}`);
    }
    if (now.migrations !== next.migrations && !this.there(next.migrations)) for (const m of this.#home.migrations(now)) put(m.file, m.file.replace(now.migrations, next.migrations));
    // Whatever imports a file that moves, or moves itself.
    const all = new Set([now.tables, now.app, ...this.#home.graph(now.tables).keys(), ...this.#home.graph(now.app).keys(), ...this.#home.migrations(now).map((m) => m.file), ...calls(now).map((c) => `${folder(now.app)}calls/${c}`), ...moved.keys()]);
    const out: Record<string, string> = {};
    for (const file of all) {
      const text = this.#home.read(file), to = moved.get(file) ?? file;
      if (text === undefined || isAbsolute(file)) continue;
      const changed = /\.\w*[jt]s$/.test(file) ? reimport(text, (s) => { const at = this.#home.files.resolve(file, s); return at && (moved.has(at) || (moved.has(file) && s.startsWith("."))) ? this.#home.specifier(to, moved.get(at) ?? at) : s; }, true) : text;
      if (to !== file || changed !== text) out[to] = changed;
    }
    for (const key of [...this.#hosts.keys()]) this.#close(key);
    this.#write(this.#home, out);
    for (const file of moved.keys()) remove(this.#home.at(file));
    await savePaths(this.#home, next);
    this.#paths = undefined;
  }

  async run(key: string, name: string, text: string, write: boolean) {
    const paths = await this.#pathsOf(), b = this.#base(key), file = this.#home.at(`${folder(paths.app)}calls/${name}.ts`);
    if (key === "none") wrong("There is no database yet.");
    const { givesDb, moduleOf } = await source(), at = this.#home.rel(file);
    // An app that opens its database in a function has no `db` to give to a call.
    const own = !givesDb(this.#home.read(paths.app) ?? "") && moduleUrl(`import { openKRV } from ${JSON.stringify(this.#home.target(paths.app, "@da/deno-krv"))};\nexport const db = await openKRV({});`);
    const code = moduleOf(text, (s) => (own && this.#home.files.resolve(at, s) === paths.app ? own : this.#home.target(at, s)));
    await this.#busy.get(key);
    this.#runs.get(key)?.close();
    return await job(await this.#start(b, paths), "run", { url: moduleUrl(code), write }, (host) => this.#runs.set(key, host));
  }
  stop(key: string) { this.#runs.get(key)?.close(); }
  /** What only the open database is needed for. */
  ask = (key: string, method: string, args: Any) => this.#ask(key, method, args);
}

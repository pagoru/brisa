/**
 * Runs the plugins that people write and install: reads their folders, starts each one once for every open
 * project, and starts it again when its code changes. See docs/plugins/host.md.
 */
import { listen } from "@tauri-apps/api/event";
import { useSyncExternalStore } from "react";
import { buffers, onBuffer } from "../../editor/buffers";
import { onSettings, readAgain, setting, update } from "../../settings/store";
import { knowPlugins } from "../../settings/parse";
import { ofSettings } from "../../settings/schema";
import type { Plugin } from "../api/brisa";
import { byId, offNames } from "../list";
import { isOn, othersFrom, turnOff, turnOn } from "../store";
import { knownFrom } from "./brisa/app";
import { forgetAllowed } from "./brisa/context";
import { alone, createBrisa, dataFolderOf } from "./brisa";
import { flushStorage } from "./brisa/own";
import type { Bundle, Linked } from "./compile";
import { readPlugins, removePlugin, serveCode, watchPlugins, type Folders, type From } from "./core";
import { languageName, onEditors, shortOf } from "./editor";
import { problem } from "./errors";
import { give, isGiven, needParts } from "./given";
import { matchesGlob } from "./glob";
import { Starting } from "./Starting";
import { show, write } from "./log";
import { agreesTo, readManifest, type Manifest } from "./manifest";
import { closePanelsOf } from "./cards";
import { asWritten, remember, wasShown } from "./shown";
import { onProjects, openRoots } from "./projects";
import { commands, keysFrom, panels, reportTo, styles, tell, themes, type Running } from "./registry";
import { MAC } from "../../keys";
import "./offers";

export type Item = {
  id: string;
  /** Comes with Brisa, built with it. */
  official?: Plugin;
  /** From the user's own folder. One of these takes the place of an installed one. */
  own: boolean;
  /** With `own`: there is an installed one too. */
  covers: boolean;
  folder: string;
  files: Record<string, string>;
  /** For an installed one: where it came from. */
  from?: From | null;
  manifest?: Manifest;
  problems: string[];
  /** What is wrong with the code of now. The last version that worked keeps running. */
  error?: string;
};

type Life = { item: string; root: string; running?: Running; shell?: Running; wanted: boolean; turn: number; busy: Promise<void> };

/** The panels of Brisa that run from a copy. Known before the folders are read, or both would start. */
const COPIED = "brisa.plugins.copied";
let officials: Item[] = [];
/** Workspace.tsx gives them, as their code imports this file. */
export function officialFrom(list: { id: string; plugin: Plugin; about: string }[]) {
  officials = list.map(({ id, plugin, about }) => ({ id, own: false, covers: false, folder: "", files: {}, ...readManifest(about, id), official: plugin }));
}
const ofBrisa = (id: string) => officials.some((it) => it.id === id);
/** The plugin of Brisa that has the code of this one: Git has Changes and Log, and Database its kinds. */
export function sourceIn(id: string): string | undefined {
  if (ofBrisa(id)) return id;
  if (id === "changes" || id === "log") return "git";
  return byId(id)?.group === "Databases" ? "database" : undefined;
}

let folders: Folders = { path: "", installed_path: "", mine: [], installed: [] };
let items = new Map<string, Item>();
const lives = new Map<string, Life>();
const listeners = new Set<() => void>();
let snapshot: readonly Item[] = [];
let everyone: readonly Item[] = [];
let turns = 0;

const changed = () => {
  everyone = [...items.values()].sort((a, b) => nameOf(a).localeCompare(nameOf(b)));
  snapshot = everyone.filter((it) => !it.official);
  listeners.forEach((listener) => listener());
  tell();
};
export const nameOf = (it: Item) => it.manifest?.name ?? it.id;
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};
export const getItems = () => snapshot;
export const useItems = () => useSyncExternalStore(subscribe, getItems);
/** With those of Brisa that run as they come. */
export const useEveryone = () => useSyncExternalStore(subscribe, () => everyone);
export const anyItem = (id: string) => items.get(id);
export const itemOf = (id: string) => (items.get(id)?.official ? undefined : items.get(id));
/** The user's plugins folder, with `/`. */
export const pluginsFolder = () => folders.path.replaceAll("\\", "/");
/** What the user's folder has of a plugin, changed or not. */
export const folderFiles = (id: string) => folders.mine.find((it) => it.id === id)?.files;
/** Whether the user's folder has it changed, also while the installed one runs. */
export const hasCopy = (id: string) => {
  const files = folderFiles(id);
  return !!files && !asWritten(id, files);
};
export const officialIds = () => officials.map((it) => it.id);
export const installedFiles = () => folders.installed.map(({ id, files }) => [id, files] as const);
export const isPluginsFolder = (root: string) => !!folders.path && root === pluginsFolder();

// What people agreed to, on this computer: a folder that came from somewhere else asks here again.
const AGREED = "brisa.plugins.agreed";
const agreed = (): Record<string, string[]> => JSON.parse(localStorage.getItem(AGREED) ?? "{}");
/** What a plugin asks for that nobody agreed to yet. Undefined when it may run. */
export function toAgree(it: Item): string[] | undefined {
  const said = agreed()[it.id];
  if (it.own && said) return;
  const words = (it.manifest ? agreesTo(it.manifest) : []);
  if (said && words.every((word) => said.includes(word))) return;
  return words;
}
export const agreeTo = (id: string, manifest?: Manifest) => localStorage.setItem(AGREED, JSON.stringify({ ...agreed(), [id]: manifest ? agreesTo(manifest) : [] }));
export function agree(id: string) {
  agreeTo(id, items.get(id)?.manifest);
  setOn(id, true);
  sync();
}

/** Asks again for all that a plugin wants, as for one that is new. */
export function forget(id: string) {
  const { [id]: _, ...others } = agreed();
  localStorage.setItem(AGREED, JSON.stringify(others));
  forgetAllowed(id);
}

/** Turns one of these on or off. Those of Brisa are in store.ts. */
export function setOn(id: string, on: boolean) {
  if (byId(id)) return void (on ? turnOn(id) : turnOff(id));
  const off = offNames(setting("plugins.off"));
  if (on) off.delete(id);
  else off.add(id), closePanelsOf(id);
  update("plugins.off", [...off].join(" ") || undefined);
}

const INSTALLED = "brisa.plugins.installed";
const preferred = () => offNames(localStorage.getItem(INSTALLED) ?? "");
export const isPreferred = (id: string) => preferred().has(id);
/** For a folder that is new: its first change makes it run. */
export function forgetPreferred(id: string) {
  const names = preferred();
  if (names.delete(id)) localStorage.setItem(INSTALLED, [...names].join(" "));
}
/** Which of the two runs, when there is a copy of an installed plugin. */
export async function preferInstalled(id: string, on: boolean) {
  const names = preferred();
  if (on) names.add(id);
  else names.delete(id);
  localStorage.setItem(INSTALLED, [...names].join(" "));
  await reload();
}

const SYSTEM = MAC ? "mac" : navigator.userAgent.includes("Windows") ? "windows" : "linux";

const HARMFUL = "brisa.plugins.harmful";
/** From the last look, as plugins start before the next one ends. */
let harmful: Record<string, string> = JSON.parse(localStorage.getItem(HARMFUL) ?? "{}");
/** The plugins of the list that turned out to be harmful, with why. They stop at once. */
export function harmfulFrom(list: typeof harmful) {
  if (JSON.stringify(list) === JSON.stringify(harmful)) return;
  harmful = list;
  localStorage.setItem(HARMFUL, JSON.stringify(list));
  changed();
  sync();
}

export const isHarmful = (it: Item) => !it.own && !it.from?.address && Object.hasOwn(harmful, it.id);

/** Why a plugin does not run, or undefined when it does. */
export function whyNot(it: Item, seen: string[] = []): string | undefined {
  const { manifest } = it;
  if (manifest && byId(it.id)) return isOn(it.id) ? undefined : "It is turned off";
  if (!manifest) return it.problems[0];
  if (isHarmful(it)) return `It is harmful, so Brisa stopped it: ${harmful[it.id]}`;
  if (offNames(setting("plugins.off")).has(it.id)) return "It is turned off";
  if (toAgree(it)) return "It waits for you to turn it on";
  if (manifest.systems.length && !manifest.systems.includes(SYSTEM)) return `It works on ${manifest.systems.join(" and ")} only`;
  for (const id of Object.keys(manifest.requires)) {
    if (seen.includes(id)) continue;
    const own = byId(id), other = items.get(id);
    if (own ? !isOn(id) : !other || whyNot(other, [...seen, it.id])) return `It needs ${own?.name ?? (other ? nameOf(other) : id)}, which is ${own || other ? "off" : "not there"}`;
  }
}

/** Whether its switch is on. It may still wait for another plugin. */
export const switched = (it: Item) => byId(it.id) ? isOn(it.id) : !!it.manifest && !isHarmful(it) && !toAgree(it) && !offNames(setting("plugins.off")).has(it.id);
/** The plugins that are on and stop with this one, also with one of Brisa. */
export const usersOf = (id: string) => snapshot.filter((it) => !whyNot(it) && it.manifest && Object.hasOwn(it.manifest.requires, id));

// Compiling

type Code = { files: Item["files"]; made: Promise<{ url: string; code: string; bundle: Bundle }> };
const codes = new Map<string, Code>();

async function compile({ id, files, manifest }: Item) {
  const { bundle } = await import("./compile");
  const made = bundle(files, manifest!.main!, isGiven);
  return { url: await serveCode(id, made.code), code: made.code, bundle: made };
}
function codeOf(it: Item) {
  const known = codes.get(it.id);
  if (known?.files === it.files) return known.made;
  const made = compile(it);
  codes.set(it.id, { files: it.files, made });
  return made;
}

// Running

function createRunning(it: Item, root: string): Running {
  const { id, manifest, folder } = it;
  // A copy of a panel of Brisa may do what the panel may.
  const mayAll = !!byId(id);
  return {
    id, root, folder, version: manifest!.version, permissions: mayAll ? EVERYTHING : manifest!.permissions, changes: mayAll ? "any" : Object.keys(manifest!.changes),
    turn: ++turns, live: false, offs: new Set(), stops: [], url: "", sources: [], brisa: undefined as never,
  };
}

/** No plugin holds up another one, or the window, longer than this. */
const PATIENCE = 2000;
const within = <T,>(work: Promise<T>, time = PATIENCE) => Promise.race([work, new Promise<undefined>((done) => setTimeout(done, time))]);

async function stop(running: Running) {
  await within(Promise.allSettled(running.stops.splice(0).map(async (run) => run())));
  running.live = false;
  [...running.offs].forEach((off) => off());
  tell();
}

const say = (running: Running, error: unknown) => {
  const { url, sources } = running;
  void import("./compile").then(({ whereFailed }) => write(running.id, url ? whereFailed(error, url, sources) : show(error), "error", running.root));
};
reportTo(say);

/** The panels of Brisa keep one state for all the projects of the window, so a copy of one does too. */
const once = new Map<string, ReturnType<typeof import("./compile").link>>();
function linked(url: string, make: () => ReturnType<typeof import("./compile").link>, shared: boolean) {
  if (!shared) return make();
  const known = once.get(url) ?? make();
  once.set(url, known);
  return known;
}

/** A start that takes the window down is not tried again by itself. */
const STARTING = "brisa.plugins.starting";
const fell = localStorage.getItem(STARTING);
if (fell) localStorage.removeItem(STARTING);
let spared = fell;

async function launch(it: Item, life: Life) {
  const { manifest } = it;
  const running = createRunning(it, life.root);
  let ready = () => {};
  try {
    if (it.official) {
      running.brisa = await createBrisa(running, { dataFolder: "", version: "1", named: [], halves: alone(), stored: false });
      await it.official.start(running.brisa);
      return running;
    }
    // Those of Brisa may be asked for something right away.
    if (!byId(it.id)) await Promise.all([...lives.values()].filter((other) => other.root === life.root && ofBrisa(other.item)).map((other) => other.busy));
    const named = [...Object.keys(manifest!.requires), ...Object.keys(manifest!.optional)];
    const { rustOf } = manifest!.core ? await import("./build") : {};
    const rust = await rustOf?.(it, running, new Promise<void>((done) => (ready = done)));
    running.brisa = await createBrisa(running, { dataFolder: dataFolderOf(folders.installed_path, it.id), version: "1", named, halves: rust ?? alone() });
    // Beside the TypeScript half, as each may ask the other.
    const other = rust?.start();
    other?.catch(() => {});
    if (manifest!.main) {
      const { url, code, bundle } = await codeOf(it);
      Object.assign(running, { url, sources: bundle.sources });
      const { link } = await import("./compile");
      await needParts(code);
      localStorage.setItem(STARTING, it.id);
      const module = await import(/* @vite-ignore */ url) as { default: Linked };
      const { exports, css } = linked(url, () => link(module.default, give), !!byId(it.id));
      const { start } = (exports.default ?? {}) as Partial<Plugin>;
      if (typeof start !== "function") throw problem("failed", `${manifest!.main} needs “export default plugin((brisa) => { … })”`);
      css.forEach((text) => styles.add(running, text));
      // What it adds shows at once when it is ready, or after a moment when it waits for something.
      const starting = Promise.resolve(start(running.brisa));
      const slow = await within(starting.then(() => "ready"));
      if (!slow) starting.catch((error) => say(running, error));
    }
    ready();
    if (other && !(await within(other.then(() => "ready")))) other.catch((error) => say(running, error));
  } catch (error) {
    const { url, sources } = running;
    const { whereFailed } = await import("./compile");
    const text = url ? whereFailed(error, url, sources) : show(error);
    await stop(running);
    throw new Error(text);
  } finally {
    // A crash of the whole window comes right away, or not from this.
    setTimeout(() => localStorage.getItem(STARTING) === it.id && localStorage.removeItem(STARTING), 1000);
  }
  return running;
}

/** What shows of a plugin that has not started yet: the panels and commands of its plugin.json, which start it. */
function createShell(it: Item, life: Life) {
  const shell = createRunning(it, life.root);
  const manifest = it.manifest!;
  shell.live = true;
  for (const { id, title, icon = "star" } of manifest.panels) {
    panels.add(shell, { id, title, icon, render: () => Starting({ start: () => want(life), id: it.id }) });
  }
  for (const { id, title, keys } of manifest.commands) {
    const name = `${it.id}.${id}`;
    commands.add(shell, {
      id: name, title, keys,
      run: async (input) => {
        await want(life);
        const real = commands.in(life.root).find((other) => other.it.id === name && other.owner !== shell);
        if (!real) throw problem("not-found", `${manifest.name} has no command “${id}”`);
        await real.it.run(input);
      },
    });
  }
  manifest.themes.forEach((theme) => themes.add(shell, theme as never));
  return shell;
}

const needsCode = ({ manifest, official }: Item) => !!official || !!(manifest?.main || manifest?.core);
/** Nothing of plugin.json would start it, so it starts with the project. */
const atOnce = ({ manifest }: Item) => manifest!.start === "always" || !(manifest!.on.length || manifest!.panels.length || manifest!.commands.length);

/** Starts a plugin in a project, or again with the code of now. One thing at a time. */
function want(life: Life): Promise<void> {
  if (life.wanted && life.running) return life.busy;
  life.wanted = true;
  return again(life);
}
function again(life: Life): Promise<void> {
  const turn = ++life.turn;
  const go = async () => {
    const it = items.get(life.item);
    if (turn !== life.turn || !it || lives.get(keyOf(life.item, life.root)) !== life || !needsCode(it)) return;
    try {
      const next = await launch(it, life);
      if (turn !== life.turn || lives.get(keyOf(life.item, life.root)) !== life) return void stop(next);
      const before = [life.running, life.shell];
      life.running = next;
      life.shell = undefined;
      before.forEach((old) => old && (old.live = false));
      next.live = true;
      // Its panels and themes of plugin.json stay, also when the code does not add them.
      const manifest = it.manifest!;
      manifest.themes.forEach((theme) => themes.add(next, theme as never));
      tell();
      before.forEach((old) => old && void stop(old));
      setError(it.id, undefined);
    } catch (error) {
      setError(it.id, (error as Error).message);
      write(it.id, (error as Error).message, "error", life.root);
    }
  };
  return (life.busy = life.busy.then(go));
}

function setError(id: string, error?: string) {
  const it = items.get(id);
  if (!it || it.error === error) return;
  items.set(id, { ...it, error });
  changed();
}

const keyOf = (id: string, root: string) => `${id}\n${root}`;

/** Starts and stops what has to run, after anything changed. */
function sync() {
  const roots = openRoots();
  for (const [key, life] of lives) {
    const it = items.get(life.item);
    if (it && roots.includes(life.root) && !whyNot(it)) continue;
    lives.delete(key);
    [life.running, life.shell].forEach((old) => old && void stop(old));
  }
  for (const it of items.values()) {
    if (whyNot(it) || spared === it.id) continue;
    for (const root of roots) {
      const key = keyOf(it.id, root);
      if (lives.has(key)) continue;
      const life: Life = { item: it.id, root, wanted: false, turn: 0, busy: Promise.resolve() };
      lives.set(key, life);
      life.shell = createShell(it, life);
      if (needsCode(it) && (atOnce(it) || reasons(it, root))) void want(life);
    }
  }
  if (spared && items.has(spared)) {
    write(spared, "The window closed while it started, so it did not start by itself this time. Start it again here.", "error");
  }
  tell();
}

/** Whether something that `on` names is there already. */
function reasons(it: Item, root: string) {
  const open = [...buffers].filter(([, buffer]) => buffer.root === root).map(([path]) => path);
  return open.some((path) => startsFor(it, root, path)) || (it.manifest!.on.some((on) => on.startsWith("file:")) && void lookForFiles(it, root));
}
const startsFor = ({ manifest }: Item, root: string, path: string) =>
  manifest!.on.some((on) => on === "editor" || on === `language:${languageName(path)}` || (on.startsWith("file:") && matchesGlob(shortOf(root, path), on.slice("file:".length))));

async function lookForFiles(it: Item, root: string) {
  const { allFiles } = await import("./core");
  const wanted = it.manifest!.on.filter((on) => on.startsWith("file:")).map((on) => on.slice("file:".length));
  const found = (await allFiles(root, false)).some(({ path }) => wanted.some((pattern) => matchesGlob(shortOf(root, path), pattern)));
  const life = lives.get(keyOf(it.id, root));
  if (found && life) void want(life);
}

/** Starts a plugin again in every project, as after a change. */
export function startAgain(id: string) {
  if (spared === id) spared = null;
  sync();
  for (const life of lives.values()) if (life.item === id) (life.wanted = true), void again(life);
}
/** The running one of a project, to try something with its `brisa`. */
export async function runningOf(id: string, root: string) {
  const life = lives.get(keyOf(id, root));
  if (!life) return;
  await want(life);
  return life.running;
}

const TRY = "brisa-try";
const EVERYTHING: Manifest["permissions"] = { files: "anywhere", run: "any", net: "any", git: "write", github: "write", preview: "control", clipboard: true, secrets: true, settings: "write", projects: true };
const tries = new Map<string, Promise<Running>>();
/** Who runs what is tried in the API panel of a project: a plugin with nothing in it, which may do everything. */
export function toTry(root: string): Promise<Running> {
  const known = tries.get(root);
  if (known) return known;
  const make = async () => {
    const running: Running = {
      id: TRY, root, folder: "", version: "1.0.0", permissions: EVERYTHING, changes: "any",
      turn: ++turns, live: true, offs: new Set(), stops: [], url: "", sources: [], brisa: undefined as never,
    };
    running.brisa = await createBrisa(running, { dataFolder: dataFolderOf(folders.installed_path, TRY), version: "1", named: [], halves: alone() });
    return running;
  };
  const made = make();
  tries.set(root, made);
  return made;
}
/** Takes back all that was tried in a project. */
export async function stopTrying(root: string) {
  const running = tries.get(root);
  tries.delete(root);
  if (running) await stop(await running);
}

// Files

const sameFiles = (a: Item["files"], b: Item["files"]) => {
  const names = Object.keys(a);
  return names.length === Object.keys(b).length && names.every((name) => a[name] === b[name]);
};
/** What is in an editor and not on the disk yet counts: a plugin runs as it is written. */
function withOpen(folder: string, files: Item["files"]) {
  if (![...buffers.keys()].some((path) => path.startsWith(`${folder}/`))) return files;
  const next = { ...files };
  for (const [path, buffer] of buffers) {
    const name = path.startsWith(`${folder}/`) ? path.slice(folder.length + 1) : "";
    // Rust is built when it is saved.
    if (Object.hasOwn(files, name) && !name.startsWith("core/")) next[name] = buffer.text().replaceAll("\r\n", "\n");
  }
  return next;
}

/** Takes the files as they are now, and starts again those that changed. */
function take() {
  const base = folders.path.replaceAll("\\", "/"), installedBase = folders.installed_path.replaceAll("\\", "/");
  const next = new Map<string, Item>();
  // A folder that is as Brisa wrote it only shows the code of the one that runs.
  const mine = folders.mine.map((it) => ({ ...it, files: withOpen(`${base}/${it.id}`, it.files) })).filter(({ id, files }) => !asWritten(id, files));
  const copied = mine.filter(({ id }) => ofBrisa(id) && (wasShown(id) || agreed()[id]) && !preferred().has(id)).map(({ id }) => id);
  if (folders.path) localStorage.setItem(COPIED, copied.join(" "));
  const wait = folders.path ? copied : [...offNames(localStorage.getItem(COPIED) ?? "")];
  for (const it of officials) if (!wait.includes(it.id)) next.set(it.id, it);
  for (const { id, files, from } of folders.installed) next.set(id, { ...itemFrom(id, false, `${installedBase}/${id}`, files), from });
  for (const { id, files } of mine) {
    if (ofBrisa(id) && !copied.includes(id)) continue;
    const covers = next.has(id) || ofBrisa(id);
    if (covers && preferred().has(id)) continue;
    const folder = `${base}/${id}`;
    next.set(id, { ...itemFrom(id, true, folder, files), covers });
  }
  const stale: string[] = [];
  for (const [id, it] of next) {
    const before = items.get(id);
    if (!before) continue;
    if (before.folder === it.folder && sameFiles(before.files, it.files)) next.set(id, { ...before, covers: it.covers, from: it.from });
    else {
      next.set(id, { ...it, error: before.error });
      stale.push(id);
    }
  }
  items = next;
  // Its panels, commands and permissions may be others now.
  for (const id of stale) {
    for (const [key, life] of lives) {
      if (life.item !== id || whyNot(items.get(id)!)) continue;
      if (life.running) void again(life);
      else {
        lives.delete(key);
        if (life.shell) void stop(life.shell);
      }
    }
  }
  changed();
  sync();
}

function itemFrom(id: string, own: boolean, folder: string, files: Item["files"]): Item {
  const { manifest, problems } = readManifest(files["plugin.json"], id);
  // An official id is of Brisa's own: a plugin with it would take its place in silence.
  const taken = (!!byId(id) && !ofBrisa(id)) || (!byId(id) && ofSettings(id));
  return { id, own, covers: false, folder, files, manifest: taken ? undefined : manifest, problems: taken ? [`“${id}” is a name of Brisa: give it another id`] : problems };
}

let holding = 0;
export async function reload() {
  if (holding) return;
  const now = await readPlugins();
  // Half of what is being written is no change of the user's.
  if (holding) return;
  folders = now;
  take();
}
/** Does work in the folders, and looks at them once it is done. */
export async function meanwhile(work: () => Promise<void>) {
  holding++;
  try {
    await work();
  } finally {
    holding--;
    await reload();
  }
}

export async function remove(id: string) {
  const it = items.get(id);
  if (!it) return;
  await meanwhile(async () => {
    if (!it.own) await removeShown(id);
    await removePlugin(id, it.own);
    if (!it.own || !folders.installed.some((other) => other.id === id)) forget(id);
  });
}
/** Takes away the code that the folder shows of a plugin, unless the user changed it. */
export async function removeShown(id: string) {
  if (folderFiles(id) && !hasCopy(id)) await removePlugin(id, true);
  if (!hasCopy(id)) remember(id);
}

let started: Promise<void> | undefined;
/** Runs once in a window, after the settings are read. */
export const startPlugins = () => (started ??= begin());

async function begin() {
  keysFrom((id) => (setting("editor.keymapOverrides") as Record<string, string[]>)[id]);
  // Settings and keys of plugins are in settings.json under their names.
  knowPlugins((name) => items.has(name.split(".")[0]));
  othersFrom((id) => usersOf(id).map(nameOf));
  knownFrom(() => snapshot.map((it) => ({ id: it.id, name: nameOf(it), version: it.manifest?.version ?? "", on: !whyNot(it) })));
  // Before the first look, as a project can open while the folders are read.
  onProjects(() => {
    sync();
    for (const root of tries.keys()) if (!openRoots().includes(root)) void stopTrying(root);
    if (openRoots().some(isPluginsFolder)) {
      void import("../types").then(({ writeTypes }) => writeTypes()).catch(console.error);
      void import("../folder").then(({ fillFolder }) => started!.then(fillFolder)).catch(console.error);
    }
  });
  onSettings(sync);
  // Those of Brisa do not wait for the folders of the others.
  take();
  await reload().catch((error) => {
    localStorage.removeItem(COPIED);
    take();
    throw error;
  });
  // Their settings were read as unknown ones before.
  readAgain();
  await listen("plugins-changed", () => void reload().catch(console.error));
  await watchPlugins();
  let typing: ReturnType<typeof setTimeout> | undefined;
  onBuffer((path) => {
    if (!path.startsWith(`${pluginsFolder()}/`)) return;
    clearTimeout(typing);
    typing = setTimeout(take, 200);
  });
  onEditors(({ root, path, kind }) => {
    if (kind !== "open") return;
    for (const life of lives.values()) {
      const it = items.get(life.item);
      if (life.root === root && !life.wanted && it?.manifest && startsFor(it, root, path)) void want(life);
    }
  });
  // An error in what a plugin left running, such as a timer, goes to its log.
  const caught = (error: unknown) => {
    const stack = error instanceof Error ? error.stack ?? "" : "";
    for (const { running } of lives.values()) if (running?.url && stack.includes(running.url)) return say(running, error), true;
  };
  window.addEventListener("error", (e) => caught(e.error) && e.preventDefault());
  window.addEventListener("unhandledrejection", (e) => caught(e.reason) && e.preventDefault());
  window.addEventListener("brisa:flush", (e) => (e as CustomEvent).detail.quitting && (e as CustomEvent).detail.writes.push(flushStorage()));
}

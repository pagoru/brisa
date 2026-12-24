/**
 * The settings in use: defaults, then the user's settings.json, then this computer's
 * settings.local.json, then `settings` in the project's brisa.json. Changes from the Settings card
 * or from any of the files apply at once.
 */
import { listen } from "@tauri-apps/api/event";
import { useSyncExternalStore } from "react";
import { migrateSettings, readFile, readSettings, watchSettings, writeSettings, writeSettingsSchema } from "../backend";
import { applyAppearance } from "./apply";
import { parse as parseJson } from "jsonc-parser";
import { inUse } from "../plugins/list";
import { migrate, VERSION } from "./migrations";
import { edit, isView, parse, type Problem } from "./parse";
import type { View } from "../views/store";
import type { ActionId } from "../keymap/bindings";
import { defaults, jsonSchema, type Key, type Values } from "./schema";

/** `user` is settings.json; `local` is settings.local.json, which stays on this computer. */
export type Layer = "user" | "local";

export type State = {
  values: Values;
  user: Partial<Values>;
  local: Partial<Values>;
  project: Partial<Values>;
  /** Path of settings.json. */
  path: string;
  localPath: string;
  problems: Problem[];
  localProblems: Problem[];
  projectProblems: Problem[];
  /** The version each file says it has; 0 while it does not exist. */
  version: number;
  localVersion: number;
  /** settings.json is not valid JSON; the card does not write to it until it is fixed. */
  broken: boolean;
  localBroken: boolean;
  /** Reading or writing a file failed. */
  error: string;
};

const TEMPLATES: Record<Layer, string> = {
  user: `{
  // Brisa settings. Saved changes apply at once. See Settings (⌘,) for every option.
  "$schema": "./settings.schema.json",
  "version": ${VERSION}
}
`,
  local: `{
  // Settings for this computer only. They win over settings.json.
  "$schema": "./settings.schema.json",
  "version": ${VERSION}
}
`,
};

let state: State = {
  values: defaults,
  user: {},
  local: {},
  project: {},
  path: "",
  localPath: "",
  problems: [],
  localProblems: [],
  projectProblems: [],
  version: 0,
  localVersion: 0,
  broken: false,
  localBroken: false,
  error: "",
};
/** Each file as last read or written; `null` while it does not exist. */
const texts: Record<Layer, string | null> = { user: null, local: null };
let projectRoot = "";
const listeners = new Set<() => void>();

let last: Key[] = [];
/** The settings that changed when `onSettings` is told. */
export const settingsChanged = () => last;

function set(next: Partial<State>) {
  state = { ...state, ...next };
  const values = inUse({ ...defaults, ...state.user, ...state.local, ...state.project }, defaults);
  const touched = (Object.keys(values) as Key[]).filter((key) => values[key] !== state.values[key]);
  const changed = touched.length > 0;
  if (changed) last = touched;
  if (changed) state = { ...state, values };
  listeners.forEach((listener) => listener());
  if (changed) {
    applyAppearance(state.values);
    window.dispatchEvent(new Event("brisa:settings"));
  }
}

export const getSettings = () => state;
export const setting = <K extends Key>(key: K): Values[K] => state.values[key];

/** Calls `listener` after any setting changes. Returns the function that stops it. */
export function onSettings(listener: () => void) {
  window.addEventListener("brisa:settings", listener);
  return () => window.removeEventListener("brisa:settings", listener);
}

/** The same after any change of the files, also of settings that only plugins know. */
export function onSettingsFiles(listener: () => void) {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

export const useSettings = () =>
  useSyncExternalStore((listener) => (listeners.add(listener), () => void listeners.delete(listener)), getSettings);

function read(layer: Layer, source: string) {
  const { values, problems, broken, version: found } = parse(source);
  const version = texts[layer] === null ? 0 : found;
  // While a file is being typed it is often broken: keep what was in use until it parses again.
  const used = broken && Object.keys(state[layer]).length > 0 ? state[layer] : values;
  set(
    layer === "user"
      ? { user: used, problems, broken, version, error: "" }
      : { local: used, localProblems: problems, localBroken: broken, localVersion: version, error: "" },
  );
}

/** Looks at the files once more, after what counts as a setting changed. */
export function readAgain() {
  for (const layer of ["user", "local"] as const) if (texts[layer] !== null) read(layer, texts[layer]!);
}

let writing = 0;
let queue = Promise.resolve();

async function reload() {
  // Our own writes are already applied; reading between two of them would step back.
  if (writing) return;
  try {
    const found = await readSettings();
    if (writing) return;
    state = { ...state, path: found.user.path, localPath: found.local.path };
    const retry = state.error !== "";
    for (const layer of ["user", "local"] as const) {
      if (found[layer].text === texts[layer] && !retry) continue;
      texts[layer] = found[layer].text;
      read(layer, texts[layer] ?? "");
    }
    set({});
  } catch (e) {
    set({ error: String(e) });
  }
}

function write(layer: Layer, key: Parameters<typeof edit>[1], value: unknown) {
  if (layer === "user" ? state.broken : state.localBroken) return;
  const created = texts[layer] === null;
  // Under an old name the setting would win over the new one written here.
  const content = edit(migrate(texts[layer] ?? TEMPLATES[layer]).text, key, value);
  texts[layer] = content;
  read(layer, content);
  writing++;
  queue = queue
    .then(async () => {
      if (created) await writeSettingsSchema(JSON.stringify(jsonSchema(), null, 2));
      // Only the newest content matters, for instance while a slider moves.
      if (content === texts[layer]) await writeSettings(content, layer === "local");
    })
    .catch((e) => set({ error: String(e) }))
    .finally(() => void writing--);
}

/** False until something is set, on a computer where Brisa is new. */
export const hasSettings = () => texts.user !== null;

/** The file the Settings card writes a setting to. */
export const layerOf = (key: Key): Layer => (key in state.local ? "local" : "user");

/** Sets one setting, or removes it from its file with `undefined`. */
export function update<K extends Key>(key: K, value: Values[K] | undefined) {
  write(layerOf(key), key, value);
}

/** Sets the keys of one action over the keymap's, leaving the other ones as they are. `undefined` goes back to the keymap. */
export const setKeys = (action: ActionId, to: string[] | undefined) =>
  write(layerOf("editor.keymapOverrides"), ["editor.keymapOverrides", action], to);

/** Sets the background colors of one project, by its folder name. `undefined` goes back to those of its name. */
export const setProjectColors = (name: string, colors: string[] | undefined) =>
  write(layerOf("appearance.projectColors"), ["appearance.projectColors", name], colors);

/** Sets a value in settings.json, the file that syncs. */
export const setShared = (key: Key | [Key, string] | `views.${string}`, value: unknown) => write("user", key, value);

const objectOf = (text: string | null): Record<string, unknown> => {
  const found = parseJson(text ?? "", [], { allowTrailingComma: true });
  return found && typeof found === "object" ? found : {};
};
/** The brisa.json of the project whose settings are in use. */
let projectText = "";
/** A setting that a plugin adds: from brisa.json, this computer or settings.json, as those of Brisa. */
export const pluginValue = (key: string): unknown => [(objectOf(projectText).settings ?? {}) as Record<string, unknown>, objectOf(texts.local), objectOf(texts.user)].find((it) => Object.hasOwn(it, key))?.[key];
export const setPluginValue = (key: string, value: unknown) => write(Object.hasOwn(objectOf(texts.local), key) ? "local" : "user", key as Key, value);

/** Keeps a separate value for this computer, or drops it to follow settings.json again. */
export function setLocal(key: Key, on: boolean) {
  write("local", key, on ? (state.user[key] ?? defaults[key]) : undefined);
}

/** Hands over the `views.<id>` entries of settings.json to `keep`, then removes them there. */
export async function takeSharedViews(keep: (views: View[]) => Promise<void>) {
  if (state.broken) return;
  const entries = Object.entries(parseJson(texts.user ?? "", [], { allowTrailingComma: true }) ?? {})
    .filter(([key, value]) => key.startsWith("views.") && isView(value));
  if (!entries.length) return;
  await keep(entries.map(([key, value]) => ({ ...(value as View), id: key.slice("views.".length) })));
  for (const [key] of entries) setShared(key as `views.${string}`, undefined);
}

/** Creates a settings file and the schema if needed, and returns the path to open. */
export async function settingsFile(layer: Layer = "user") {
  await queue;
  await writeSettingsSchema(JSON.stringify(jsonSchema(), null, 2));
  if (texts[layer] === null) {
    texts[layer] = TEMPLATES[layer];
    read(layer, TEMPLATES[layer]);
    await writeSettings(TEMPLATES[layer], layer === "local");
  }
  return layer === "user" ? state.path : state.localPath;
}

async function reloadProject() {
  const root = projectRoot;
  const source = root ? await readFile(`${root}/brisa.json`).catch(() => "") : "";
  if (root !== projectRoot) return;
  projectText = source;
  const parsed = source ? parse(source, "settings") : undefined;
  if (parsed?.broken) return set({ projectProblems: parsed.problems });
  set({ project: parsed?.values ?? {}, projectProblems: parsed?.problems ?? [] });
}

/** The open project, whose brisa.json may override settings. */
export function setSettingsProject(root: string) {
  projectRoot = root;
  void reloadProject();
}

/** Brings both files to this Brisa's version. Until one is rewritten, and if it cannot be, its old names are still read. */
async function migrateFiles() {
  for (const layer of ["user", "local"] as const) {
    const before = texts[layer];
    if (before === null) continue;
    const { text, renamed } = migrate(before);
    if (text === before) continue;
    // Does nothing if the file changed meanwhile, for instance because another window was faster.
    const done = await migrateSettings(before, text, layer === "local", renamed ? state[layer === "user" ? "version" : "localVersion"] : undefined)
      .catch((e) => console.warn(`Could not migrate ${layer} settings: ${e}`));
    if (done) {
      texts[layer] = text;
      read(layer, text);
    }
  }
}

/** Loads the file and follows later edits. Runs before the first render. */
export async function loadSettings() {
  applyAppearance(state.values);
  window.addEventListener("brisa:fs", () => void reloadProject());
  await listen("settings-changed", () => {
    // Also lets an editor showing settings.json pick up the new content.
    window.dispatchEvent(new Event("brisa:fs"));
    void reload();
  });
  await watchSettings().catch((e) => set({ error: String(e) }));
  await reload();
  await migrateFiles();
}

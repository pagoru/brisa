/**
 * The settings in use: defaults, then the user's settings.json, then `settings` in the project's
 * brisa.json. Changes from the Settings card or from either file apply at once.
 */
import { listen } from "@tauri-apps/api/event";
import { useSyncExternalStore } from "react";
import { readFile, readSettings, watchSettings, writeSettings, writeSettingsSchema } from "../backend";
import { applyAppearance } from "./apply";
import { edit, parse, type Problem } from "./parse";
import { defaults, jsonSchema, type Key, type Values } from "./schema";

export type State = {
  values: Values;
  user: Partial<Values>;
  project: Partial<Values>;
  /** Path of settings.json. */
  path: string;
  problems: Problem[];
  projectProblems: Problem[];
  /** settings.json is not valid JSON; the card does not write to it until it is fixed. */
  broken: boolean;
  /** Reading or writing the file failed. */
  error: string;
};

const TEMPLATE = `{
  // Brisa settings. Saved changes apply at once. See Settings (⌘,) for every option.
  "$schema": "./settings.schema.json"
}
`;

let state: State = {
  values: defaults,
  user: {},
  project: {},
  path: "",
  problems: [],
  projectProblems: [],
  broken: false,
  error: "",
};
/** The file as last read or written; `null` while it does not exist. */
let text: string | null = null;
let projectRoot = "";
const listeners = new Set<() => void>();

function set(next: Partial<State>) {
  state = { ...state, ...next };
  const values = { ...defaults, ...state.user, ...state.project };
  const changed = (Object.keys(values) as Key[]).some((key) => values[key] !== state.values[key]);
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

export const useSettings = () =>
  useSyncExternalStore((listener) => (listeners.add(listener), () => void listeners.delete(listener)), getSettings);

function read(source: string) {
  const parsed = parse(source);
  // While a file is being typed it is often broken: keep what was in use until it parses again.
  const keep = parsed.broken && Object.keys(state.user).length > 0;
  set({ user: keep ? state.user : parsed.values, problems: parsed.problems, broken: parsed.broken, error: "" });
}

let writing = 0;
let queue = Promise.resolve();

async function reload() {
  // Our own writes are already applied; reading between two of them would step back.
  if (writing) return;
  try {
    const found = await readSettings();
    if (writing) return;
    state = { ...state, path: found.path };
    if (found.text === text && !state.error) return set({});
    text = found.text;
    read(text ?? "");
  } catch (e) {
    set({ error: String(e) });
  }
}

/** Sets one user setting, or removes it (back to the default) with `undefined`. */
export function update<K extends Key>(key: K, value: Values[K] | undefined) {
  if (state.broken) return;
  const created = text === null;
  text = edit(text ?? TEMPLATE, key, value);
  read(text);
  const content = text;
  writing++;
  queue = queue
    .then(async () => {
      if (created) await writeSettingsSchema(JSON.stringify(jsonSchema(), null, 2));
      // Only the newest content matters, for instance while a slider moves.
      if (content === text) await writeSettings(content);
    })
    .catch((e) => set({ error: String(e) }))
    .finally(() => void writing--);
}

/** Creates the file and its schema if needed, and returns the path to open. */
export async function settingsFile() {
  await queue;
  await writeSettingsSchema(JSON.stringify(jsonSchema(), null, 2));
  if (text === null) {
    text = TEMPLATE;
    await writeSettings(text);
  }
  return state.path;
}

async function reloadProject() {
  const root = projectRoot;
  const source = root ? await readFile(`${root}/brisa.json`).catch(() => "") : "";
  if (root !== projectRoot) return;
  const parsed = source ? parse(source, "settings") : undefined;
  if (parsed?.broken) return set({ projectProblems: parsed.problems });
  set({ project: parsed?.values ?? {}, projectProblems: parsed?.problems ?? [] });
}

/** The open project, whose brisa.json may override settings. */
export function setSettingsProject(root: string) {
  projectRoot = root;
  void reloadProject();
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
}

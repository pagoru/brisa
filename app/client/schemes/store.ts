/** The schemes there are, the one in use, and the files in `schemes/` that hold your own. */
import { listen } from "@tauri-apps/api/event";
import { useSyncExternalStore } from "react";
import { readFile, schemeCreate, schemesRead } from "../backend";
import { onSettings, setting, update } from "../settings/store";
import { readIcls } from "./icls";
import { all, baseProblem, copyText, css, freeId, parseScheme, resolve, THEME, type Scheme, type SchemeFile } from "./scheme";

export type State = { folder: string; files: SchemeFile[]; schemes: Record<string, Scheme>; error: string };
let state: State = { folder: "", files: [], schemes: all([]), error: "" };
const listeners = new Set<() => void>();

const set = (next: Partial<State>) => {
  state = { ...state, ...next };
  listeners.forEach((listener) => listener());
};

export const getSchemes = () => state;
export const useSchemes = () =>
  useSyncExternalStore((listener) => (listeners.add(listener), () => void listeners.delete(listener)), getSchemes);

export const schemePath = (id: string) => `${state.folder}/${id}.json`;

/** The id of a scheme file's path, or nothing for any other file. */
export function schemeId(path: string) {
  if (!state.folder) return;
  const at = path.replaceAll("\\", "/");
  const folder = `${state.folder.replaceAll("\\", "/")}/`;
  const name = at.startsWith(folder) ? at.slice(folder.length) : "";
  return name.endsWith(".json") && !name.includes("/") ? name.slice(0, -".json".length) : undefined;
}

/** Checks the text of a scheme file, also against the other schemes. */
export function check(text: string, id: string): SchemeFile {
  const file = parseScheme(text, id);
  const why = baseProblem(id, { ...state.schemes, [id]: file.scheme });
  if (!why) return file;
  const from = Math.max(0, text.search(/"base"\s*:/));
  return { ...file, problems: [...file.problems, { from, to: from + 6, line: text.slice(0, from).split("\n").length, message: why }] };
}

const sheet = () => {
  const found = document.getElementById("color-scheme");
  if (found) return found;
  const made = Object.assign(document.createElement("style"), { id: "color-scheme" });
  return document.head.appendChild(made);
};

/** With the theme's own colors there is no rule at all: tokens.css stands as it is. */
function apply() {
  const id = setting("editor.colorScheme");
  const scheme = id === THEME ? undefined : resolve(id, state.schemes);
  const text = scheme ? css(scheme) : "";
  if (sheet().textContent !== text) sheet().textContent = text;
}

async function reload() {
  try {
    const { path, files } = await schemesRead();
    const parsed = files.map(({ name, text }) => ({ text, ...parseScheme(text, name.replace(/\.json$/, "")) }));
    state = { ...state, folder: path, schemes: withExtra(all(parsed)) };
    set({ files: parsed.map(({ text, id }) => check(text, id)), error: "" });
  } catch (e) {
    set({ error: String(e) });
  }
  apply();
}

/** The schemes of plugins, by id. Yours with the same id wins. */
let extra: Record<string, unknown> = {};
let extraText = "{}";
export function setSchemes(schemes: Record<string, unknown>) {
  const text = JSON.stringify(schemes);
  if (text === extraText) return;
  [extra, extraText] = [schemes, text];
  set({ schemes: withExtra(all(state.files)) });
  apply();
}
const withExtra = (schemes: Record<string, Scheme>) => ({
  ...Object.fromEntries(Object.entries(extra).map(([id, it]) => [id, parseScheme(JSON.stringify(it), id).scheme])),
  ...schemes,
});

/** Runs after the settings are read and before the first render. */
export async function loadSchemes() {
  onSettings(apply);
  await listen("schemes-changed", () => {
    window.dispatchEvent(new Event("brisa:fs"));
    void reload();
  });
  await reload();
}

/** Writes a new file, uses it and returns its path. */
async function create(name: string, text: string) {
  const id = freeId(name, state.files.map((it) => it.id));
  await schemeCreate(`${id}.json`, text);
  await reload();
  update("editor.colorScheme", id);
  return schemePath(id);
}

/** Starts a scheme of your own from the one in use. */
export function copyScheme() {
  const chosen = setting("editor.colorScheme");
  const id = resolve(chosen, state.schemes) ? chosen : setting("appearance.theme");
  const scheme = resolve(id, state.schemes)!;
  const name = `My ${scheme.name.replace(/^My /, "")}`;
  return create(name, copyText(name, id, scheme));
}

/** Makes one of these files from an IntelliJ `.icls`. */
export async function importScheme(path: string) {
  const { name, base, ...rest } = readIcls(await readFile(path));
  return create(name, `// Imported from an IntelliJ scheme. Saved changes apply at once.\n${JSON.stringify({ name, base, ...rest }, null, 2)}\n`);
}

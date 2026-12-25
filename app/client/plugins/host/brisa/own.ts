import { listen } from "@tauri-apps/api/event";
import type { Secrets, Setting, Settings, State, Storage, Store, Values } from "../../api/brisa";
import { showSettings } from "../../../project";
import { definition, onlyYours } from "../../../settings/schema";
import { isKey } from "../../../settings/parse";
import { getSettings, onSettingsFiles, pluginValue, setPluginValue, update } from "../../../settings/store";
import { changeData, forgetData, readData, readSecret, writeSecret, type DataChange } from "../core";
import { asked, problem } from "../errors";
import { guarded, owned, reportError, settingsPages, settingsPanels } from "../registry";
import { createState, stateOf } from "../state";
import type { Context } from "./context";

/** What is kept is written this long after it changes, all at once. */
const SOON = 200;
type Shelf = { values: Record<string, unknown>; write: (key: string) => void; heard: Set<(key: string) => void> };
/** One for each file, shared by the projects that are open. */
const shelves = new Map<string, Promise<Shelf>>();
const waiting = new Set<() => Promise<void>>();
/** This window, to tell its own changes from those of others. */
const HERE = crypto.randomUUID();
type Changed = DataChange & { plugin: string; name: string; from: string };

function shelf(plugin: string, name: string): Promise<Shelf> {
  const key = `${plugin}/${name}`;
  const open = async (): Promise<Shelf> => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const changed = new Set<string>();
    const it: Shelf = { values: {}, write: () => {}, heard: new Set() };
    // Another window may have the plugin open too. What changed here and is not written yet stays.
    const take = ({ set, remove }: DataChange) => {
      const others = [...Object.keys(set), ...remove].filter((key) => !changed.has(key));
      for (const key of others) {
        if (Object.hasOwn(set, key)) it.values[key] = set[key];
        else delete it.values[key];
      }
      others.forEach((key) => it.heard.forEach((run) => run(key)));
    };
    await listen<Changed>("plugin-data-changed", ({ payload }) => {
      if (payload.plugin === plugin && payload.name === name && payload.from !== HERE) take(payload);
    });
    const text = await readData(plugin, name);
    it.values = { ...(text ? JSON.parse(text) : {}), ...it.values };
    const save = async () => {
      clearTimeout(timer);
      timer = undefined;
      waiting.delete(save);
      const keys = [...changed];
      changed.clear();
      const [here, gone] = [keys.filter((key) => Object.hasOwn(it.values, key)), keys.filter((key) => !Object.hasOwn(it.values, key))];
      await changeData(plugin, name, { set: Object.fromEntries(here.map((key) => [key, it.values[key]])), remove: gone }, HERE);
    };
    it.write = (key) => {
      changed.add(key);
      waiting.add(save);
      timer ??= setTimeout(() => void save().catch(console.error), SOON);
    };
    return it;
  };
  if (!shelves.has(key)) shelves.set(key, open());
  return shelves.get(key)!;
}
/** Deletes what a plugin that is gone kept, with its passwords. */
export async function forgetKept(plugin: string) {
  await flushStorage();
  [...shelves.keys()].filter((key) => key.startsWith(`${plugin}/`)).forEach((key) => shelves.delete(key));
  await forgetData(plugin);
}
/** Before the window closes. */
export const flushStorage = () => Promise.all([...waiting].map((save) => save()));

function storeOf(context: Context, { values, write, heard }: Shelf): Store {
  const tell = (key: string) => heard.forEach((run) => run(key));
  const set = (key: string, value: unknown) => {
    // As it will be read again: what JSON cannot hold must not work only until the next start.
    const text = JSON.stringify(value);
    if (text === undefined) throw problem("failed", `“${key}” holds something that cannot be kept`);
    values[key] = JSON.parse(text);
    write(key);
    tell(key);
  };
  return {
    get: <T,>(key: string) => values[key] as T | undefined,
    set,
    remove: (key) => {
      delete values[key];
      write(key);
      tell(key);
    },
    keys: () => Object.keys(values),
    state: <T,>(key: string, first: T): State<T> => {
      let quiet = false;
      const state = createState<T>(Object.hasOwn(values, key) ? values[key] as T : first, (value) => {
        if (quiet) return;
        quiet = true;
        set(key, value);
        quiet = false;
      });
      const listen = (changed: string) => {
        if (changed !== key || quiet) return;
        quiet = true;
        state.set(Object.hasOwn(values, key) ? values[key] as T : first);
        quiet = false;
      };
      heard.add(listen);
      owned(context.run, () => void heard.delete(listen));
      return state;
    },
  };
}

/** A name for the file of a project: its folder as a number, since a path is no file name. */
async function projectName(root: string) {
  const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(root));
  return `project-${[...new Uint8Array(hash)].slice(0, 8).map((it) => it.toString(16).padStart(2, "0")).join("")}`;
}

/** What syncs is in settings.json, under the name of the plugin. */
const SYNCED = "synced";
const MOST = 100_000;

/** Read before the plugin starts, so that it does not have to wait for what it kept. */
const emptyShelf = (): Shelf => ({ values: {}, write: () => { throw problem("failed", "The panels of Brisa keep nothing here"); }, heard: new Set() });

/** `stored` is false for those that keep nothing here, which then do not wait for the disk. */
export async function createStorage(context: Context, stored = true): Promise<Storage> {
  const { id, root } = context.run;
  const [here, everywhere] = !stored ? [emptyShelf(), emptyShelf()] : await Promise.all([projectName(root).then((name) => shelf(id, name)), shelf(id, "everywhere")]);
  const key = `${id}.${SYNCED}`;
  const synced = { values: { ...(pluginValue(key) as object | undefined) }, heard: new Set<(key: string) => void>() } as Shelf;
  synced.write = () => {
    if (JSON.stringify(synced.values).length > MOST) throw problem("failed", "At most 100 KB can be synced");
    setPluginValue(key, Object.keys(synced.values).length ? synced.values : undefined);
  };
  return { ...storeOf(context, here), everywhere: storeOf(context, everywhere), synced: storeOf(context, synced) };
}

export function createSecrets({ run, need }: Context): Secrets {
  const go = <T,>(work: () => Promise<T>) => (need("secrets"), asked(work()));
  return {
    get: async (name) => (await go(() => readSecret(run.id, name))) ?? undefined,
    set: async (name, value) => go(() => writeSecret(run.id, name, value)),
    remove: async (name) => go(() => writeSecret(run.id, name, null)),
  };
}

/** What a value of settings.json has to be for a setting. */
function fits(setting: Setting, value: unknown) {
  if (setting.type === "switch") return typeof value === "boolean";
  if (setting.type === "number") return typeof value === "number" && value >= (setting.min ?? -Infinity) && value <= (setting.max ?? Infinity);
  if (setting.type === "choice") return typeof value === "string" && Object.hasOwn(setting.options, value);
  if (setting.type === "list") return Array.isArray(value) && value.every((it) => typeof it === "string");
  return typeof value === "string";
}

export function createSettings({ run, need }: Context): Settings {
  const read = (key: string) => (isKey(key) ? getSettings().values[key] : pluginValue(key));
  const ownState = (name: string, it: Setting): State<unknown> => {
    const key = `${run.id}.${name}`;
    if (it.type === "text" && it.secret) {
      const state = createState<unknown>(it.default, (value) => void writeSecret(run.id, name, String(value) || null).catch((error) => reportError(run, error)));
      void readSecret(run.id, name).then((value) => value !== null && state.set(value), (error) => reportError(run, error));
      return state;
    }
    let last: unknown = it.default, text = "";
    return stateOf(() => {
      const found = pluginValue(key);
      const now = found !== undefined && fits(it, found) ? found : it.default;
      const said = JSON.stringify(now);
      if (said !== text) [last, text] = [now, said];
      return last;
    }, onSettingsFiles, (value) => {
      if (!fits(it, value)) throw problem("failed", `“${key}” cannot be ${JSON.stringify(value)}`);
      setPluginValue(key, JSON.stringify(value) === JSON.stringify(it.default) ? undefined : value);
    });
  };
  return {
    add: (settings) => {
      const states = Object.fromEntries(Object.entries(settings).map(([name, it]) => [name, ownState(name, it)]));
      settingsPages.add(run, { settings, states });
      return states as Values<typeof settings>;
    },
    get: <T,>(key: string) => read(key) as T,
    set: async (key, value) => {
      // A setting of Brisa is not the plugin's, whatever the plugin is called.
      if (isKey(key) || !key.startsWith(`${run.id}.`)) need("settings", "write");
      // These name programs that Brisa runs.
      if (isKey(key) && onlyYours(key)) need("run", "any");
      if (!isKey(key)) return setPluginValue(key, value);
      if (typeof value !== typeof definition(key).default) throw problem("failed", `“${key}” cannot be ${JSON.stringify(value)}`);
      update(key, value as never);
    },
    onChange: (key, heard) => owned(run, stateOf(() => JSON.stringify(read(key)), onSettingsFiles).onChange(() => guarded(run, () => heard(read(key))))),
    addPanel: (render, { page } = {}) => settingsPanels.add(run, { page, render }),
    open: (page) => showSettings(page ?? `plugin:${run.id}`),
  };
}

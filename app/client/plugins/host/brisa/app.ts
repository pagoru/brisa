import { open as openDialog, save as saveDialog } from "@tauri-apps/plugin-dialog";
import { applyEdits, modify, parse } from "jsonc-parser";
import { createElement } from "react";
import { openWindow, projectClone, projectCreate, readFile, tempCreate, toolchainPins, writeFile } from "../../../backend";
import { startTask } from "../../../background";
import { ask } from "../../../dialog";
import { folderPath } from "../../../folderPath";
import { changed } from "../../../git/repo";
import { baseName } from "../../../project";
import { recentPaths } from "../../../recent";
import { onSettings, setting, settingsChanged } from "../../../settings/store";
import { isTemp, type Flush } from "../../../temp";
import { onTrust, trusted } from "../../../trust/trust";
import { onTyping, sinceTyped } from "../../../typing";
import type { Asker, Dialogs, Events, EventTypes, Jobs, Plugins, PluginApis, Project, Projects, Time, Toolchain } from "../../api/brisa";
import { byId, plugins } from "../../list";
import { isOn } from "../../store";
import { Pick, Prompt, showDialog, toast } from "../asking";
import { asked, asProblem, problem } from "../errors";
import { through } from "../hooks";
import { openRoots, projectOf } from "../projects";
import { guarded, offers, onRegistry, owned } from "../registry";
import { stateOf } from "../state";
import { onSaved } from "../editor";
import { windowOf, type Context } from "./context";

export function createDialogs({ run }: Context): Dialogs {
  return {
    toast: (text, options) => toast(run, text, options),
    confirm: ({ title, text = "", ok, danger }) => ask(text || title, { title, okLabel: ok, danger, kind: danger ? "warning" : "info" }),
    prompt: (question) => showDialog<string>(run, (close) => createElement(Prompt, { question, close }), question),
    pick: (question) => showDialog(run, (close) => createElement(Pick as typeof Pick<unknown>, { question: question as never, close: close as never }), { ...question, width: 420 }) as never,
    openFile: async ({ title, types, folder = false, many = false } = {}) => {
      const extensions = types?.map((it) => it.replace(/^\*?\./, ""));
      const picked = await asked(openDialog({ title, directory: folder, multiple: many, filters: extensions?.length ? [{ name: "Files", extensions }] : undefined }) as Promise<string | string[] | null>);
      return picked === null ? [] : [picked].flat().map(folderPath);
    },
    saveFile: async ({ title, name } = {}) => (await asked(saveDialog({ title, defaultPath: name }))) ?? undefined,
    show: (render, options) => showDialog(run, render, options),
  };
}

export function createJobs({ run }: Context): Jobs {
  return {
    start: async (title, job) => {
      const stop = new AbortController();
      const off = owned(run, () => stop.abort());
      const task = startTask(title, { cancel: () => stop.abort() });
      try {
        const result = await job({
          progress: (part, text) => task.update({ done: Math.round(Math.min(1, Math.max(0, part)) * 100), total: 100, detail: text }),
          signal: stop.signal,
        });
        task.done();
        return result;
      } catch (error) {
        // Stopping it is no failure to look at.
        if (stop.signal.aborted) task.done();
        else task.fail(asProblem(error).message);
        throw stop.signal.aborted ? problem("cancelled", `${title} was stopped`) : error;
      } finally {
        off();
      }
    },
  };
}

type Listen = (heard: (data: never) => void, root: string) => () => void;
const listen = (name: string, heard: (e: Event) => void) => {
  window.addEventListener(name, heard);
  return () => window.removeEventListener(name, heard);
};
const both = (...offs: (() => void)[]) => () => offs.forEach((off) => off());

/** How each event is heard. */
const EVENTS: { [N in keyof EventTypes]: (heard: (data: EventTypes[N]) => void, root: string) => () => void } = {
  ready: (heard) => {
    const timer = setTimeout(() => heard(undefined), 1000);
    return () => clearTimeout(timer);
  },
  quiet: (heard) => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const off = onTyping((typing) => {
      clearTimeout(timer);
      if (!typing) timer = setTimeout(() => heard(undefined), Math.max(0, 1000 - sinceTyped()));
    });
    return both(off, () => clearTimeout(timer));
  },
  typing: (heard) => onTyping((typing) => typing && heard(undefined)),
  "window.focus": (heard) => both(listen("focus", () => heard(true)), listen("blur", () => heard(false))),
  "project.shown": (heard, root) => windowOf(root).shown.onChange(heard),
  "file.saved": (heard, root) => onSaved((at, path) => at === root && heard({ path })),
  "settings.changed": (heard) => onSettings(() => settingsChanged().forEach((key) => heard({ key }))),
  "theme.changed": (heard) => {
    let last = setting("appearance.theme");
    return onSettings(() => {
      const now = setting("appearance.theme");
      if (now !== last) heard({ id: (last = now) });
    });
  },
  online: (heard) => both(listen("online", () => heard(true)), listen("offline", () => heard(false))),
  quit: (heard) => listen("brisa:flush", (e) => (e as CustomEvent<Flush>).detail.quitting && heard(undefined)),
};

const between = new Set<(root: string, name: string, data: unknown) => void>();

export function createEvents({ run }: Context): Events {
  const { root } = run;
  return {
    on: (name, heard) => {
      if (!Object.hasOwn(EVENTS, name)) throw problem("not-found", `There is no event “${name}”`);
      return owned(run, (EVENTS[name] as Listen)(((data: never) => guarded(run, () => heard(data))) as never, root));
    },
    emit: (name, data) => between.forEach((heard) => heard(root, `${run.id}.${name}`, data)),
    onPlugin: (name, heard) => {
      const mine = (at: string, said: string, data: unknown) => at === root && said === name && void guarded(run, () => heard(data));
      between.add(mine);
      return owned(run, () => void between.delete(mine));
    },
  };
}

export function createTime({ run }: Context): Time {
  return {
    every: (seconds, tick, { hidden = false } = {}) => {
      const timer = setInterval(() => (hidden || projectOf(run.root)?.shown.get()) && guarded(run, tick), Math.max(0.05, seconds) * 1000);
      return owned(run, () => clearInterval(timer));
    },
    after: (seconds, then) => {
      const timer = setTimeout(() => {
        off();
        guarded(run, then);
      }, seconds * 1000);
      const off = owned(run, () => clearTimeout(timer));
      return off;
    },
  };
}

const TOOLS = ["deno", "node", "typescript", "prettier"];

export function createProject({ run, need }: Context): Project {
  const { root } = run;
  const path = `${root}/brisa.json`;
  const text = () => readFile(path).catch(() => "{}\n");
  return {
    name: baseName(root),
    folder: root,
    temporary: isTemp(root),
    shown: windowOf(root).shown,
    config: async <T,>() => {
      const found = parse(await text(), [], { allowTrailingComma: true })?.plugins?.[run.id];
      return found && typeof found === "object" ? found as T : undefined;
    },
    setConfig: async (config) => {
      need("files", "write");
      const before = await text();
      await asked(writeFile(path, applyEdits(before, modify(before, ["plugins", run.id], config, { formattingOptions: { insertSpaces: true, tabSize: 2 } }))));
      changed(root);
    },
    toolchain: async () => {
      // One line: `deno@2.9.6 node@22.11.0`.
      const pins = [...(await asked(toolchainPins(root))).matchAll(/(\w+)@(\S+)/g)].map(([, tool, version]) => [tool, version]);
      return Object.fromEntries(pins.filter(([tool]) => TOOLS.includes(tool))) as Toolchain;
    },
    trusted: stateOf(() => trusted(root), (heard) => owned(run, onTrust(heard))),
  };
}

const nameOf = (folder: string) => ({ name: baseName(folder), folder });
const PARENT = "brisa.cloneParent";

export function createProjects({ run, need }: Context): Projects {
  const say = (name: string, detail: unknown) => void window.dispatchEvent(new CustomEvent(name, { detail }));
  const parentOf = (folder?: string) => {
    const parent = folder ?? localStorage.getItem(PARENT);
    if (!parent) throw problem("failed", "Say the folder where it goes");
    return parent;
  };
  return {
    open: () => (need("projects"), openRoots().map(nameOf)),
    recent: () => (need("projects"), recentPaths().map(nameOf)),
    show: async (folder, { newWindow = false } = {}) => {
      need("projects");
      await through(run.root, "project.open", async (folder) => (newWindow ? asked(openWindow(folder)) : say("brisa:bring-project", folder)), folder);
    },
    close: async (folder) => {
      need("projects");
      await through(run.root, "project.close", async (folder) => say("brisa:close-project", folder), folder);
    },
    create: async ({ name, folder, template = "empty", temporary = false }) => {
      need("projects");
      return asked(temporary ? tempCreate(template) : projectCreate(parentOf(folder), name, template, true));
    },
    clone: async (address, folder) => {
      need("projects");
      const name = address.replace(/\/+$/, "").replace(/\.git$/, "").split(/[/:]/).pop()!;
      return asked(projectClone(address, parentOf(folder), name));
    },
  };
}

export type Known = { id: string; name: string; version: string; on: boolean };
let others: (root: string) => Known[] = () => [];
/** The host tells the plugins that people installed or wrote. */
export const knownFrom = (list: typeof others) => void (others = list);

/** What Brisa's own plugins offer, made for the plugin that asks for it (offers.ts). */
const official = new Map<string, (context: Context) => object>();
export const offerOwn = <N extends keyof PluginApis>(id: N, create: (context: Context) => PluginApis[N]) => void official.set(id, create as never);

const askerOf = ({ run, need }: Context): Asker => ({ id: run.id, need: need as Asker["need"], own: (off) => owned(run, off) });

function offered(context: Context, made: Map<string, object>, id: string): object | undefined {
  const own = official.get(id);
  if (own) {
    if (!isOn(id)) return;
    if (!made.has(id)) made.set(id, own(context));
    return made.get(id);
  }
  const all = offers.in(context.run.root).filter(({ owner }) => owner.id === id);
  if (!all.length) return;
  // The same object for as long as the same is offered.
  const key = `${id} ${all.map((it) => it.key).join()}`;
  if (!made.has(key)) made.set(key, Object.assign({}, ...all.map(({ it }) => (typeof it === "function" ? it(askerOf(context)) : it))));
  return made.get(key);
}

let installer: (id: string) => Promise<boolean> = async () => false;
/** Who asks, and then installs a plugin of the repository. */
export const installWith = (install: typeof installer) => void (installer = install);

export function createPlugins(context: Context, named: string[], version: string): Plugins {
  const { run } = context, made = new Map<string, object>();
  const find = (id: string) => {
    if (!named.includes(id)) throw problem("not-allowed", `“${id}” must be in “requires” or “optional” of plugin.json`);
    return offered(context, made, id);
  };
  return {
    use: (id) => {
      const found = find(id);
      if (!found) throw problem("not-found", isOn(id) || !byId(id) ? `“${id}” offers nothing, or is off` : `${byId(id)!.name} is turned off`);
      return found as never;
    },
    maybe: (id) => find(id) as never,
    offer: (it) => offers.add(run, it),
    list: () => [...plugins.map(({ id, name }) => ({ id, name, version, on: isOn(id) })), ...others(run.root)],
    install: (id) => installer(id),
    onChange: (heard) => {
      let last = "";
      const look = () => {
        const now = JSON.stringify([plugins.filter((it) => isOn(it.id)).map((it) => it.id), others(run.root), offers.in(run.root).map(({ owner }) => owner.id)]);
        if (now === last) return;
        const first = !last;
        last = now;
        if (!first) guarded(run, heard);
      };
      look();
      return owned(run, both(onSettings(look), onRegistry(look)));
    },
  };
}

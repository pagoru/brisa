import type { Editors, Languages, OpenFile, Problems, Search, TextEdit } from "../../api/brisa";
import { buffers } from "../../../editor/buffers";
import { openEditor } from "../../../project";
import { getProblems, onProblems, setPluginProblems } from "../../../problems/store";
import { track } from "../../../background";
import { whenIdle } from "../../../typing";
import { makeFolder, writeBytes, toBase64 } from "../core";
import { showDiff } from "../diffs";
import { fileOf, languageName, onEditors, shortOf } from "../editor";
import { asked, problem } from "../errors";
import { through } from "../hooks";
import * as registry from "../registry";
import { windowOf, type Context } from "./context";
import { plainPath } from "./files";

const { guarded, owned, reportError } = registry;

/** An editor is built when its tab shows, which takes a moment. */
const PATIENCE = 10_000;

const EXTENSIONS: Record<string, string> = { typescript: "ts", javascript: "js", markdown: "md", rust: "rs", python: "py", shell: "sh", yaml: "yml", text: "txt" };

export function createEditors(context: Context, dataFolder: string): Editors {
  const { run } = context, { root } = run;
  const fileAt = (path: string): OpenFile =>
    fileOf(root, path, () => windowOf(root).dock.getPanel(path)?.api.close());
  const mine = () => [...buffers].filter(([, it]) => it.root === root).map(([path]) => path);
  const active = () => {
    const path = windowOf(root).file();
    return path && buffers.has(path) ? fileAt(path) : undefined;
  };
  const waitFor = (path: string) => new Promise<OpenFile>((done, fail) => {
    const look = () => {
      if (!buffers.has(path)) return false;
      off();
      clearTimeout(late);
      done(fileAt(path));
      return true;
    };
    const late = setTimeout(() => (off(), fail(problem("failed", `${shortOf(root, path)} is not shown as text`))), PATIENCE);
    const off = onEditors(() => void look());
    look();
  });
  const open = async (full: string, at: Parameters<Editors["open"]>[1] = {}) => {
    const { dock } = windowOf(root);
    const place = at.select?.from ?? (at.line ? { line: at.line, column: at.column ?? 1 } : undefined);
    const { from, to } = at.select ?? {};
    const length = from && to && from.line === to.line ? to.column - from.column : undefined;
    openEditor(dock, full, place && { line: place.line, column: place.column - 1, length }, at.preview);
    if (at.split) dock.getPanel(full)?.api.updateParameters({ split: true });
    return waitFor(full);
  };
  /** The full path of what a plugin names, inside the project or whole. */
  const fullPath = (path: string) => {
    if (path.startsWith("data:/")) return `${dataFolder}/${plainPath(path.slice("data:/".length))}`;
    if (/^([a-z]:)?[\\/]/i.test(path)) return path;
    const inside = plainPath(path);
    if (!inside) throw problem("not-found", `${path} is outside the project`);
    return `${root}/${inside}`;
  };
  const listen = (kind: "open" | "close" | "active" | "select", heard: (path: string) => void) =>
    owned(run, onEditors((event) => event.root === root && event.kind === kind && guarded(run, () => heard(event.path))));

  return {
    active,
    all: () => mine().map(fileAt),
    open: async (path, at) => {
      const full = fullPath(path);
      let file: OpenFile | undefined;
      await through(root, "editor.open", async () => void (file = await open(full, at)), path, at?.line ? { line: at.line, column: at.column ?? 1 } : undefined);
      if (!file) throw problem("cancelled", `${path} was not opened`);
      return file;
    },
    openText: async (title, text, language = "text") => {
      // A file of the plugin, so that it is an editor like any other.
      const name = title.replace(/[\\/:*?"<>|]+/g, " ").trim() || "text";
      const full = `${dataFolder}/opened/${/\.\w+$/.test(name) ? name : `${name}.${EXTENSIONS[language] ?? language}`}`;
      await asked(makeFolder(`${dataFolder}/opened`));
      await asked(writeBytes(full, toBase64(new TextEncoder().encode(text))));
      return open(full);
    },
    openDiff: async (title, before, after, language = "text") => showDiff(windowOf(root).dock, title, before, after, `a.${EXTENSIONS[language] ?? language}`),
    onOpen: (heard) => listen("open", (path) => heard(fileAt(path))),
    onClose: (heard) => listen("close", (path) => heard(shortOf(root, path))),
    onActive: (heard) => listen("active", () => heard(active())),
    onChange: (heard) => {
      const waiting = new Map<string, { edits: TextEdit[]; timer: ReturnType<typeof setTimeout> }>();
      const off = onEditors(({ root: at, path, kind, edits = [] }) => {
        if (at !== root || kind !== "change") return;
        const before = waiting.get(path);
        clearTimeout(before?.timer);
        const all = [...(before?.edits ?? []), ...edits];
        const timer = setTimeout(() => {
          waiting.delete(path);
          if (buffers.has(path)) guarded(run, () => heard(fileAt(path), all));
        }, 100);
        waiting.set(path, { edits: all, timer });
      });
      return owned(run, () => {
        off();
        waiting.forEach(({ timer }) => clearTimeout(timer));
      });
    },
    onSelect: (heard) => listen("select", (path) => buffers.has(path) && heard(fileAt(path))),
    marks: (marks) => registry.marks.add(run, marks),
    extend: (make, { old = false } = {}) => registry.extensions.add(run, { make, old }),
  };
}

export const forLanguage = (languages: string[], name: string) => languages.includes("*") || languages.includes(name);

export function createLanguages({ run }: Context): Languages {
  return {
    add: (language) => registry.languages.add(run, language),
    of: (path) => {
      const name = languageName(path);
      return name === "text" ? undefined : name;
    },
    formatter: (languages, format) => registry.formatters.add(run, { languages, format }),
    provide: (languages, provider) => registry.providers.add(run, { languages, provider }),
  };
}

export function createProblems({ run }: Context): Problems {
  const { root } = run;
  return {
    check: (languages, check) => registry.checks.add(run, { languages, check }),
    scan: (name, scan) => {
      const stop = new AbortController();
      const key = `${run.id} ${name}`;
      let again = false, going = false;
      const go = async (): Promise<void> => {
        if (going) return void (again = true);
        going = true;
        try {
          await whenIdle();
          const found = await track(name, () => scan(stop.signal), { key: `scan:${root}:${key}` });
          if (!stop.signal.aborted) setPluginProblems(root, key, new Map(Object.entries(found).map(([path, list]) => [`${root}/${path}`, list])), run.id);
        } catch (error) {
          if (!stop.signal.aborted) reportError(run, error);
        } finally {
          going = false;
        }
        if (again && !stop.signal.aborted) {
          again = false;
          return go();
        }
      };
      const listen = (e: Event) => (e as CustomEvent).detail === root && void go();
      setTimeout(() => !stop.signal.aborted && void go());
      window.addEventListener("brisa:fs", listen);
      return owned(run, () => {
        stop.abort();
        window.removeEventListener("brisa:fs", listen);
        setPluginProblems(root, key, new Map(), run.id);
      });
    },
    list: (path) => getProblems(root).filter((it) => path === undefined || it.path === path),
    onChange: (heard) => owned(run, onProblems(() => guarded(run, heard))),
  };
}

export const createSearch = ({ run }: Context): Search => ({
  add: (source) => registry.searchTabs.add(run, source),
  open: ({ tab, text } = {}) => windowOf(run.root).search(tab, text),
});

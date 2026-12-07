/** Editor side of the TypeScript service: errors, hover, completion and go to definition. */
import type { CompletionContext } from "@codemirror/autocomplete";
import { linter, type Diagnostic } from "@codemirror/lint";
import { StateEffect } from "@codemirror/state";
import { EditorView, hoverTooltip, keymap, ViewPlugin, type ViewUpdate } from "@codemirror/view";
import { prepareToolchain, sendTypes, startTypes, stopTypes } from "../backend";
import { completion, type Option } from "./completion";
import { renderInfo, type Info } from "./hover";
import { typeColors, type TypeColor } from "./typeColors";

export type Location = { path: string; line: number; column: number };

export const isTypeScript = (path: string) => /\.([mc]?[tj]s|[tj]sx)$/.test(path);

type Reply = { id: number; result?: any; error?: string };
const waiting = new Map<number, (reply: Reply) => void>();
let nextId = 0;
/** One service per open project, by root. */
const services = new Map<string, Promise<void>>();

/** Config or source files changed on disk: rescan that project's scopes once, then editors check again. */
const timers = new Map<string, number>();
window.addEventListener("brisa:fs", (event) => {
  const root = (event as CustomEvent<string>).detail;
  clearTimeout(timers.get(root));
  const refresh = () => call(root, "refresh").then(() => window.dispatchEvent(new Event("brisa:types")), () => {});
  timers.set(root, window.setTimeout(refresh, 1000));
});

const recheck = StateEffect.define<null>();

export function startTypeScript(root: string) {
  const onLine = (line: string) => {
    const reply: Reply = JSON.parse(line);
    waiting.get(reply.id)?.(reply);
    waiting.delete(reply.id);
  };
  // The service runs on the project's pinned Deno and TypeScript, which may need a download.
  const started: Promise<void> = prepareToolchain(root).then(() => {
    // Not when the project was closed or restarted meanwhile.
    if (services.get(root) === started) return startTypes(root, onLine);
  });
  services.set(root, started);
  return started;
}

export function stopTypeScript(root: string) {
  clearTimeout(timers.get(root));
  services.delete(root);
  return stopTypes(root);
}

async function call<T>(root: string, method: string, params: Record<string, unknown> = {}): Promise<T> {
  const started = services.get(root);
  if (!started) throw new Error("The TypeScript service is not running");
  await started;
  const id = ++nextId;
  const reply = new Promise<Reply>((done) => waiting.set(id, done));
  await sendTypes(root, JSON.stringify({ id, method, path: "", ...params }));
  const { result, error } = await reply;
  if (error) throw new Error(error);
  return result;
}

export const closeTypes = (root: string, path: string) => {
  if (isTypeScript(path)) call(root, "close", { path }).catch(() => {});
};

type Options = { root: string; path: string; onNavigate: (to: Location) => void; onEnvironment: (env: string) => void };

export function typeScript({ root, path, onNavigate, onEnvironment }: Options) {
  const ask = <T>(view: EditorView, method: string, offset?: number) =>
    call<T>(root, method, { path, content: view.state.doc.toString(), offset });

  const rechecked = (update: ViewUpdate) => update.transactions.some((t) => t.effects.some((e) => e.is(recheck)));

  const diagnostics = linter(
    async (view) => {
      type Found = { from: number; to: number; error: boolean; message: string };
      const result = await ask<{ env: string; diagnostics: Found[] }>(view, "diagnostics");
      onEnvironment(result.env);
      const end = view.state.doc.length;
      return result.diagnostics.map<Diagnostic>((d) => ({
        from: Math.min(d.from, end),
        to: Math.min(d.to, end),
        severity: d.error ? "error" : "warning",
        message: d.message,
      }));
    },
    {
      delay: 400,
      needsRefresh: rechecked,
    },
  );

  const refresh = ViewPlugin.define((view) => {
    const changed = () => view.dispatch({ effects: recheck.of(null) });
    window.addEventListener("brisa:types", changed);
    return { destroy: () => window.removeEventListener("brisa:types", changed) };
  });

  const complete = async (context: CompletionContext) => {
    const word = context.matchBefore(/[\w$]*/)!;
    const afterDot = context.matchBefore(/\.[\w$]*/);
    if (!context.explicit && !afterDot && word.from === word.to) return null;
    const content = context.state.doc.toString();
    type Entry = { label: string; kind: string; params?: string; type?: string };
    const entries = await call<Entry[] | null>(root, "complete", { path, content, offset: context.pos });
    if (!entries) return null;
    /** The docs of the selected row, fetched when it is selected. */
    const docs = async (name: string) => {
      const found = await call<Info | null>(root, "completionDetails", { path, content, offset: context.pos, name });
      return found && renderInfo(found);
    };
    return {
      from: word.from,
      options: entries.map((e, i): Option => ({
        label: e.label,
        kind: e.kind,
        detail: e.params,
        returns: e.type,
        // Keeps TypeScript's order among equally good matches.
        boost: -i / 1000,
        info: e.kind === "keyword" ? undefined : () => docs(e.label),
      })),
    };
  };

  const hover = hoverTooltip(async (view, offset) => {
    const info = await ask<Info | null>(view, "hover", offset);
    if (!info) return null;
    return { pos: info.from, end: info.to, above: false, create: () => ({ dom: renderInfo(info) }) };
  });

  const definition = (view: EditorView, offset: number) => {
    ask<Location | null>(view, "definition", offset).then((to) => to && onNavigate(to), () => {});
    return true;
  };

  return [
    diagnostics,
    refresh,
    typeColors((view) => ask<TypeColor[]>(view, "colors"), rechecked),
    completion(complete),
    hover,
    keymap.of([{ key: "Mod-b", run: (view) => definition(view, view.state.selection.main.head) }]),
    EditorView.domEventHandlers({
      mousedown: (event, view) => {
        const offset = event.metaKey ? view.posAtCoords({ x: event.clientX, y: event.clientY }) : null;
        if (offset === null) return false;
        event.preventDefault();
        return definition(view, offset);
      },
    }),
  ];
}

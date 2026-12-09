/** Editor side of the TypeScript service: errors, hover, completion, going to a definition, usages and renames. */
import type { CompletionContext } from "@codemirror/autocomplete";
import { linter, type Diagnostic } from "@codemirror/lint";
import { StateEffect } from "@codemirror/state";
import { EditorView, hoverTooltip, keymap, ViewPlugin, type ViewUpdate } from "@codemirror/view";
import type { Plan, Usages } from "../../core/types/usages.ts";
import { prepareToolchain, sendTypes, startTypes, stopTypes } from "../backend";
import type { MenuItem } from "../git/popups";
import type { Position } from "../project";
import { unsaved } from "./buffers";
import { completion, type Option } from "./completion";
import { renderInfo, type Info } from "./hover";
import { strikeDeprecated } from "./deprecatedStrike";
import { typeColors, type TypeColor } from "./typeColors";
import { K, isMod } from "../keys";

export type Location = { path: string } & Position;

/** What the editor asks its card to show over it. */
export type SymbolPopup =
  | { kind: "menu"; x: number; y: number; items: MenuItem[] }
  /** `found` is unset while searching. */
  | { kind: "usages"; found?: Usages }
  | { kind: "rename"; name: string; plan: Extract<Plan, { edits: unknown }> }
  | { kind: "message"; text: string };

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

export const recheck = StateEffect.define<null>();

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

/** Whether following the name or module at a position would lead somewhere. */
export const resolves = async (root: string, path: string, view: EditorView, offset: number) =>
  !!(await call(root, "definition", { path, content: view.state.doc.toString(), offset }));

export const closeTypes = (root: string, path: string) => {
  if (isTypeScript(path)) call(root, "close", { path }).catch(() => {});
};

type Options = {
  root: string;
  path: string;
  onNavigate: (to: Location) => void;
  onEnvironment: (env: string) => void;
  onSymbol: (popup?: SymbolPopup) => void;
};

/** ⌘ on macOS (Ctrl+click is the right click there), Ctrl elsewhere. */
export const followKey = (event: MouseEvent | KeyboardEvent) => isMod(event);

export function typeScript({ root, path, onNavigate, onEnvironment, onSymbol }: Options) {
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

  /** Only the latest request may show its result. */
  let asked = 0;

  const about = <T>(view: EditorView, method: string, offset: number) =>
    call<T>(root, method, { path, content: view.state.doc.toString(), offset, buffers: unsaved(root) });

  const failed = (e: unknown) => onSymbol({ kind: "message", text: String(e) });

  /** A single usage is gone to at once, unless `list` asks to see it listed. */
  const findUsages = (view: EditorView, offset: number, list: boolean) => {
    const turn = ++asked;
    // Quick answers show no waiting popup first.
    const waiting = setTimeout(() => turn === asked && onSymbol({ kind: "usages" }), 250);
    about<Usages | null>(view, "usages", offset).then((found) => {
      clearTimeout(waiting);
      if (turn !== asked || !found) return;
      const [only, more] = found.usages;
      if (list || !only || more) return onSymbol({ kind: "usages", found });
      onSymbol();
      onNavigate(only);
    }, (e) => {
      clearTimeout(waiting);
      failed(e);
    });
    return true;
  };

  const rename = (view: EditorView, offset: number) => {
    const turn = ++asked;
    about<Plan>(view, "rename", offset).then((plan) => {
      if (turn !== asked) return;
      onSymbol("error" in plan ? { kind: "message", text: plan.error } : { kind: "rename", name: plan.name, plan });
    }, failed);
    return true;
  };

  /** From a usage to the definition; from the definition to its usages. */
  const follow = (view: EditorView, offset: number) => {
    ask<Location | { declaration: true } | null>(view, "definition", offset).then((to) => {
      if (!to) return;
      if ("declaration" in to) findUsages(view, offset, false);
      else onNavigate(to);
    }, () => {});
    return true;
  };

  const menu = (event: MouseEvent, view: EditorView) => {
    const offset = view.posAtCoords({ x: event.clientX, y: event.clientY });
    const word = offset === null ? null : view.state.wordAt(offset);
    // Anywhere else keeps the system's menu.
    if (offset === null || !word || /^\d/.test(view.state.sliceDoc(word.from, word.to))) return false;
    event.preventDefault();
    const { main } = view.state.selection;
    if (offset < main.from || offset > main.to) view.dispatch({ selection: { anchor: word.from, head: word.to } });
    const selected = () => view.state.sliceDoc(view.state.selection.main.from, view.state.selection.main.to);
    const replace = (text: string) => view.dispatch(view.state.replaceSelection(text), { userEvent: "input" });
    const act = (run: () => unknown) => () => {
      view.focus();
      run();
    };
    onSymbol({
      kind: "menu",
      x: event.clientX,
      y: event.clientY,
      items: [
        { label: "Go to Definition", hint: K("⌘B"), run: act(() => follow(view, word.from)) },
        { label: "Find Usages", hint: K("⌥F7"), run: act(() => findUsages(view, word.from, true)) },
        { label: "Rename Symbol…", hint: K("⇧F6"), run: act(() => rename(view, word.from)) },
        "separator",
        {
          label: "Cut",
          hint: K("⌘X"),
          run: act(() => navigator.clipboard.writeText(selected()).then(() => replace(""), failed)),
        },
        { label: "Copy", hint: K("⌘C"), run: act(() => navigator.clipboard.writeText(selected()).catch(failed)) },
        { label: "Paste", hint: K("⌘V"), run: act(() => navigator.clipboard.readText().then(replace, () => {})) },
      ],
    });
    return true;
  };

  const head = (view: EditorView) => view.state.selection.main.head;

  return [
    diagnostics,
    refresh,
    typeColors((view) => ask<TypeColor[]>(view, "colors"), rechecked),
    completion(complete),
    hover,
    keymap.of([
      { key: "Mod-b", run: (view) => follow(view, head(view)) },
      { key: "Alt-F7", run: (view) => findUsages(view, head(view), true) },
      { key: "Shift-F6", run: (view) => rename(view, head(view)) },
    ]),
    EditorView.domEventHandlers({
      mousedown: (event, view) => {
        const offset = event.button === 0 && followKey(event)
          ? view.posAtCoords({ x: event.clientX, y: event.clientY })
          : null;
        if (offset === null) return false;
        event.preventDefault();
        return follow(view, offset);
      },
      contextmenu: menu,
    }),
  ];
}

/** A line through names whose declaration says `@deprecated`; the setup adds it while the setting is on. */
export const deprecatedStrike = ({ root, path }: Pick<Options, "root" | "path">) =>
  strikeDeprecated(
    (view) => call<{ from: number; to: number }[]>(root, "deprecated", { path, content: view.state.doc.toString() }),
    (update) => update.transactions.some((t) => t.effects.some((e) => e.is(recheck))),
  );

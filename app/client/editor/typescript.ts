/** Editor side of the TypeScript service: errors, hover, completion, going to a definition, usages and renames. */
import type { CompletionContext } from "@codemirror/autocomplete";
import { ensureSyntaxTree } from "@codemirror/language";
import { linter, setDiagnostics, type Diagnostic } from "@codemirror/lint";
import { StateEffect } from "@codemirror/state";
import { closeHoverTooltips, EditorView, hoverTooltip, ViewPlugin, type ViewUpdate } from "@codemirror/view";
import { editorActions } from "./actions";
import type { Answer } from "../../core/types/classTypes.ts";
import type { Plan, Usages } from "../../core/types/usages.ts";
import { prepareToolchain, sendTypes, startTypes, stopTypes } from "../backend";
import type { MenuItem } from "../git/popups";
import type { Position } from "../project";
import { buffers, unsaved } from "./buffers";
import { classSource } from "./classNames";
import { cssInfo } from "./classInfo";
import { inClassString } from "./classContext";
import { componentAttribute } from "./jsxAttribute";
import { completion, type Option } from "./completion";
import { dismissHovers } from "./hoverGuard";
import { renderInfo, type Info } from "./hover";
import { strikeDeprecated } from "./deprecatedStrike";
import { dim, unusedDim, unusedRanges } from "./unusedDim";
import { startTask } from "../background";
import { jsonFiles } from "./jsonScan";
import { clearProblems, keepOnly, setFile, setFiles, type Problem } from "../problems/store";
import { checkOrder, staleFiles } from "../problems/cache";
import { adoptFingerprint, clearSaved, countHits, dropCache, flush, forget, loadCache, remember } from "../problems/persist";
import { typeColors, type TypeColor } from "./typeColors";
import { K, isMod } from "../keys";
import { symbolMarks } from "./symbolMarks";
import { record } from "../latency";
import { isTyping, whenIdle } from "../typing";
import { shortcut } from "../keymap";

export type Location = { path: string } & Position;

/** What the editor asks its card to show over it. */
export type SymbolPopup =
  | { kind: "menu"; x: number; y: number; items: MenuItem[] }
  /** `found` is unset while searching. */
  | { kind: "usages"; found?: Usages }
  | { kind: "rename"; name: string; plan: Extract<Plan, { edits: unknown }>; x: number; y: number }
  | { kind: "message"; text: string };

export const isTypeScript = (path: string) => /\.([mc]?[tj]s|[tj]sx)$/.test(path);

type Reply = { id: number; result?: any; error?: string };
const waiting = new Map<number, (reply: Reply) => void>();
let nextId = 0;
/** One service per open project, by root. */
const services = new Map<string, Promise<void>>();

/** Config or source files changed on disk: rescan that project's scopes once, then editors check again. */
const timers = new Map<string, number>();
/** When each project was last rescanned: a busy folder (installs, builds) must not keep the scan running. */
const rescanned = new Map<string, number>();
const RESCAN_EVERY = 45_000;
window.addEventListener("brisa:fs", (event) => {
  const root = (event as CustomEvent<string>).detail;
  clearTimeout(timers.get(root));
  const refresh = () => {
    rescanned.set(root, Date.now());
    return call(root, "refresh").then(() => {
      window.dispatchEvent(new Event("brisa:types"));
      scanLater(root, 2000);
    }, () => {});
  };
  const wait = Math.max(1500, RESCAN_EVERY - (Date.now() - (rescanned.get(root) ?? 0)));
  timers.set(root, window.setTimeout(refresh, wait));
});

/** When each project last had an editor check, so the background scan waits while someone types. */
const typed = new Map<string, number>();

type Scan = { stop: () => void };
const scans = new Map<string, Scan & { timer: number }>();
const pause = (ms: number) => new Promise((done) => setTimeout(done, ms));

/** Checks every source file of the project, one at a time, leaving the service free while someone types. */
function scanLater(root: string, delay: number) {
  scans.get(root)?.stop();
  let stopped = false;
  const run = async () => {
    const task = startTask("Checking problems", { key: `scan:${root}`, cancel: () => (stopped = true) });
    try {
      const all = await call<string[]>(root, "sources");
      const { fingerprint, files: stamps } = await call<{ fingerprint: string; files: Record<string, string> }>(root, "stamps");
      if (stopped) return;
      // Only what changed since the last check, and what imports it: the rest keeps its cached problems.
      const cache = adoptFingerprint(root, fingerprint);
      forget(root, new Set(all));
      const open = new Set(Object.keys(unsaved(root)));
      const order = checkOrder(all, cache, staleFiles(cache, fingerprint, stamps), open);
      countHits(all.length - order.length);
      let checked = 0;
      for (const file of order) {
        // Never in the way of typing: not while keys are pressed, and not right after an editor check.
        while (!stopped && (isTyping() || Date.now() - (typed.get(root) ?? 0) < 3000)) await pause(isTyping() ? 300 : 700);
        if (stopped) return;
        task.update({ done: checked++, total: order.length, detail: file.slice(root.length + 1) });
        if (open.has(file) && buffers.has(file)) continue;
        try {
          const { diagnostics, deps } = await call<{ diagnostics: Problem[]; deps: Record<string, string> }>(root, "problems", { path: file });
          if (stopped) return;
          setFile(root, file, diagnostics);
          remember(root, file, { stamp: stamps[file] ?? "", deps, problems: diagnostics });
        } catch {
          // A file that cannot be checked has no problems to show.
        }
        await pause(120);
      }
      // JSON files are checked here, not by the type service.
      const json = stopped ? [] : await jsonFiles(root, open, () => stopped, pause);
      if (!stopped) keepOnly(root, new Set([...all, ...json]));
      // Last, so searching for usages finds the whole project loaded.
      if (!stopped) await call(root, "index");
    } catch {
      // The service stopped meanwhile.
    } finally {
      task.done();
    }
  };
  const timer = window.setTimeout(run, delay);
  scans.set(root, { timer, stop: () => ((stopped = true), clearTimeout(timer)) });
}

/** Settings > Editor > Clear problems cache: forgets what is saved, and checks every open project again. */
export async function clearProblemsCache() {
  const freed = await clearSaved();
  for (const root of services.keys()) scanLater(root, 0);
  return freed;
}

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
    if (services.get(root) !== started) return;
    // Two processes: the editor never waits behind a check of another file, and the scan runs at low priority.
    return Promise.all([startTypes(root, onLine), startTypes(root, onLine, true)]).then(() => {});
  });
  services.set(root, started);
  // The problems of the last run show at once; the scan then replaces what changed.
  loadCache(root).then((cache) => {
    if (!cache || services.get(root) !== started) return;
    setFiles(root, new Map(Object.entries(cache.files).map(([file, entry]) => [file, entry.problems])));
  });
  started.then(() => scanLater(root, 1500), () => {});
  return started;
}

export function stopTypeScript(root: string) {
  clearTimeout(timers.get(root));
  scans.get(root)?.stop();
  scans.delete(root);
  clearProblems(root);
  flush(root).finally(() => dropCache(root));
  services.delete(root);
  return stopTypes(root);
}

/** Whole-project work for the low-priority service. Everything else answers the editor. */
const BACKGROUND = new Set(["sources", "stamps", "problems"]);

async function call<T>(root: string, method: string, params: Record<string, unknown> = {}): Promise<T> {
  const started = services.get(root);
  if (!started) throw new Error("The TypeScript service is not running");
  await started;
  const id = ++nextId;
  const reply = new Promise<Reply>((done) => waiting.set(id, done));
  const began = performance.now();
  const line = JSON.stringify({ id, method, path: "", ...params });
  if (method === "refresh") {
    // Both services rescan the project; the editor's answer is the one that counts.
    const other = ++nextId;
    waiting.set(other, () => {});
    await sendTypes(root, JSON.stringify({ id: other, method, path: "" }), true);
  }
  await sendTypes(root, line, BACKGROUND.has(method));
  const { result, error } = await reply;
  if (error === CANCELLED) throw new Cancelled();
  record(method, performance.now() - began);
  if (error) throw new Error(error);
  return result;
}

/** The service dropped the request because a newer one for the same file replaced it. */
const CANCELLED = "cancelled";
class Cancelled extends Error {
  constructor() {
    super(CANCELLED);
  }
}
const nothing = () => null;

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

/** Inserts `name={}` (or `name=""` for text and numbers) and puts the cursor between the brackets. */
const braces = (name: string, quoted = false) => (view: EditorView, _: unknown, from: number, to: number) =>
  view.dispatch({
    changes: { from, to, insert: quoted ? `${name}=""` : `${name}={}` },
    selection: { anchor: from + name.length + 2 },
    userEvent: "input.complete",
  });

/** Types that are written as plain text in markup. */
const textual = (type?: string) => !!type && /^(string|number)( \| undefined)?$/.test(type);

export function typeScript({ root, path, onNavigate, onEnvironment, onSymbol }: Options) {
  const ask = <T>(view: EditorView, method: string, offset?: number) =>
    call<T>(root, method, { path, content: view.state.doc.toString(), offset });

  const rechecked = (update: ViewUpdate) => update.transactions.some((t) => t.effects.some((e) => e.is(recheck)));

  type Found = { from: number; to: number; error: boolean; message: string; code?: number };
  const shown = (found: Found[], end: number) =>
    found.map<Diagnostic>((d) => ({
      from: Math.min(d.from, end),
      to: Math.min(d.to, end),
      severity: d.error ? "error" : "warning",
      message: d.message,
    }));

  const diagnostics = linter(
    async (view) => {
      typed.set(root, Date.now());
      // Parse errors first, as they are cheap. The type check follows once typing has paused.
      const asked = view.state.doc;
      const early = await ask<{ diagnostics: Found[] }>(view, "syntax").catch(nothing);
      if (early && view.state.doc === asked) {
        view.dispatch(setDiagnostics(view.state, shown(early.diagnostics, asked.length)));
      }
      await whenIdle();
      const result = await ask<{ env: string; diagnostics: Found[] }>(view, "diagnostics");
      onEnvironment(result.env);
      const end = view.state.doc.length;
      const doc = view.state.doc;
      view.dispatch({ effects: dim.of(unusedRanges(result.diagnostics, end)) });
      setFile(root, path, result.diagnostics.map((d) => {
        const line = doc.lineAt(Math.min(d.from, end));
        return { ...d, line: line.number, column: Math.min(d.from, end) - line.from };
      }));
      return shown(result.diagnostics, end);
    },
    {
      delay: 500,
      needsRefresh: rechecked,
    },
  );

  const refresh = ViewPlugin.define((view) => {
    const changed = () => view.dispatch({ effects: recheck.of(null) });
    window.addEventListener("brisa:types", changed);
    return { destroy: () => window.removeEventListener("brisa:types", changed) };
  });

  /** Class names inside `className` and class helpers; Tailwind and the project's stylesheets. */
  const classNames = classSource(
    (known) => call<Answer>(root, "classes", { path, known }),
    (name, sheet) => call<string | null>(root, "classCss", { path, name, sheet }).then(cssInfo, nothing),
  );

  /** Takes the name, then adds its import: to the file's import of that library, or on a new line after the last one. */
  const importing = (name: string, source: string) => (view: EditorView, _: unknown, from: number, to: number) => {
    view.dispatch({
      changes: { from, to, insert: name },
      selection: { anchor: from + name.length },
      userEvent: "input.complete",
    });
    const content = view.state.doc.toString();
    call<{ from: number; to: number; insert: string }[] | null>(root, "importEdit", {
      path,
      content,
      offset: from + name.length,
      name,
      source,
    }).then((edits) => {
      // Typing on in the meantime would move what the edit points at.
      if (edits && view.state.doc.toString() === content) view.dispatch({ changes: edits, userEvent: "input.complete" });
    }, nothing);
  };

  const complete = async (context: CompletionContext) => {
    const tree = ensureSyntaxTree(context.state, context.pos, 50);
    if (tree && inClassString(tree, context.state.doc.toString(), context.pos)) return classNames(context);
    const word = context.matchBefore(/[\w$]*/)!;
    const afterDot = context.matchBefore(/\.[\w$]*/);
    if (!context.explicit && !afterDot && word.from === word.to) return null;
    const content = context.state.doc.toString();
    // An attribute of a tag takes an expression: `key={}`, with the cursor between the braces.
    const prop = !!tree && componentAttribute(tree, content, context.pos) && content[word.to] !== "=";
    type Entry = { label: string; kind: string; params?: string; type?: string; source?: string };
    // Plain elements report their attributes as "JSX attribute", components as properties. Flags stay bare.
    const withValue = (e: Entry) => prop && (e.kind === "property" || e.kind === "JSX attribute") && !/^boolean( \| undefined)?$/.test(e.type ?? "");
    // A newer keystroke replaces this request in the service, which then answers "cancelled".
    const entries = await call<Entry[] | null>(root, "complete", { path, content, offset: context.pos, imports: context.explicit }).catch(nothing);
    if (!entries || context.aborted) return null;
    /** The docs of the selected row, fetched when it is selected. */
    const docs = async (name: string, source?: string) => {
      const found = await call<Info | null>(root, "completionDetails", { path, content, offset: context.pos, name, source });
      return found && renderInfo(found);
    };
    return {
      from: word.from,
      options: entries.map((e, i): Option => ({
        label: e.label,
        kind: e.kind,
        detail: e.params,
        returns: e.source ?? e.type,
        module: e.source,
        // Keeps TypeScript's order among equally good matches.
        boost: -i / 1000,
        info: e.kind === "keyword" ? undefined : () => docs(e.label, e.source),
        // Booleans stay bare (`disabled`), like other flags.
        apply: e.source ? importing(e.label, e.source) : withValue(e) ? braces(e.label, textual(e.type)) : undefined,
        attribute: withValue(e),
      })),
    };
  };

  const hover = hoverTooltip(async (view, offset) => {
    const info = await ask<Info | null>(view, "hover", offset).catch(nothing);
    if (!info) return null;
    return { pos: info.from, end: info.to, above: false, create: () => ({ dom: renderInfo(info) }) };
  });

  /** A jump to another file changes the document under the hover, with no mouse move to dismiss it. */
  const dismissHover = ViewPlugin.define((view) => ({
    update: (u: ViewUpdate) => {
      if (u.docChanged) view.dispatch({ effects: closeHoverTooltips });
    },
  }));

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
      if ("error" in plan) return onSymbol({ kind: "message", text: plan.error });
      // Inline: the field opens right at the name.
      const start = view.state.wordAt(offset)?.from ?? offset;
      const box = view.coordsAtPos(start);
      onSymbol({ kind: "rename", name: plan.name, plan, x: box?.left ?? 80, y: box?.bottom ?? 80 });
    }, failed);
    return true;
  };

  /** From a usage to the definition; from the definition to its usages. */
  const follow = (view: EditorView, offset: number) => {
    ask<Location | { declaration: true } | null>(view, "definition", offset).then((to) => {
      if (!to) return;
      dismissHovers();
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
        { label: "Go to Definition", hint: shortcut("GotoDeclaration"), run: act(() => follow(view, word.from)) },
        { label: "Find Usages", hint: shortcut("FindUsages"), run: act(() => findUsages(view, word.from, true)) },
        { label: "Rename Symbol…", hint: shortcut("RenameElement"), run: act(() => rename(view, word.from)) },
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
    unusedDim,
    refresh,
    symbolMarks((view, offset) => ask<{ from: number; to: number }[] | null>(view, "highlights", offset)),
    typeColors((view) => ask<TypeColor[]>(view, "colors"), rechecked),
    completion(complete),
    hover,
    dismissHover,
    editorActions.of({
      GotoDeclaration: (view) => follow(view, head(view)),
      FindUsages: (view) => findUsages(view, head(view), true),
      RenameElement: (view) => rename(view, head(view)),
    }),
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

/** The signature and docs of a component named by a tag, for the popup over it. */
export const componentInfo = ({ root, path }: Pick<Options, "root" | "path">) => (view: EditorView, offset: number) =>
  call<Info | null>(root, "hover", { path, content: view.state.doc.toString(), offset }).catch(() => null);

/** A line through names whose declaration says `@deprecated`; the setup adds it while the setting is on. */
export const deprecatedStrike = ({ root, path }: Pick<Options, "root" | "path">) =>
  strikeDeprecated(
    (view) => call<{ from: number; to: number }[]>(root, "deprecated", { path, content: view.state.doc.toString() }),
    (update) => update.transactions.some((t) => t.effects.some((e) => e.is(recheck))),
  );

/** Editor side of the TypeScript service: errors, hover, completion, going to a definition, usages and renames. */
import type { CompletionContext } from "@codemirror/autocomplete";
import { ensureSyntaxTree } from "@codemirror/language";
import { linter, setDiagnostics, type Action, type Diagnostic } from "@codemirror/lint";
import { StateEffect, StateField } from "@codemirror/state";
import { closeHoverTooltips, EditorView, hasHoverTooltips, hoverTooltip, ViewPlugin, type ViewUpdate } from "@codemirror/view";
import type { Answer } from "../../core/types/classTypes.ts";
import type { Copied, TextEdit } from "../../core/types/pasteTypes.ts";
import type { PathsAnswer } from "../../core/types/pathTypes.ts";
import type { Plan, Usages } from "../../core/types/usages.ts";
import { prepareToolchain, sendTypes, startTypes, stopTypes } from "../backend";
import { isAsked, isGitOnly } from "../git/repo";
import type { MenuItem } from "../git/popups";
import type { Position } from "../project";
import { buffers, unsaved } from "./buffers";
import { classSource } from "./classNames";
import { cssInfo } from "./classInfo";
import { inClassString, nearString } from "./classContext";
import { componentAttribute } from "./jsxAttribute";
import { pasteImport } from "./pasteImport";
import { completion, type Option } from "./completion";
import { installFix, missingSource } from "./missing";
import { registrySources } from "./registry";
import { registryStatus } from "./registryStatus";
import { inHtmlClass } from "./html";
import { specifierAt, specifierSource } from "./specifiers";
import { renderInfo, type Info } from "./hover";
import { lintAt, lintCard, quietLintTooltip } from "./lintHover";
import { signatureHelp, type Signature } from "./signature";
import { strikeDeprecated } from "./deprecatedStrike";
import { dim, unusedDim, unusedRanges } from "./unusedDim";
import { startTask } from "../background";
import { jsonFiles } from "./jsonScan";
import { isOn, onPlugin } from "../plugins/store";
import { clearProblems, keepOnly, setFile, setFiles, type Problem } from "../problems/store";
import { checkOrder, staleFiles } from "../problems/cache";
import { adoptFingerprint, clearSaved, countHits, dropCache, flush, forget, loadCache, remember } from "../problems/persist";
import { addCatch } from "./tryCatch";
import { typeColors, type TypeColor } from "./typeColors";
import { isMod } from "../keys";
import { setting } from "../settings/store";
import { symbolMarks } from "./symbolMarks";
import { record } from "../latency";
import { isTyping, sinceTyped, whenIdle } from "../typing";
import { servedFiles } from "../lsp/session";
import { symbolActions } from "./symbolActions";

/** Inside the cache where Brisa keeps the types of remote modules. */
const isTypeCache = (source: string) => /\.brisa\/types\/remote\//.test(source);

/** A module path as people say it: no leading `../`, and a package name for what sits in `node_modules`. */
/** Whether an auto-import source is a file of the project, not a package: `./a.ts`, `../x`, or a path outside node_modules. */
export const isProjectFile = (source: string) => !/node_modules\//.test(source) && /^(\.{1,2}\/|\/|[A-Za-z]:[\\/])/.test(source);

export function readable(source: string): string {
  const modules = source.match(/node_modules\/((?:@[^/]+\/)?[^/]+)/);
  if (modules) return modules[1];
  return source.replace(/^(\.\.\/)+/, "").replace(/^\.\//, "");
}

export type Location = { path: string } & Position;

/** What the editor asks its card to show over it. */
export type SymbolPopup =
  | { kind: "menu"; x: number; y: number; items: MenuItem[] }
  /** `found` is unset while searching. */
  | { kind: "usages"; found?: Usages; title?: string }
  | { kind: "rename"; name: string; plan: Extract<Plan, { edits: unknown }>; x: number; y: number; isName?: (name: string) => boolean }
  | { kind: "message"; text: string };

export const isTypeScript = (path: string) => /\.([mc]?[tj]s|[tj]sx)$/.test(path);

type Reply = { id: number; result?: any; error?: string };
const waiting = new Map<number, (reply: Reply) => void>();
let nextId = 0;
/** One service per open project, by root. */
const services = new Map<string, Promise<void>>();
/** The open projects, also while the TypeScript plugin is off. */
const projects = new Set<string>();

/** Config or source files changed on disk: rescan that project's scopes once, then editors check again. */
const timers = new Map<string, number>();
/** When each project was last rescanned: a busy folder (installs, builds) must not keep the scan running. */
const rescanned = new Map<string, number>();
const RESCAN_EVERY = 45_000;
window.addEventListener("brisa:fs", (event) => {
  // A fetch or a status refresh changes no source: no new scan (it used to loop with the auto fetch).
  if (isGitOnly(event)) return;
  const root = (event as CustomEvent<string>).detail;
  clearTimeout(timers.get(root));
  const refresh = () => {
    rescanned.set(root, Date.now());
    return call(root, "refresh").then(() => {
      window.dispatchEvent(new Event("brisa:types"));
      // Only after a rest from saving (each save restarts the wait), so it never runs in the middle of work.
      const rest = Number(setting("problems.scanDelay")) * 1000;
      if (rest > 0) scanLater(root, rest);
    }, () => {});
  };
  const wait = isAsked(event) ? 0 : Math.max(1500, RESCAN_EVERY - (Date.now() - (rescanned.get(root) ?? 0)));
  timers.set(root, window.setTimeout(refresh, wait));
});

/** A package was added to a config (`brisa:prepare-types`): the type service reads the config and fetches its types at once, then editors check again. */
window.addEventListener("brisa:prepare-types", (event) => {
  const { root, path, spec } = (event as CustomEvent<{ root: string; path: string; spec: string }>).detail;
  clearTimeout(timers.get(root));
  rescanned.set(root, Date.now());
  call(root, "prepare", { path, name: spec }).then(() => window.dispatchEvent(new Event("brisa:types")), () => {});
});

/** When each project last had an editor check, so the background scan waits while someone types. */
const typed = new Map<string, number>();

type Scan = { stop: () => void };
const scans = new Map<string, Scan & { timer: number }>();
/** How long nothing is typed before the project is indexed. */
const INDEX_REST_MS = 20_000;
/** The scan checks a file only after this long without a key press or an editor check: one file can take a second or more, and a key must not wait behind it. */
const QUIET_MS = 10_000;
const pause = (ms: number) => new Promise((done) => setTimeout(done, ms));

/** Checks every source file of the project, one at a time, leaving the service free while someone types. */
function scanLater(root: string, delay: number) {
  scans.get(root)?.stop();
  let stopped = false;
  const run = async () => {
    // Without the Problems plugin only open files are checked, by their editors.
    if (!isOn("problems")) return;
    // Shown only when something needs checking: a scan with nothing stale used to flood the task list.
    let shown: ReturnType<typeof startTask> | undefined;
    const task = {
      update: (info: Parameters<ReturnType<typeof startTask>["update"]>[0]) => shown?.update(info),
      done: () => shown?.done(),
    };
    try {
      const includeIgnored = !!setting("problems.includeIgnored");
      const all = await call<string[]>(root, "sources", { includeIgnored });
      const { fingerprint, files: stamps } = await call<{ fingerprint: string; files: Record<string, string> }>(root, "stamps", { includeIgnored });
      if (stopped) return;
      // Only what changed since the last check, and what imports it: the rest keeps its cached problems.
      const cache = adoptFingerprint(root, fingerprint);
      forget(root, new Set(all));
      const open = new Set(Object.keys(unsaved(root)));
      // Unsaved files held by an editor report their own problems and are never cached: left in the list they would
      // be "checked" again by every scan, the same file each time.
      const order = checkOrder(all, cache, staleFiles(cache, fingerprint, stamps), open).filter((f) => !(open.has(f) && buffers.has(f)));
      countHits(all.length - order.length);
      if (order.length) shown = startTask("Checking problems", { key: `scan:${root}`, quiet: true, cancel: () => (stopped = true) });
      let checked = 0;
      for (const file of order) {
        // Never in the way of typing: not while keys are pressed, and not right after an editor check.
        while (!stopped && (isTyping() || Date.now() - (typed.get(root) ?? 0) < QUIET_MS || sinceTyped() < QUIET_MS)) await pause(isTyping() ? 300 : 700);
        if (stopped) return;
        task.update({ done: checked++, total: order.length, detail: file.slice(root.length + 1) });
        try {
          const { diagnostics, deps } = await call<{ diagnostics: Problem[]; deps: Record<string, string> }>(root, "problems", { path: file });
          if (stopped) return;
          setFile(root, file, allowed(diagnostics));
          remember(root, file, { stamp: stamps[file] ?? "", deps, problems: diagnostics });
        } catch {
          // A file that cannot be checked has no problems to show.
        }
        await pause(120);
      }
      // JSON files are checked here, not by the type service.
      const json = stopped ? [] : await jsonFiles(root, open, () => stopped, pause);
      if (!stopped) keepOnly(root, new Set([...all, ...json, ...servedFiles(root)]));
      // Last, so searching for usages finds the whole project loaded. Building a program cannot be interrupted, and
      // the editor's service is the one that does it: so only after a long rest, never between keystrokes.
      while (!stopped && (isTyping() || Date.now() - (typed.get(root) ?? 0) < INDEX_REST_MS)) await pause(2000);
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

onPlugin("problems", (on) => {
  for (const root of [...scans.keys()]) on ? scanLater(root, 0) : scans.get(root)?.stop();
});

/** Settings > Background tasks > Clear problems cache: forgets what is saved, and checks every open project again. */
export async function clearProblemsCache() {
  const freed = await clearSaved();
  for (const root of services.keys()) scanLater(root, 0);
  return freed;
}

export const recheck = StateEffect.define<null>();

/** Where else a duplicated fragment is written. */
type Place = { path: string; line: number; column: number };
type Marked = { from: number; to: number; error: boolean; message: string; code?: number; also?: Place[] };
const setProjectWide = StateEffect.define<Marked[]>();
/** The unused exports and duplicates of the last answer. A mark follows edits and goes once its text is changed. */
const projectWide = StateField.define<Marked[]>({
  create: () => [],
  update(list, transaction) {
    if (transaction.docChanged) {
      list = list.flatMap((d) => {
        const from = transaction.changes.mapPos(d.from, 1), to = transaction.changes.mapPos(d.to, -1);
        const same = to > from && transaction.state.sliceDoc(from, to) === transaction.startState.sliceDoc(d.from, d.to);
        return same ? [{ ...d, from, to }] : [];
      });
    }
    for (const effect of transaction.effects) if (effect.is(setProjectWide)) list = effect.value;
    return list;
  },
});

const FLOATING = 90100;
const NEEDLESS = 90101;
const NO_CATCH = 90102;
const UNUSED_EXPORT = 90103;
const DUPLICATE = 90104;
/** Without the warnings whose setting is off. */
const allowed = <T extends { code?: number }>(found: T[]): T[] => {
  const promises = setting("languages.typescript.floatingPromises");
  const tries = setting("languages.typescript.tryWithoutCatch");
  const exports = setting("languages.typescript.unusedExports");
  const duplicates = setting("languages.typescript.duplicatedCode");
  return found.filter((d) => (duplicates || d.code !== DUPLICATE) && (exports || d.code !== UNUSED_EXPORT) && (promises || (d.code !== FLOATING && d.code !== NEEDLESS)) && (tries || d.code !== NO_CATCH));
};

/** Quick fix of an `await` with no effect: takes out the keyword and the space after it. */
const removeAwait: Action = {
  name: "Remove await",
  apply: (view, from) => {
    const length = /^await\s+/.exec(view.state.sliceDoc(from, from + 40))?.[0].length;
    if (length) view.dispatch({ changes: { from, to: from + length }, userEvent: "delete" });
  },
};

/** Quick fixes of an ignored Promise: write `await ` or `void ` before the call. */
const floatingFixes = (canAwait?: boolean): Action[] => {
  const put = (name: string, text: string): Action => ({
    name,
    apply: (view, from) => view.dispatch({ changes: { from, insert: text }, userEvent: "input.complete" }),
  });
  return [...(canAwait ? [put("Add await", "await ")] : []), put("Mark as ignored with void", "void ")];
};

/** Quick fix of a `try` without `catch`. */
const catchFix: Action = {
  name: "Add catch",
  apply: (view, from) => {
    const change = addCatch(view.state, from);
    if (change) view.dispatch(change);
  },
};

/** What the tooltip of a warning offers. */
const fixesOf = (d: { code?: number; canAwait?: boolean; message: string }): Action[] | undefined => {
  if (d.message.startsWith("Cannot find module")) return setting("registry.enabled") ? installFix(d.message) : undefined;
  if (d.code === FLOATING) return floatingFixes(d.canAwait);
  if (d.code === NEEDLESS) return [removeAwait];
  if (d.code === NO_CATCH) return [catchFix];
};

/** The text of an error or warning, with its kind and rule as badges above it, and `code` pieces set apart. */
function diagnosticCard(d: { error: boolean; message: string; code?: number }) {
  const dom = document.createElement("div");
  const head = dom.appendChild(document.createElement("div"));
  head.className = "cm-diag-head";
  const badge = (text: string, extra = "") => {
    const node = head.appendChild(document.createElement("span"));
    node.className = `cm-diag-badge ${extra}`;
    node.textContent = text;
  };
  badge(d.error ? "Error" : "Warning", "cm-diag-sev");
  badge("ts");
  if (d.code && d.code < 90000) badge(`TS${d.code}`);
  const text = dom.appendChild(document.createElement("div"));
  d.message.split(/'([^'\n]{1,80})'/).forEach((piece, i) => {
    if (!(i % 2)) return text.append(piece);
    const code = text.appendChild(document.createElement("code"));
    code.textContent = piece;
  });
  return dom;
}

export function startTypeScript(root: string): Promise<void> {
  projects.add(root);
  if (!isOn("typescript")) return Promise.resolve();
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
    setFiles(root, new Map(Object.entries(cache.files).map(([file, entry]) => [file, allowed(entry.problems)])));
  });
  started.then(() => scanLater(root, 1500), () => {});
  return started;
}

onPlugin("typescript", (on) => {
  for (const root of projects) (on ? startTypeScript(root) : stop(root)).catch(console.error);
});

export function stopTypeScript(root: string) {
  projects.delete(root);
  return stop(root);
}

function stop(root: string) {
  clearTimeout(timers.get(root));
  scans.get(root)?.stop();
  scans.delete(root);
  clearProblems(root);
  flush(root).finally(() => dropCache(root));
  services.delete(root);
  return stopTypes(root);
}

/** Whole-project work for the low-priority service. Everything else answers the editor. */
const BACKGROUND = new Set(["sources", "stamps", "problems", "unused", "duplicates"]);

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

/**
 * The two panes of a split file ask the same at the same time. They share one answer: a second question
 * would do the work twice, and the service drops the first one.
 */
const asked = new Map<string, { content: string; answer: Promise<unknown> }>();
function shared<T>(root: string, method: string, path: string, content: string, offset?: number): Promise<T> {
  const key = `${root}\n${path}\n${method}\n${offset}`;
  const same = asked.get(key);
  if (same?.content === content) return same.answer as Promise<T>;
  const answer = call<T>(root, method, { path, content, offset });
  const entry = { content, answer };
  asked.set(key, entry);
  const over = () => void (asked.get(key) === entry && asked.delete(key));
  answer.then(over, over);
  return answer;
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
  /** What the type service made of this file: "deno", "web" or "universal". */
  let env = "";
  const registryOn = () => setting("registry.enabled") && env !== "web";
  /** Each registry has its own setting: `std` and `jsr` are searched together. */
  const registryAllowed = (id: string) => registryOn() && setting(id === "npm" ? "registry.npm.enabled" : "registry.jsr.enabled");
  const ask = <T>(view: EditorView, method: string, offset?: number) =>
    shared<T>(root, method, path, view.state.doc.toString(), offset);

  const rechecked = (update: ViewUpdate) => update.transactions.some((t) => t.effects.some((e) => e.is(recheck)));

  type Found = { from: number; to: number; error: boolean; message: string; code?: number; canAwait?: boolean; also?: Place[] };
  /** A few of the places are enough to get to the others: each of them is marked too. */
  const goToCopies = (also: Place[]): Action[] =>
    also.slice(0, 3).map((place) => ({ name: `Go to ${place.path.slice(place.path.lastIndexOf("/") + 1)}:${place.line}`, apply: () => onNavigate(place) }));

  const shown = (found: Found[], end: number) =>
    allowed(found).map<Diagnostic>((d) => ({
      from: Math.min(d.from, end),
      to: Math.min(d.to, end),
      severity: d.error ? "error" : "warning",
      message: d.message,
      renderMessage: () => diagnosticCard(d),
      actions: d.also ? goToCopies(d.also) : fixesOf(d),
    }));

  /** Unused exports and duplicates come from the background service, after the check, and stay with their text until asked again. */
  const projectCheck = async (view: EditorView) => {
    const methods = [
      ...(setting("languages.typescript.unusedExports") ? ["unused"] : []),
      ...(setting("languages.typescript.duplicatedCode") ? ["duplicates"] : []),
    ];
    if (!methods.length) return;
    const doc = view.state.doc;
    const buffers = unsaved(root);
    const answers = await Promise.all(methods.map((method) => call<Found[] | null>(root, method, { path, content: doc.toString(), buffers }).catch(nothing)));
    if (answers.some((found) => !found) || view.state.doc !== doc) return;
    const found = answers.flatMap((answer) => answer ?? []);
    if (JSON.stringify(found) !== JSON.stringify(view.state.field(projectWide))) view.dispatch({ effects: setProjectWide.of(found) });
  };
  /** Another file may have started or stopped using them meanwhile. */
  const projectOnFocus = EditorView.updateListener.of((u) => {
    if (u.focusChanged && u.view.hasFocus) void projectCheck(u.view);
  });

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
      const doc = view.state.doc;
      const result = await ask<{ env: string; diagnostics: Found[] }>(view, "diagnostics");
      env = result.env;
      onEnvironment(result.env);
      // After more typing the offsets are old; the next check is already on its way.
      if (view.state.doc !== doc) return [];
      const end = doc.length;
      const found = [...result.diagnostics, ...view.state.field(projectWide)];
      view.dispatch({ effects: dim.of(unusedRanges(allowed(found), end)) });
      void projectCheck(view);
      setFile(root, path, allowed(found).map((d) => {
        const line = doc.lineAt(Math.min(d.from, end));
        return { ...d, line: line.number, column: Math.min(d.from, end) - line.from };
      }));
      return shown(found, end);
    },
    {
      delay: 500,
      needsRefresh: (update) => rechecked(update) || update.transactions.some((t) => t.effects.some((e) => e.is(setProjectWide))),
      tooltipFilter: quietLintTooltip,
    },
  );

  const refresh = ViewPlugin.define((view) => {
    const changed = () => view.dispatch({ effects: recheck.of(null) });
    window.addEventListener("brisa:types", changed);
    return { destroy: () => window.removeEventListener("brisa:types", changed) };
  });

  /** Class names inside `className` and class helpers; Tailwind and the project's stylesheets. */
  const classNames = classSource(
    (known) => call<Answer>(root, "classes", { path, known, includeIgnored: !!setting("editor.suggestIgnored") }),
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

  const pasted = pasteImport({
    root,
    path,
    enabled: () => !!setting("languages.typescript.importOnPaste"),
    copiedName: (content, offset, name) => call<Copied | null>(root, "copiedName", { path, content, offset, name }),
    importEdit: (content, offset, copied) => call<TextEdit[] | null>(root, "pasteImport", { path, content, offset, copied }),
  });

  const complete = async (context: CompletionContext) => {
    const tree = ensureSyntaxTree(context.state, context.pos, 50);
    // The whole text is read only where it is needed: a keystroke in plain code reads a line.
    if (isOn("css-classes") && tree && nearString(tree, context.pos) && inClassString(tree, context.state.doc.toString(), context.pos)) return classNames(context);
    if (isOn("css-classes") && inHtmlClass(context.state, context.pos)) return classNames(context);
    // The quotes of an import have their own source (specifiers.ts).
    const row = context.state.doc.lineAt(context.pos);
    if (specifierAt(row.text, context.pos - row.from)) return null;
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
    const entries = await call<Entry[] | null>(root, "complete", { path, content, offset: context.pos, imports: context.explicit, includeIgnored: !!setting("editor.suggestIgnored") }).catch(nothing);
    if (!entries || context.aborted) return null;
    // Files of Brisa's cache of remote types are not places to import from; the registry rows add those packages properly.
    const shown = entries.filter((e) => !e.source || !isTypeCache(e.source));
    /** The docs of the selected row, fetched when it is selected. */
    const docs = async (name: string, source?: string) => {
      const found = await call<Info | null>(root, "completionDetails", { path, content, offset: context.pos, name, source });
      return found && renderInfo(found);
    };
    return {
      from: word.from,
      options: shown.map((e, i): Option => ({
        label: e.label,
        kind: e.kind,
        detail: e.params,
        returns: e.source ? readable(e.source) : e.type,
        module: e.source,
        // Keeps TypeScript's order among equally good matches.
        boost: -i / 1000,
        // Headings as in the design: what is in scope, then what a library offers. Not after a dot.
        section: afterDot ? undefined : e.source ? (isProjectFile(e.source) ? { name: "Project files", rank: 1 } : { name: "Installed libraries", rank: 2 }) : { name: "Local", rank: 0 },
        info: e.kind === "keyword" ? undefined : () => docs(e.label, e.source),
        // Booleans stay bare (`disabled`), like other flags.
        apply: e.source ? importing(e.label, e.source) : withValue(e) ? braces(e.label, textual(e.type)) : undefined,
        attribute: withValue(e),
      })),
    };
  };

  // One card per place: the errors and warnings there, then what the name is.
  const hover = hoverTooltip(async (view, offset, side) => {
    const lint = lintAt(view, offset, side);
    const info = await ask<Info | null>(view, "hover", offset).catch(nothing);
    if (!info && !lint) return null;
    const from = Math.min(info?.from ?? Infinity, lint?.from ?? Infinity);
    const to = Math.max(info?.to ?? 0, lint?.to ?? 0);
    return {
      pos: from,
      end: to,
      above: false,
      create: (v: EditorView) => {
        const dom = document.createElement("div");
        dom.className = "cm-hover-stack";
        if (lint) dom.append(lintCard(v, lint.found));
        if (info) dom.append(renderInfo(info));
        return { dom };
      },
    };
  });

  /** A jump to another file changes the document under the hover, with no mouse move to dismiss it. */
  const dismissHover = EditorView.updateListener.of((u) => {
    // A listener, as a plugin may not dispatch while the editor updates.
    if (u.docChanged && hasHoverTooltips(u.state)) u.view.dispatch({ effects: closeHoverTooltips });
  });

  const about = <T>(view: EditorView, method: string, offset: number) =>
    call<T>(root, method, { path, content: view.state.doc.toString(), offset, buffers: unsaved(root) });

  return [
    projectWide,
    projectOnFocus,
    diagnostics,
    pasted,
    unusedDim,
    refresh,
    symbolMarks((view, offset) => ask<{ from: number; to: number }[] | null>(view, "highlights", offset)),
    typeColors((view) => ask<TypeColor[]>(view, "colors"), rechecked),
    // A name the language service would import by itself is still searched for, so the import is never taken unseen.
    completion(complete, [specifierSource({ root, path, ask: (typed) => call<PathsAnswer>(root, "importPaths", { path, name: typed }) }), missingSource({ root, path, allowed: (id) => !!setting("registry.enabled") && !!setting(id === "npm" ? "registry.npm.enabled" : "registry.jsr.enabled") }), ...registrySources({ root, path, allowed: registryAllowed })], () => !registryOn()),
    registryStatus,
    hover,
    dismissHover,
    signatureHelp((view, offset) => ask<Signature | null>(view, "signature", offset)),
    symbolActions({
      definition: (view, offset) => ask<Location | { declaration: true } | null>(view, "definition", offset),
      usages: (view, offset) => about<Usages | null>(view, "usages", offset),
      rename: (view, offset) => about<Plan>(view, "rename", offset),
    }, { onNavigate, onSymbol }),
  ];
}

/** What the service says of the names in a file on disk, for a diff of it. */
export const fileColors = (root: string, path: string, content: string) => call<TypeColor[]>(root, "colors", { path, content });

/** The signature and docs of a component named by a tag, for the popup over it. */
export const componentInfo = ({ root, path }: Pick<Options, "root" | "path">) => (view: EditorView, offset: number) =>
  call<Info | null>(root, "hover", { path, content: view.state.doc.toString(), offset }).catch(() => null);

/** A line through names whose declaration says `@deprecated`; the setup adds it while the setting is on. */
export const deprecatedStrike = ({ root, path }: Pick<Options, "root" | "path">) =>
  strikeDeprecated(
    (view) => shared<{ from: number; to: number }[]>(root, "deprecated", path, view.state.doc.toString()),
    (update) => update.transactions.some((t) => t.effects.some((e) => e.is(recheck))),
  );

/** Asks the service about the text of an editor, the unsaved text of the others included. */
export const request = <T>(root: string, method: string, path: string, view: EditorView, params: Record<string, unknown>) =>
  call<T>(root, method, { path, content: view.state.doc.toString(), buffers: unsaved(root), ...params });

/** What plugins know about code, in the editor: completion, hover, Go to Definition, problems and formatting. */
import { type Completion as Row, type CompletionContext, type CompletionResult } from "@codemirror/autocomplete";
import { LanguageSupport, StreamLanguage, Language as CodeLanguage, type StreamParser } from "@codemirror/language";
import { lintGutter, linter, setDiagnostics, type Diagnostic } from "@codemirror/lint";
import { EditorState, Facet, type Extension } from "@codemirror/state";
import { EditorView, hoverTooltip, keymap } from "@codemirror/view";
import { isMod } from "../../keys";
import type { Formatted } from "../../lsp/format";
import { renderMarkdown } from "../../markdown/render";
import { setPluginProblems } from "../../problems/store";
import type { Completion, Fix, OpenFile, Place, Problem, TextEdit } from "../api/brisa";
import { editsIn, languageName, languagesFrom, offsetAt, positionAt } from "./editor";
import { matchesGlob } from "./glob";
import { hooked, through } from "./hooks";
import { start } from "./menus";
import { projectOf } from "./projects";
import { checks, formatters, languages, onRegistry, providers, reportError, type Running } from "./registry";
import { createContext } from "./brisa/context";
import { createFiles } from "./brisa/files";

type At = { root: string; path: string; /** The file as one plugin may use it. */ file: (owner: Running) => OpenFile };
/** Which file an editor shows. */
export const fileOfView = Facet.define<At, At | undefined>({ combine: (all) => all[0] });

const fits = (names: string[], name: string) => names.includes("*") || names.includes(name);
const forFile = ({ root, path }: At) => {
  if (!providers.any()) return [];
  const name = languageName(path);
  return providers.in(root).filter(({ it }) => fits(it.languages, name));
};

/** The language of plugins for a file, looked up by its name. */
const languageAdded = (path: string) => {
  const name = path.slice(path.lastIndexOf("/") + 1);
  return languages.any() ? languages.all().find(({ it }) => it.files.some((pattern) => matchesGlob(name, pattern))) : undefined;
};
languagesFrom((path) => languageAdded(path)?.it.id);

/** The colors that a plugin has for a file, and how its comments are written. */
export function languageParts(path: string): Extension | undefined {
  const found = languageAdded(path);
  if (!found) return;
  const { colors, comments } = found.it;
  const parts: Extension[] = [];
  if (colors instanceof LanguageSupport || colors instanceof CodeLanguage) parts.push(colors as Extension);
  else if (colors && typeof colors === "object" && "token" in colors) parts.push(StreamLanguage.define(colors as StreamParser<unknown>));
  else if (colors) parts.push(colors as Extension);
  if (comments) {
    const block = comments.block && { open: comments.block[0], close: comments.block[1] };
    parts.push(EditorState.languageData.of(() => [{ commentTokens: { line: comments.line, block } }]));
  }
  return parts;
}

const KINDS: Record<string, string> = { function: "function", variable: "var", type: "type", property: "property" };

function rowOf(owner: Running, at: At, it: Completion): Row & { kind?: string } {
  const { docs } = it;
  const page = async () => {
    const text = typeof docs === "function" ? await docs() : docs!;
    return Object.assign(document.createElement("div"), { className: "markdown-body", innerHTML: renderMarkdown(text) });
  };
  return {
    label: it.label,
    detail: it.detail,
    kind: KINDS[it.kind ?? ""],
    boost: Math.max(-99, Math.min(99, it.score ?? 0)),
    info: docs === undefined ? undefined : () => page().catch((error) => (reportError(owner, error), null)),
    apply: (view, _, from, to) => {
      const also = (it.also ?? []).map((edit) => editsIn(view, edit));
      const insert = it.insert ?? it.label;
      const changes = view.state.changes([...also, { from, to, insert }]);
      view.dispatch({ changes, selection: { anchor: changes.mapPos(from, -1) + insert.length }, userEvent: "input.complete" });
    },
  };
}

/** The completion that plugins give, beside that of Brisa. */
export async function completePlugins(context: CompletionContext): Promise<CompletionResult | null> {
  const at = context.state.facet(fileOfView);
  if (!at) return null;
  const { view } = context;
  const asked = forFile(at).filter(({ it }) => it.provider.complete);
  if (!asked.length || !view) return null;
  const word = context.matchBefore(/[\w$-]*$/);
  const before = context.state.sliceDoc(Math.max(0, context.pos - 1), context.pos);
  const wanted = asked.filter(({ it }) => context.explicit || word!.text || it.provider.triggers?.includes(before));
  if (!wanted.length) return null;
  const stop = new AbortController();
  context.addEventListener("abort", () => stop.abort());
  const place = positionAt(view, context.pos);
  const found = await Promise.all(wanted.map(async ({ owner, it }) => {
    try {
      return ((await it.provider.complete!(at.file(owner), place, { explicit: context.explicit, signal: stop.signal })) ?? []).map((row) => rowOf(owner, at, row));
    } catch (error) {
      if (!stop.signal.aborted) reportError(owner, error);
      return [];
    }
  }));
  const options = found.flat();
  return options.length ? { from: word?.from ?? context.pos, options, validFor: /^[\w$-]*$/ } : null;
}

const hover = hoverTooltip(async (view, pos) => {
  const at = view.state.facet(fileOfView);
  if (!at) return null;
  const said = await Promise.all(forFile(at).filter(({ it }) => it.provider.hover).map(async ({ owner, it }) => {
    try {
      return await it.provider.hover!(at.file(owner), positionAt(view, pos));
    } catch (error) {
      reportError(owner, error);
    }
  }));
  const texts = said.filter((it) => typeof it === "string" && it);
  if (!texts.length) return null;
  const { from, to } = view.state.wordAt(pos) ?? { from: pos, to: pos };
  return { pos: from, end: to, create: () => ({ dom: Object.assign(document.createElement("div"), { className: "plugin-hover markdown-body", innerHTML: renderMarkdown(texts.join("\n\n---\n\n")) }) }) };
});

async function placesOf(at: At, view: EditorView, pos: number): Promise<Place[]> {
  const found = await Promise.all(forFile(at).filter(({ it }) => it.provider.definition).map(async ({ owner, it }) => {
    try {
      return (await it.provider.definition!(at.file(owner), positionAt(view, pos))) ?? [];
    } catch (error) {
      reportError(owner, error);
      return [];
    }
  }));
  return found.flat();
}

/** Goes to where a name comes from, when a plugin knows. False when there is no plugin to ask. */
function follow(view: EditorView, pos: number) {
  const at = view.state.facet(fileOfView);
  if (!at || !forFile(at).some(({ it }) => it.provider.definition)) return false;
  void placesOf(at, view, pos).then(([place]) => {
    if (!place) return;
    const { line, column } = place.range.from;
    projectOf(at.root)?.project.openFile(/^([a-z]:)?\//i.test(place.path) ? place.path : `${at.root}/${place.path}`, { line, column: column - 1 });
  });
  return true;
}

/** Edits of several files at once: in their editors where they are open, else on the disk. */
export async function applyFix(owner: Running, { edits, run }: Fix) {
  const files = createFiles(createContext(owner), owner.data ?? owner.folder);
  for (const [path, list] of Object.entries(edits ?? {})) await files.write(path, withEdits(await files.current(path), list));
  await run?.();
}

/** The text with the edits done, all of them on the text as it was. */
export function withEdits(text: string, edits: TextEdit[]) {
  const { doc } = EditorState.create({ doc: text });
  const at = ({ line, column }: { line: number; column: number }) => {
    const row = doc.line(Math.min(Math.max(1, line), doc.lines));
    return Math.min(row.from + column - 1, row.to);
  };
  return edits.map((it) => ({ from: at(it.from), to: at(it.to), insert: it.text }))
    .sort((a, b) => b.from - a.from)
    .reduce((now, { from, to, insert }) => now.slice(0, from) + insert + now.slice(to), doc.toString());
}

const SEVERITY = { error: "error", warning: "warning", hint: "info" } as const;

/** Asks the checks of plugins for the problems of a file. They show here, and in the Problems panel. */
const checking = linter(async (view): Promise<Diagnostic[]> => {
  const at = view.state.facet(fileOfView);
  if (!at) return [];
  const name = languageName(at.path);
  const asked = checks.any() ? checks.in(at.root).filter(({ it }) => fits(it.languages, name)) : [];
  const { doc } = view.state;
  const stop = new AbortController();
  const found = await Promise.all(asked.map(async ({ owner, it }) => {
    try {
      return { owner, problems: await it.check(at.file(owner), stop.signal) };
    } catch (error) {
      reportError(owner, error);
      return { owner, problems: [] as Problem[] };
    }
  }));
  if (view.state.doc !== doc) return [];
  for (const owner of new Set(found.map(({ owner }) => owner))) {
    const mine = found.filter((it) => it.owner === owner).flatMap(({ problems }) => problems);
    setPluginProblems(at.root, `${owner.id} ${at.path}`, mine.length ? new Map([[at.path, mine]]) : new Map(), owner.id);
  }
  return found.flatMap(({ owner, problems }) => problems.map((it) => ({
    from: offsetAt(view, it.range.from),
    to: offsetAt(view, it.range.to),
    severity: SEVERITY[it.kind],
    message: it.code ? `${it.message} (${it.code})` : it.message,
    actions: it.fixes?.map((fix) => ({ name: fix.title, apply: () => start(owner, () => applyFix(owner, fix)) })),
  })));
}, { delay: 300 });

/** The problems of a plugin that stopped are of nobody. */
const shownBy = new Map<string, Set<string>>();
onRegistry(() => {
  const live = new Set(checks.all().map(({ owner }) => `${owner.root}\n${owner.id}`));
  for (const [key, paths] of shownBy) {
    if (live.has(key)) continue;
    const [root, id] = key.split("\n");
    paths.forEach((path) => setPluginProblems(root, `${id} ${path}`, new Map(), id));
    shownBy.delete(key);
  }
});

const none: Extension = [];
/** Only what the plugins of now need, so that an editor without them is as it was. */
export function providerParts(root: string, path: string): { key: string; parts: Extension } {
  const name = languageName(path);
  const provides = providers.any() ? providers.in(root).filter(({ it }) => fits(it.languages, name)) : [];
  const checked = checks.any() ? checks.in(root).filter(({ it }) => fits(it.languages, name)) : [];
  for (const { owner } of checked) {
    const key = `${owner.root}\n${owner.id}`;
    shownBy.set(key, (shownBy.get(key) ?? new Set()).add(path));
  }
  const has = (part: "hover" | "definition") => provides.some(({ it }) => it.provider[part]);
  const parts: Extension = [
    has("hover") ? hover : none,
    has("definition")
      ? [
        EditorView.domEventHandlers({
          mousedown: (e, view) => {
            if (!isMod(e) || e.button !== 0) return false;
            const pos = view.posAtCoords({ x: e.clientX, y: e.clientY });
            return pos !== null && follow(view, pos);
          },
        }),
        keymap.of([{ key: "Mod-b", run: (view) => follow(view, view.state.selection.main.head) }]),
      ]
      : none,
    checked.length ? [checking, lintGutter()] : none,
  ];
  return { key: [...provides, ...checked].map(({ key }) => key).join(), parts };
}
/** Takes away the marks of checks that are gone. */
export const withoutChecks = (view: EditorView) => view.dispatch(setDiagnostics(view.state, []));

/** Whether a plugin formats a file. */
export function hasFormatter(root: string, path: string) {
  if (!formatters.any()) return false;
  const name = languageName(path);
  return formatters.in(root).some(({ it }) => fits(it.languages, name));
}

/** The text of a file, formatted by a plugin and what hooks it. `brisa` is what Brisa does without them. */
export async function formatWith(root: string, path: string, text: string, brisa: (text: string) => Promise<Formatted>): Promise<Formatted> {
  const name = languageName(path);
  const found = formatters.any() ? formatters.in(root).filter(({ it }) => fits(it.languages, name)).at(-1) : undefined;
  if (!found && !hooked(root, "editor.format")) return brisa(text);
  const short = path.startsWith(`${root}/`) ? path.slice(root.length + 1) : path;
  let missing: string | undefined;
  const after = await through(root, "editor.format", async (_, given) => {
    if (found) return found.it.format(given, short);
    const result = await brisa(given);
    if ("text" in result) return result.text;
    missing = result.missing;
    return given;
  }, short, text);
  // A hook may have formatted what Brisa could not.
  return missing !== undefined && after === text ? { missing } : { text: after };
}

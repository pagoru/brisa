/** What a language server gives the editor: problems, hover, completion, definitions, usages and renames. */
import type { CompletionContext } from "@codemirror/autocomplete";
import { StateEffect, StateField } from "@codemirror/state";
import { setDiagnostics, type Diagnostic } from "@codemirror/lint";
import { Decoration, EditorView, hoverTooltip, ViewPlugin, type DecorationSet, type ViewUpdate } from "@codemirror/view";
import type { Plan, Usages } from "../../core/types/usages.ts";
import { readFile } from "../backend";
import { keyLocation, withKeys } from "../php/arrays/editor";
import { buffers } from "../editor/buffers";
import { completion, type Option } from "../editor/completion";
import { renderInfo } from "../editor/hover";
import { markNames } from "../editor/roles";
import { symbolActions } from "../editor/symbolActions";
import type { Location, SymbolPopup } from "../editor/typescript";
import {
  bySpot, covers, editsByFile, PLACEHOLDER, toAt, toCompletions, toHover, toLocation, toOffset, toPath, toPlan, toProblems, toSpot,
  type LspCompletion, type Place, type Range, type WorkspaceEdit,
} from "./convert";
import type { Server } from "./servers";
import { onNames, onProblems, openFile, sessionOf } from "./session";
import { toNames } from "./tokens";
import { whenIdle } from "../typing";

type Options = {
  root: string;
  path: string;
  onNavigate: (to: Location) => void;
  onSymbol: (popup?: SymbolPopup) => void;
};

/** How long the typing has to pause before the server gets the new text. */
const PAUSE = 250;

/** Asks about a place in the file. Nothing when the project has no such server, as without its manifest. */
async function ask<T>(root: string, server: Server, path: string, view: EditorView, method: string, offset: number, extra = {}) {
  const session = sessionOf(root, server);
  return session ? session.ask<T | null>(path, method, { position: toAt(view.state.doc, offset), ...extra }) : null;
}

const paint = StateEffect.define<DecorationSet>();
/** The names as the server last told, moved along with the text until it is asked again. */
const painted = StateField.define<DecorationSet>({
  create: () => Decoration.none,
  update(set, { changes, effects }) {
    set = set.map(changes);
    for (const effect of effects) if (effect.is(paint)) set = effect.value;
    return set;
  },
  provide: (field) => EditorView.decorations.from(field),
});

/** Asks what each name is, after a pause in typing and when the server has learned more. */
const names = (root: string, server: Server, path: string) =>
  ViewPlugin.define((view) => {
    let timer = 0;
    let gone = false;
    const request = (delay: number, tries = 3) => {
      clearTimeout(timer);
      timer = window.setTimeout(async () => {
        await whenIdle();
        const session = sessionOf(root, server);
        if (gone || !session?.legend) return;
        const { doc } = view.state;
        try {
          const found = await session.ask<{ data: number[] } | null>(path, "textDocument/semanticTokens/full", {});
          // After more typing the places are old; the next request is already on its way.
          if (!gone && found && view.state.doc === doc) view.dispatch({ effects: paint.of(markNames(toNames(found.data, session.legend, doc, server.id === "rust"))) });
        } catch {
          // It gives up when the text changes under it, or while it loads the project.
          if (!gone && tries && view.state.doc === doc) request(1000, tries - 1);
        }
      }, delay);
    };
    const stop = onNames((where) => where === root && request(100));
    request(0);
    return {
      update: (update) => void (update.docChanged && request(300)),
      destroy() {
        gone = true;
        clearTimeout(timer);
        stop();
      },
    };
  });

const list = <T>(found: T | T[] | null) => (found === null ? [] : Array.isArray(found) ? found : [found]);

/** Whether following the name at a position would lead somewhere. */
export const leads = async (root: string, server: Server, path: string, view: EditorView, offset: number) =>
  !!(await keyLocation(root, path, view, offset)) ||
  list(await ask<Place | Place[]>(root, server, path, view, "textDocument/definition", offset)).length > 0;

const textOf = async (path: string) => buffers.get(path)?.text() ?? (await readFile(path));
const textsOf = async (paths: Iterable<string>) =>
  new Map(await Promise.all([...new Set(paths)].map(async (path) => [path, await textOf(path)] as const)));

export function languageServer(server: Server, { root, path, onNavigate, onSymbol }: Options) {
  const about = <T>(view: EditorView, method: string, offset: number, extra = {}) => ask<T>(root, server, path, view, method, offset, extra);
  const nameAt = (view: EditorView, offset: number) => {
    const word = view.state.wordAt(offset);
    return word ? view.state.sliceDoc(word.from, word.to) : "";
  };

  const link = ViewPlugin.fromClass(
    class {
      timer = 0;
      readonly close: () => void;
      readonly unfollow: () => void;

      constructor(readonly view: EditorView) {
        this.close = openFile(root, server, path, () => view.state.doc);
        this.unfollow = onProblems((where, file) => where === root && (!file || file === path) && this.show());
        // The server may have checked the file before it was opened.
        if (sessionOf(root, server)?.found.has(path)) setTimeout(() => this.show());
      }

      show() {
        if (!this.view.dom.isConnected) return;
        const { doc } = this.view.state;
        const found = sessionOf(root, server)?.found.get(path) ?? [];
        this.view.dispatch(setDiagnostics(this.view.state, toProblems(found, doc).map(
          ({ from, to, error, message }): Diagnostic => ({ from, to, message, severity: error ? "error" : "warning" }),
        )));
      }

      update(update: ViewUpdate) {
        if (!update.docChanged) return;
        clearTimeout(this.timer);
        this.timer = window.setTimeout(() => sessionOf(root, server)?.sync(path), PAUSE);
      }

      destroy() {
        clearTimeout(this.timer);
        this.unfollow();
        this.close();
      }
    },
  );

  const hover = hoverTooltip(async (view, offset) => {
    const found = await about<{ contents: Parameters<typeof toHover>[0]; range?: Range }>(view, "textDocument/hover", offset).catch(() => null);
    if (!found) return null;
    const word = view.state.wordAt(offset);
    const from = found.range ? toOffset(view.state.doc, found.range.start) : word?.from ?? offset;
    const to = found.range ? toOffset(view.state.doc, found.range.end) : word?.to ?? offset;
    return { pos: from, end: to, above: false, create: () => ({ dom: renderInfo({ from, to, ...toHover(found.contents) }) }) };
  });

  const complete = async (context: CompletionContext) => {
    const word = context.matchBefore(/[\w]*/)!;
    if (!context.explicit && word.from === word.to && !context.matchBefore(/(\.|::)$/) &&
      !(server.php && context.matchBefore(/(?:->|\[\s*['"]?)$/))) return null;
    const session = sessionOf(root, server);
    const { doc } = context.state;
    const found = await session?.ask<LspCompletion[] | { items: LspCompletion[] } | null>(path, "textDocument/completion", {
      position: toAt(doc, context.pos),
    }).catch(() => null);
    if (!found || context.aborted) return null;
    return {
      from: word.from,
      options: toCompletions(Array.isArray(found) ? found : found.items).map((item, i): Option => ({
        label: item.label,
        displayLabel: item.shown,
        kind: item.kind,
        returns: item.returns,
        // Keeps the server's order among equally good matches.
        boost: -i / 1000,
        info: item.docs ? () => renderInfo({ from: 0, to: 0, code: item.returns || item.shown, docs: item.docs }) : undefined,
        apply: (view, _, from, to) => {
          const start = item.start ? Math.min(toOffset(view.state.doc, item.start), to) : from;
          view.dispatch({
            changes: { from: start, to, insert: item.insert },
            selection: { anchor: start + item.insert.length },
            userEvent: "input.complete",
          });
        },
      })),
    };
  };

  const definition = async (view: EditorView, offset: number) => {
    const key = await keyLocation(root, path, view, offset);
    if (key) return key;
    const at = toAt(view.state.doc, offset);
    const [first] = list(await about<Place | Place[]>(view, "textDocument/definition", offset));
    if (!first) return null;
    return toPath(first.uri) === path && covers(first.range, at) ? { declaration: true as const } : toLocation(first);
  };

  const usages = async (view: EditorView, offset: number): Promise<Usages | null> => {
    const name = nameAt(view, offset);
    const found = list(await about<Place[]>(view, "textDocument/references", offset, { context: { includeDeclaration: false } }))
      .filter(({ uri }) => toPath(uri).startsWith(`${root}/`));
    const texts = await textsOf(found.map(({ uri }) => toPath(uri)));
    return { name, usages: found.map(({ uri, range }) => toSpot(toPath(uri), range, texts.get(toPath(uri))!)).sort(bySpot) };
  };

  const rename = async (view: EditorView, offset: number): Promise<Plan> => {
    const name = nameAt(view, offset);
    const edit = name && (await about<WorkspaceEdit>(view, "textDocument/rename", offset, { newName: PLACEHOLDER }));
    if (!edit) return { error: "There is no name here to rename." };
    const files = editsByFile(edit);
    if ("error" in files) return files;
    return toPlan(name, files, await textsOf(files.keys()), (file) => file.startsWith(`${root}/`));
  };

  return [link, painted, names(root, server, path), completion(withKeys(root, path, complete)), hover, symbolActions({ definition, usages, rename, isName: server.isName }, { onNavigate, onSymbol })];
}

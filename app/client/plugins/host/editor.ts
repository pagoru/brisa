/**
 * What plugins see of the open editors and draw on them. Every editor has `pluginParts`, which costs nothing
 * until a plugin adds marks or an extension.
 */
import { Compartment, EditorState, type Extension, type Range as Drawing } from "@codemirror/state";
import { Decoration, EditorView, gutter, GutterMarker, hoverTooltip, ViewPlugin, WidgetType } from "@codemirror/view";
import { createElement } from "react";
import { createRoot } from "react-dom/client";
import { buffers } from "../../editor/buffers";
import { languageOf } from "../../editor/syntax";
import { renderMarkdown } from "../../markdown/render";
import type { Mark, OpenFile, Position, Range, TextEdit } from "../api/brisa";
import { problem } from "./errors";
import { iconFor, toneColor } from "./kit";
import { missingFor, whereIs } from "./may";
import { start } from "./menus";
import { completePlugins, fileOfView, providerParts, withoutChecks } from "./providers";
import { extensions, guarded, marks, onRegistry, type Entry, type Running } from "./registry";
import { onAnyState } from "./state";

const NAMES: Record<string, string> = {
  ts: "typescript", tsx: "typescript", mts: "typescript", cts: "typescript", js: "javascript", jsx: "javascript", mjs: "javascript", cjs: "javascript",
  json: "json", jsonc: "json", md: "markdown", markdown: "markdown", css: "css", scss: "scss", less: "less", html: "html", htm: "html", xml: "xml", svg: "xml",
  yml: "yaml", yaml: "yaml", toml: "toml", rs: "rust", php: "php", lua: "lua", http: "http", sh: "shell", bash: "shell", zsh: "shell", sql: "sql", py: "python", pyi: "python", go: "go",
};
let known: (path: string) => string | undefined = () => undefined;
/** Languages that plugins add are looked at first. */
export const languagesFrom = (find: typeof known) => void (known = find);
export const languageName = (path: string) => {
  const name = path.slice(path.lastIndexOf("/") + 1);
  return known(path) ?? NAMES[name.slice(name.lastIndexOf(".") + 1).toLowerCase()] ?? languageOf(path) ?? (name === "Dockerfile" ? "dockerfile" : "text");
};

/** Lines and columns from 1, as the API counts. */
export const positionAt = (view: EditorView, offset: number): Position => {
  const line = view.state.doc.lineAt(offset);
  return { line: line.number, column: offset - line.from + 1 };
};
export const offsetAt = (view: EditorView, { line, column }: Position) => {
  const { doc } = view.state;
  const at = doc.line(Math.min(Math.max(1, Math.floor(line)), doc.lines));
  return Math.min(at.from + Math.max(0, column - 1), at.to);
};
const spanOf = (view: EditorView, { from, to }: Range) => {
  const ends = [offsetAt(view, from), offsetAt(view, to)];
  return { from: Math.min(...ends), to: Math.max(...ends) };
};

/** An edit of a plugin as CodeMirror takes it. */
export const editsIn = (view: EditorView, it: TextEdit) => ({ ...spanOf(view, it), insert: it.text });

/** A path of the project as plugins say it, or the whole one. */
export const shortOf = (root: string, path: string) => (path.startsWith(`${root}/`) ? path.slice(root.length + 1) : path);

export const fullOf = (root: string, path: string) => (path.startsWith("/") || /^[a-z]:/i.test(path) ? path : `${root}/${path}`);

/** An open file for a plugin. It looks at the editor each time, so it stays right while the text changes. */
function fileOf(root: string, full: string, close: () => void, own: (() => EditorView) | undefined, may: (mode: "read" | "write") => void): OpenFile {
  const view = () => own?.() ?? buffers.get(full)!.view();
  const change = (edits: TextEdit[]) => {
    may("write");
    const now = view();
    now.dispatch({ changes: edits.map((it) => ({ ...spanOf(now, it), insert: it.text })), userEvent: "input", scrollIntoView: false });
  };
  return {
    path: shortOf(root, full),
    language: languageName(full),
    get dirty() { return buffers.get(full)?.dirty() ?? false; },
    get cursor() { return positionAt(view(), view().state.selection.main.head); },
    get selections() { return view().state.selection.ranges.map(({ from, to }) => ({ from: positionAt(view(), from), to: positionAt(view(), to) })); },
    get lineCount() { return view().state.doc.lines; },
    text: (range) => {
      may("read");
      const now = view();
      if (!range) return now.state.doc.toString();
      const { from, to } = spanOf(now, range);
      return now.state.doc.sliceString(from, to);
    },
    line: (number) => {
      may("read");
      const { doc } = view().state;
      return number >= 1 && number <= doc.lines ? doc.line(number).text : "";
    },
    edit: change,
    insert: (text) => {
      may("write");
      const now = view();
      now.dispatch(now.state.replaceSelection(text), { userEvent: "input" });
    },
    select: (...ranges) => {
      const now = view(), first = ranges[0];
      if (first) now.dispatch({ selection: { anchor: offsetAt(now, first.from), head: offsetAt(now, first.to) }, scrollIntoView: true });
    },
    scrollTo: (at) => view().dispatch({ effects: EditorView.scrollIntoView(offsetAt(view(), at), { y: "center" }) }),
    save: async () => (may("write"), buffers.get(full)?.save()),
    format: async () => (may("write"), buffers.get(full)?.format()),
    close: async () => close(),
  };
}

/** Whether a plugin may read or change an open file. Its own ones are free. */
export const mayFile = ({ root, data, permissions }: Running, full: string, mode: "read" | "write") => !missingFor(permissions, whereIs(full, { root, own: data }), mode);

/** An open file for one plugin, with what plugin.json lets it do. */
export const fileFor = (owner: Running, full: string, close: () => void, own?: () => EditorView) =>
  fileOf(owner.root, full, close, own, (mode) => {
    const missing = missingFor(owner.permissions, whereIs(full, { root: owner.root, own: owner.data }), mode);
    if (missing) throw problem("not-allowed", `${mode === "read" ? "Reading" : "Changing"} ${shortOf(owner.root, full)} needs "${missing[0]}": "${missing[1]}" in the permissions of plugin.json`);
  });

/** The file of one editor for each plugin that asks, always the same one. */
export function filesFor(full: string, view: () => EditorView) {
  const known = new WeakMap<Running, OpenFile>();
  return (owner: Running) => {
    const file = known.get(owner) ?? fileFor(owner, full, () => {}, view);
    known.set(owner, file);
    return file;
  };
}

/** Draws a React part in the editor, which takes it away by itself. */
class Part extends WidgetType {
  constructor(readonly owner: Running, readonly mark: Mark) { super(); }
  override eq(other: Part) { return other.mark === this.mark; }
  toDOM(view: EditorView) {
    const box = document.createElement("div");
    // Keeps the margins of what the plugin draws inside: CodeMirror does not count those outside.
    box.style.display = "flow-root";
    const root = createRoot(box);
    root.render(guarded(this.owner, () => this.mark.above!(view.contentDOM.clientWidth)));
    Object.assign(box, { unmount: () => root.unmount() });
    return box;
  }
  override destroy(box: HTMLElement) {
    const { unmount } = box as HTMLElement & { unmount?: () => void };
    if (unmount) setTimeout(unmount);
  }
}

class After extends WidgetType {
  constructor(readonly text: string) { super(); }
  override eq(other: After) { return other.text === this.text; }
  toDOM() { return Object.assign(document.createElement("span"), { className: "plugin-after", textContent: this.text }); }
}

class Sign extends GutterMarker {
  constructor(readonly owner: Running, readonly mark: Mark) { super(); }
  override eq(other: Sign) { return other.owner === this.owner && other.mark.gutter === this.mark.gutter && other.mark.tone === this.mark.tone && other.mark.onClick === this.mark.onClick; }
  override toDOM() {
    const box = document.createElement("span");
    box.style.color = toneColor(this.mark.tone ?? "accent");
    if (this.mark.hover) box.title = this.mark.hover;
    const root = createRoot(box);
    root.render(createElement("span", null, iconFor(this.mark.gutter, this.owner)));
    return box;
  }
}

type Placed = { owner: Running; mark: Mark; from: number; to: number };
const UNDERLINE = { line: "underline", wave: "underline wavy", dots: "underline dotted" } as const;

function placed(view: EditorView, entries: Entry<(file: OpenFile) => Mark[]>[], fileOf: (owner: Running) => OpenFile): Placed[] {
  return entries.flatMap(({ owner, it }) =>
    (guarded(owner, () => it(fileOf(owner))) ?? []).flatMap((mark): Placed[] => {
      const { lines } = view.state.doc;
      if (mark.range) return [{ owner, mark, ...spanOf(view, mark.range) }];
      if (!mark.line || mark.line < 1 || mark.line > lines) return [];
      const { from, to } = view.state.doc.line(mark.line);
      return [{ owner, mark, from, to }];
    })
  );
}

function drawn(view: EditorView, all: Placed[]): Extension {
  const { doc } = view.state;
  const parts = all.flatMap(({ owner, mark, from, to }): Drawing<Decoration>[] => {
    const line = doc.lineAt(from), found: Drawing<Decoration>[] = [];
    const style = [
      mark.tone && !mark.gutter && !mark.underline && !mark.after ? `background-color: color-mix(in srgb, ${toneColor(mark.tone)} 16%, transparent)` : "",
      mark.underline ? `text-decoration: ${UNDERLINE[mark.underline]} ${toneColor(mark.tone ?? "warning")}` : "",
    ].filter(Boolean).join("; ");
    if (style || mark.className) {
      const look = { class: mark.className, attributes: style ? { style } : undefined };
      if (mark.range && to > from) found.push(Decoration.mark(look).range(from, to));
      else if (!mark.range && mark.underline && to > from) found.push(Decoration.mark(look).range(from, to));
      else found.push(Decoration.line(look).range(line.from));
    }
    if (mark.after) found.push(Decoration.widget({ widget: new After(mark.after), side: 1 }).range(doc.lineAt(to).to));
    if (mark.above) found.push(Decoration.widget({ widget: new Part(owner, mark), block: true, side: -1 }).range(line.from));
    return found;
  });
  const signs = new Map(all.filter(({ mark }) => mark.gutter).map((it) => [doc.lineAt(it.from).number, it]));
  const at = (view: EditorView, offset: number) => signs.get(view.state.doc.lineAt(offset).number);
  const hovers = all.filter(({ mark }) => mark.hover);
  return [
    // Kept where they are while the text changes, until the plugin answers again.
    parts.length ? EditorView.decorations.of(Decoration.set(parts, true)) : [],
    signs.size
      ? gutter({
        class: "plugin-gutter",
        lineMarker: (view, line) => {
          const it = at(view, line.from);
          return it ? new Sign(it.owner, it.mark) : null;
        },
        domEventHandlers: {
          mousedown: (view, line) => {
            const it = at(view, line.from);
            if (!it?.mark.onClick) return false;
            start(it.owner, it.mark.onClick);
            return true;
          },
        },
      })
      : [],
    hovers.length
      ? hoverTooltip((_, pos) => {
        const it = hovers.find(({ from, to }) => pos >= from && pos <= to);
        if (!it) return null;
        return { pos: it.from, end: it.to, create: () => ({ dom: Object.assign(document.createElement("div"), { className: "plugin-hover markdown-body", innerHTML: renderMarkdown(it.mark.hover!) }) }) };
      })
      : [],
  ];
}

const editors = new Set<() => void>();
let asked: ReturnType<typeof setTimeout> | undefined;
/** Asks the plugins again for what they draw, soon. */
function drawSoon() {
  if (!editors.size) return;
  asked ??= setTimeout(() => {
    asked = undefined;
    [...editors].forEach((draw) => draw());
  }, 30);
}
onRegistry(drawSoon);
onAnyState(drawSoon);

/** The same marks as last time, so that nothing is drawn again. */
const sameKey = (all: Placed[]) => all.map(({ owner, mark, from, to }) => [owner.id, owner.turn, from, to, mark.gutter, mark.tone, mark.underline, mark.className, mark.after, mark.hover].join("\u0001")).join("\u0002");

type EditorEvent = { root: string; path: string; kind: "open" | "close" | "active" | "select" | "change"; edits?: TextEdit[] };
const hearing = new Set<(event: EditorEvent) => void>();
/** Tells what goes on in the editors of every project. */
export function onEditors(heard: (event: EditorEvent) => void) {
  hearing.add(heard);
  return () => void hearing.delete(heard);
}
export const tellEditors = (event: EditorEvent) => [...hearing].forEach((heard) => heard(event));

const saves = new Set<(root: string, path: string) => void>();
export function onSaved(heard: (root: string, path: string) => void) {
  saves.add(heard);
  return () => void saves.delete(heard);
}
export const tellSaved = (root: string, path: string) => saves.forEach((heard) => heard(root, shortOf(root, path)));

/** The extensions of plugins for the old side of a comparison, which nobody edits. */
export const oldParts = (root: string, path: string): Extension => {
  const added = new Compartment();
  return [added.of([]), ViewPlugin.define((view) => {
    let gone = false, last = "";
    const file = filesFor(path, () => view);
    const draw = () => {
      if (gone) return;
      const mine = extensions.in(root).filter(({ it }) => it.old), key = mine.map((it) => it.key).join();
      if (key === last) return;
      last = key;
      view.dispatch({ effects: added.reconfigure(mine.map(({ owner, it }) => (guarded(owner, () => it.make(file(owner), { old: true })) ?? []) as Extension)) });
    };
    const first = setTimeout(draw), off = onRegistry(draw);
    return { destroy: () => ((gone = true), clearTimeout(first), off()) };
  })];
};
/** What plugins draw on an editor, and the CodeMirror extensions that they add. */
export function pluginParts(root: string, path: string): Extension {
  const drawing = new Compartment(), added = new Compartment(), knowing = new Compartment();
  return [
    drawing.of([]),
    added.of([]),
    knowing.of([]),
    EditorState.languageData.of(() => [{ autocomplete: completePlugins }]),
    ViewPlugin.define((view) => {
      let gone = false, last = "", lastAdded = "", lastKnown = "", typing: ReturnType<typeof setTimeout> | undefined;
      const file = filesFor(path, () => view);
      const draw = () => {
        if (gone) return;
        const effects = [];
        const extra = extensions.any() ? extensions.in(root) : [];
        const extraKey = extra.map(({ key }) => key).join();
        if (extraKey !== lastAdded) {
          lastAdded = extraKey;
          effects.push(added.reconfigure(extra.map(({ owner, it }) => (guarded(owner, () => it.make(file(owner), { old: false })) ?? []) as Extension)));
        }
        const known = providerParts(root, path);
        if (known.key !== lastKnown) {
          const checked = !!lastKnown;
          lastKnown = known.key;
          effects.push(knowing.reconfigure([known.key ? fileOfView.of({ root, path, file }) : [], known.parts]));
          if (checked && !known.key) setTimeout(() => !gone && withoutChecks(view));
        }
        const all = marks.any() ? placed(view, marks.in(root), file) : [];
        const key = sameKey(all);
        if (key !== last || all.some(({ mark }) => mark.above)) {
          last = key;
          effects.push(drawing.reconfigure(drawn(view, all)));
        }
        if (!effects.length) return;
        try {
          view.dispatch({ effects });
        } catch (error) {
          // An extension that CodeMirror refuses: the editor goes on without those of plugins.
          extra.forEach(({ owner }) => guarded(owner, () => { throw error; }));
          view.dispatch({ effects: [added.reconfigure([]), drawing.reconfigure([])] });
        }
      };
      editors.add(draw);
      const first = setTimeout(draw);
      return {
        update(update) {
          if (update.docChanged) {
            const edits: TextEdit[] = [];
            const { doc } = update.startState;
            const place = (at: number) => {
              const line = doc.lineAt(at);
              return { line: line.number, column: at - line.from + 1 };
            };
            if (hearing.size) update.changes.iterChanges((from, to, _a, _b, text) => edits.push({ from: place(from), to: place(to), text: text.toString() }));
            tellEditors({ root, path, kind: "change", edits });
            clearTimeout(typing);
            if (marks.any()) typing = setTimeout(draw, 100);
          }
          if (update.selectionSet || (update.focusChanged && view.hasFocus)) tellEditors({ root, path, kind: "select" });
        },
        destroy() {
          gone = true;
          clearTimeout(first);
          clearTimeout(typing);
          editors.delete(draw);
        },
      };
    }),
  ];
}

/** JSDoc blocks drawn as formatted docs (the hover card), with the raw comment shown while the cursor touches it. */
import { type EditorState, type Range, StateField, type Transaction } from "@codemirror/state";
import { Decoration, type DecorationSet, EditorView, WidgetType } from "@codemirror/view";
import { declarationHeader, renderDocs } from "./hover";

export type JsdocMode = "off" | "libraries" | "all";

/** Files that are not the project's own: installed packages, the Deno cache, declaration files. */
export const isLibraryFile = (path: string) =>
  /(^|[\\/])node_modules[\\/]|[\\/]deno[\\/](npm|remote|gen|dl)[\\/]|[\\/]\.?cache[\\/]deno[\\/]|jsr\.io|\.d\.[cm]?ts$/.test(path);

/** The text of a `/** ... *\/` block split into its description and its `@tags`. */
export function parseJsdoc(raw: string) {
  const lines = raw.replace(/^\s*\/\*\*?/, "").replace(/\*\/\s*$/, "").split("\n").map((l) => l.replace(/^\s*\* ?/, ""));
  const docs: string[] = [];
  const tags: { name: string; text: string }[] = [];
  let fenced = false;
  for (const line of lines) {
    if (/^\s*```/.test(line)) fenced = !fenced;
    const tag = !fenced && /^@(\w+)\s*(.*)$/.exec(line);
    if (tag) tags.push({ name: tag[1], text: tag[2] });
    else if (tags.length) tags[tags.length - 1].text += `\n${line}`;
    else docs.push(line);
  }
  return { docs: docs.join("\n").trim(), tags: tags.map((t) => ({ name: t.name, text: t.text.trim() })) };
}

/** Each block comment that starts a line and sits right above code: [from, to, declaration line]. */
export function findBlocks(state: EditorState) {
  const text = state.doc.toString();
  const found: [number, number, string][] = [];
  const pattern = /^[ \t]*\/\*\*(?!\/)[\s\S]*?\*\/[ \t]*$/gm;
  for (let m = pattern.exec(text); m; m = pattern.exec(text)) {
    const from = m.index;
    const to = from + m[0].length;
    const next = /^[ \t]*(\S[^\n]*)/.exec(text.slice(to + 1));
    if (!next || next[1].startsWith("//") || next[1].startsWith("/*")) continue;
    found.push([from, to, next[1]]);
  }
  return found;
}

class Docs extends WidgetType {
  constructor(readonly raw: string, readonly declaration: string, readonly from: number) {
    super();
  }
  eq(other: Docs) {
    return other.raw === this.raw && other.declaration === this.declaration && other.from === this.from;
  }
  toDOM(view: EditorView) {
    const { docs, tags } = parseJsdoc(this.raw);
    const dom = document.createElement("div");
    dom.className = "cm-type-info cm-jsdoc";
    const head = declarationHeader(this.declaration, tags.some((t) => t.name === "deprecated"));
    if (head) dom.appendChild(head);
    dom.appendChild(renderDocs(docs, tags));
    // The space around the box is padding of a wrapper: CodeMirror does not count margins in a widget's
    // height, so the line numbers and the mouse would drift from the text a little more with each box.
    const space = document.createElement("div");
    space.className = "cm-jsdoc-space";
    space.appendChild(dom);
    // The Edit comment button reveals the raw text; so does moving the cursor into it.
    const edit = dom.appendChild(document.createElement("button"));
    edit.className = "edit";
    edit.textContent = "Edit comment";
    edit.onclick = () => {
      const at = view.posAtDOM(space);
      view.dispatch({ selection: { anchor: at }, scrollIntoView: true });
      view.focus();
    };
    return space;
  }
  ignoreEvent(event: Event) {
    return event.type !== "dblclick";
  }
}

type Block = [number, number, string];
type Field = { blocks: Block[]; set: DecorationSet };

function decorate(state: EditorState, blocks: Block[]): DecorationSet {
  const touched = (from: number, to: number) => state.selection.ranges.some((r) => r.from <= to && r.to >= from);
  const ranges: Range<Decoration>[] = [];
  for (const [from, to, declaration] of blocks) {
    if (touched(from, to)) continue;
    ranges.push(Decoration.replace({ widget: new Docs(state.sliceDoc(from, to), declaration, from), block: true }).range(from, to));
  }
  return Decoration.set(ranges);
}

const build = (state: EditorState): Field => {
  const blocks = findBlocks(state);
  return { blocks, set: decorate(state, blocks) };
};

/** Whether an edit can add, remove or change a block: it touches one (or the line under it), or has a comment mark in it. */
export function reshapes(tr: Transaction, blocks: Block[]): boolean {
  let found = false;
  tr.changes.iterChanges((fromA, toA, _fromB, _toB, inserted) => {
    if (found) return;
    const gone = toA > fromA ? tr.startState.sliceDoc(fromA, toA) : "";
    if (/[/*]/.test(gone) || /[/*]/.test(inserted.toString())) found = true;
    // Up to the end of the declaration line, whose text the widget shows.
    else found = blocks.some(([from, to, line]) => fromA <= to + 1 + line.length + 1 && toA >= from);
  });
  return found;
}

export const jsdocBlocks = () =>
  StateField.define<Field>({
    create: build,
    update: (value, tr) => {
      if (tr.docChanged) {
        if (reshapes(tr, value.blocks)) return build(tr.state);
        // Same blocks, moved: no need to read the whole text again.
        const blocks = value.blocks.map(([from, to, line]): Block => [tr.changes.mapPos(from, 1), tr.changes.mapPos(to, -1), line]);
        return { blocks, set: decorate(tr.state, blocks) };
      }
      return tr.selection ? { blocks: value.blocks, set: decorate(tr.state, value.blocks) } : value;
    },
    provide: (f) => EditorView.decorations.from(f, (value) => value.set),
  });

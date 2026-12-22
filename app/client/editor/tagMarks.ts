/** With the caret in a start or end tag, both tags get a soft background (HTML, JSX, Vue, XML). */
import { syntaxTree } from "@codemirror/language";
import type { EditorState } from "@codemirror/state";
import { Decoration, EditorView } from "@codemirror/view";
import { Facet, StateField } from "@codemirror/state";
import type { SyntaxNode } from "@lezer/common";
import { htmlAt } from "./html";
import { toFile } from "./htmlStrings";

const OPEN = new Set(["OpenTag", "JSXOpenTag", "SelfClosingTag", "JSXSelfClosingTag"]);
const CLOSE = new Set(["CloseTag", "JSXCloseTag", "MismatchedCloseTag"]);
const ELEMENT = new Set(["Element", "JSXElement"]);

export type TagPair = { name: string; open: { from: number; to: number }; close?: { from: number; to: number } };

/** Only the tags inside strings count, as in a `.ts` file. */
export const tagsInStrings = Facet.define<boolean, boolean>({ combine: (values) => values.includes(true) });

/** The tag the caret is in, and the one that goes with it. */
export function tagAt(state: EditorState, pos: number): TagPair | undefined {
  const page = htmlAt(state, pos);
  if (!page) return state.facet(tagsInStrings) ? undefined : tagIn(state, pos);
  const pair = tagIn(page.state, page.pos);
  const place = ({ from, to }: { from: number; to: number }) => ({ from: toFile(page.html, from), to: toFile(page.html, to) });
  return pair && { name: pair.name, open: place(pair.open), close: pair.close && place(pair.close) };
}

function tagIn(state: EditorState, pos: number): TagPair | undefined {
  const tree = syntaxTree(state);
  for (const side of [-1, 1] as const) {
    for (let node: SyntaxNode | null = tree.resolveInner(pos, side); node; node = node.parent) {
      if (!OPEN.has(node.name) && !CLOSE.has(node.name)) continue;
      if (pos < node.from || pos > node.to) break;
      const parent = node.parent;
      const element = parent && ELEMENT.has(parent.name) ? parent : undefined;
      const first = element?.firstChild;
      const last = element?.lastChild;
      const open = element && first && OPEN.has(first.name) ? first : OPEN.has(node.name) ? node : undefined;
      if (!open) return;
      const close = last && CLOSE.has(last.name) && last !== open ? last : undefined;
      const name = state.sliceDoc(open.from, open.to).match(/^<\s*([^\s>/]*)/)?.[1] ?? "";
      return {
        name,
        open: { from: open.from, to: open.to },
        close: close ? { from: close.from, to: close.to } : undefined,
      };
    }
  }
}

const mark = Decoration.mark({ class: "cm-tag-match" });

const marks = StateField.define({
  create: () => Decoration.none,
  update(set, tr) {
    if (!tr.docChanged && !tr.selection && syntaxTree(tr.state) === syntaxTree(tr.startState)) return set;
    if (!tr.state.selection.main.empty) return Decoration.none;
    const pair = tagAt(tr.state, tr.state.selection.main.head);
    if (!pair?.close) return Decoration.none;
    // Only the tag itself (`<span`), not its attributes; the close tag is short already.
    const head = tr.state.sliceDoc(pair.open.from, pair.open.to).match(/^<\s*[^\s>/]*/)?.[0].length ?? 0;
    if (!head) return Decoration.none;
    return Decoration.set([mark.range(pair.open.from, pair.open.from + head), mark.range(pair.close.from, pair.close.to)], true);
  },
  provide: (field) => EditorView.decorations.from(field),
});

export const tagMarks = [
  marks,
  EditorView.theme({
    ".cm-tag-match": { backgroundColor: "var(--symbol-use, color-mix(in srgb, var(--syn-link) 22%, transparent))", borderRadius: "2px" },
  }),
];

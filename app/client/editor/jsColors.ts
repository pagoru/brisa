import { syntaxTree } from "@codemirror/language";
import type { EditorState } from "@codemirror/state";
import { Decoration, EditorView, ViewPlugin, type ViewUpdate } from "@codemirror/view";
import { jsTokens } from "./jsTokens";

const mark = (name: string) => Decoration.mark({ class: `cm-js-${name}` });

const marks = {
  keyword: mark("keyword"),
  function: mark("function"),
  typeParameter: mark("typeParameter"),
  meta: mark("meta"),
  doc: mark("doc"),
  docTag: mark("docTag"),
  url: mark("url"),
};

const decorate = (state: EditorState) =>
  Decoration.set(
    jsTokens(syntaxTree(state), (from, to) => state.sliceDoc(from, to))
      .map(({ from, to, kind }) => marks[kind].range(from, to)),
    true,
  );

const plugin = ViewPlugin.fromClass(
  class {
    decorations;
    constructor(view: EditorView) {
      this.decorations = decorate(view.state);
    }
    update({ state, startState }: ViewUpdate) {
      // The tree also changes without an edit: the grammar arrives late and parses in steps.
      if (syntaxTree(state) !== syntaxTree(startState)) this.decorations = decorate(state);
    }
  },
  { decorations: (value) => value.decorations },
);

/** Each rule also reaches the spans inside, whichever way CodeMirror nests them with the grammar's. */
const rule = (name: string) => `.cm-js-${name}, .cm-js-${name} *`;

export const jsColors = [
  plugin,
  EditorView.theme({
    [rule("doc")]: { color: "var(--syn-doc)", fontStyle: "italic" },
    ".cm-content .cm-js-docTag, .cm-content .cm-js-docTag *": { fontWeight: "bold", textDecoration: "underline" },
    ".cm-content .cm-js-url, .cm-content .cm-js-url *": { textDecoration: "underline" },
    [rule("keyword")]: { color: "var(--syn-keyword)" },
    [rule("function")]: { color: "var(--syn-function)" },
    [rule("typeParameter")]: { color: "var(--syn-type-parameter)" },
    [rule("meta")]: { color: "var(--syn-meta)" },
  }),
];

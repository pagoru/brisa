import { syntaxTree } from "@codemirror/language";
import type { EditorState } from "@codemirror/state";
import { Decoration, EditorView, ViewPlugin, type ViewUpdate } from "@codemirror/view";
import { jsTokens } from "./jsTokens";

const marks = {
  keyword: Decoration.mark({ class: "cm-js-keyword" }),
  function: Decoration.mark({ class: "cm-js-function" }),
  global: Decoration.mark({ class: "cm-js-global" }),
  doc: Decoration.mark({ class: "cm-js-doc" }),
};

export const jsMarks = marks;

const decorate = (state: EditorState) =>
  Decoration.set(
    jsTokens(syntaxTree(state), (from, to) => state.sliceDoc(from, to))
      .map(({ from, to, kind }) => marks[kind].range(from, to)),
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
    [rule("keyword")]: { color: "var(--syn-keyword)" },
    [rule("function")]: { color: "var(--syn-function)" },
    [rule("global")]: {
      color: "var(--syn-global)",
      fontStyle: "var(--syn-global-style)",
      fontWeight: "var(--syn-global-weight)",
    },
  }),
];

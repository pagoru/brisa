import { syntaxTree } from "@codemirror/language";
import type { EditorState } from "@codemirror/state";
import { Decoration, EditorView, ViewPlugin, type ViewUpdate } from "@codemirror/view";
import { jsTokens, type Token } from "./jsTokens";
import { regexHover } from "./regexHover";

const mark = (name: string) => Decoration.mark({ class: `cm-js-${name}` });

/** Each rule also reaches the spans inside, whichever way CodeMirror nests them with the grammar's. */
function rule(name: string) {
  return `.cm-js-${name}, .cm-js-${name} *`;
}

const REGEX = ["text", "group", "class", "quantifier", "anchor", "escape", "alternation", "flag"] as const;

const marks = Object.fromEntries(
  ["keyword", "function", "typeParameter", "meta", "doc", "docTag", "url", ...REGEX.map((kind) => `regex-${kind}`)]
    .map((name) => [name, mark(name)]),
) as Record<Token["kind"], Decoration>;

/** The parts of a regular expression, also in the popup that explains it. */
const regexRules = Object.fromEntries(REGEX.map((kind) => [
  rule(`regex-${kind}`),
  { color: `var(--regex-${kind})`, fontWeight: kind === "anchor" || kind === "alternation" ? "bold" : "inherit" },
]));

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

export const jsColors = [
  plugin,
  regexHover,
  EditorView.theme({
    [rule("doc")]: { color: "var(--syn-doc)", fontStyle: "italic" },
    ".cm-content .cm-js-docTag, .cm-content .cm-js-docTag *": { fontWeight: "bold", textDecoration: "underline" },
    ".cm-content .cm-js-url, .cm-content .cm-js-url *": { textDecoration: "underline" },
    [rule("keyword")]: { color: "var(--syn-keyword)" },
    [rule("function")]: { color: "var(--syn-function)" },
    [rule("typeParameter")]: { color: "var(--syn-type-parameter)" },
    [rule("meta")]: { color: "var(--syn-meta)" },
    ...regexRules,
  }),
];

import { syntaxTree } from "@codemirror/language";
import { StateEffect, type EditorState } from "@codemirror/state";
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

/** Asks the colors to be worked out again once typing pauses. */
const refresh = StateEffect.define<null>();

const plugin = ViewPlugin.fromClass(
  class {
    decorations;
    timer: ReturnType<typeof setTimeout> | undefined;
    constructor(readonly view: EditorView) {
      this.decorations = decorate(view.state);
    }
    update({ state, startState, changes, docChanged, transactions }: ViewUpdate) {
      if (transactions.some((t) => t.effects.some((e) => e.is(refresh)))) {
        this.decorations = decorate(state);
      } else if (docChanged) {
        // Walking the whole tree on every key is what makes a big file feel slow: keep the old colors where
        // they were and work out the new ones after a short pause.
        this.decorations = this.decorations.map(changes);
        clearTimeout(this.timer);
        this.timer = setTimeout(() => this.view.dispatch({ effects: refresh.of(null) }), 200);
      } else if (syntaxTree(state) !== syntaxTree(startState)) {
        // The grammar arrives late and parses in steps.
        this.decorations = decorate(state);
      }
    }
    destroy() {
      clearTimeout(this.timer);
    }
  },
  { decorations: (value) => value.decorations },
);

export const jsTheme: Record<string, Record<string, string>> = {
  [rule("doc")]: { color: "var(--syn-doc)", fontStyle: "italic" },
  ".cm-content .cm-js-docTag, .cm-content .cm-js-docTag *": { fontWeight: "bold", textDecoration: "underline" },
  ".cm-content .cm-js-url, .cm-content .cm-js-url *": { textDecoration: "underline" },
  [rule("keyword")]: { color: "var(--syn-keyword)" },
  [rule("function")]: { color: "var(--syn-function)" },
  [rule("typeParameter")]: { color: "var(--syn-type-parameter)" },
  [rule("meta")]: { color: "var(--syn-meta)" },
  ...regexRules,
};

export const jsColors = [plugin, regexHover, EditorView.theme(jsTheme)];

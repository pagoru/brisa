import { syntaxTree } from "@codemirror/language";
import { Decoration, EditorView, ViewPlugin, type ViewUpdate } from "@codemirror/view";
import { yamlTokens, type Type } from "./yamlTokens";

const COLORS: Record<Type, string> = { string: "string", number: "number", boolean: "keyword", null: "meta" };

const marks = Object.fromEntries(
  Object.keys(COLORS).map((type) => [type, Decoration.mark({ class: `cm-yaml-${type}` })]),
);

const decorate = ({ state, visibleRanges }: EditorView) =>
  Decoration.set(
    visibleRanges.flatMap(({ from, to }) =>
      yamlTokens(syntaxTree(state), (a, b) => state.sliceDoc(a, b), from, to)
        .filter((token) => token.to > token.from)
        .map((token) => marks[token.type].range(token.from, token.to))
    ),
    true,
  );

const plugin = ViewPlugin.fromClass(
  class {
    decorations;
    constructor(view: EditorView) {
      this.decorations = decorate(view);
    }
    update(update: ViewUpdate) {
      if (update.viewportChanged || syntaxTree(update.state) !== syntaxTree(update.startState)) {
        this.decorations = decorate(update.view);
      }
    }
  },
  { decorations: (value) => value.decorations },
);

export const yamlColors = [
  plugin,
  EditorView.theme(
    Object.fromEntries(
      Object.entries(COLORS).map(([type, color]) => [
        `.cm-yaml-${type}, .cm-yaml-${type} *`,
        { color: `var(--syn-${color})` },
      ]),
    ),
  ),
];

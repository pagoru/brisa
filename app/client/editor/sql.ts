/** Colors and completes the SQL written inside strings. */
import type { Completion, CompletionContext, CompletionResult } from "@codemirror/autocomplete";
import { syntaxTree } from "@codemirror/language";
import { EditorState, Facet, type Range } from "@codemirror/state";
import { Decoration, EditorView, ViewPlugin, type ViewUpdate } from "@codemirror/view";
import { type Host, hostOf } from "./hostStrings";
import { sqlMarks, sqlWordAt } from "./sqlStrings";
import { KEYWORDS, type SqlKind, TYPES } from "./sqlText";

const COLORS: Record<SqlKind, string> = {
  keyword: "var(--syn-keyword)",
  function: "var(--syn-function)",
  number: "var(--syn-number)",
  comment: "var(--syn-comment)",
  placeholder: "var(--syn-special)",
  text: "var(--editor-text)",
};
const marks = Object.fromEntries(
  Object.keys(COLORS).map((kind) => [kind, Decoration.mark({ class: `cm-sql-${kind}` })]),
) as Record<SqlKind, Decoration>;

// Offsets count a line break as one character, whatever the file has.
const slicer = (state: EditorState) => (from: number, to: number) => state.doc.sliceString(from, to);

/** Only what is on screen, so it can follow every key in a file of any size. */
function decorate({ state, visibleRanges }: EditorView, host: Host) {
  const found = new Map<number, Range<Decoration>>();
  for (const { from, to } of visibleRanges) {
    for (const mark of sqlMarks(syntaxTree(state), slicer(state), host, from, to)) {
      found.set(mark.from, marks[mark.kind].range(mark.from, mark.to));
    }
  }
  return Decoration.set([...found.values()], true);
}

const colors = (host: Host) =>
  ViewPlugin.fromClass(
    class {
      decorations;
      constructor(view: EditorView) {
        this.decorations = decorate(view, host);
      }
      update(update: ViewUpdate) {
        if (update.docChanged || update.viewportChanged || syntaxTree(update.state) !== syntaxTree(update.startState)) {
          this.decorations = decorate(update.view, host);
        }
      }
    },
    { decorations: (value) => value.decorations },
  );

const sqlHost = Facet.define<Host, Host | undefined>({ combine: (values) => values[0] });

/** SQL keywords when the cursor is in a SQL string. `null` elsewhere, and with the setting off. */
export function sqlCompletion({ state, pos, explicit }: CompletionContext): CompletionResult | null {
  const host = state.facet(sqlHost);
  const at = host && sqlWordAt(syntaxTree(state), slicer(state), host, pos);
  if (!at || (!explicit && !at.word)) return null;
  const option = (type: string) => (word: string): Completion => ({ label: at.lower ? word.toLowerCase() : word, type });
  return { from: at.from, options: [...KEYWORDS.map(option("keyword")), ...TYPES.map(option("type"))], validFor: /^\w*$/ };
}

export const sqlTheme = Object.fromEntries(
  Object.entries(COLORS).map(([kind, color]) => [`.cm-sql-${kind}, .cm-sql-${kind} *`, { color }]),
);
const theme = EditorView.theme(sqlTheme);
// Where no language service brings its own completion. With one, `completions` asks `sqlCompletion` first.
const completion = EditorState.languageData.of(() => [{ autocomplete: sqlCompletion }]);

export function sqlStrings(path: string) {
  const host = hostOf(path);
  return host ? [sqlHost.of(host), colors(host), completion, theme] : [];
}

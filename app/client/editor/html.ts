/** Colors and completes the HTML written inside strings, and closes its tags. See docs/html-strings.md. */
import type { CompletionContext, CompletionResult } from "@codemirror/autocomplete";
import { type LanguageSupport, syntaxTree } from "@codemirror/language";
import { EditorState, Facet, Prec, type Range, StateEffect } from "@codemirror/state";
import { Decoration, type DecorationSet, EditorView, ViewPlugin, type ViewUpdate } from "@codemirror/view";
import type { Tree } from "@lezer/common";
import { type Host, hostOf } from "./hostStrings";
import { completePage, htmlMarks, inClassValue, pageAt, typeInHtml } from "./htmlStrings";
import { syntaxOf } from "./theme";

let support: LanguageSupport | undefined;
let loading: Promise<unknown> | undefined;
/** On demand, as every grammar. */
const load = () => loading ??= import("@codemirror/lang-html").then(({ html }) => (support = html()));
/** Asks for the colors again: the grammar is here, or typing paused. */
const refresh = StateEffect.define<null>();

const htmlHost = Facet.define<Host, Host | undefined>({ combine: (values) => values[0] });
// Offsets count a line break as one character, whatever the file has.
const slicer = (state: EditorState) => (from: number, to: number) => state.doc.sliceString(from, to);

const { highlighters, extension: styles } = syntaxOf("a.html");
const plain = Decoration.mark({ class: "cm-html-text" });

type Marks = { texts: DecorationSet; tokens: DecorationSet };
/** A pass over a very long page that took more milliseconds than this waits for a pause in typing. */
const SLOW = 8;
const NONE: Marks = { texts: Decoration.none, tokens: Decoration.none };

const colors = (host: Host) =>
  ViewPlugin.fromClass(
    class {
      marks = NONE;
      kept = new Map<string, Tree>();
      open = true;
      took = 0;
      timer: ReturnType<typeof setTimeout> | undefined;
      constructor(readonly view: EditorView) {
        this.marks = this.decorate(view);
        if (!support) load().then(() => this.open && view.dispatch({ effects: refresh.of(null) }), console.error);
      }
      update({ view, state, startState, changes, docChanged, viewportChanged, transactions }: ViewUpdate) {
        if (docChanged && this.took > SLOW) {
          this.marks = { texts: this.marks.texts.map(changes), tokens: this.marks.tokens.map(changes) };
          clearTimeout(this.timer);
          this.timer = setTimeout(() => this.view.dispatch({ effects: refresh.of(null) }), 200);
        } else if (
          docChanged || viewportChanged || transactions.some((it) => it.effects.some((effect) => effect.is(refresh))) ||
          (syntaxTree(state) !== syntaxTree(startState) && !this.timer)
        ) this.marks = this.decorate(view);
      }
      /** Only what is on screen, and only strings that changed are read again. */
      decorate({ state, viewport: { from, to } }: EditorView): Marks {
        clearTimeout(this.timer);
        this.timer = undefined;
        if (!support) return NONE;
        const start = performance.now();
        const found = htmlMarks(syntaxTree(state), slicer(state), host, support.language.parser, highlighters, from, to, this.kept);
        this.took = performance.now() - start;
        const tokens: Range<Decoration>[] = found.tokens.map((it) => Decoration.mark({ class: it.classes }).range(it.from, it.to));
        return { texts: Decoration.set(found.texts.map((it) => plain.range(it.from, it.to)), true), tokens: Decoration.set(tokens, true) };
      }
      destroy() {
        this.open = false;
        clearTimeout(this.timer);
      }
    },
    {
      // The first is drawn inside the second, and both inside the color of the string.
      provide: (plugin) => [
        Prec.highest(EditorView.decorations.of((view) => view.plugin(plugin)?.marks.tokens ?? Decoration.none)),
        Prec.highest(EditorView.decorations.of((view) => view.plugin(plugin)?.marks.texts ?? Decoration.none)),
      ],
    },
  );

/** The page in the string at `pos`, if that is HTML. */
export function htmlAt(state: EditorState, pos: number, unfinished?: "typing" | "asked") {
  const host = state.facet(htmlHost);
  return host && support && pageAt(syntaxTree(state), slicer(state), host, support, pos, unfinished);
}

/** What HTML offers when the cursor is in an HTML string. `null` elsewhere, and with the setting off. */
export function htmlCompletion({ state, pos, explicit }: CompletionContext): CompletionResult | null {
  const page = htmlAt(state, pos, explicit ? "asked" : "typing");
  return page ? completePage(page, explicit) : null;
}

/** Whether class names go at `pos`: `'<b class="|">'`. */
export function inHtmlClass(state: EditorState, pos: number) {
  const page = htmlAt(state, pos, "typing");
  return !!page && inClassValue(page);
}

const typing = EditorView.inputHandler.of((view, from, to, text) => {
  const { state } = view;
  const host = state.facet(htmlHost);
  if (!host || !support || from !== to || view.composing || state.readOnly || state.selection.ranges.length > 1) return false;
  const edit = typeInHtml(syntaxTree(state), slicer(state), host, support, from, text);
  if (!edit) return false;
  view.dispatch({
    changes: { from, insert: edit.insert },
    selection: { anchor: from + edit.cursor },
    userEvent: text === "=" ? "input.type" : "input.complete",
    scrollIntoView: true,
  });
  return true;
});

const theme = EditorView.theme({ ".cm-html-text": { color: "var(--editor-text)" } });
// Where no language service brings its own completion. With one, `completions` asks `htmlCompletion` first.
const completion = EditorState.languageData.of(() => [{ autocomplete: htmlCompletion }]);

export function htmlStrings(path: string) {
  const host = hostOf(path);
  return host ? [htmlHost.of(host), colors(host), typing, completion, styles, theme] : [];
}

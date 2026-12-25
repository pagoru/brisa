/** Paints what the type service says about names, kept in place while it is asked again. */
import { StateEffect, StateField } from "@codemirror/state";
import { Decoration, EditorView, ViewPlugin, type ViewUpdate, type DecorationSet } from "@codemirror/view";
import type { Color } from "../../core/types/colors";
import { whenIdle } from "../typing";

export type TypeColor = Color;

/** The service knows more than the grammar, so these rules outweigh the grammar's and `jsColors`. */
const plain = { fontStyle: "normal", fontWeight: "normal" };
const text = { ...plain, color: "var(--editor-text)" };
const styles: Record<Color["kind"], Record<string, string>> = {
  keyword: { color: "var(--syn-keyword)" },
  function: { ...plain, color: "var(--syn-function)" },
  staticFunction: { color: "var(--syn-function)", fontStyle: "italic" },
  global: {
    color: "var(--syn-global)",
    fontStyle: "var(--syn-global-style)",
    fontWeight: "var(--syn-global-weight)",
  },
  property: { ...plain, color: "var(--syn-property)" },
  staticProperty: { color: "var(--syn-property)", fontStyle: "italic" },
  typeParameter: { ...plain, color: "var(--syn-type-parameter)" },
  meta: { color: "var(--syn-meta)" },
  className: text,
  variable: text,
  parameter: text,
  text,
};

/** The finer kinds have no style here: color schemes give them one (schemes/scheme.ts). */
const marks = new Map<string, Decoration>();
function mark({ kind, roles = [] }: TypeColor) {
  const name = [kind, ...roles].map((it) => `cm-ts-${it}`).join(" ");
  if (!marks.has(name)) marks.set(name, Decoration.mark({ class: name }));
  return marks.get(name)!;
}

export const typeTheme = Object.fromEntries(
  Object.entries(styles).map(([kind, style]) => [`.cm-content .cm-ts-${kind}, .cm-content .cm-ts-${kind} *`, style]),
);
const theme = EditorView.theme(typeTheme);

const paint = StateEffect.define<TypeColor[]>();

const painted = StateField.define<DecorationSet>({
  create: () => Decoration.none,
  update(set, transaction) {
    set = set.map(transaction.changes);
    for (const effect of transaction.effects) {
      if (effect.is(paint)) {
        set = Decoration.set(effect.value.map((it) => mark(it).range(it.from, it.to)), true);
      }
    }
    return set;
  },
  provide: (field) => EditorView.decorations.from(field),
});

/** `stale` says when something outside the file changed, so the answer may have too. */
export function typeColors(ask: (view: EditorView) => Promise<TypeColor[]>, stale: (update: ViewUpdate) => boolean) {
  const asking = ViewPlugin.define((view) => {
    let timer = 0;
    const request = (delay: number) => {
      clearTimeout(timer);
      // Painting waits for a pause in typing, so the type service stays free for completion.
      timer = window.setTimeout(async () => {
        await whenIdle();
        const asked = view.state.doc;
        ask(view).then((found) => {
          // After more typing the offsets are old; the next request is already on its way.
          if (view.state.doc === asked) view.dispatch({ effects: paint.of(found) });
        }, () => {});
      }, delay);
    };
    request(0);
    return {
      update(update) {
        if (update.docChanged || stale(update)) request(300);
      },
      destroy: () => clearTimeout(timer),
    };
  });
  return [theme, painted, asking];
}

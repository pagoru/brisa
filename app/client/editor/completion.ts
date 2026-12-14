/** The completion popup, after WebStorm: kind icon, name, parameters, type, and docs beside it. */
import { acceptCompletion, autocompletion, startCompletion, type Completion, type CompletionSource } from "@codemirror/autocomplete";
import { Prec, StateEffect, StateField } from "@codemirror/state";
import { type EditorView, keymap, showTooltip, type Tooltip, ViewPlugin } from "@codemirror/view";

export type Option = Completion & {
  /** The kind TypeScript names, such as `method` or `const`. */
  kind?: string;
  /** Shown at the right edge of the row. */
  returns?: string;
  /** The library a name comes from when it is not imported yet; accepting it adds the import. */
  module?: string;
};

/** Every editor with the completion popup, to find the one a request came from. */
const editors = new Set<EditorView>();
const track = ViewPlugin.define((view) => {
  editors.add(view);
  return { destroy: () => editors.delete(view) };
});

/** The small box under the cursor while Ctrl+Space waits for suggestions: "Loading…", then "No suggestions" if none. */
const setHint = StateEffect.define<string | null>();
const hint = StateField.define<{ text: string; pos: number } | null>({
  create: () => null,
  update(value, tr) {
    for (const e of tr.effects) if (e.is(setHint)) return e.value ? { text: e.value, pos: tr.state.selection.main.head } : null;
    // Typing or moving the cursor away dismisses it; a selection set to the same place does not.
    return value && (tr.docChanged || tr.state.selection.main.head !== value.pos) ? null : value;
  },
  provide: (f) => showTooltip.compute([f], (state): Tooltip | null => {
    const v = state.field(f);
    if (!v) return null;
    return {
      pos: v.pos,
      above: false,
      create: () => {
        const dom = span("cm-completion-hint", v.text);
        return { dom };
      },
    };
  }),
});

const setHintOn = (view: EditorView, text: string | null) => view.dispatch({ effects: setHint.of(text) });

/** A name that only one library exports needs no choosing: it is taken at once. */
function wrap(source: CompletionSource): CompletionSource {
  return async (context) => {
    const same = context.explicit ? [...editors].filter((v) => v.state.doc === context.state.doc) : [];
    const view = same.find((v) => v.hasFocus) ?? same[0];
    const result = await source(context);
    if (!context.explicit) return result;
    // Only Ctrl+Space and Cmd+Space ask explicitly: the loading box ends with the answer.
    if (view && !context.aborted && view.state.doc === context.state.doc) {
      if (result?.options.length) setHintOn(view, null);
      else {
        setHintOn(view, "No suggestions");
        setTimeout(() => view.state.field(hint, false)?.text === "No suggestions" && setHintOn(view, null), 1200);
      }
    }
    if (!result || context.aborted || !view) return result;
    const word = context.state.sliceDoc(result.from, context.pos);
    const exact = result.options.filter((o) => o.label === word) as Option[];
    const [only] = exact;
    if (exact.length !== 1 || !only.module || view.state.doc !== context.state.doc || typeof only.apply !== "function") {
      return result;
    }
    setTimeout(() => (only.apply as Function)(view, only, result.from, context.pos));
    return null;
  };
}

/** A letter and a color per kind, as in WebStorm's round icons. */
const KINDS: Record<string, [string, string]> = {
  method: ["m", "orange"],
  function: ["f", "orange"],
  "local function": ["f", "orange"],
  property: ["p", "purple"],
  getter: ["p", "purple"],
  setter: ["p", "purple"],
  var: ["v", "react"],
  let: ["v", "react"],
  const: ["c", "react"],
  "local var": ["v", "react"],
  parameter: ["p", "react"],
  class: ["C", "blue"],
  interface: ["I", "green"],
  type: ["T", "green"],
  "type parameter": ["T", "green"],
  enum: ["E", "yellow"],
  "enum member": ["e", "yellow"],
  utility: ["u", "blue"],
  selector: [".", "purple"],
  variant: ["v", "yellow"],
  module: ["M", "gray"],
  alias: ["a", "gray"],
};

const span = (className: string, text: string) => {
  const node = document.createElement("span");
  node.className = className;
  node.textContent = text;
  return node;
};

function icon(completion: Completion) {
  const [letter, color] = KINDS[(completion as Option).kind ?? ""] ?? ["", ""];
  // Not every kind has an icon; keywords have none, as in WebStorm.
  const node = span(letter ? "cm-kind" : "cm-kind none", letter);
  if (color) node.style.setProperty("--kind", `var(--icon-${color})`);
  return node;
}

/** Ctrl+Space asks for suggestions at an unfinished name, and shows the loading box. Cmd+Space too, where the
 * system leaves it free (macOS gives it to Spotlight unless that is turned off). Ctrl is not Mod on a Mac, so both
 * are bound. It has to come before basicSetup, whose own popup binds Ctrl+Space and would win. */
export const completionKeys = Prec.highest(keymap.of(["Ctrl-Space", "Mod-Space"].map((key) => ({
  key,
  run: (view: EditorView) => {
    setHintOn(view, "Loading…");
    return startCompletion(view);
  },
  preventDefault: true,
}))));

export const completion = (source: CompletionSource) => [
  track,
  hint,
  // Tab takes the suggestion, as in WebStorm; without a popup it still indents.
  Prec.highest(keymap.of([{ key: "Tab", run: acceptCompletion }])),
  autocompletion({
    override: [wrap(source)],
    icons: false,
    maxRenderedOptions: 100,
    tooltipClass: () => "cm-webstorm",
    addToOptions: [
      // Before the label, and after the parameters.
      { render: icon, position: 20 },
      { render: (c) => span("cm-returns", (c as Option).returns ?? ""), position: 90 },
    ],
  }),
];

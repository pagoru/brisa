/** The completion popup, after WebStorm: kind icon, name, parameters, type, and docs beside it. */
import { completePlugins } from "../plugins/host/providers";
import { acceptCompletion, autocompletion, startCompletion, type Completion, type CompletionSource } from "@codemirror/autocomplete";
import { Prec } from "@codemirror/state";
import { type EditorView, keymap, ViewPlugin } from "@codemirror/view";
import { htmlCompletion } from "./html";
import { sqlCompletion } from "./sql";
import { completionPanel } from "./completionPanel";

export type Option = Completion & {
  /** The kind TypeScript names, such as `method` or `const`. */
  kind?: string;
  /** Shown at the right edge of the row. */
  returns?: string;
  /** The library a name comes from when it is not imported yet; accepting it adds the import. */
  module?: string;
  /** An attribute of a tag: Ctrl+Space on its full name writes the value part too. */
  attribute?: boolean;
  /** A word shown as a small badge in place of the round icon, for rows from outside the project (`JSR`, `@std`). */
  badge?: string;
};

/** Every editor with the completion popup, to find the one a request came from. */
const editors = new Set<EditorView>();
const track = ViewPlugin.define((view) => {
  editors.add(view);
  return { destroy: () => editors.delete(view) };
});

/** A name that only one library exports needs no choosing: it is taken at once. */
function wrap(source: CompletionSource, autoImport: () => boolean): CompletionSource {
  return async (context) => {
    const inside = sqlCompletion(context) ?? htmlCompletion(context);
    if (inside) return inside;
    const result = await source(context);
    if (!result || context.aborted || !context.explicit) return result;
    // Only Ctrl+Space and Cmd+Space ask explicitly.
    const same = [...editors].filter((v) => v.state.doc === context.state.doc);
    const view = same.find((v) => v.hasFocus) ?? same[0];
    if (!view) return result;
    const word = context.state.sliceDoc(result.from, context.pos);
    const exact = result.options.filter((o) => o.label === word) as Option[];
    const [only] = exact;
    if (exact.length !== 1 || (!(only.module && autoImport()) && !only.attribute) || view.state.doc !== context.state.doc || typeof only.apply !== "function") {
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
  /** A row from a package registry, not from the project. */
  search: ["⌕", "yellow"],
};

const span = (className: string, text: string) => {
  const node = document.createElement("span");
  node.className = className;
  node.textContent = text;
  return node;
};

export function icon(completion: Completion) {
  const badge = (completion as Option).badge;
  if (badge) return span(`cm-badge ${badge.replace("@", "")}`, badge);
  const [letter, color] = KINDS[(completion as Option).kind ?? ""] ?? ["", ""];
  // Not every kind has an icon; keywords have none, as in WebStorm.
  const node = span(letter ? "cm-kind" : "cm-kind none", letter);
  if (color) node.style.setProperty("--kind", `var(--icon-${color})`);
  return node;
}

/** `more` are sources that are asked beside the main one, such as package registries; their rows join the list. */
/** The docs of a row go to the dialog (completionPanel.ts), not to CodeMirror's own popup, which is hidden. */
const toPanel = (source: CompletionSource): CompletionSource => async (context) => {
  const result = await source(context);
  if (!result) return result;
  return { ...result, options: result.options.map((o) => ({ ...o, docs: o.info, info: undefined })) };
};

export const completion = (source: CompletionSource, more: CompletionSource[] = [], autoImport: () => boolean = () => true) => [
  track,
  completionPanel(icon),
  autocompletion({
    override: [toPanel(wrap(source, autoImport)), ...more.map(toPanel), toPanel(completePlugins)],
    icons: false,
    maxRenderedOptions: 100,
    tooltipClass: () => "cm-webstorm cm-native-hidden",
    addToOptions: [
      // Before the label, and after the parameters.
      { render: icon, position: 20 },
      { render: (c) => span("cm-returns", (c as Option).returns ?? ""), position: 90 },
    ],
  }),
  // Tab takes the suggestion, as in WebStorm; without a popup it still indents.
  Prec.highest(keymap.of([
    { key: "Tab", run: acceptCompletion },
    // Ctrl+Space asks for suggestions at an unfinished name, bound by the popup itself. Cmd+Space too, where the
    // system leaves it free (macOS gives it to Spotlight unless that is turned off).
    { key: "Mod-Space", run: startCompletion, preventDefault: true },
  ])),
];

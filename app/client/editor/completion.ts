/** The completion popup, after WebStorm: kind icon, name, parameters, type, and docs beside it. */
import { acceptCompletion, autocompletion, startCompletion, type Completion, type CompletionSource } from "@codemirror/autocomplete";
import { Prec } from "@codemirror/state";
import { keymap } from "@codemirror/view";

export type Option = Completion & {
  /** The kind TypeScript names, such as `method` or `const`. */
  kind?: string;
  /** Shown at the right edge of the row. */
  returns?: string;
};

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

export const completion = (source: CompletionSource) => [
  autocompletion({
    override: [source],
    icons: false,
    maxRenderedOptions: 100,
    tooltipClass: () => "cm-webstorm",
    addToOptions: [
      // Before the label, and after the parameters.
      { render: icon, position: 20 },
      { render: (c) => span("cm-returns", (c as Option).returns ?? ""), position: 90 },
    ],
  }),
  // Tab takes the suggestion, as in WebStorm; without a popup it still indents.
  Prec.highest(keymap.of([
    { key: "Tab", run: acceptCompletion },
    // Asks for suggestions at an unfinished name. Ctrl+Space on every system; Cmd+Space too where the
    // system leaves it free (macOS gives it to Spotlight unless that is turned off).
    { key: "Ctrl-Space", run: startCompletion, preventDefault: true },
    { key: "Mod-Space", run: startCompletion, preventDefault: true },
  ])),
];

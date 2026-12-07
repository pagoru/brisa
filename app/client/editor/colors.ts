import { syntaxTree } from "@codemirror/language";
import { Facet, type EditorState, type Range } from "@codemirror/state";
import { Decoration, EditorView, ViewPlugin, WidgetType, type DecorationSet, type ViewUpdate } from "@codemirror/view";
import { findColors, kindOf, rewrite, type Kind } from "./colorValues";

/** Longer lines are minified output, where highlighting is not worth the time. */
const LONGEST = 5000;

/** The square before a color. It is the system color input, so clicking it opens the picker. */
class Swatch extends WidgetType {
  constructor(readonly hex: string) {
    super();
  }
  eq(other: Swatch) {
    return other.hex === this.hex;
  }
  toDOM(view: EditorView) {
    const input = document.createElement("input");
    input.type = "color";
    input.className = "cm-swatch";
    input.title = "Pick a color";
    input.value = this.hex;
    input.addEventListener("input", () => pick(view, input));
    return input;
  }
  // Keeps the same element while picking, so the picker stays open.
  updateDOM(dom: HTMLElement) {
    const input = dom as HTMLInputElement;
    if (input.value !== this.hex) input.value = this.hex;
    return true;
  }
  ignoreEvent() {
    return true;
  }
}

function pick(view: EditorView, input: HTMLInputElement) {
  const at = view.posAtDOM(input);
  const line = view.state.doc.lineAt(at);
  const color = findColors(line.text.slice(0, LONGEST), kindOf(view.state.facet(path)))
    .find((it) => line.from + it.from === at);
  if (!color) return;
  view.dispatch({
    changes: { from: at, to: line.from + color.to, insert: rewrite(color.text, input.value) },
    userEvent: "input.color",
  });
}

const path = Facet.define<string, string>({ combine: (values) => values[0] ?? "" });

/** `#add` after `this.` or in a class body is a private member. */
const isPrivate = (state: EditorState, at: number) => syntaxTree(state).resolveInner(at, 1).name.startsWith("Private");

function decorate(view: EditorView, kind: Kind, swatches: boolean): DecorationSet {
  const ranges: Range<Decoration>[] = [];
  let done = 0;
  for (const visible of view.visibleRanges) {
    for (let at = Math.max(visible.from, done); at <= visible.to;) {
      const line = view.state.doc.lineAt(at);
      for (const color of findColors(line.text.slice(0, LONGEST), kind)) {
        const from = line.from + color.from;
        if (color.text[0] === "#" && kind === "script" && isPrivate(view.state, from)) continue;
        if (swatches && color.hex) ranges.push(Decoration.widget({ widget: new Swatch(color.hex), side: -1 }).range(from));
        const text = color.dark === undefined ? "" : `; --on-color: ${color.dark ? "#000" : "#fff"}`;
        ranges.push(
          Decoration.mark({
            class: color.dark === undefined ? "cm-color" : "cm-color cm-color-solid",
            attributes: { style: `background-color: ${css(color.text)}${text}` },
          }).range(from, line.from + color.to),
        );
      }
      at = done = line.to + 1;
    }
  }
  return Decoration.set(ranges, true);
}

const css = (text: string) => (/^0x/i.test(text) ? `#${text.slice(2)}` : text);

const style = EditorView.baseTheme({
  ".cm-color": { borderRadius: "3px" },
  ".cm-color-solid, .cm-color-solid *": { color: "var(--on-color) !important" },
  ".cm-swatch": {
    appearance: "none",
    WebkitAppearance: "none",
    width: "0.8em",
    height: "0.8em",
    margin: "0 0.35em 0 0",
    padding: "0",
    verticalAlign: "-0.05em",
    border: "1px solid var(--text-dim)",
    borderRadius: "3px",
    background: "none",
    overflow: "hidden",
    cursor: "pointer",
  },
  ".cm-swatch::-webkit-color-swatch-wrapper": { padding: "0" },
  ".cm-swatch::-webkit-color-swatch": { border: "none", borderRadius: "0" },
});

/** Paints color values with their own color, like the Color Highlighter plugin. */
export function colorHighlight(file: string, swatches: boolean) {
  const kind = kindOf(file);
  const plugin = ViewPlugin.fromClass(
    class {
      decorations: DecorationSet;
      constructor(view: EditorView) {
        this.decorations = decorate(view, kind, swatches);
      }
      update(update: ViewUpdate) {
        if (update.docChanged || update.viewportChanged || syntaxTree(update.state) !== syntaxTree(update.startState)) {
          this.decorations = decorate(update.view, kind, swatches);
        }
      }
    },
    { decorations: (it) => it.decorations },
  );
  return [path.of(file), plugin, style];
}

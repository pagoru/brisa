/** Colors for Tailwind's `@apply` and `@utility` in stylesheets, and the card of a custom utility. */
import { cssLanguage } from "@codemirror/lang-css";
import type { Range } from "@codemirror/state";
import { Decoration, EditorView, hoverTooltip, ViewPlugin, type ViewUpdate } from "@codemirror/view";
import { highlightCode } from "@lezer/highlight";
import type { Utility } from "../../core/types/classTypes.ts";
import { tailwindMarks } from "./tailwindMarks";
import { syntaxOf } from "./theme";
import type { Location } from "./typescript";

const SHEET = /\.(css|scss|less|pcss|postcss)$/i;
const COLORS = {
  keyword: "var(--syn-keyword)",
  name: "var(--syn-tag)",
  utility: "var(--editor-text)",
  variant: "var(--syn-special)",
  variable: "var(--syn-property)",
  string: "var(--syn-string)",
};

const theme = EditorView.theme(Object.fromEntries(
  // Over whatever the CSS grammar makes of these words, in every color scheme.
  Object.entries(COLORS).map(([kind, color]) => [`.cm-tw-${kind}, .cm-tw-${kind} *`, { color: `${color} !important` }]),
));

function decorate(view: EditorView) {
  const found: Range<Decoration>[] = tailwindMarks(view.state.doc.toString())
    .map(({ from, to, kind }) => Decoration.mark({ class: `cm-tw-${kind}` }).range(from, to));
  return Decoration.set(found, true);
}

const colors = ViewPlugin.fromClass(
  class {
    decorations;
    constructor(view: EditorView) {
      this.decorations = decorate(view);
    }
    update(update: ViewUpdate) {
      if (update.docChanged) this.decorations = decorate(update.view);
    }
  },
  { decorations: (value) => value.decorations },
);

export const tailwindCss = (path: string) => (SHEET.test(path) ? [colors, theme] : []);

/** The `@utility` as the editor colors it. */
function sourceBlock(code: string) {
  const pre = document.createElement("pre");
  const { highlighters, extension } = syntaxOf("x.css");
  const marks = tailwindMarks(code);
  const add = (text: string, from: number, classes: string) => {
    // Cut where a Tailwind color starts or ends.
    for (let at = from; at < from + text.length;) {
      const mark = marks.find((m) => m.to > at && m.from < from + text.length);
      const inside = mark && mark.from <= at;
      const end = Math.min(from + text.length, mark ? (inside ? mark.to : mark.from) : Infinity);
      const span = pre.appendChild(document.createElement("span"));
      span.textContent = text.slice(at - from, end - from);
      span.className = inside ? `cm-tw-${mark.kind}` : classes;
      at = end;
    }
  };
  let at = 0;
  highlightCode(code, cssLanguage.parser.parse(code), highlighters, (text, classes) => {
    add(text, at, classes);
    at += text.length;
  }, () => (pre.append("\n"), at++));
  return { pre, extension };
}

/** The CSS Tailwind makes of it, colored as declarations. */
function outputBlock(css: string) {
  const pre = document.createElement("pre");
  highlightCode(css, cssLanguage.parser.parse(css), syntaxOf("x.css").highlighters, (text, classes) => {
    const span = pre.appendChild(document.createElement("span"));
    span.textContent = text;
    span.className = classes;
  }, () => pre.append("\n"));
  return pre;
}

type Options = {
  /** The custom class written at a place, if it is a class in markup or after `@apply`. */
  nameAt: (view: EditorView, offset: number) => { name: string; from: number; to: number } | undefined;
  ask: (view: EditorView, name: string) => Promise<Utility | null>;
  open: (to: Location) => void;
};

/** Hovering a class that is a `@utility` of the project shows the block and where it is. */
export function utilityHover({ nameAt, ask, open }: Options) {
  return [theme, syntaxOf("x.css").extension, hoverTooltip(async (view, offset) => {
    const name = nameAt(view, offset);
    if (!name) return null;
    const found = await ask(view, name.name).catch(() => null);
    if (!found) return null;
    return {
      pos: name.from,
      end: name.to,
      create: () => {
        const dom = document.createElement("div");
        dom.className = "cm-type-info";
        dom.append(sourceBlock(found.code).pre);
        if (found.css) dom.append(outputBlock(found.css));
        const where = dom.appendChild(document.createElement("p"));
        const link = document.createElement("span");
        link.className = "hl-link";
        link.textContent = `${found.file}:${found.line}`;
        link.style.cursor = "pointer";
        link.onclick = () => open({ path: found.path, line: found.line, column: 0 });
        where.style.padding = "0 10px 4px";
        where.append("Your utility in ", link);
        return { dom };
      },
    };
  })];
}

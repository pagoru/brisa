/** The vertical line at the page width limit: after the last column that Prettier's `printWidth` allows. */
import { StateEffect, StateField } from "@codemirror/state";
import { EditorView, ViewPlugin } from "@codemirror/view";
import { isZip } from "../archive/zip";
import { printWidths } from "../backend";

/** Prettier's own, and what shows until the project's is known. */
const DEFAULT = 80;

/** null: lines have no limit, so there is no line. */
export const setWidth = StateEffect.define<number | null>();

export const widthField = StateField.define<number | null>({
  create: () => DEFAULT,
  update: (width, tr) => tr.effects.reduce((last, effect) => (effect.is(setWidth) ? effect.value : last), width),
  // A background, so it follows the font, the zoom and the scroll without measuring, and costs nothing while typing.
  provide: (field) =>
    EditorView.contentAttributes.from(field, (width): Record<string, string> => (width === null ? {} : { class: "cm-width-line", style: `--print-width: ${width}` })),
});

type Open = { root: string; path: string; set: (width: number | null) => void };
const open = new Set<Open>();

/** Asks once for all the editors of a project. */
async function refresh(root: string, asking: Open[]) {
  if (!asking.length || isZip(root)) return;
  // The line stays where it is if this fails: it is only a hint.
  const widths = await printWidths(root, asking.map((it) => it.path)).catch(() => []);
  asking.forEach((it, i) => open.has(it) && widths[i] !== undefined && it.set(widths[i]));
}

if (typeof window !== "undefined") {
  window.addEventListener("brisa:fs", (event) => {
    const root = (event as CustomEvent<string>).detail;
    void refresh(root, [...open].filter((it) => it.root === root));
  });
}

export const widthLine = ({ root, path }: { root: string; path: string }) => [
  widthField,
  ViewPlugin.define((view) => {
    const mine: Open = {
      root,
      path,
      set: (width) => width !== view.state.field(widthField, false) && view.dispatch({ effects: setWidth.of(width) }),
    };
    open.add(mine);
    void refresh(root, [mine]);
    return { destroy: () => void open.delete(mine) };
  }),
  EditorView.baseTheme({
    ".cm-width-line": {
      // 6px: the space CodeMirror leaves before the text of a line.
      background: "linear-gradient(var(--width-line), var(--width-line)) calc(6px + var(--print-width) * 1ch) 0 / 1px 100% no-repeat",
    },
    "&": { "--width-line": "color-mix(in srgb, var(--editor-text) 14%, transparent)" },
  }),
];

/** Marks names with what they are, for color schemes that tell them apart (schemes/scheme.ts). Without one, nothing changes. */
import { syntaxTree } from "@codemirror/language";
import { StateEffect, type EditorState } from "@codemirror/state";
import { Decoration, ViewPlugin, type DecorationSet, type ViewUpdate } from "@codemirror/view";
import { isPhp } from "../php/files";
import { jsColors } from "./jsColors";
import { isTypeScript } from "./typescript";
import { phpNames, type Named } from "./phpNames";

const marks = new Map<string, Decoration>();
function mark(roles: string[]) {
  const name = roles.map((it) => `cm-role-${it}`).join(" ");
  if (!marks.has(name)) marks.set(name, Decoration.mark({ class: name }));
  return marks.get(name)!;
}
export const markNames = (names: Named[]): DecorationSet => Decoration.set(names.map(({ from, to, roles }) => mark(roles).range(from, to)), true);

const decorate = (state: EditorState) => markNames(phpNames(syntaxTree(state), (from, to) => state.sliceDoc(from, to)));
const refresh = StateEffect.define<null>();

/** As in `jsColors`: the tree is walked after a pause in typing, not on every key. */
const phpColors = ViewPlugin.define((view) => {
  let timer: ReturnType<typeof setTimeout> | undefined;
  return {
    decorations: decorate(view.state),
    update({ state, startState, changes, docChanged, transactions }: ViewUpdate) {
      if (transactions.some((t) => t.effects.some((e) => e.is(refresh)))) this.decorations = decorate(state);
      else if (docChanged) {
        this.decorations = this.decorations.map(changes);
        clearTimeout(timer);
        timer = setTimeout(() => view.dispatch({ effects: refresh.of(null) }), 200);
      } else if (syntaxTree(state) !== syntaxTree(startState)) this.decorations = decorate(state);
    },
    destroy: () => clearTimeout(timer),
  };
}, { decorations: (it) => it.decorations });

/** What the grammar's tags cannot say of a file's names, also where there is no type service or language server. */
export const nameColors = (path: string) => (isTypeScript(path) ? jsColors : isPhp(path) ? phpColors : []);

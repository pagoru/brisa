/** Goes from a class or an id in the markup to its CSS rules, and from a rule to the markup that uses it. */
import { type Extension, Prec, type Text } from "@codemirror/state";
import type { EditorView } from "@codemirror/view";
import type { Utility } from "../../core/types/classTypes.ts";
import { hasNames, nameAt, type NameAnswer, type NameQuery, type Names, namesIn } from "../../core/types/classText";
import { utilityHover } from "./tailwindCss";
import { symbolActions } from "./symbolActions";
import { type Location, request, type SymbolPopup } from "./typescript";

type Options = { root: string; path: string; onNavigate: (to: Location) => void; onSymbol: (popup?: SymbolPopup) => void };

/** Read when a place is asked about, once per state of the text. */
const read = new WeakMap<Text, Names>();

export function classNameAt(path: string, doc: Text, offset: number) {
  if (!hasNames(path)) return undefined;
  let names = read.get(doc);
  if (!names) read.set(doc, names = namesIn(path, doc.toString()));
  return nameAt(names, offset);
}

/** Says no elsewhere, so what else knows the language answers there. */
export function classLinks({ root, path, onNavigate, onSymbol }: Options): Extension {
  if (!hasNames(path)) return [];
  const at = (view: EditorView, offset: number) => classNameAt(path, view.state.doc, offset);
  const shown = ({ kind, name }: { kind: string; name: string }) => (kind === "id" ? "#" : ".") + name;
  const search = (view: EditorView, { name, kind }: Pick<NameQuery, "name" | "kind">, wanted: NameQuery["wanted"]) =>
    request<NameAnswer>(root, "classUses", path, view, { names: { name, kind, wanted } });

  const hover = utilityHover({
    nameAt: (view, offset) => {
      const name = at(view, offset);
      // On the `@utility` itself the code is already in sight.
      return name?.kind === "class" && name.side === "use" ? name : undefined;
    },
    ask: (view, name) => request<Utility | null>(root, "utility", path, view, { name }),
    open: onNavigate,
  });

  return [hover, Prec.high(symbolActions({
    handles: (view, offset) => at(view, offset) !== undefined,
    definition: async (view, offset) => {
      const name = at(view, offset);
      if (!name) return null;
      if (name.side === "rule") return { declaration: true };
      const { spots, tailwind } = await search(view, name, "rules");
      if (spots.length === 1) return spots[0];
      if (spots.length) return { title: `Rules of ${shown(name)}`, found: { name: shown(name), usages: spots } };
      return { message: tailwind ? `${shown(name)} comes from Tailwind, which has no file to open.` : `No stylesheet of this project has a rule for ${shown(name)}.` };
    },
    usages: async (view, offset) => {
      const name = at(view, offset);
      return name ? { name: shown(name), usages: (await search(view, name, "uses")).spots } : null;
    },
  }, { onNavigate, onSymbol }))];
}

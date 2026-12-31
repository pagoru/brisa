/** Go to definition, find usages and rename, by key, click and menu, whatever service knows the language. */
import { EditorView, type Command } from "@codemirror/view";
import type { Plan, Usages } from "../../core/types/usages.ts";
import { K, isMod } from "../keys";
import { shortcut } from "../keymap";
import { editorActions } from "./actions";
import { dismissHovers } from "./hoverGuard";
import type { Location, SymbolPopup } from "./typescript";

/** A name declared in more than one place. */
type Several = { title: string; found: Usages };

export type Symbols = {
  /** Where the name is declared; `declaration` when the position is that place. */
  definition: (view: EditorView, offset: number) => Promise<Location | { declaration: true } | Several | { message: string } | null>;
  usages: (view: EditorView, offset: number) => Promise<Usages | null>;
  rename?: (view: EditorView, offset: number) => Promise<Plan>;
  /** Whether these answer at a position; everywhere when unset. Elsewhere the next ones are asked. */
  handles?: (view: EditorView, offset: number) => boolean;
  /** Whether a symbol may take this name; JavaScript's rules when unset. */
  isName?: (name: string) => boolean;
};

type Options = { onNavigate: (to: Location) => void; onSymbol: (popup?: SymbolPopup) => void };

export function symbolActions(source: Symbols, { onNavigate, onSymbol }: Options) {
  /** Only the latest request may show its result. */
  let asked = 0;

  const handles = (view: EditorView, offset: number) => source.handles?.(view, offset) ?? true;

  const failed = (e: unknown) => onSymbol({ kind: "message", text: String(e) });

  /** A single usage is gone to at once, unless `list` asks to see it listed. */
  const findUsages = (view: EditorView, offset: number, list: boolean) => {
    const turn = ++asked;
    // Quick answers show no waiting popup first.
    const waiting = setTimeout(() => turn === asked && onSymbol({ kind: "usages" }), 250);
    source.usages(view, offset).then((found) => {
      clearTimeout(waiting);
      if (turn !== asked || !found) return;
      const [only, more] = found.usages;
      if (list || !only || more) return onSymbol({ kind: "usages", found });
      onSymbol();
      onNavigate(only);
    }, (e) => {
      clearTimeout(waiting);
      failed(e);
    });
    return true;
  };

  const rename = source.rename && ((view: EditorView, offset: number) => {
    const turn = ++asked;
    source.rename!(view, offset).then((plan) => {
      if (turn !== asked) return;
      if ("error" in plan) return onSymbol({ kind: "message", text: plan.error });
      // Inline: the field opens right at the name.
      const start = view.state.wordAt(offset)?.from ?? offset;
      const box = view.coordsAtPos(start);
      onSymbol({ kind: "rename", name: plan.name, plan, x: box?.left ?? 80, y: box?.bottom ?? 80, isName: source.isName });
    }, failed);
    return true;
  });

  /** From a usage to the definition; from the definition to its usages. */
  const follow = (view: EditorView, offset: number) => {
    const turn = ++asked;
    source.definition(view, offset).then((to) => {
      if (!to || turn !== asked) return;
      dismissHovers();
      if ("declaration" in to) findUsages(view, offset, false);
      else if ("found" in to) onSymbol({ kind: "usages", ...to });
      else if ("message" in to) onSymbol({ kind: "message", text: to.message });
      else onNavigate(to);
    }, () => {});
    return true;
  };

  const menu = (event: MouseEvent, view: EditorView) => {
    const offset = view.posAtCoords({ x: event.clientX, y: event.clientY });
    const word = offset === null ? null : view.state.wordAt(offset);
    // Anywhere else keeps the system's menu.
    if (offset === null || !word || /^\d/.test(view.state.sliceDoc(word.from, word.to)) || !handles(view, offset)) return false;
    event.preventDefault();
    const { main } = view.state.selection;
    const own = !main.empty && offset >= main.from && offset <= main.to;
    if (offset < main.from || offset > main.to) view.dispatch({ selection: { anchor: word.from, head: word.to } });
    const extract = view.state.facet(editorActions).find((it) => it.IntroduceVariable)?.IntroduceVariable as Command | undefined;
    const selected = () => view.state.sliceDoc(view.state.selection.main.from, view.state.selection.main.to);
    const replace = (text: string) => view.dispatch(view.state.replaceSelection(text), { userEvent: "input" });
    const act = (run: () => unknown) => () => {
      view.focus();
      run();
    };
    onSymbol({
      kind: "menu",
      x: event.clientX,
      y: event.clientY,
      items: [
        { label: "Go to Definition", hint: shortcut("GotoDeclaration"), run: act(() => follow(view, word.from)) },
        { label: "Find Usages", hint: shortcut("FindUsages"), run: act(() => findUsages(view, word.from, true)) },
        ...(rename ? [{ label: "Rename Symbol…", hint: shortcut("RenameElement"), run: act(() => rename(view, word.from)) }] : []),
        ...(extract && !view.state.readOnly
          ? [{
            label: "Extract Variable…",
            hint: shortcut("IntroduceVariable"),
            // The word is only what was clicked: the expressions around it are offered.
            run: act(() => (own || view.dispatch({ selection: { anchor: offset } }), extract(view))),
          }]
          : []),
        "separator",
        {
          label: "Cut",
          hint: K("⌘X"),
          run: act(() => navigator.clipboard.writeText(selected()).then(() => replace(""), failed)),
        },
        { label: "Copy", hint: K("⌘C"), run: act(() => navigator.clipboard.writeText(selected()).catch(failed)) },
        { label: "Paste", hint: K("⌘V"), run: act(() => navigator.clipboard.readText().then(replace, () => {})) },
      ],
    });
    return true;
  };

  const head = (view: EditorView) => view.state.selection.main.head;

  return [
    editorActions.of({
      GotoDeclaration: (view) => handles(view, head(view)) && follow(view, head(view)),
      FindUsages: (view) => handles(view, head(view)) && findUsages(view, head(view), true),
      ...(rename && { RenameElement: (view: EditorView) => handles(view, head(view)) && rename(view, head(view)) }),
    }),
    EditorView.domEventHandlers({
      mousedown: (event, view) => {
        const offset = event.button === 0 && isMod(event)
          ? view.posAtCoords({ x: event.clientX, y: event.clientY })
          : null;
        if (offset === null || !handles(view, offset)) return false;
        event.preventDefault();
        return follow(view, offset);
      },
      contextmenu: menu,
    }),
  ];
}

/** Extract Variable in an editor: which expression, how many of its places, and the change. */
import { EditorState, type Extension } from "@codemirror/state";
import type { EditorView } from "@codemirror/view";
import { editorActions } from "../actions";
import type { SymbolPopup } from "../typescript";
import { Extractor, languageFor, type Extraction, type Language } from "./extract";

type Show = (popup?: SymbolPopup) => void;

function extract(view: EditorView, language: Language, onSymbol: Show) {
  const say = (text: string) => (onSymbol({ kind: "message", text }), true);
  const { state } = view;
  if (state.readOnly) return say("This file cannot be changed.");
  const extractor = Extractor.of(state, language);
  if ("error" in extractor) return say(extractor.error);

  const menu = (items: { label: string; run: () => void }[]) => {
    const at = view.coordsAtPos(state.selection.main.from);
    onSymbol({ kind: "menu", x: at?.left ?? 80, y: at?.bottom ?? 80, items });
  };
  const apply = (found: Extraction, nodes: Extraction["all"]) => {
    view.focus();
    // Something else changed the text while the menu was open.
    if (view.state.doc !== state.doc) return;
    view.dispatch(extractor.apply(found, nodes));
  };
  const places = (found: Extraction) => {
    if (found.all.length === 1) return apply(found, found.all);
    menu([
      { label: "Replace only this one", run: () => apply(found, [found.node]) },
      { label: `Replace all ${found.all.length}`, run: () => apply(found, found.all) },
    ]);
  };

  const { main } = state.selection;
  if (!main.empty) {
    const found = extractor.at(main);
    if ("error" in found) return say(found.error);
    places(found);
    return true;
  }
  const around = extractor.around(main.head);
  if (!around.length) return say("There is no expression here to extract to a variable.");
  if (around.length === 1) places(around[0]);
  // The menu closes itself first, so a second one can open.
  else menu(around.map((found) => ({ label: extractor.label(found.node), run: () => places(found) })));
  return true;
}

export function extractVariable(path: string, onSymbol: Show): Extension {
  const language = languageFor(path);
  if (!language) return [];
  return [
    // For a cursor in each place of the name.
    EditorState.allowMultipleSelections.of(true),
    editorActions.of({ IntroduceVariable: (view) => extract(view, language, onSymbol) }),
  ];
}

/** WebStorm (macOS) editor shortcuts that differ from CodeMirror's defaults. */
import { copyLineDown, deleteLine, insertBlankLine, moveLineDown, moveLineUp } from "@codemirror/commands";
import { gotoLine, selectNextOccurrence } from "@codemirror/search";
import type { KeyBinding } from "@codemirror/view";
import { MAC } from "../keys";
import { openFind } from "./find";
import { moveStatementDown, moveStatementUp } from "./move";
import { deleteWordBackward } from "./wordDelete";

export const webstormKeymap: KeyBinding[] = [
  { key: "Mod-d", run: copyLineDown, preventDefault: true },
  // Word delete takes a whole chunk per press. Ctrl+Backspace is word delete off macOS, so line delete is Ctrl+Y there.
  { key: "Alt-Backspace", run: deleteWordBackward, preventDefault: true },
  { key: "Ctrl-Backspace", run: deleteWordBackward, preventDefault: true },
  { key: MAC ? "Mod-Backspace" : "Ctrl-y", run: deleteLine, preventDefault: true },
  { key: "Shift-Enter", run: insertBlankLine },
  { key: "Shift-Alt-ArrowUp", run: moveLineUp },
  { key: "Shift-Alt-ArrowDown", run: moveLineDown },
  { key: "Mod-Shift-ArrowUp", run: moveStatementUp, preventDefault: true },
  { key: "Mod-Shift-ArrowDown", run: moveStatementDown, preventDefault: true },
  { key: "Ctrl-g", run: selectNextOccurrence, preventDefault: true },
  { key: "Mod-l", run: gotoLine, preventDefault: true },
  { key: "Mod-f", run: (view) => openFind(view, false), scope: "editor search-panel", preventDefault: true },
  { key: "Mod-r", run: (view) => openFind(view, true), scope: "editor search-panel", preventDefault: true },
];

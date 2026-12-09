/** WebStorm (macOS) editor shortcuts that differ from CodeMirror's defaults. */
import { copyLineDown, deleteLine, insertBlankLine, moveLineDown, moveLineUp } from "@codemirror/commands";
import { gotoLine, selectNextOccurrence } from "@codemirror/search";
import type { KeyBinding } from "@codemirror/view";
import { openFind } from "./find";
import { moveStatementDown, moveStatementUp } from "./move";

export const webstormKeymap: KeyBinding[] = [
  { key: "Mod-d", run: copyLineDown, preventDefault: true },
  { key: "Mod-Backspace", run: deleteLine },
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

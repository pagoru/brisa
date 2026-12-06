/** WebStorm (macOS) editor shortcuts that differ from CodeMirror's defaults. */
import { copyLineDown, deleteLine, insertBlankLine, moveLineDown, moveLineUp } from "@codemirror/commands";
import { gotoLine, openSearchPanel, selectNextOccurrence } from "@codemirror/search";
import type { KeyBinding } from "@codemirror/view";

export const webstormKeymap: KeyBinding[] = [
  { key: "Mod-d", run: copyLineDown, preventDefault: true },
  { key: "Mod-Backspace", run: deleteLine },
  { key: "Shift-Enter", run: insertBlankLine },
  { key: "Shift-Alt-ArrowUp", run: moveLineUp },
  { key: "Shift-Alt-ArrowDown", run: moveLineDown },
  { key: "Ctrl-g", run: selectNextOccurrence, preventDefault: true },
  { key: "Mod-l", run: gotoLine, preventDefault: true },
  { key: "Mod-r", run: openSearchPanel, preventDefault: true },
];

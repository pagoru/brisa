/** The editing actions every editor has; their keys come from the keymap (see actions.ts). */
import { copyLineDown, deleteLine, insertBlankLine, moveLineDown, moveLineUp } from "@codemirror/commands";
import { findNext, findPrevious, selectNextOccurrence } from "@codemirror/search";
import { foldAll, foldCode, unfoldAll, unfoldCode } from "@codemirror/language";
import { setting } from "../settings/store";
import { editorActions } from "./actions";
import { openFind } from "./find";
import { openGotoLine } from "./gotoLine";
import "./gotoLine.css";
import { moveStatementDown, moveStatementUp } from "./move";
import { deleteWordBackward } from "./wordDelete";

export const baseActions = editorActions.of({
  EditorDuplicateLines: { run: copyLineDown, preventDefault: true },
  // Word delete takes a whole chunk per press.
  EditorDeleteToWordStart: { run: deleteWordBackward, preventDefault: true },
  EditorDeleteLine: { run: deleteLine, preventDefault: true },
  EditorStartNewLine: insertBlankLine,
  MoveLineUp: moveLineUp,
  MoveLineDown: moveLineDown,
  MoveStatementUp: { run: moveStatementUp, preventDefault: true },
  MoveStatementDown: { run: moveStatementDown, preventDefault: true },
  SelectNextOccurrence: { run: selectNextOccurrence, preventDefault: true },
  GotoLine: { run: openGotoLine, scope: "editor search-panel", preventDefault: true },
  Find: { run: (view) => openFind(view, !view.state.readOnly && setting("editor.findShowsReplace")), scope: "editor search-panel", preventDefault: true },
  Replace: { run: (view) => openFind(view, true), scope: "editor search-panel", preventDefault: true },
  FindNext: { run: findNext, scope: "editor search-panel", preventDefault: true },
  FindPrevious: { run: findPrevious, scope: "editor search-panel", preventDefault: true },
  CollapseRegion: foldCode,
  ExpandRegion: unfoldCode,
  CollapseAllRegions: foldAll,
  ExpandAllRegions: unfoldAll,
});

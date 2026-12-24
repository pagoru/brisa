/** What Brisa itself can do, as commands with an id that plugins run: its actions of the keymap, and opening each panel. */
import { editorActions } from "../../editor/actions";
import { buffers } from "../../editor/buffers";
import { keysOf } from "../../keymap";
import { actions, isActionId, type ActionId } from "../../keymap/bindings";
import { showSettings } from "../../project";
import { listPanels, showPanel } from "./cards";
import { problem } from "./errors";
import { projectOf } from "./projects";

/** The ones that have a name of their own. The rest go by their name in Settings > Keymap. */
const NAMES: Record<string, ActionId> = {
  "editor.save": "SaveAll", "editor.format": "ReformatCode", "editor.find": "Find", "editor.replace": "Replace", "editor.line": "GotoLine",
  "editor.definition": "GotoDeclaration", "editor.usages": "FindUsages", "editor.rename": "RenameElement", "editor.comment": "CommentByLineComment",
  "editor.close": "CloseContent", "terminal.new": "Brisa.NewTerminal", "changes.commit": "CheckinProject", "search.files": "GotoFile",
  "search.commands": "GotoAction", "search.text": "FindInPath", "editor.back": "Back", "editor.forward": "Forward",
};
const nameOf = (id: ActionId) => Object.keys(NAMES).find((name) => NAMES[name] === id) ?? id;
/** These wait for a place that only their own key has. */
const NOT_HERE: ActionId[] = ["OpenFile", "Brisa.NewTempProject", "PreviousProjectWindow", "NextProjectWindow", "Run"];

export type Known = { id: string; title: string; keys: string[] };

export function builtIn(root: string): Known[] {
  const open = projectOf(root);
  const own = (Object.keys(actions) as ActionId[]).filter((id) => !NOT_HERE.includes(id));
  return [
    ...own.map((id) => ({ id: nameOf(id), title: actions[id], keys: keysOf(id) })),
    ...(open ? listPanels(root, open.dock) : []).map((it) => ({ id: `${it.id}.show`, title: `Show ${it.title}`, keys: [] })),
    { id: "plugins.show", title: "Plugins", keys: [] },
  ];
}

/** Does an action in the editor that has the cursor, or had it last. */
function inEditor(root: string, id: ActionId) {
  const file = projectOf(root)?.file();
  const view = file ? buffers.get(file)?.view() : undefined;
  if (!view) return false;
  for (const handlers of view.state.facet(editorActions)) {
    const handler = handlers[id];
    const run = typeof handler === "function" ? handler : handler?.run;
    if (run?.(view)) return true;
  }
  return false;
}

/** Runs one of Brisa's own commands. False when there is no such command. */
export function runBuiltIn(root: string, id: string): boolean {
  const open = projectOf(root);
  if (!open) throw problem("cancelled", "The project is closed");
  if (id === "plugins.show") return showSettings("plugins"), true;
  const action = NAMES[id] ?? (isActionId(id) ? id : undefined);
  if (action && !NOT_HERE.includes(action)) return open.act(action) || inEditor(root, action) || true;
  const panel = /^(.+)\.show$/.exec(id)?.[1];
  if (!panel || !listPanels(root, open.dock).some((it) => it.id === panel)) return false;
  showPanel(root, open.dock, panel);
  return true;
}

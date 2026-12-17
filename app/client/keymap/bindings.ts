/**
 * Every shortcut Brisa has, by action, for each keymap. Ids follow IntelliJ's action ids, so a keymap
 * can be checked against IntelliJ's own files; Brisa's own actions start with `Brisa.`.
 *
 * Keys are written as CodeMirror writes them: modifiers (`Mod`, `Ctrl`, `Alt`, `Shift`, `Meta`) then the
 * key, joined with `-`. `Mod` is Cmd on macOS and Ctrl elsewhere. Pure: no DOM, no settings.
 */

export const actions = {
  // Window and cards
  GotoFile: "Search file names",
  GotoAction: "Search actions",
  FindInPath: "Find in files",
  OpenFile: "Open folder",
  "Brisa.NewTempProject": "New temporary project",
  PreviousProjectWindow: "Previous project",
  NextProjectWindow: "Next project",
  ShowSettings: "Settings",
  ActivateProjectToolWindow: "Show Project card",
  "Brisa.ShowTasks": "Show Tasks card",
  ActivateCommitToolWindow: "Show Changes card",
  ActivateVersionControlToolWindow: "Show Log card",
  CheckinProject: "Commit",
  SelectIn: "Select opened file",
  "Brisa.NewTerminal": "New terminal",
  MaximizeToolWindow: "Maximize or restore card",
  "Brisa.MinimizeCard": "Minimize or restore card",
  CloseContent: "Close tab",
  CloseAllEditorsButActive: "Close other tabs",
  CloseAllEditors: "Close all tabs",
  EditorIncreaseFontSize: "Editor text bigger",
  EditorDecreaseFontSize: "Editor text smaller",
  EditorResetFontSize: "Editor text normal",
  Run: "Run the selected task",
  Back: "Back to the previous place",
  Forward: "Forward to the next place",
  // Editor
  SaveAll: "Save",
  ReformatCode: "Format file",
  EditorDuplicateLines: "Duplicate line",
  EditorDeleteLine: "Delete line",
  EditorDeleteToWordStart: "Delete word chunk",
  EditorStartNewLine: "Start new line",
  MoveLineUp: "Move line up",
  MoveLineDown: "Move line down",
  MoveStatementUp: "Move statement up",
  MoveStatementDown: "Move statement down",
  SelectNextOccurrence: "Select next occurrence",
  GotoLine: "Go to line",
  Find: "Find in the file",
  Replace: "Replace in the file",
  FindNext: "Next match",
  FindPrevious: "Previous match",
  GotoDeclaration: "Go to definition",
  FindUsages: "Find usages",
  RenameElement: "Rename",
  CommentByLineComment: "Comment line",
  CommentByBlockComment: "Block comment",
  GotoNextError: "Next problem",
  GotoPreviousError: "Previous problem",
} as const;

export type ActionId = keyof typeof actions;
export type Bindings = Record<ActionId, string[]>;
export type KeymapName = "webstorm" | "eclipse";

/** WebStorm's macOS keys, as Brisa always had them. */
export const webstorm = (mac: boolean): Bindings => ({
  GotoFile: ["Mod-Shift-o"],
  GotoAction: ["Mod-Shift-a"],
  FindInPath: ["Mod-Shift-f"],
  OpenFile: ["Mod-o"],
  "Brisa.NewTempProject": ["Mod-Shift-n"],
  PreviousProjectWindow: ["Mod-Alt-["],
  NextProjectWindow: ["Mod-Alt-]"],
  ShowSettings: ["Mod-,"],
  ActivateProjectToolWindow: ["Mod-1"],
  "Brisa.ShowTasks": ["Mod-2"],
  ActivateCommitToolWindow: ["Mod-9"],
  ActivateVersionControlToolWindow: ["Mod-Shift-9"],
  CheckinProject: ["Mod-k"],
  SelectIn: ["Alt-F1"],
  "Brisa.NewTerminal": ["Alt-F12"],
  MaximizeToolWindow: ["Mod-Shift-F12"],
  "Brisa.MinimizeCard": ["Mod-Shift-m"],
  CloseContent: ["Mod-w"],
  CloseAllEditorsButActive: ["Mod-Alt-w"],
  CloseAllEditors: ["Mod-Shift-w"],
  EditorIncreaseFontSize: ["Mod-+", "Mod-="],
  EditorDecreaseFontSize: ["Mod--"],
  EditorResetFontSize: ["Mod-0"],
  Run: ["Shift-F10"],
  // IntelliJ's default keys; WebStorm's macOS ⌘[ and ⌘] are taken by the project switch here.
  Back: ["Mod-Alt-ArrowLeft"],
  Forward: ["Mod-Alt-ArrowRight"],
  SaveAll: ["Mod-s"],
  ReformatCode: ["Mod-Alt-l", "Ctrl-Alt-l"],
  EditorDuplicateLines: ["Mod-d"],
  // Ctrl+Backspace is word delete off macOS, so line delete is Ctrl+Y there.
  EditorDeleteLine: [mac ? "Mod-Backspace" : "Ctrl-y"],
  EditorDeleteToWordStart: ["Alt-Backspace", "Ctrl-Backspace"],
  EditorStartNewLine: ["Shift-Enter"],
  MoveLineUp: ["Shift-Alt-ArrowUp"],
  MoveLineDown: ["Shift-Alt-ArrowDown"],
  MoveStatementUp: ["Mod-Shift-ArrowUp"],
  MoveStatementDown: ["Mod-Shift-ArrowDown"],
  SelectNextOccurrence: ["Ctrl-g"],
  GotoLine: ["Mod-l"],
  Find: ["Mod-f"],
  Replace: ["Mod-r"],
  // Off macOS, Ctrl+G is select next occurrence, which always won over next match there.
  FindNext: mac ? ["Mod-g"] : [],
  FindPrevious: ["Mod-Shift-g"],
  GotoDeclaration: ["Mod-b"],
  FindUsages: ["Alt-F7"],
  RenameElement: ["Shift-F6"],
  CommentByLineComment: ["Mod-/"],
  CommentByBlockComment: ["Mod-Alt-/", "Shift-Alt-a"],
  GotoNextError: ["F2"],
  GotoPreviousError: ["Shift-F2"],
});

/**
 * What IntelliJ's bundled "Eclipse" keymap (plugin keymap-eclipse, keymaps/Eclipse.xml) changes, for
 * the actions Brisa has. The rest comes from its parent, here WebStorm's keys.
 */
const eclipseChanges: Partial<Bindings> = {
  GotoFile: ["Mod-Shift-r"],
  FindInPath: ["Ctrl-h"],
  CheckinProject: [],
  CloseAllEditors: ["Mod-Shift-w", "Mod-Shift-F4"],
  Run: ["Shift-Alt-x", "Shift-F10"],
  Back: ["Alt-ArrowLeft"],
  Forward: ["Alt-ArrowRight"],
  ReformatCode: ["Ctrl-Alt-l", "Mod-Shift-f"],
  EditorDuplicateLines: ["Mod-Alt-ArrowDown"],
  EditorDeleteLine: ["Mod-d"],
  MoveLineUp: [],
  MoveLineDown: [],
  MoveStatementUp: ["Alt-ArrowUp"],
  MoveStatementDown: ["Alt-ArrowDown"],
  SelectNextOccurrence: ["Alt-y"],
  Find: [],
  Replace: ["Mod-f"],
  FindNext: ["Mod-k"],
  FindPrevious: ["Mod-Shift-k"],
  GotoDeclaration: ["F3"],
  FindUsages: ["Mod-g"],
  RenameElement: ["Shift-Alt-r"],
  CommentByBlockComment: ["Mod-Shift-/"],
  GotoNextError: [],
  GotoPreviousError: ["Shift-F1"],
};

const MODS = ["Mod", "Ctrl", "Meta", "Alt", "Shift"] as const;
type Mod = (typeof MODS)[number];
export type Parsed = { mods: Set<Mod>; key: string };

/** Splits `Mod-Shift-k`. The key may itself be `-` (`Mod--`). */
export function parseKey(text: string): Parsed {
  const parts = text.split(/-(?!$)/);
  const key = parts.pop()!;
  const mods = new Set<Mod>();
  for (const part of parts) {
    const mod = MODS.find((m) => m.toLowerCase() === part.toLowerCase() || (m === "Mod" && part === "Cmd"));
    if (!mod) throw new Error(`Unknown modifier ${part} in ${text}`);
    mods.add(mod);
  }
  return { mods, key: key.length === 1 ? key.toLowerCase() : key };
}

/** The same key however it is written: `Shift-Mod-k` is `Mod-Shift-k`, and `Mod` is `Ctrl` off macOS. */
export function normalKey(text: string, mac: boolean) {
  const { mods, key } = parseKey(text);
  const real = new Set<string>([...mods].map((m) => (m === "Mod" ? (mac ? "Meta" : "Ctrl") : m)));
  return [...["Ctrl", "Meta", "Alt", "Shift"].filter((m) => real.has(m)), key].join("-");
}

/**
 * The keys of a keymap. A key an Eclipse action takes is taken away from any other action that had it
 * from the parent, so one key never runs two things: Eclipse wins (Ctrl+K finds the next match, not commit).
 */
export function bindingsFor(name: KeymapName, mac: boolean): Bindings {
  const base = webstorm(mac);
  if (name === "webstorm") return base;
  const taken = new Set(Object.values(eclipseChanges).flat().map((k) => normalKey(k, mac)));
  const out = {} as Bindings;
  for (const id of Object.keys(base) as ActionId[]) {
    out[id] = eclipseChanges[id] ?? base[id].filter((k) => !taken.has(normalKey(k, mac)));
  }
  return out;
}

/** The actions a key runs in a keymap, to find clashes. */
export function actionsOn(bindings: Bindings, key: string, mac: boolean): ActionId[] {
  const wanted = normalKey(key, mac);
  return (Object.keys(bindings) as ActionId[]).filter((id) => bindings[id].some((k) => normalKey(k, mac) === wanted));
}

type KeyEvent = Pick<KeyboardEvent, "key" | "code" | "ctrlKey" | "metaKey" | "altKey" | "shiftKey">;

const CODES: Record<string, string> = { "[": "BracketLeft", "]": "BracketRight", "/": "Slash", ",": "Comma", ".": "Period" };

/**
 * Whether a keydown is `key`, for shortcuts handled outside CodeMirror. Letters and digits go by their
 * place on the keyboard, so other layouts work; `+`, `=`, `-` and `0` by character, whatever Shift does.
 */
export function matchesKey(e: KeyEvent, key: string, mac: boolean): boolean {
  const { mods, key: name } = parseKey(key);
  const ctrl = mods.has("Ctrl") || (!mac && mods.has("Mod"));
  const meta = mods.has("Meta") || (mac && mods.has("Mod"));
  if (e.ctrlKey !== ctrl || e.metaKey !== meta || e.altKey !== mods.has("Alt")) return false;
  if ("+=-0".includes(name) && name.length === 1) return e.key === name;
  if (e.shiftKey !== mods.has("Shift")) return false;
  if (/^[a-z]$/.test(name)) return e.code === `Key${name.toUpperCase()}`;
  if (/^[0-9]$/.test(name)) return e.code === `Digit${name}`;
  if (CODES[name]) return e.code === CODES[name] || e.key === name;
  return e.key === name || e.code === name;
}

const SYMBOLS: Record<string, string> = {
  ArrowUp: "↑", ArrowDown: "↓", ArrowLeft: "←", ArrowRight: "→", Enter: "⏎", Backspace: "⌫", Space: "Space",
};
const WORDS: Record<string, string> = { ArrowUp: "Up", ArrowDown: "Down", ArrowLeft: "Left", ArrowRight: "Right", Backspace: "Backspace" };

/** `Mod-Shift-r` as people read it: ⇧⌘R on macOS, Ctrl+Shift+R elsewhere. */
export function keyLabel(text: string, mac: boolean): string {
  const { mods, key } = parseKey(text);
  const name = key.length === 1 ? key.toUpperCase() : key;
  if (mac) {
    const sym = [mods.has("Ctrl") && "⌃", mods.has("Alt") && "⌥", mods.has("Shift") && "⇧", (mods.has("Mod") || mods.has("Meta")) && "⌘"];
    return sym.filter(Boolean).join("") + (SYMBOLS[name] ?? name);
  }
  const words = [(mods.has("Ctrl") || mods.has("Mod")) && "Ctrl", mods.has("Meta") && "Meta", mods.has("Alt") && "Alt", mods.has("Shift") && "Shift"];
  return [...words.filter(Boolean), WORDS[name] ?? (name === "Enter" ? "Enter" : name)].join("+");
}

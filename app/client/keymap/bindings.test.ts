import { acceptKeyProblem, actionsOn, bindingsFor, keyLabel, keyOf, keyProblem, matchesKey, normalKey, webstorm, type ActionId } from "./bindings.ts";

const equal = (actual: unknown, expected: unknown) => {
  if (JSON.stringify(actual) !== JSON.stringify(expected)) {
    throw new Error(`${JSON.stringify(actual)} is not ${JSON.stringify(expected)}`);
  }
};

const event = (code: string, key: string, mods: { ctrl?: boolean; meta?: boolean; alt?: boolean; shift?: boolean } = {}) => ({
  code,
  key,
  ctrlKey: !!mods.ctrl,
  metaKey: !!mods.meta,
  altKey: !!mods.alt,
  shiftKey: !!mods.shift,
});

Deno.test("the default keymap keeps the keys Brisa had before keymaps", () => {
  // Written out by hand: a change here changes everyone's shortcuts.
  equal(bindingsFor("webstorm", false), {
    GotoFile: ["Mod-Shift-o"], GotoAction: ["Mod-Shift-a"], FindInPath: ["Mod-Shift-f"], RecentFiles: [], OpenFile: ["Mod-o"],
    "Brisa.NewTempProject": ["Mod-Shift-n"], PreviousProjectWindow: ["Mod-Alt-["], NextProjectWindow: ["Mod-Alt-]"],
    ShowSettings: ["Mod-,"], ActivateProjectToolWindow: ["Mod-1"], "Brisa.ShowTasks": ["Mod-2"],
    ActivateCommitToolWindow: ["Mod-9"], ActivateVersionControlToolWindow: ["Mod-Shift-9"], CheckinProject: ["Mod-k"],
    SelectIn: ["Alt-F1"], "Brisa.NewTerminal": ["Alt-F12"], MaximizeToolWindow: ["Mod-Shift-F12"],
    "Brisa.MinimizeCard": ["Mod-Shift-m"], CloseContent: ["Mod-w"], CloseAllEditorsButActive: ["Mod-Alt-w"],
    CloseAllEditors: ["Mod-Shift-w"], EditorIncreaseFontSize: ["Mod-+", "Mod-="], EditorDecreaseFontSize: ["Mod--"],
    EditorResetFontSize: ["Mod-0"], Run: ["Shift-F10"],
    Back: ["Mod-Alt-ArrowLeft"], Forward: ["Mod-Alt-ArrowRight"], SaveAll: ["Mod-s"], ReformatCode: ["Mod-Alt-l", "Ctrl-Alt-l"],
    EditorDuplicateLines: ["Mod-d"], EditorDeleteLine: ["Ctrl-y"], EditorDeleteToWordStart: ["Alt-Backspace", "Ctrl-Backspace"],
    EditorStartNewLine: ["Shift-Enter"], MoveLineUp: ["Shift-Alt-ArrowUp"], MoveLineDown: ["Shift-Alt-ArrowDown"],
    MoveStatementUp: ["Mod-Shift-ArrowUp"], MoveStatementDown: ["Mod-Shift-ArrowDown"], SelectNextOccurrence: ["Ctrl-g"],
    GotoLine: ["Mod-l"], Find: ["Mod-f"], Replace: ["Mod-r"], FindNext: [], FindPrevious: ["Mod-Shift-g"],
    GotoDeclaration: ["Mod-b"], FindUsages: ["Alt-F7"], RenameElement: ["Shift-F6"], IntroduceVariable: ["Mod-Alt-v"], CommentByLineComment: ["Mod-/"],
    CommentByBlockComment: ["Mod-Alt-/", "Shift-Alt-a"], CollapseRegion: ["Ctrl-Shift-["], ExpandRegion: ["Ctrl-Shift-]"],
    CollapseAllRegions: [], ExpandAllRegions: [], GotoNextError: ["F2"], GotoPreviousError: ["Shift-F2"],
    InsertInlineCompletionAction: ["Tab", "ArrowRight"],
  });
  equal(webstorm(true).EditorDeleteLine, ["Mod-Backspace"]);
  equal(webstorm(true).FindNext, ["Mod-g"]);
});

Deno.test("Eclipse has IntelliJ's Eclipse keys", () => {
  const eclipse = bindingsFor("eclipse", false);
  const expect: [ActionId, string[]][] = [
    ["GotoFile", ["Mod-Shift-r"]], ["FindInPath", ["Ctrl-h"]], ["RecentFiles", ["Mod-e"]], ["ReformatCode", ["Ctrl-Alt-l", "Mod-Shift-f"]],
    ["EditorDeleteLine", ["Mod-d"]], ["EditorDuplicateLines", ["Mod-Alt-ArrowDown"]], ["MoveStatementUp", ["Alt-ArrowUp"]],
    ["GotoDeclaration", ["F3"]], ["FindUsages", ["Mod-g"]], ["Replace", ["Mod-f"]], ["Find", []], ["FindNext", ["Mod-k"]],
    ["RenameElement", ["Shift-Alt-r"]], ["IntroduceVariable", ["Shift-Alt-l"]], ["GotoLine", ["Mod-l"]], ["SelectNextOccurrence", ["Alt-y"]],
    ["CloseAllEditors", ["Mod-Shift-w", "Mod-Shift-F4"]], ["Back", ["Alt-ArrowLeft"]], ["Forward", ["Alt-ArrowRight"]],
  ];
  for (const [id, keys] of expect) equal([id, eclipse[id]], [id, keys]);
  // Kept from the parent when Eclipse does not take the key.
  equal(eclipse["Brisa.MinimizeCard"], ["Mod-Shift-m"]);
  equal(eclipse.CommentByLineComment, ["Mod-/"]);
  // Eclipse wins a clash: Ctrl+K finds the next match, so commit has no key.
  equal(eclipse.CheckinProject, []);
});

Deno.test("no key runs two actions, in any keymap and system", () => {
  for (const name of ["webstorm", "eclipse"] as const) {
    for (const mac of [false, true]) {
      const bindings = bindingsFor(name, mac);
      for (const keys of Object.values(bindings)) {
        for (const key of keys) {
          const owners = actionsOn(bindings, key, mac);
          if (owners.length > 1) throw new Error(`${name} ${mac ? "mac" : "pc"}: ${key} runs ${owners.join(", ")}`);
        }
      }
    }
  }
});

Deno.test("keys are the same however they are written", () => {
  equal(normalKey("Shift-Mod-k", false), normalKey("Mod-Shift-K", false));
  equal(normalKey("Mod-k", false), "Ctrl-k");
  equal(normalKey("Mod-k", true), "Meta-k");
  equal(normalKey("Mod--", false), "Ctrl--");
});

Deno.test("a keydown matches by modifiers and place on the keyboard", () => {
  equal(matchesKey(event("KeyR", "R", { ctrl: true, shift: true }), "Mod-Shift-r", false), true);
  equal(matchesKey(event("KeyR", "r", { ctrl: true }), "Mod-Shift-r", false), false);
  equal(matchesKey(event("KeyR", "R", { ctrl: true, shift: true, alt: true }), "Mod-Shift-r", false), false);
  equal(matchesKey(event("KeyR", "R", { meta: true, shift: true }), "Mod-Shift-r", true), true);
  equal(matchesKey(event("KeyR", "R", { ctrl: true, shift: true }), "Mod-Shift-r", true), false);
  // Another layout: the letter's place counts.
  equal(matchesKey(event("KeyH", "ĥ", { ctrl: true }), "Ctrl-h", false), true);
  equal(matchesKey(event("Digit9", "(", { ctrl: true, shift: true }), "Mod-Shift-9", false), true);
  equal(matchesKey(event("F10", "F10", { shift: true }), "Shift-F10", false), true);
  equal(matchesKey(event("BracketRight", "]", { ctrl: true, alt: true }), "Mod-Alt-]", false), true);
  // Zoom keys go by character, with or without Shift.
  equal(matchesKey(event("Equal", "+", { ctrl: true, shift: true }), "Mod-+", false), true);
  equal(matchesKey(event("Minus", "-", { ctrl: true }), "Mod--", false), true);
});

Deno.test("labels are written for the system", () => {
  equal(keyLabel("Mod-Shift-r", false), "Ctrl+Shift+R");
  equal(keyLabel("Mod-Shift-r", true), "⇧⌘R");
  equal(keyLabel("Mod-Alt-ArrowDown", false), "Ctrl+Alt+Down");
  equal(keyLabel("Shift-F10", true), "⇧F10");
  equal(keyLabel("Mod--", false), "Ctrl+-");
});

Deno.test("overrides go over the keymap and take their keys from other actions", () => {
  // The reporter's own changes to IntelliJ's Eclipse keymap.
  const mine = bindingsFor("eclipse", false, {
    CommentByLineComment: ["Mod-/", "Mod-NumpadDivide", "Mod--"],
    CollapseRegion: ["Mod-NumpadSubtract"],
    GotoAction: [],
    InsertInlineCompletionAction: ["ArrowRight"],
  });
  equal(mine.InsertInlineCompletionAction, ["ArrowRight"]);
  equal(mine.CommentByLineComment, ["Mod-/", "Mod-NumpadDivide", "Mod--"]);
  equal(mine.CollapseRegion, ["Mod-NumpadSubtract"]);
  equal(mine.GotoAction, []);
  // Ctrl+- now comments, so the text no longer gets smaller with it.
  equal(mine.EditorDecreaseFontSize, []);
  // The rest stays Eclipse's.
  equal(mine.GotoFile, ["Mod-Shift-r"]);
});

Deno.test("keypad keys match by place, not by character", () => {
  equal(matchesKey(event("NumpadSubtract", "-", { ctrl: true }), "Mod-NumpadSubtract", false), true);
  equal(matchesKey(event("Minus", "-", { ctrl: true }), "Mod-NumpadSubtract", false), false);
  // The character still matches both, so the keypad binding has to win (see keymap/index.ts).
  equal(matchesKey(event("NumpadSubtract", "-", { ctrl: true }), "Mod--", false), true);
});

Deno.test("unknown keys and modifiers are told apart from good ones", () => {
  equal(keyProblem("Mod-Shift-k"), undefined);
  equal(keyProblem("Mod-NumpadSubtract"), undefined);
  equal(keyProblem("Alt-F12"), undefined);
  equal(keyProblem("Mod--"), undefined);
  equal(!!keyProblem("Hyper-k"), true);
  equal(!!keyProblem("Mod-Numpad"), true);
  equal(!!keyProblem("Mod-arrowup"), true);
});

Deno.test("a pressed key is written so that it matches itself", () => {
  const presses: [ReturnType<typeof event>, string][] = [
    [event("Tab", "Tab"), "Tab"],
    [event("ArrowRight", "ArrowRight"), "ArrowRight"],
    [event("KeyJ", "J", { ctrl: true, shift: true }), "Mod-Shift-j"],
    [event("BracketRight", "]", { alt: true }), "Alt-]"],
    [event("Digit5", "%", { alt: true, shift: true }), "Alt-Shift-5"],
    [event("NumpadAdd", "+", { ctrl: true }), "Mod-NumpadAdd"],
  ];
  for (const [press, key] of presses) {
    equal(keyOf(press, false), key);
    equal([keyProblem(key), matchesKey(press, key, false)], [undefined, true]);
  }
  equal(keyOf(event("KeyJ", "j", { meta: true, ctrl: true }), true), "Mod-Ctrl-j");
  equal(keyOf(event("ControlLeft", "Control", { ctrl: true }), false), undefined);
});

Deno.test("keys that write or already do something cannot accept a suggestion", () => {
  const bindings = bindingsFor("webstorm", false);
  const refused = (key: string) => !!acceptKeyProblem(key, bindings, false);
  equal(["a", "Shift-a", ";", "Space", "Backspace", "Escape", "Mod-z", "Ctrl-c", "Numpad5", "Mod-d", "F2"].filter((k) => !refused(k)), []);
  equal(["Tab", "ArrowRight", "End", "Enter", "Mod-Enter", "Alt-l", "F9", "Mod-ArrowRight"].filter(refused), []);
});

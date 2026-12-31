# Shortcuts

The keys of the default keymap, WebStorm's, listed with macOS names. Brisa shows and handles the ones of the running system: on Linux and Windows Cmd is Ctrl and Option is Alt (Cmd+Shift+N is Ctrl+Shift+N). Labels come from one helper, `app/client/keys.ts`.

| Keys | Action |
| --- | --- |
| Cmd+, | Settings |
| Cmd+O | Open folder |
| Cmd+Shift+N | New Project… (opens on the New tab) |
| Cmd+Option+[ / ] | Previous / next project |
| Shift, Shift | [Search everywhere](search.md) |
| Cmd+Shift+O | Search file names |
| Cmd+Shift+A | Search actions |
| Cmd+Shift+F | Find in files |
| Shift+F10 | Run the selected task |
| Shift+F6 | Rename, in the file tree |
| Cmd+C / X / V | Copy, cut, paste [files](file-clipboard.md) with the system, when the pointer is over the file tree |
| Delete / Cmd+Backspace | Move the selection to the Trash (asks first), when the pointer is over the file tree |
| Cmd+S | Save |
| Cmd+ / Cmd- / Cmd+0 | Editor text bigger / smaller / normal |
| Cmd+W | Close tab |
| Option+Cmd+W | Close the other tabs of the card |
| Cmd+Shift+W | Close all tabs of the card |
| Cmd+1 | Show Project card, with the [keys in its tree](files.md#keyboard) |
| Option+F1 | [Select the opened file](files.md) in it |
| Cmd+2 | Show Tasks card |
| Cmd+9 | Show Changes card |
| Cmd+Shift+9 | Show Log card |
| Cmd+K | Commit: Changes card with the cursor in the message |
| Cmd+Enter | Commit, from the message. [Run the request](http.md), in a `.http` file |
| Option+F12 | New terminal |
| Cmd+Shift+F12 | Maximize or restore card |
| Cmd+Shift+M | Minimize or restore card (tab bar only) |
| Cmd+Option+Left / Right | [Back / forward](#back-and-forward) to the places the cursor jumped to |
| Cmd+D / Cmd+Backspace | Duplicate / delete line (Ctrl+Y deletes a line off macOS) |
| Option+Backspace / Ctrl+Backspace | [Delete word chunk](editor-word-delete.md) |
| Option+Shift+Up/Down | Move line |
| Cmd+Shift+Up/Down | [Move statement](editor-indent.md) |
| Cmd+Shift+V | Paste without reindenting or [adding an import](paste-import.md) |
| Tab / Shift+Tab | Indent / outdent selection |
| Ctrl+G | Select next occurrence |
| Cmd+L | [Go to line](go-to-line.md) |
| Cmd+B or Cmd+click | [Go to definition, or usages from it](symbols.md) |
| Hold Cmd | [Underline links](symbols.md#links) |
| Option+F7 | Find usages |
| Shift+F6 | Rename symbol |
| Cmd+Option+V | [Extract variable](extract-variable.md) |
| Cmd+F / Cmd+R | Find / replace in the file |
| Cmd+G / Shift+Cmd+G | Next / previous match |

## Back and forward

As in IntelliJ, and like a browser's history. Each project keeps the places the cursor was (file, line, column), up to 100. Moving within 10 lines of the current place updates it; a jump farther away, such as a click, Go to definition or a search result, or another file adds a place and drops the ones ahead. Back opens the previous place, again and again; Forward returns. In a terminal or a text field the keys stay theirs. Code: `app/client/navigation.ts`.

## Keymaps

**Settings > Keymap** (`editor.keymap`) picks the keys of the whole window, at once:

- `webstorm` (default): the table above.
- `eclipse`: IntelliJ's bundled "Eclipse" keymap (plugin `keymap-eclipse`, `keymaps/Eclipse.xml`), for the actions Brisa has. What it does not change keeps the keys above. When Eclipse gives a key to another action, that action wins and the old one loses the key (Ctrl+K finds the next match, so Commit has no key; use Search actions).

| Eclipse keys | Action |
| --- | --- |
| Ctrl+Shift+R | Search file names |
| Ctrl+H | Find in files |
| Ctrl+E | [Recent files](search.md#recent-files) |
| Ctrl+F | Find and replace in the file |
| Ctrl+K / Ctrl+Shift+K | Next / previous match |
| Ctrl+L | Go to line |
| F3 | Go to definition |
| Ctrl+G | Find usages |
| Alt+Shift+R | Rename |
| Alt+Shift+L | Extract variable |
| Ctrl+D | Delete line |
| Ctrl+Alt+Down | Duplicate line |
| Alt+Up/Down | Move statement |
| Alt+Y | Select next occurrence |
| Ctrl+Shift+F, Ctrl+Alt+L | Format the selection, or else the file |
| Ctrl+Shift+/ | Block comment |
| Ctrl+Shift+W, Ctrl+Shift+F4 | Close all tabs |
| Alt+Shift+X, Shift+F10 | Run the selected task |
| Alt+Left / Right | Back / forward |
| Shift+F1 | Previous problem |

### Your own keys

`editor.keymapOverrides` in your `settings.json` changes single actions over the keymap, by IntelliJ action id (the ids are in `app/client/keymap/bindings.ts`). A key or a list of keys, written as CodeMirror writes them: `Mod` (Cmd on macOS, Ctrl elsewhere), `Ctrl`, `Alt`, `Shift`, then a character, `F1` to `F24`, `ArrowUp`, `Enter` and the like. Keypad keys have their own names (`NumpadSubtract`, `NumpadDivide`) and win over the same character. An empty list unbinds. A key given to an action is taken from any other action.

```jsonc
"editor.keymap": "eclipse",
"editor.keymapOverrides": {
  "CommentByLineComment": ["Mod-/", "Mod-NumpadDivide", "Mod--"],
  "CollapseRegion": ["Mod-NumpadSubtract"],
  "GotoAction": []
}
```

Unknown actions and keys are reported in Settings and in the file, and ignored. A list of only mistakes keeps the keymap's keys.

Labels in menus and buttons show the keys of the chosen keymap. Every key is in `app/client/keymap/bindings.ts`, by IntelliJ action id; editor extensions bind their commands with `editorActions` (`app/client/editor/actions.ts`). Test: `keymap/bindings.test.ts`, which also fails when a key runs two actions.

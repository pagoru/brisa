# Settings

Preferences of the person using Brisa, for every project. Open Settings with Cmd+, or the gear permanently at the top right of the header. It is a dialog on top of the app, closed with Esc, a click outside or its × button. Changes apply at once and each option can be reset.

The sidebar has two groups. **Brisa** (Appearance, Editor, Sync and the other app settings) is yours, for every project. **This project**, below a divider, is the [Project page](project-settings.md): the `brisa.json` of the open project. Search looks in both.

## The file

`~/.config/brisa/settings.json` on macOS and Linux (`$XDG_CONFIG_HOME/brisa` if set), `%APPDATA%\brisa\settings.json` on Windows. JSON with comments. The card writes to it and keeps your comments; edits made by hand apply when saved. It may be a symlink. `settings.schema.json` beside it gives other editors completion.

```jsonc
{
  "$schema": "./settings.schema.json",
  "appearance.theme": "dark",
  "editor.fontSize": 14
}
```

To share these between computers, see [sync/](sync/README.md).

## Precedence

Later wins:

1. Defaults.
2. The user's `settings.json`.
3. `settings.local.json` beside it: this computer only, same keys. "Only this computer" on an option in the card adds or removes it there.
4. The `settings` object in the project's [`brisa.json`](plan/project-config.md), with the same keys. The card shows these as set by the project.

`brisa.json` stays the project's own, committed file; the two user files are never part of a project. Zoom is a separate step on top of `editor.fontSize`.

## Mistakes

An unknown name or a wrong value is ignored and reported with its line, in the card, as marks in the editor and as a red dot on the gear. While the file is not valid JSON, the last good settings stay in use and the card does not write.

## Keys

| Key | Values (default first) |
| --- | --- |
| `appearance.theme` | `darcula`, `dark`, `light` |
| `appearance.cornerRadius` | `8` (0 to 14) |
| `appearance.fontSize` | `13` px (10 to 20): all text outside editors and terminals. Rows, buttons and icons grow with it |
| `appearance.projectGlow` | `true` |
| `appearance.glowIntensity` | `60` % (10 to 100) |
| `appearance.glowMotion` | `normal`, `off`, `slow`, `fast` |
| `appearance.glowColors` | `4` (1 to 4) |
| `appearance.windowOpacity` | `100` % (40 to 100): [glass window](window-glass.md) |
| `appearance.windowBlur` | `true`: blur behind the glass window (macOS, KDE Wayland) |
| `editor.keymap` | `webstorm`, [`eclipse`](shortcuts.md#keymaps) |
| `editor.keymapOverrides` | `{}`: [your own keys](shortcuts.md#your-own-keys), by action. Only in the file |
| `editor.colorScheme` | `theme`, or the id of a [color scheme](color-schemes.md) |
| `editor.fontFamily` | `""` (Monaco) |
| `editor.fontSize` | `13` (8 to 32) |
| `editor.lineHeight` | `1.5` (1 to 2.5) |
| `editor.fontLigatures` | `true` |
| `editor.tabSize` | `2` (1 to 8) |
| `editor.insertSpaces` | `true` |
| `editor.detectIndentation` | `true` |
| `editor.wordWrap` | `false` |
| `editor.lineNumbers` | `true` |
| `editor.highlightActiveLine` | `true` |
| `editor.autoBackticks` | `true` |
| `editor.strikeDeprecated` | `true` |
| `editor.sqlInStrings` | `true`: colors and completes [SQL inside strings](editor.md#sql-inside-strings) |
| `editor.colorHighlight` | `true` |
| `editor.colorPicker` | `true` |
| `editor.findShowsReplace` | `false`: Cmd+F also shows the [replace row](search.md) |
| `ai.completion.*` | [Off](ai-completion.md) |
| `languages.*` | [Own page](languages.md) |
| `files.showIgnored` | [`true`](files.md#ignored-files) |
| `files.selectOpened` | [`true`](files.md) |
| `editor.formatOnSave` | `true`: ⌘S formats with the pinned Prettier. ⌥⌘L formats the selection (JavaScript, TypeScript, JSON, GraphQL and Vue), or else the file |
| `files.autoSave` | `afterDelay` (and on focus loss), `onFocusChange`, `off` |
| `files.autoSaveDelay` | `1500` ms (200 to 10000) |
| `terminal.fontFamily` | `""` (Monaco) |
| `terminal.fontSize` | `12` (8 to 32) |
| `terminal.lineHeight` | `1` (1 to 2) |
| `terminal.cursorStyle` | `block`, `bar`, `underline` |
| `terminal.cursorBlink` | `false` |
| `terminal.scrollback` | `10000` (100 to 100000) |
| `git.fileColors` | `true` |
| `git.autoFetchMinutes` | `5` (0 is off) |
| `preview.hardwareAcceleration` | `auto`, `on`, `off` |
| `update.auto` | `true` |
| `update.channel` | `"canary"` |

With `off`, unsaved text is kept by the app and returns when the file reopens.

## Adding a setting

Add it to `app/client/settings/schema.ts`; the card, validation and JSON Schema follow. Read it with `setting("key")` and react with `onSettings`.

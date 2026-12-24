# Settings keys

The keys of [`settings.json`](settings.md).

| Key | Values (default first) |
| --- | --- |
| `appearance.theme` | `darcula`, `dark`, `light` |
| `appearance.cornerRadius` | `8` (0 to 14) |
| `appearance.fontSize` | `13` px (10 to 20): all outside editors and terminals |
| `appearance.projectGlow` | `true` |
| `appearance.glowIntensity` | `75` % (10 to 100) |
| `appearance.glowMotion` | `normal`, `off`, `slow`, `fast` |
| `appearance.glowColors` | `4` (1 to 4) |
| `appearance.projectColors` | `{}`: [a project's own colors](project-colors.md), by folder name |
| `appearance.windowOpacity` | `100` % (40 to 100): [glass window](window-glass.md) |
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
| `editor.widthLine` | `true`: [page width line](editor-width-line.md) |
| `editor.autoBackticks` | `true` |
| `editor.strikeDeprecated` | `true` |
| `editor.sqlInStrings` | `true`: help for [SQL inside strings](editor.md#sql-inside-strings) |
| `editor.htmlInStrings` | `true`: also for [HTML inside strings](html-strings.md) |
| `editor.suggestIgnored` | `false`: completion also offers [ignored files](completion-ignored.md) |
| `editor.colorHighlight` | `true` |
| `editor.colorPicker` | `true` |
| `editor.findShowsReplace` | `false`: Cmd+F also shows the [replace row](search.md) |
| `ai.completion.*` | [Off](ai-completion.md) |
| `languages.*` | [Own page](languages.md) |
| `files.showIgnored` | [`true`](files.md#ignored-files) |
| `files.selectOpened` | [`true`](files.md) |
| `editor.formatOnSave` | `true`: ⌘S formats with the pinned Prettier. ⌥⌘L formats the selection, or else the file |
| `files.autoSave` | `afterDelay` (and on focus loss), `onFocusChange`, `off` |
| `files.autoSaveDelay` | `1500` ms (200 to 10000) |
| `terminal.fontFamily` | `""` (Monaco) |
| `terminal.fontSize` | `12` (8 to 32) |
| `terminal.lineHeight` | `1` (1 to 2) |
| `terminal.cursorStyle` | `block`, `bar`, `underline` |
| `terminal.cursorBlink` | `false` |
| `terminal.scrollback` | `10000` (100 to 100000) |
| `terminal.smoothSpinner` | `true` |
| `git.fileColors` | `true` |
| `git.autoFetchMinutes` | `5` (0 is off) |
| `preview.enabled` | `true` |
| `preview.ownWindow` | `false` |
| `preview.hardwareAcceleration` | `auto`, `on`, `off` |
| `database.mysql.*` | `enabled` `true`, `confirmWrites` `true`, `refresh` `5` (seconds), `backupBeforeMigration` `true`, `dailyBackup` `true`, `keepBackups` `10`: [MySQL](database-mysql.md) |
| `s3.*` | [S3 Buckets](s3.md) |
| `database.krv.*` | `enabled` `false`, `file` `krv/local.db`, `confirmWrites` `true`, `refresh` `5`, `backupBeforeMigration` `true`, `dailyBackup` `true`, `keepBackups` `10`: [Deno KRV](database-krv.md) |
| `database.kv.*` | `enabled` `false`, `file` `kv/local.db`, `confirmWrites` `true`, `refresh` `5`, `keepIndexes` `true`, `dailyBackup` `true`, `keepBackups` `10`: [Deno KV](database-kv.md) |
| `chat.enabled` | `true`: [encrypted chat](chat.md#off) |
| `plugins.off` | `""`: ids of [what is turned off](plugins/turning-off.md) |
| `plugins.removed` | `""`: ids of [what is uninstalled](plugins/turning-off.md) |
| `plugins.offers` | `true`: [offers over files](plugins/first-screen.md) |
| `update.auto` | `true` |
| `update.channel` | `"canary"` |
| `rail.enabled` | `true`: the [rail](rail.md) |
| `rail.side` | `right`, `left`, `bottom` |
| `rail.hidden` | `""`: [icons left out of it](rail.md#where-it-is-kept) |
| `rail.order` | its [order, spaces and lines](rail.md#where-it-is-kept) |

With `off`, unsaved text is kept by the app and returns when the file reopens.

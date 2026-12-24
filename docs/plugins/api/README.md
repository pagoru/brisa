# The API

Everything a plugin can do, in TypeScript and Rust. Start with the basics. Inside Brisa, the [API panel](../develop.md#the-api-panel) searches and runs all of it. The panels of Brisa add to it: [panels](../panels/README.md).

## Window

- [basics.md](basics.md): `plugin`, `brisa`, states, errors, and how both languages compare
- [panels.md](panels.md): new panels, and opening any of them
- [panels-change.md](panels-change.md): changing the panels of others
- [slots.md](slots.md): places to draw in, with a list of all
- [hooks.md](hooks.md): before, after or in place of what Brisa does
- [commands.md](commands.md): commands, keys and menus
- [window.md](window.md): title bar, rail, views, layout, clipboard
- [ui.md](ui.md) and [ui-rust.md](ui-rust.md): components
- [dialogs.md](dialogs.md): toasts, questions, and long jobs
- [theme.md](theme.md): colors, icons, CSS, whole themes

## Code

- [editor.md](editor.md): files, text, selections, CodeMirror
- [editor-marks.md](editor-marks.md): marks in the margin and the code
- [languages.md](languages.md): new languages and language servers
- [completion.md](completion.md): completion, hover, fixes, formatting
- [problems.md](problems.md): errors and warnings, and Search Everywhere

## Project and computer

- [project.md](project.md): the project, its toolchain and `brisa.json`
- [files.md](files.md): reading, writing, watching, searching
- [git.md](git.md): Git
- [run.md](run.md): programs, terminals and tasks
- [net.md](net.md): requests, sockets, downloads
- [settings.md](settings.md): settings of your own and of others
- [storage.md](storage.md): what to keep, and secrets

## The rest

- [events.md](events.md): events and time
- [plugins.md](plugins.md): using other plugins, and offering to them
- [testing.md](testing.md): tests
- [permissions](../permissions.md): asking for what `plugin.json` does not name

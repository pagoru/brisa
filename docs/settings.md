# Settings

Preferences of the person using Brisa, for every project. Open Settings with Cmd+, or the gear permanently at the top right of the header. It is a dialog on top of the app, closed with Esc, a click outside or its × button. Changes apply at once and each option can be reset.

The sidebar has two groups. **Brisa** (Appearance, Editor, Sync and the other app settings) is yours, for every project. **This project**, below a divider, is the [Project page](project-settings.md): the `brisa.json` of the open project. Search looks in both, and its box stays in place while the pages scroll.

## The file

`~/.config/brisa/settings.json` on macOS and Linux (`$XDG_CONFIG_HOME/brisa` if set), `%APPDATA%\brisa\settings.json` on Windows. JSON with comments. The card writes to it and keeps your comments; edits made by hand apply when saved. It may be a symlink. `settings.schema.json` beside it gives other editors completion.

```jsonc
{
  "$schema": "./settings.schema.json",
  "version": 2, // written by Brisa
  "appearance.theme": "dark",
  "editor.fontSize": 14
}
```

`version` lets Brisa [migrate older files](settings-versions.md).

To share these between computers, see [sync/](sync/README.md).

## Precedence

Later wins:

1. Defaults.
2. The user's `settings.json`.
3. `settings.local.json` beside it: this computer only, same keys. "Only this computer" on an option in the card adds or removes it there.
4. The `settings` object in the project's [`brisa.json`](plan/project-config.md), with the same keys. The card shows these as set by the project.

`brisa.json` stays the project's own, committed file; the two user files are never part of a project. Zoom is a separate step on top of `editor.fontSize`.

## Mistakes

A misspelled name or a wrong value is ignored and reported with its line, in the card, as marks in the editor and as a red dot on the gear. While the file is not valid JSON, the last good settings stay in use and the card does not write. Names that only another version of Brisa may know are [kept and listed apart](settings-versions.md#switching-between-builds).

The box that lists them is as tall as its text on every page. A card's class that fills the card (`height: 100%`) must not be reused in Settings or a dialog without its own `height`; `app/client/sharedClasses.test.ts` checks it.

## Keys

See [settings-keys.md](settings-keys.md).

## Pages

An option shows on the page named like the first word of its key (`git.fileColors` on Git), unless `schema.ts` gives it another with `onPage`: put it where someone would look for what it changes. The key stays, so files keep working. `inGroup` puts it under a subheading. A page's main switch, such as Web Preview or Discord Rich Presence, is alone at the top and hides the rest when off.

| Page | Also shows |
| --- | --- |
| Background tasks | `appearance.backgroundTasks`, `editor.pauseWhileTyping`, `problems.*` and the [problems cache](problems-cache.md) |
| Editor | `registry.*`, under Package search |
| Files | `editor.previewTabs`, under Project card |
| Keymap | `editor.keymap`, `editor.keymapOverrides` |

A test (`schema.test.ts`) fails when a listed option has no page.

## Order

Every list in Settings is alphabetical by the name on screen: the pages in the sidebar, the languages and their tools, the subheadings, the options under each, fonts, color schemes, views and shared projects. Options without a subheading come first. Settings opens on Appearance.

What has an order of its own keeps it: scales (Off, Slow, Normal, Fast), choices such as Off, On, Auto, the Default and Other… entries, and lists by date.

The sorting is in `app/client/settings/order.ts`; use `sorted` for a new list.

## Adding a setting

Add it to `app/client/settings/schema.ts`; the card, validation and JSON Schema follow. Check that its [page](#pages) is right. Read it with `setting("key")` and react with `onSettings`. To rename or remove one, add a [migration](settings-versions.md#renaming-or-removing-a-setting). Its place in the file does not matter, since the card sorts by label.

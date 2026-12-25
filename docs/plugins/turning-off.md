# Turning things off

Settings > **Plugins** lists everything Brisa has, with a switch for each. This part is built; the panels still come with the program, so turning one off frees the window and stops its work, not space on disk.

## What off means

- Its cards close, also those in other views and in the stash. Its rail icon, its part of the header, its menu entries, Search actions and pages of Settings are gone.
- What it does in the background stops: ports are not read, problems are not looked for, Git is not fetched.
- Its settings and data are kept. Turned on again, everything is back in its place; the cards are not reopened.
- Its keys, and links that need it, ask to turn it on, and then do what was asked.

The switch of the Editor closes the open files, and what was typed is kept. That of Terminal stops terminals and running tasks. Both ask first.

With Appearance or Keymap off, Brisa has the look or the keys that it comes with. The choices stay in the files. With Rail off, a button in the header lists the panels.

An open file is opened again when a plugin that reads it goes on or off, such as TypeScript or Markdown. Its text stays, its undo history does not. Without TypeScript its service does not run at all. Without Zip and Tar, an archive only shows a button to turn it on.

Settings Sync is off only on the computer where it was turned off. Settings with its pages Plugins, Updates, Debug and Project, the cards themselves, the project list and the Brisa menu are always there. With every panel off, the window says so and has a button to Plugins.

## Uninstalling

**Uninstall**, on the page of any plugin, takes it off the list and turns it off. What needs it is uninstalled too, after asking. **Browse** then has it under From Brisa, with **Install**, which brings what it needs. Its settings stay.

The code is still part of the program, so this frees no space on disk, and installing works without a network. `plugins.removed` in `settings.json` has the ids, beside the switches: one that is on is never shown as uninstalled.

## What needs what

A plugin works only while all it needs is on. Turning Git off takes Changes, Log and Issues with it, after asking, and they come back with it. Turning Log on turns Git on. A row that waits for another says for which.

## Where it is kept

In `settings.json`, so [settings sync](../sync/design.md) carries it, and `brisa.json` can set it for a project.

- Most are in `plugins.off`: the ids of what is off, separated by spaces, such as `docker todo`. Unknown ids are kept and ignored. New plugins of a later version are on.
- Those that had a switch before keep it, such as `chat.enabled` or `database.mysql.enabled`. **Only this computer** is in their details.

## In the code

`app/client/plugins/`:

- `list.ts`: the list, with what each one adds and needs, its cards, rail icon and pages. No UI, with tests.
  `resets` names the settings that are as Brisa comes while a plugin is off.
- `store.ts`: `isOn` and `useOn` ask, `onPlugin` listens, `turnOn` and `turnOff` change, and `allowed(id, then)` guards what opens a panel.
- `PluginsPage.tsx`: the page.

A new panel is one entry in `list.ts`, with a `cards` name for each of its cards, and `allowed` in the function that opens it. An entry in `railEntries.tsx` whose name is the plugin's `rail` follows the switch by itself. What works in the background asks `isOn` and follows `onPlugin`.

A page of Settings goes away when every plugin that names it in `pages` is off. It also stays out while its only setting is the switch that is on Plugins, as with Chat, unless an installed plugin adds something to it.

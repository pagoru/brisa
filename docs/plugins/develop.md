# Developing

The plugins you write live in Brisa, not in a project: in `plugins/` beside `settings.json`, such as `~/.config/brisa/plugins`, with a folder for each. **New Plugin** and **Edit**, in Settings > Plugins, open that folder as a project called `plugins`, with **Plugin Tools** beside the code. That panel is a plugin too (`plugin-tools`).

A plugin runs in every open project, so switch to one of yours to try it there. A folder in there can be a link to one somewhere else, such as a clone.

- TypeScript runs as you type, without saving: the plugin stops and starts again with the new code, in every open project. `storage` stays.
- The Rust half is built by `cargo` at each save, which takes a few seconds.
- While the code has an error, the last version that worked keeps running, and the error shows with its line.
- **Log** shows what `brisa.log` wrote, errors with the line of your source, and calls that were not allowed.
- **Console**, below the log, runs a line with the `brisa` of your plugin, such as `await brisa.files.list("src/*.ts")`. Its permissions apply.
- **Start Again** does what it says. **Publish…** sends it to [everyone’s list](publish.md).

## The API panel

**API**, in Plugin Tools, has every function, component, hook and event, in both languages, with a search. For each one it shows the signature, the types it names, its parameters and the permission it needs.

- **Run** tries it right there, in the project in front. The code can be changed first, and a component is drawn below it. It asks before it changes files or runs a program.
- **Take Back What It Added** removes the panels, commands and marks that you tried.
- **Insert in the Code** puts it in the plugin.

It is made from the same source as `@brisa/api` and the crate, so it is always of the version you have. These pages say the same, for reading.

## Types

New plugins come set up for completion:

- TypeScript: Brisa writes the types of `@brisa/api` and React into `node_modules` of the plugins folder, for the version you have.
- Rust: the crate `brisa-api` comes with Brisa too, in `.cargo` of that folder. It needs Rust 1.85 or later and the target `wasm32-wasip1`, which Brisa offers to add.

## Editing an installed one

The plugins folder shows the code of every installed plugin, those of Brisa too, to read and to change. **Edit**, on the page of any plugin, opens it there.

1. While nothing in its folder changed, the installed one runs, and updates of it reach the folder.
2. The first change makes it yours: it runs from the folder, with its data, and gets no more updates. Undoing the change goes back.
3. **Use the Installed One**, or **Use Brisa’s**, goes back too. Your version stays in the folder, and Edit returns to it.
4. **Publish…**, in Plugin Tools, proposes your changes to the official repository. Not for those of Brisa.

Changes, Log and the kinds of databases open the plugin that has their code: Git, or Database. What the panels of Brisa [import from it](parts.md) can change with any version, so for something small a plugin of yours that [changes the panel](changing.md) lasts longer.

`folder.ts` writes the folder, and `host/shown.ts` knows by a hash which folders are as they came.

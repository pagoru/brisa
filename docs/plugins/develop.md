# Developing

The plugins you write live in Brisa, not in a project: in `plugins/` beside `settings.json`, such as `~/.config/brisa/plugins`, with a folder for each. **New Plugin** and **Edit**, in Settings > Plugins, open that folder as a project called `plugins`, with **Plugin Tools** beside the code. That panel is a plugin too (`plugin-tools`).

A plugin runs in every open project, so switch to one of yours to try it there. `docs/` in the folder has these pages, for the version of Brisa you have. Add a Folder takes a plugin that is somewhere else, such as a clone.

- TypeScript runs as you type, without saving: the plugin stops and starts again with the new code, in every open project. `storage` stays.
- The Rust half is built by `cargo` at each save, which takes a few seconds.
- While the code has an error, the last version that worked keeps running, and the error shows with its line.
- **Log** shows what `brisa.log` wrote, errors with the line of your source, and calls that were not allowed.
- **Calls** shows what goes between the TypeScript and Rust [halves](both.md), and what Rust asks of Brisa, with the answer and the time.
- **Console**, below the log, runs a line with the `brisa` of your plugin, such as `await brisa.files.list("src/*.ts")`. Its permissions apply.
- **Start Again** does what it says, and **Run Tests** runs its tests. **Devtools** opens those of the window itself.

It is not in the official repository, so a line in Settings > Plugins says that it runs from your folder.

## The API panel

**API**, in Plugin Tools, has every function, component, hook and event, in both languages, with a search. For each one it shows the signature, the types it names, its parameters and the permission it needs.

- **Run** tries it right there, in the project in front. The code can be changed first, and a component is drawn below it. It asks before it changes files or runs a program.
- **Take Back What It Added** removes the panels, commands and marks that you tried.
- **Insert in the Code** puts it in the plugin.

It is made from the same source as `@brisa/api` and the crate, so it is always of the version you have. These pages say the same, for reading.

## In a terminal

| Command | Does |
| --- | --- |
| `brisa plugin new <id>` | Makes one, with `--typescript`, `--rust` or `--both` |
| `brisa plugin add <folder>` | Runs it from that folder |
| `brisa plugin log <id>` | Follows its log |
| `brisa plugin check` | Manifest, types, permissions and size |
| `brisa plugin test` | [Tests](api/testing.md) of both halves |
| `brisa plugin build` | Builds it as the official repository does |
| `brisa plugin publish` | Checks it and opens the [pull request](publish.md) |

They work without the window, so they also run in the checks of your own repository.

## Types

New plugins come set up for completion:

- TypeScript: `@brisa/api` is on JSR, with types only. What it does comes from Brisa while it runs.
- Rust: the crate `brisa-api`. It needs Rust 1.85 or later and the target `wasm32-wasip2`.

## Editing an installed one

**Edit**, on the page of any plugin, works for both languages:

1. It gets the source of the version you have into `<id>/` of your plugins folder, and opens that folder.
2. Your copy takes the place of the installed one, with its data, and opens beside Plugin Tools.
3. **Use the Installed One** goes back. Your copy stays, for the next time.
4. **Publish** proposes your changes to the official repository, or gives the plugin an id of its own.

A copy gets no updates, so Settings > Plugins says when the original has a new version.

While the Rust of an official plugin is [inside the program](moving.md#the-rust-of-official-plugins), only its TypeScript half can be edited.

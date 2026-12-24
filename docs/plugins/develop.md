# Developing

Settings > Plugins > Yours lists the plugins that run from a folder of yours. New Plugin makes one, Add a Folder takes one that exists. Both open **Plugin Tools**, a panel to have beside the code, which is a plugin too (`plugin-tools`).

- TypeScript runs as you type, without saving: the plugin stops and starts again with the new code, in every project where it is on. `storage` stays.
- The Rust half is built by `cargo` at each save, which takes a few seconds.
- While the code has an error, the last version that worked keeps running, and the error shows with its line.
- **Log** shows what `brisa.log` wrote, errors with the line of your source, and calls that were not allowed.
- **Console**, below the log, runs a line with the `brisa` of your plugin, such as `await brisa.files.list("src/*.ts")`. Its permissions apply.
- **Start Again** does what it says, and **Run Tests** runs its tests. **Devtools** opens those of the window itself.

It is not in the official repository, so a line in Settings > Plugins says that it runs from your folder.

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

1. It gets the source of the version you have into a folder you pick, by default `plugins/<id>` of the project.
2. Your copy takes the place of the installed one, with its data, and opens beside Plugin Tools.
3. **Use the Installed One** goes back. Your folder stays.
4. **Publish** proposes your changes to the official repository, or gives the plugin an id of its own.

A copy gets no updates, so Settings > Plugins says when the original has a new version.

While the Rust of an official plugin is [inside the program](moving.md#the-rust-of-official-plugins), only its TypeScript half can be edited.

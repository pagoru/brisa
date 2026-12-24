# Developing

Settings > Plugins > Yours lists the plugins that run from a folder of yours. New Plugin makes one, Add a Folder takes one that exists. Both open **Plugin Tools**, a panel to have beside the code, which is a plugin too (`plugin-tools`).

- It starts again at each save, in every project where it is on. `storage` stays.
- The Rust half is built by `cargo` first. While it does not build, the last one that did keeps running, and errors show in Problems.
- **Log** shows what `brisa.log` wrote, errors with the line of your source, and calls that were not allowed.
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

## Working on an official one

They are in `plugins/` of the repository. Add that folder in Settings > Plugins > Yours: it takes the place of the installed one until you remove it.

# From here to there

Each step works on its own and ships by itself. Until step 4 nobody has to notice.

1. **The host.** `plugin.json`, start and stop, `Off`, permissions, and the API for panels, commands, slots, settings and storage. Settings > Plugins > Yours and the Plugin Tools panel, so that TypeScript plugins can be tried from a folder.
2. **Small panels move.** TODO, Statistics, Docker, System Usage, HTTP Requests and Discord get a `plugin.json` and use only `@brisa/api`. What they miss is added to the API: this is the real test of it.
3. **Rust plugins.** wasmtime, the crate `brisa-api`, drawing from Rust, jobs, and the two halves talking.
4. **Plugins for people.** The page in Settings with Installed and Browse, turning off, the index and the checks of the repository, `brisa plugin`.
5. **The rest moves.** Git, Changes, Log, Issues, GitHub, Chat, S3, Database and its kinds, Web Preview, Views, Search Everywhere, Background Tasks, the parts of the header, languages, and last the Editor and the Project panel. Then the first start offers Essentials, Web and Everything.

## How a panel moves

- `app/client/todo/` becomes `plugins/todo/src/`, with imports of the rest of the app replaced by `@brisa/api`. A lint rule stops new ones.
- Its entries in `railEntries`, the cards, Settings and Search go into `plugin.json` and `start`.
- Settings keep their names, so nothing is lost.

## The Rust of official plugins

Rust that is there today, such as the MySQL driver, Git and the watchers, stays inside the program at first and starts only when its plugin is on. It leaves in a later step, one by one, if a smaller download turns out to be worth it: WebAssembly has no threads and is slower, and some of it needs the system directly.

## wasmtime

Version 36 is the long-term one that works with the Rust 1.92 that Brisa is built with; 48 and later need 1.95 or later. What it adds to the program is to be measured in step 3.

## Risks

- **An API too early.** Things change after people use them. Until step 4 the version is `"0"`, and everything can change.
- **Speed.** Rows and marks of plugins run while scrolling and typing. The [typing harness](../editor-typing.md) runs with plugins on.
- **Review takes time.** Each plugin is source that someone has to read.

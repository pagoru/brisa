# From here to there

The steps are in [plan.md](plan.md).

## How a panel moves

- `app/client/todo/` becomes `plugins/todo/src/`, with imports of the rest of the app replaced by `@brisa/api`. A lint rule stops new ones.
- Its entries in `railEntries`, the cards, Settings and Search go into `plugin.json` and `start`.
- Settings keep their names, so nothing is lost.

## The Rust of official plugins

Rust that is there today, such as the MySQL driver, Git and the watchers, stays inside the program at first and starts only when its plugin is on. It leaves in a later step, one by one, if a smaller download turns out to be worth it: WebAssembly has no threads and is slower, and some of it needs the system directly.

## wasmtime

Version 36 is the long-term one that works with the Rust 1.92 that Brisa is built with; 48 and later need 1.95 or later. What it adds to the program is to be measured in stage D.

## Risks

- **An API too early.** Things change after people use them. Until the official panels have moved the version is `"0"`, and everything can change.
- **Speed.** Rows and marks of plugins run while scrolling and typing. The [typing harness](../editor-typing.md) runs with plugins on.
- **Review takes time.** Each plugin is source that someone has to read.

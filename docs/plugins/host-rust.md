# How plugins in Rust run

For working on Brisa itself. The crate is `app/brisa-api`; the core has `app/core/src/plugins/wasm.rs` and `build.rs`; the window `host/rust.ts`, `things.ts` and `RustView.tsx`.

## One instance for each project

A plugin is a WebAssembly module for `wasm32-wasip1`, run by wasmtime on a thread of its own. It has no WASI to speak of: no files, no network, no clock but the time. `println!` goes to its log.

It imports one function to ask, and exports one to be called. What crosses is JSON.

- **The plugin asks**: `brisa.git().status()` becomes `["git.status", …]`, which `rust.ts` runs on the same `brisa` that TypeScript gets, with the permissions of the plugin. The plugin waits. Reading files is answered by the core, without the window.
- **The window calls**: a closure of the plugin has a number, and `render`, a click or a hook calls it.

## Calls inside calls

While the plugin waits for the window, calls to its closures run right there, on top of the one that waits. So a panel still draws while its plugin asks something in a dialog. It goes 24 deep; then calls wait their turn.

## Limits

512 MB of memory. A closure that works for 10 seconds is stopped: the clock counts only its own work, not what it waits for. A panic ends the instance, its panels say so and Try Again starts it anew. Jobs are instances of their own. What it prints is cut at 16 KB a line and 200 lines a second, and says so once.

## Building

`build.rs` writes the crate and a `.cargo/config.toml` into the plugins folder and runs cargo there after each save. The compiled module is kept while the file is the same. In a debug build of Brisa, wasmtime's compiler is optimized anyway (`Cargo.toml`), or a plugin would take half a minute to start.

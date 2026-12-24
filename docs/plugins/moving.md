# What moved, and what did not

Every panel and part of Brisa can be turned off as a plugin, and others can change it, extend it and call it. Its code is still in `app/client`, part of the program, and does not go through `@brisa/api`.

## Why not all the way

Nobody would notice, and it would be over 60,000 lines moved at once: the panels would do the same, and Brisa would hardly be smaller, as [light.md](light.md) measured. What it would give is **Edit** on the panels of Brisa too, and a proof that the API is enough for a big panel.

## How one would move

- `app/client/todo/` becomes `plugins/todo/src/`, with imports of the rest of the app replaced by `@brisa/api`. What is missing there is added to the API first.
- Its entries in `railEntries`, the cards, Settings and Search go into `plugin.json` and `start`.
- Settings keep their names, so nothing is lost.
- It comes with Brisa, so nobody has to download it.

The small ones come first: TODO, Statistics and Docker. The Editor would be the last.

## The Rust of official plugins

Rust such as the MySQL driver, Git and the watchers stays inside the program and works only while its plugin is on. WebAssembly has no threads and is slower, and some of it needs the system directly.

## wasmtime

Version 36 is the long-term one that works with the Rust 1.92 that Brisa is built with; 48 and later need 1.95 or later.

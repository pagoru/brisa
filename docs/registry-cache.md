# Package search: cache, cancel and timeouts

See [registry-completion.md](registry-completion.md) for what the search does.

## Cancel

Each search has a number. When the popup closes, the cursor moves, or the word changes, the editor tells the core to give that search up: its request stops (not only the wait), the spinner and the background task end, and the footer drops that registry. A cancelled search is never shown as failed. The `@std` index is shared: if a search is given up while it is being built, the build goes on for the next one.

## Timeouts

A search that takes longer than 45 seconds (150 for the first read of `@std`) fails with a message, and each request has its own 15 second limit, so nothing spins forever.

## Cache

Answers are kept in memory and in `registry/cache.json` of Brisa's cache folder:

- Searches by registry and word: fresh for 24 hours, so a repeated search is instant.
- What each JSR package version exports: kept as long as the file is, since a version never changes.
- When a registry cannot be reached, an older answer for the same word is shown instead of an error.
- At most 400 answers and 3 MB; entries older than a week and then the oldest go first.

[Settings > Storage](storage.md) clears it (**Package search**), and the `@std` index apart from it.

## Code

`Store`, `registry_search`, `registry_cancel`, `clear_searches` and `clear_index` in `app/core/src/registry.rs`; `registrySources` in `app/client/editor/registry.ts`.

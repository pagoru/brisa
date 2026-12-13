# Usages cache

Part of [symbols.md](symbols.md). Find Usages is fast because the type service loads the project in the background and remembers each answer.

## Background index

After each background problems scan, which also runs after files change on disk, the client sends a low-priority `index` request. It builds every language service and its type checker, so the first search has nothing left to load. It waits while someone types, like the scan itself (see [typing.md](typing.md)).

## Remembered answers

Each answer is kept in memory by the declaration it belongs to. Asking again returns it at once. Along with the answer the service keeps:

- every file where the symbol was found, imports and re-exports included;
- every spelling met on the way, such as aliases (`a as b`).

## Staying current

Before each search and each `index`, the service compares the stamp of every source file with the last one seen. Unsaved editor text counts as a change. A changed, new or deleted file drops only the answers that:

- found the symbol in that file, or
- have a spelling that appears in the file's text, so a new reference is picked up.

Everything is dropped when the project setup changes (TypeScript version, tsconfig, deno.json, package.json). Nothing is saved to disk: a restart searches again once.

Code: `app/core/types/usageCache.ts`, `usages.ts` and `main.ts` (`index`, `syncUsages`). Test: `app/client/editor/usages.test.ts`.

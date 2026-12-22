# Problems cache

Part of [problems.md](problems.md). Saved problems let a project open with its counts, squiggles and Problems card at once.

## What is saved

One file per project in the app data folder (`problems-cache/<hash of the folder>.json`), never in the repo. Per source file: its stamp (modified time and size), the project files it imports with their stamps, and its problems (also none). Versioned: another version is dropped. The client trims it to 6 MB (files without problems first, 8 MB hard limit in Rust) and the folder to 64 MB (oldest project first).

## On open

1. The saved problems show immediately, before the type service starts.
2. When the service is up, the scan asks it for `stamps`: a fingerprint and the current stamp of every file. The fingerprint covers the TypeScript version, tsconfig, deno.json, package.json and lock files of each scope. A different fingerprint makes every file stale.
3. A file is stale when it changed, was deleted, or imports (even through other files) one that did. Only new and stale files are checked, open files first. The rest keeps its cached problems. The same happens after file changes on disk.
4. Fresh results replace the shown ones and are stored.

## Writing

Batched: 5 seconds after the first change, not while typing (`whenQuiet`, see [typing.md](typing.md)), and on project close and window unload. Open editors with unsaved changes are not cached.

## Settings

Settings > Background tasks > Problems cache: files loaded, files reused (hits), files checked again, and Clear problems cache (deletes all saved files and checks open projects again). [Settings > Storage](storage.md) shows its size and clears it too.

Code: `app/client/problems/cache.ts` (staleness, tested in `cache.test.ts`), `persist.ts` (saving, readout), `app/core/src/problems_cache.rs` (storage), `stamps` and `deps` in `app/core/types/main.ts`.

# Settings sync

Keeps the user's global settings the same on several computers, through a Git repository the user owns. `settings.local.json` and the engine are built; nothing runs it yet.

| Doc | What it covers |
| --- | --- |
| [design.md](design.md) | What syncs, the repository, sign-in, privacy |
| [merging.md](merging.md) | When it syncs, merging, conflicts, validation |

## Build order

Small pull requests, each usable on its own:

1. This design.
2. `settings.local.json`, the settings of one computer.
3. The engine: Git transport in `app/core/src/sync.rs`, merge rules in `app/client/sync/` with tests.
4. Settings > Sync, automatic pull and push, conflict notes.

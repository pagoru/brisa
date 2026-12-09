# Settings sync

Keeps the user's global settings the same on several computers, through a Git repository the user owns.

## Turn it on

1. Open Settings (Cmd+,) > Sync.
2. Paste the address of an empty private repository, or choose "Create private repository on GitHub" (needs `gh auth login`).
3. On the other computers, do the same with the same repository.

Git must already be able to reach it without asking for a password (for HTTPS, `gh auth setup-git`).

| Doc | What it covers |
| --- | --- |
| [design.md](design.md) | What syncs, the repository, sign-in, privacy |
| [projects.md](projects.md) | Share the project list (GitHub projects) between computers |
| [merging.md](merging.md) | When it syncs, merging, conflicts, validation |

## Code

`app/core/src/sync.rs` is the Git transport, `sync_github.rs` the `gh` helpers. `app/client/sync/` has the merge (with tests), the triggers and the Settings page.

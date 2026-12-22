# Storage

Settings > Storage shows how much disk Brisa's caches and downloads take, and clears them. The sizes are read each time the page opens and with **Refresh**, in the background.

## What is listed

`<cache>` is `~/Library/Caches/dev.pagoru.brisa` on macOS and `~/.cache/dev.pagoru.brisa` on Linux. `<data>` is `~/Library/Application Support/dev.pagoru.brisa` and `~/.local/share/dev.pagoru.brisa`. `<own>` is `~/.cache/brisa`, or `%LOCALAPPDATA%\BrisaCommand` on Windows.

| Item | Where | Clearing it |
| --- | --- | --- |
| Package search | `<cache>/registry/cache.json` | Searches ask the registries again |
| Problems | `<data>/problems-cache/` | Open projects are checked again |
| Scratch projects | `<cache>/brisa-temp/` | Only what no window has open |
| Standard library index | `<cache>/registry/std-index.json` | Not while it is being built |
| TypeScript import maps | `<cache>/typescript-<version>.json` | Written again on use |
| Language servers | `<own>/tools/<name>/` | Stops the server in this window. Install it again in Settings > Languages |
| Runtimes | `<own>/toolchains/<tool>/<version>/` | A pinned one downloads again when the project or a terminal in it opens |
| Update builds | `<own>/source/` and `<own>/release/` | The next build starts over. Not while an update is built |
| HTTP responses | `<project>/.brisa/http/` | Gone for good |
| Workflow runs | `<project>/.brisa/workflow-runs.json` | Gone for good. Runs open in a card stay |
| Preview browser data | `<data>/chrome/` and `<data>/preview-store.json` | Signs out of previewed pages |

Not listed, and never cleared: `workspace.json` (open cards and layout), settings and the update log.

## Rules

- Anything that costs a download, an install or data asks first and says what is lost.
- **Clear all** offers **Only Caches** or **Clear All**, which adds the downloads. Both keep open scratch projects, this project's history and preview browser data. **Clear All** also keeps runtimes that a recent project pins, and the ones Brisa itself runs on (**Used by Brisa**): the copy found first when a project pins none.
- What was freed is the size before minus the size after, so a part that could not be deleted is not counted.
- Clearing update builds takes the lock of the `brisa` command, so no update starts meanwhile.
- Files with several names (Cargo's `target`) count once, and links are not followed.

## Code

`app/core/src/storage.rs` measures and deletes (`storage_usage`, `storage_clear`). Problems, HTTP responses, workflow runs and preview data go through their own commands, since the window also holds them in memory. `app/client/settings/storage.ts` has the texts and what Clear all takes, and `StoragePanel.tsx` the page. A new cache needs an entry in both, and a row here.

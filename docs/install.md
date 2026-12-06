# Install and update (macOS)

```sh
deno task install-app
```

Builds a release `Brisa.app` into `~/Applications` and puts a `brisa` command in `~/.local/bin`. Every call opens a new window: `brisa` on the last project, `brisa .` or `brisa <folder>` on a folder, `brisa --temp` a [temporary project](temp-projects.md).

## Updates

`brisa` opens the installed app at once. In the background it checks for a newer version, and if there is one, builds it at low priority in its own clone under `~/.cache/brisa` and reinstalls. Your checkouts are not touched. The new version is used the next time Brisa starts; a running window shows "Updated, restart to apply".

- Settings (⌘,) > Updates, or `settings.json`:
  - `update.channel`: `"canary"` (default) is the latest `master`. `"stable"` is the highest `v*` tag, as made by a GitHub release. There is no release yet, so stable installs nothing for now.
  - `update.auto`: `false` stops updating.
- `brisa --no-update` skips the check once.
- The log of the last update is `~/.cache/brisa/update.log`.
- A version that fails to build is not retried.

Use the installed app to work on Brisa itself: the dev build restarts when you edit its own sources.

# Install and update (macOS)

```sh
deno task install-app
```

Builds a release `Brisa.app` into `~/Applications` and puts a `brisa` command in `~/.local/bin`. `brisa` opens the last project, `brisa .` or `brisa <folder>` opens a folder in a new window, `brisa --temp` a [temporary project](temp-projects.md).

## Updates

`brisa` opens the installed app at once. In the background it checks `master`, and if it moved, builds it at low priority in its own clone under `~/.cache/brisa` and reinstalls. Your checkouts are not touched. The new version is used the next time Brisa starts; a running window shows "Updated, restart to apply".

- `brisa --no-update` skips the check.
- The log of the last update is `~/.cache/brisa/update.log`.
- A version that fails to build is not retried.

Use the installed app to work on Brisa itself: the dev build restarts when you edit its own sources.

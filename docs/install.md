# Install and update

From this checkout. To install without building, use a [release](releases.md).

```sh
deno task install-app
```

On macOS, builds a release `Brisa.app` into `~/Applications` (on Linux, run `sh app/install-linux.sh`) and puts a `brisa` command in `~/.local/bin`. Every call opens a new window: `brisa` on the last project, `brisa .` or `brisa <folder>` on a folder, `brisa --temp` a [temporary project](temp-projects.md).

## Updates

Settings (⌘,) > Updates shows the installed version and commit, the newest one on your channel and recent changes. **Check now** looks again. **Update now** installs it (also with automatic updates off), shows the log and offers a restart; on Windows only the information is shown.

`brisa` opens the installed app at once. In the background it checks for a newer version, and if there is one, installs it at low priority, keeping its files under `~/.cache/brisa`. Your checkouts are not touched. The new version is used the next time Brisa starts; a running window shows "Updated, restart to apply".

- Options, there or in `settings.json`:
  - `update.channel`: `"canary"` (default) builds the latest `master`. `"stable"` downloads the highest `v*` [release](releases.md); until there is one, nothing is installed.
  - `update.auto`: `false` stops updating.
- `brisa --no-update` skips the check once.
- The log of the last update is `~/.cache/brisa/update.log`.
- A version that fails to build is not retried.

Use the installed app to work on Brisa itself: the dev build restarts when you edit its own sources.

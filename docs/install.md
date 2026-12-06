# Install and update (macOS)

```sh
deno task install-app
```

Builds a release `Brisa.app` into `~/Applications` and puts a `brisa` command in `~/.local/bin`. `brisa` opens the last project, `brisa .` or `brisa <folder>` opens a folder in a new window, `brisa --temp` a [temporary project](temp-projects.md).

Every `brisa` call checks `master` (giving up after 3 seconds when offline). If it moved, the command builds it in its own clone under `~/.cache/brisa`, reinstalls, then opens the new version. Your checkouts are not touched. `brisa --no-update` skips the check. If a build fails, the installed version opens, that version is not retried, and the log is in `~/.cache/brisa/update.log`.

Use the installed app to work on Brisa itself: the dev build restarts when you edit its own sources.

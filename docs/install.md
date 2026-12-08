# Install and update

From this checkout. To install without building, use a [release](releases.md).

```sh
deno task install-app
```

On macOS, builds a release `Brisa.app` and replaces the one in `/Applications` (from a `.dmg`), else installs it into `~/Applications`. On Linux, run `sh app/install-linux.sh`. It also puts a `brisa` command in `~/.local/bin`, and on Linux Brisa in the applications menu. Every call opens a new window: `brisa` on the last project, `brisa .` or `brisa <folder>` on a folder, `brisa --temp` a [temporary project](temp-projects.md).

## Updates

Settings (⌘,) > Updates shows the installed version and commit, the newest one on your channel and recent changes. **Check now** looks again. **Update now** installs it (also with automatic updates off), shows the log and offers a restart; on Windows only the information is shown. The app updates itself where it is (`/Applications` or `~/Applications`), no `brisa` command needed, and says why if it cannot.

Starting Brisa, from Finder (macOS) or with `brisa`, opens it at once. In the background it checks for a newer version, and if there is one, installs it at low priority, keeping its files under `~/.cache/brisa`. Your checkouts are not touched. The new version is used the next time Brisa starts; a running window shows "Updated, restart to apply".

- Options, there or in `settings.json`:
  - `update.channel`: `"canary"` (default) builds the latest `master` on this computer: it needs `git` access to the repository, Deno, Rust and the Xcode command line tools. `"stable"` downloads the highest `v*` [release](releases.md); until there is one, nothing is installed.
  - `update.auto`: `false` stops updating.
- `brisa --no-update` skips the check once.
- The log of the last update is `~/.cache/brisa/update.log`.
- A version that fails to build is not retried.

On Linux, programs Brisa starts (`git`, terminals, tasks) do not get the AppImage's libraries and paths. The `.deb` has none to begin with.

Use the installed app to work on Brisa itself: the dev build restarts when you edit its own sources.

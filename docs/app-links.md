# App links

A link opens Brisa and installs a commit, so testing a pull request is one click instead of copying a hash.

```
brisa://update?commit=<7 to 40 hex digits>
```

Brisa looks the commit up and asks first, showing its title, author and branch. A commit that is on no branch or release of Brisa's own repository, such as one from a fork, is refused. Then it does what **Settings > Updates > Install a commit** does ([releases](releases.md#install-any-commit)) and offers a restart. Anything else in the link, or a hash that is not hex, is ignored.

- Only the open Brisa window asks. If Brisa is closed, the link starts it, but a link opened at launch may be missed: open it again.
- Handled by `app/core/src/deeplink.rs` (`tauri-plugin-deep-link`; `tauri-plugin-single-instance` passes the link to the running app). Only a process started for a window of its own (`--new-window`, from the new-window button or a `brisa <folder>` call that found Brisa running) skips the plugin, so a link always reaches a running app.
- macOS: the scheme is in the app's `Info.plist`, so it works after the first install of a build that has it.
- Linux: Brisa registers the scheme at startup (a `.desktop` entry in `~/.local/share/applications`).
- Windows: registered at startup; untested.
- Chat and GitHub do not make `brisa://` clickable. Run `open "brisa://update?commit=<hash>"` (macOS) or `xdg-open` (Linux) in a terminal instead.
- Not supported: an `https://` redirect page (GitHub Pages on a private repository needs a paid plan).

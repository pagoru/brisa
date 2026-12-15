# App links

A link opens Brisa and installs a commit, so testing a pull request is one click instead of copying a hash.

```
brisa://update?commit=<7 to 40 hex digits>
```

Brisa asks "Build and install commit …?" first, then does what **Settings > Updates > Install a commit** does ([releases](releases.md#install-any-commit)) and offers a restart. Anything else in the link, or a hash that is not hex, is ignored.

- Only the open Brisa window asks. If Brisa is closed, the link starts it, but a link opened at launch may be missed: open it again.
- Handled by `app/core/src/deeplink.rs` (`tauri-plugin-deep-link`; `tauri-plugin-single-instance` passes the link to the running app).
- macOS: the scheme is in the app's `Info.plist`, so it works after the first install of a build that has it.
- Linux: Brisa registers the scheme at startup (a `.desktop` entry in `~/.local/share/applications`).
- Windows: registered at startup; untested.
- Chat does not make `brisa://` clickable everywhere. In GitHub Markdown write `[Install abc1234](brisa://update?commit=<full hash>)`; elsewhere paste the plain link.
- Not supported: an `https://` redirect page (needs hosting; add one later if chat clients block `brisa://`).

# Images in issues

**Ctrl+V** in a box of an issue, new or being edited, adds the screenshot on the clipboard to that box. It shows as a thumbnail under it: click it to see it large, or × to remove it. A paste outside the boxes goes to the first one. PNG, JPEG, GIF or WebP, 10 MB at most.

The file is committed to the `issues` branch as `images/<hash>-screenshot.<ext>` together with the issue that links it, as `![screenshot](../images/…)` at the end of its section, which GitHub shows too. Until then it waits in the app's data folder, offline too. Removing a committed one leaves the file on the branch. The GitHub tab has no images: GitHub offers no upload for them.

On Linux the paste event has no picture, so the core reads it with GTK, on Wayland and X11.

Part of the [Issues card](issues-card.md). Code: `app/core/src/issues/images.rs` and `clipboard.rs`, and `plugins/brisa/issues/src/images.tsx`.

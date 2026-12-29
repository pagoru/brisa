# Images in issues

**Add Image**, a paste or a drop puts a PNG, JPEG, GIF or WebP (10 MB at most) in the text, both in a new issue and while editing one. In a new issue it goes into the section you were last in. The file is committed as `images/<hash>-<name>.<ext>` together with the issue that links it, and linked as `![name](../images/…)`, which GitHub shows too. Until then it waits in the app's data folder, offline too. Removing a link leaves a committed image on the branch. The GitHub tab has no images: GitHub offers no upload for them.

Part of the [Issues card](issues-card.md). Code: `app/core/src/issues/images.rs` and `plugins/brisa/issues/src/images.tsx`.

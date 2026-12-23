# Zips as projects

A zip opens in its own card, with its project tree on the left and editor tabs on the right. Nothing is extracted.

## What works

- The tree has the icons, context menu, folder filter, drag and drop and Git-like colors of the Project card. Files can be created, renamed, duplicated, moved, deleted, and dragged in from the computer.
- Files open in the normal editor, or in the viewer of their type. Cmd+W and Shift+Cmd+F act inside the zip.

## Changes stay in memory

- Every change is a step of one history for the whole zip: typing, creating, renaming, moving and deleting. Cmd+Z and Shift+Cmd+Z, or the two buttons, go back and forward. Undo still works after saving.
- Cmd+S on a file keeps it in memory only. **Save** in the bar writes the zip. **Save as Copy…** writes another zip and leaves this one with its changes.
- Deleting in a zip does not ask, since it can be undone. Closing the tab with unsaved changes asks: Cancel, Don't Save or Save.
- A copy of the unsaved changes goes to the app data folder (`zip-drafts`) 5 seconds after a change, less often for a zip that takes long to write, and on quitting. It comes back when the zip opens next, as the step "Restore unsaved changes", also after a crash. Saving, Don't Save or undoing everything deletes it. When two running Brisas change the same zip, the copy belongs to the first.

## Saving

- The new zip is written next to the original and then moved over it, so a failure leaves the original untouched. Entries that did not change are copied as they are.
- Saving fails if another program changed the zip meanwhile. Without unsaved changes, the card just reads the zip again.
- An open zip with unsaved changes cannot be renamed, moved or deleted.

## Limits

- No type service, language servers, formatting on save, tasks or Git inside a zip.
- The history holds up to 1,000 steps or 256 MB. The oldest go first.
- Stored and deflated files only. Encrypted files cannot be read.
- Zips inside a zip are not opened.

Code: `app/core/src/zips.rs`, `app/client/archive/ZipCard.tsx`, `app/client/archive/zip.ts`. File commands take paths like `<zip>/<entry>`.

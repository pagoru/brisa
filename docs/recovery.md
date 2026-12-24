# Edits in memory and recovery

Auto save keeps edits in memory and writes the file less often, with a copy that outlives a crash. Issue 0083. Why saves were slow: [file-speed.md](file-speed.md).

## When a file is written

After a pause in typing (`files.autoSaveDelay`) the edit goes to the core's memory. The file in the project is written:

- 30 seconds after the first edit (`files.writeDelay`: at once, 10 s, 30 s, 1 min, 5 min), at the next pause in typing.
- On Cmd/Ctrl+S, and when the focus leaves the editor or the window.
- Before a git operation, a task or a command Brisa types into a terminal, and before a file is moved.
- After each pause while a terminal of the project is busy (`files.writeForTasks`), so hot reload sees every edit.
- On quit, by the core, so it does not depend on the window.
- When Brisa is told to stop (`kill`, Ctrl+C, the end of the session: SIGTERM, SIGINT, SIGHUP), which quits it as closing the window does. The window has 2 seconds to hand over the last words typed; a second signal does not wait. A SIGHUP that `nohup` turned off stays off. Not on Windows. Code: `app/core/src/quit.rs`.

While the disk is behind, the editor shows "In memory · disk in 24 s" beside the line number. Click it to write now. Markdown and HTTP files have no such badge.

A write is flushed to the disk itself before the copy is deleted. A file that another program changed is never overwritten without asking.

## The recovery copy

At most 5 seconds after an edit (`files.recoveryDelay`: 1 s, 5 s, 30 s, 1 min) the text is also copied to `recovery/` in the app data folder, never to the project. That is the most a crash or a power cut can cost.

Each running Brisa has its own folder there with a locked file. The system lets go of the lock however the process ends, so a free lock means a crash (or a file that could not be written on quit), and the edits of another open window are never offered. Only your user can read the folder. Copies nobody asked about are deleted after 30 days.

When a project opens and has such copies, a dialog lists the files with what each would change:

- **Restore** puts the ticked files back, in the editor as an edit that can be undone, and on disk. The copies of unticked files are deleted.
- **Discard** asks, then deletes all copies.
- **Later** or Esc asks again the next time.

"Changed on disk since" marks a file that changed after the edits were made. Restoring it replaces that change; the diff shows it.

## Auto save off, and zips

With auto save off, unsaved text stays a draft in the window's storage as before, without recovery copies. Files inside a zip keep the zip's own [copies](archives-editing.md).

## Files kept in memory

A file opened before shows from memory at once, and is then compared with the disk: a newer text replaces it, and a deleted file says so. `files.memory` sets how much is kept (100 MB; 0 keeps none), least recently used out first.

## Code

`app/core/src/recovery.rs` (tested), `app/client/recovery/`, `editor/fileCache.ts`, `plugins/brisa/editor/src/EditorCard.tsx`, and `settleEditors` in `temp.ts`.

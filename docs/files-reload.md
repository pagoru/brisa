# Reload from Disk

Brisa follows the changes other programs make to files. When it misses one, **Reload from Disk** drops what it holds in memory and reads again. It is in the menu of files, folders and empty space in the [Project card](files.md), and in Search actions for the open file, or for the project when none is open. With several items selected it reloads them all.

- Open editors of those files take the text on disk. The cursor, the scroll and the undo history stay.
- The tab of a file that no longer exists closes.
- The tree, git colors, searches and the type service read the whole project again, without the usual wait.
- If a file has changes that are not saved, it asks first. Cancel reloads nothing. With auto save on, leaving the editor for the menu already saves them, so there is nothing to lose.

Changes inside `node_modules` and `target` are never followed, so this is also how to see those at once.

It is not offered inside a zip, whose files are held in memory.

Code: `app/client/reload.ts` (with tests), `reload` in `plugins/brisa/editor/src/EditorCard.tsx`, `relist_files` in `app/core/src/files.rs`.

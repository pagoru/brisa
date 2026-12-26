# Copy, cut, paste and drop files

In the Project card, the selected files and folders work with the system clipboard, by the keys or by Cut, Copy and Paste in the right-click menu.

- Cmd/Ctrl+C and Cmd/Ctrl+X put the selection on the clipboard as files, so Finder, Explorer, Nautilus, Dolphin and other apps can paste it.
- Cmd/Ctrl+V pastes the files on the clipboard, copied anywhere, into the selected folder, beside the selected file, or in the project folder when nothing is selected.
- One file or folder first shows its original name in a row where it goes, to edit: Enter pastes it, Escape or a click elsewhere cancels. Several at once keep their names.
- A copied folder that is still selected is pasted next to itself.
- Cut in the tree, then paste in the project: the files move (`git mv` for tracked ones, with Undo), like [dragging](files.md). Pasted elsewhere, they are copied.
- Copied into its own folder with the same name, a file becomes `name copy.ext`. The row says so before Enter.
- Files cut in another app (Nautilus, Dolphin, Explorer; Finder has no cut) are copied in and the originals go to the Trash, except those that were skipped.
- Dragging files from the file manager onto a folder of the tree copies them there. Not on Windows, where the window's file drops would break moving cards: paste works.
- Links inside a copied folder stay links, as in a `node_modules` of pnpm or Deno.
- Name conflicts ask Replace (old one to the Trash), Keep both, Skip or Cancel, as for moves. More than 200 files asks first.

Files copied or cut in the tree get a tinted background (cut ones also dimmed) until pasted. On Linux, file managers see a cut as a cut (Nautilus, Dolphin); on macOS and Windows other apps see a copy. On Linux it works on both X11 and Wayland.

Code: `plugins/brisa/project/src/FilesCard.tsx`, `dragMove.tsx`, `app/client/move.ts` (`named`) and `app/core/src/files.rs` (`plan_copy`, `copy_paths`, `clipboard_*`).

## Which one gets the keys

Clicking a file opens it, and its editor takes the focus. Cmd/Ctrl+C, X and V, and Delete (Cmd+Backspace), still act on the file while the pointer stays over the tree, until a click elsewhere or a key typed in the editor. Otherwise, with the focus in an editor, they act on its text, and so does Cmd/Ctrl+Z, always.

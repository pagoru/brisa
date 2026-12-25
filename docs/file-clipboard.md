# Copy, cut, paste and drop files

In the Project card (pointer over the tree), the selected files and folders work with the system clipboard.

- Cmd/Ctrl+C and Cmd/Ctrl+X put the selection on the clipboard as files, so Finder, Explorer, Nautilus, Dolphin and other apps can paste it.
- Cmd/Ctrl+V pastes the files on the clipboard, copied anywhere, into the selected folder, beside the selected file, or in the project folder when nothing is selected.
- Cut in the tree, then paste in the project: the files move (`git mv` for tracked ones, with Undo), like [dragging](files.md). Pasted elsewhere, they are copied.
- Copied into their own folder, a file becomes `name copy.ext`.
- Files cut in another app (Nautilus, Dolphin, Explorer; Finder has no cut) are copied in and the originals go to the Trash, except those that were skipped.
- Dragging files from the file manager onto a folder of the tree copies them there. Not on Windows, where the window's file drops would break moving cards: paste works.
- Links inside a copied folder stay links, as in a `node_modules` of pnpm or Deno.
- Name conflicts ask Replace (old one to the Trash), Keep both, Skip or Cancel, as for moves. More than 200 files asks first.

Files copied or cut in the tree get a tinted background (cut ones also dimmed) until pasted. On Linux, file managers see a cut as a cut (Nautilus, Dolphin); on macOS and Windows other apps see a copy. On Linux it works on both X11 and Wayland.

Code: `plugins/brisa/project/src/FilesCard.tsx`, `dragMove.tsx` and `app/core/src/files.rs` (`plan_copy`, `copy_paths`, `clipboard_*`).

With the focus in an editor, Cmd/Ctrl+C, X, V, Z and Delete act on its text, even with the pointer over the tree.

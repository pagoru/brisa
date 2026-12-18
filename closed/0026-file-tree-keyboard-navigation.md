---
id: "0026"
type: feature
status: done
priority: p2
area: other
summary: Navigate the files of the Project card with the keyboard
assignee: "cout970"
resolution: "PR #280"
created: 2026-12-18
---

## Description

The file tree of the Project card needs the mouse to move between files and to open them. Make it fully usable from the keyboard, as in IntelliJ.

## Steps to reproduce

n/a

## Expected

- With the tree focused, Up and Down move the selection between visible rows and scroll it into view.
- Right opens a closed folder, or goes to its first child when open. Left closes an open folder, or goes to the parent.
- Enter opens the selected file in the editor, and opens or closes a folder.
- Home and End go to the first and last visible row. Shift with Up or Down extends the selection.
- The shortcut that shows the Project card (Cmd/Ctrl+1) focuses the tree, with a row selected.

## Actual

The tree handles only rename, delete, undo, copy, cut and paste. Arrows and Enter do nothing.

## Environment

- Brisa version / commit: master (ba9229a)
- OS and version: any
- Deno / Node versions: n/a

## Acceptance criteria

- [ ] Every key above works with the tree focused, without the mouse.
- [ ] Arrows and Enter typed in an editor stay in the editor, also while the pointer is over the tree.
- [ ] The rename and new file inputs keep their own keys.
- [ ] Ignored files that are hidden are skipped.
- [ ] Tests cover moving, opening and closing folders, and extending the selection.
- [ ] Docs updated.

## Notes

Keys are handled in `app/client/cards/FilesCard.tsx` (`keys.current`). That handler also runs while the pointer is over the tree and the focus is elsewhere, so the new keys must require the focus to be in the tree. Shift+click selection is there too (`select`).

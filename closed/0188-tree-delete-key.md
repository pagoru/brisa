---
id: "0188"
type: bug
status: done
priority: p1
area: other
summary: Delete does nothing on a file that was just clicked in the Project card
assignee: "Claude"
resolution: "PR #413"
created: 2026-12-26
---

## Description

Clicking a file opens it, and its editor takes the focus and gets the Delete key, so the file is not deleted. 0185 fixed the same for Ctrl/Cmd+X, C and V only.

## Steps to reproduce

1. Click a file in the Project card and keep the pointer over the tree.
2. Press Delete.

## Expected

Brisa asks to move the file to the Trash.

## Actual

Nothing happens to the file; the editor may lose a character.

## Environment

- Brisa version / commit: 6cd3c86
- OS and version: Linux
- Deno / Node versions: n/a

## Acceptance criteria

- [x] Delete (Cmd+Backspace on macOS) asks to trash the file that was just clicked.
- [x] It does so with the right-click menu open, and closes the menu.
- [x] After a click or a key typed in the editor, Delete acts on its text.
- [x] Docs updated.

## Notes

Follows 0185.

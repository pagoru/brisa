---
id: "0185"
type: bug
status: in-progress
priority: p1
area: other
summary: Copy, cut and paste of files in the Project card do not work, and a copy cannot be named first
assignee: "Claude"
resolution: ""
created: 2026-12-26
---

## Description

The right-click menu of the Project card has no Cut, Copy or Paste. The keys do nothing after clicking a file: its editor takes the focus and keeps them. Pasting or duplicating also gives the copy its name without asking.

## Steps to reproduce

1. Click a file in the Project card and keep the pointer over the tree.
2. Press Ctrl+C, then Ctrl+V.
3. Right-click a file and look for Copy.

## Expected

The file is copied, by the keys and by the menu. Before a paste or a duplicate is done, a row shows the original name to edit, as for a new file.

## Actual

Nothing is copied, and the menu has only Duplicate, which makes `name copy.ext` at once.

## Environment

- Brisa version / commit: c72e6da
- OS and version: Linux
- Deno / Node versions: n/a

## Acceptance criteria

- [ ] Cut, Copy and Paste are in the menu of files and folders; Paste in that of the project folder and empty space.
- [ ] Ctrl/Cmd+X, C and V work on a file that was just clicked or right-clicked. Text in an editor keeps them otherwise.
- [ ] Pasting or duplicating one item shows its original name to edit: Enter does it, Escape cancels.
- [ ] Several items keep their names.
- [ ] A taken name asks before anything is replaced.
- [ ] Docs updated.

## Notes

Mock approved by the user. Follows 0020.

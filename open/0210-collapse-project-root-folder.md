---
id: "0210"
type: feature
status: in-progress
priority: p3
area: other
summary: Collapse the project's root folder in the Project card like any other folder
assignee: "cout970"
resolution: ""
created: 2026-12-31
---

## Description

The first row of the Project card, the project's folder, cannot be closed as the folders inside it can.

## Steps to reproduce

n/a

## Expected

The root row has a chevron and opens and closes like any other folder, with the mouse and the keyboard.

## Actual

The root row is fixed, has no chevron and always shows its content.

## Environment

- Brisa version / commit: code read at master 6de9f24
- OS and version: Arch Linux, kernel 6.18.71-1-lts
- Deno / Node versions: Deno 2.9.10, Node 26.15.1

## Acceptance criteria

- [ ] The chevron closes and opens it, and a click on the row only selects it (0024).
- [ ] Left on the root row closes it and Right opens it.
- [ ] The state is kept per project. By default it is open, and the folders inside keep theirs.
- [ ] Selecting the opened file, creating and pasting open it when needed.
- [ ] It works too for a zip and with only the filtered folder shown (0105).
- [ ] Tests, and `docs/files.md` updated.

## Notes

Code: the root row is written apart from the others in `plugins/brisa/project/src/FilesCard.tsx` (`data-path={top}`); keys in `treeKeys.ts`. It gets more useful with the section for files outside the project, below the tree.

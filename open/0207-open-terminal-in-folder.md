---
id: "0207"
type: feature
status: in-progress
priority: p2
area: terminal
summary: Open Terminal Here in the context menu of a folder in the Project card
assignee: "cout970"
resolution: ""
created: 2026-12-31
---

## Description

To run something in a folder, a terminal has to be opened in the project folder and moved there with `cd`.

## Steps to reproduce

n/a

## Expected

Right-click a folder in the Project card > **Open Terminal Here** opens a new terminal in that folder. On a file it uses the file's folder, and on the project folder or empty space, the project folder.

## Actual

The menu has no such item. New terminals start in the project folder.

## Environment

- Brisa version / commit: code read at master 6de9f24
- OS and version: Arch Linux, kernel 6.18.71-1-lts
- Deno / Node versions: Deno 2.9.10, Node 26.15.1

## Acceptance criteria

- [ ] The terminal starts in the folder, also when its path has spaces, quotes or non-English letters.
- [ ] It always opens a new terminal and gives it the focus.
- [ ] The item is not shown inside a zip, nor while the Terminal plugin is off.
- [ ] Tests, and `docs/files.md` and the terminal docs updated.

## Notes

Code: the menu is in `plugins/brisa/project/src/FilesCard.tsx`. `newTerminal` in `app/client/project.ts` passes a `cwd` to the card, but today only together with a task's command.

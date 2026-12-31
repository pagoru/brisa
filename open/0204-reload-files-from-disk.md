---
id: "0204"
type: feature
status: in-progress
priority: p2
area: other
summary: Reload a file or folder from disk from the Project card
assignee: "cout970"
resolution: ""
created: 2026-12-31
---

## Description

When another program changes files, Brisa sometimes does not notice and goes on showing what it had in memory. There must be a way to drop that and read the disk again.

## Steps to reproduce

n/a

## Expected

- **Reload from Disk** in the context menu of files, folders and the project folder in the Project card, and in Search actions for the open file.
- On a file: its open editors take the text on disk, keeping the cursor and scroll where possible.
- On a folder: the tree lists it again with everything inside, open editors of its files reload, and git colors, problems and the type service use the new content.
- A file with unsaved changes asks before losing them.

## Actual

The watcher reloads files by itself. When it misses a change, nothing in the Project card forces a reload.

## Environment

- Brisa version / commit: code read at master 6de9f24
- OS and version: Arch Linux, kernel 6.18.71-1-lts
- Deno / Node versions: Deno 2.9.10, Node 26.15.1

## Acceptance criteria

- [ ] The item works on a file, a folder, several selected items and the project folder.
- [ ] It shows changes the watcher missed, tested with the watcher off.
- [ ] New files appear and deleted ones go away, in the tree and in open tabs.
- [ ] Unsaved changes are never lost without asking.
- [ ] The window does not freeze on a large folder.
- [ ] Tests, and `docs/files.md` updated.

## Notes

- Code: `plugins/brisa/project/src/FilesCard.tsx` (menu), `app/client/editor/buffers.ts` (open files), `watch` in `app/core/src/files.rs`, `app/core/src/listing.rs`. The window event `brisa:fs` already tells the views to read again.
- If a case where the watcher misses changes is found, file it as a bug of its own.

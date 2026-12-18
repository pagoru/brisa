---
id: "0020"
type: feature
status: done
priority: p2
area: other
summary: Copy, cut, paste and drop files between the project tree and the OS
assignee: "pagoru"
resolution: "PR #272"
created: 2026-12-18
---

## Description

In the Project card, Cmd/Ctrl+C, X and V should work on files with the system clipboard, and files should be droppable from outside. Today only drag-and-drop move inside the tree, Duplicate and Delete exist.

## Steps to reproduce

n/a

## Expected

- Cmd/Ctrl+C or X on the selected files and folders puts them on the OS clipboard, so they can be pasted in the file manager (Finder, Explorer, Nautilus, Dolphin) or other apps.
- Cmd/Ctrl+V in the tree pastes files copied or cut in other apps (or in the tree) into the selected folder, or beside the selected file.
- Cut inside the project then paste moves (git mv for tracked files), like dragging.
- Files dragged from the OS file manager onto a folder of the tree are copied there.
- Name conflicts use the same Replace / Keep both / Skip / Cancel dialog as moves.

## Actual

n/a

## Environment

- Brisa version / commit: master 9856acb
- OS and version: macOS (main), Linux, Windows
- Deno / Node versions: n/a

## Acceptance criteria

- [ ] Copy and cut from the tree paste into the OS file manager.
- [ ] Files copied in the OS file manager paste into the tree.
- [ ] Dropping OS files on a tree folder copies them.
- [ ] Conflicts ask before replacing; replaced files go to the Trash.
- [ ] docs/files.md and docs/shortcuts.md updated.

## Notes

Reuses `plan_move`/`move_paths` in `app/core/src/files.rs` and `app/client/cards/dragMove.tsx`. Windows keeps `dragDropEnabled: false` (it breaks dockview tab dragging), so there OS drops are not supported, paste is.

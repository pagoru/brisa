---
id: "0012"
type: feature
status: in-progress
priority: p2
area: editor
summary: Navigate back and forward between cursor places
assignee: "cout970"
resolution: ""
created: 2026-12-17
---

## Description

IntelliJ's Back and Forward: every place the cursor jumps to (a click far away, go to definition, a search result, another file) leaves a hidden marker. Back goes to the previous marker, again and again; Forward returns, like a web browser. Brisa has no navigation history.

## Steps to reproduce

n/a

## Expected

- Per project, a list of places (file, line, column). Moves within 10 lines of the current place in the same file update it; farther moves or another file add a place and drop the forward ones.
- Back / Forward open the file at that place. Keys: WebStorm keymap Ctrl+Alt+Left/Right (IntelliJ's default), Eclipse keymap Alt+Left/Right (0004).
- In a terminal or a text field the keys stay theirs.

## Actual

n/a

## Environment

- Brisa version / commit: master 15056a5
- OS and version: Arch Linux, kernel 6.18.68-1-lts
- Deno / Node versions: Deno 2.9.6, Node 26.15.0

## Acceptance criteria

- [ ] Back and Forward work across files and within a file.
- [ ] Unit tests for the history.
- [ ] docs/shortcuts.md updated.

## Notes

Depends on 0004 for the keymap. Mouse buttons 4/5 (IntelliJ binds them too) can come later.

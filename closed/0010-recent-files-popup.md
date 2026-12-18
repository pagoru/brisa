---
id: "0010"
type: feature
status: done
priority: p2
area: editor
summary: Recent files popup (Ctrl+E in the Eclipse keymap)
assignee: "cout970"
resolution: "PR #268"
created: 2026-12-17
---

## Description

IntelliJ's Recent Files popup (Ctrl+E) lists recently opened files to jump back to them. Brisa lacks it.

## Steps to reproduce

n/a

## Expected

A **Recent files** action, in Search actions, opens a popup with the project's recently opened files, most recent first, the current one second-to-top preselected so Enter goes back. Typing filters. Kept per project across restarts. Bound to Ctrl+E only in the Eclipse keymap (0004); the default keymap gets no new key.

## Actual

n/a

## Environment

- Brisa version / commit: master 15056a5
- OS and version: Arch Linux, kernel 6.18.68-1-lts
- Deno / Node versions: Deno 2.9.6, Node 26.15.0

## Acceptance criteria

- [ ] Popup opens, filters and opens files with keyboard and mouse.
- [ ] Default keymap unchanged.
- [ ] History survives restart and is per project.
- [ ] docs/shortcuts.md updated.

## Notes

Depends on 0004 for the key.

Pull request: #268. Close this when it merges.

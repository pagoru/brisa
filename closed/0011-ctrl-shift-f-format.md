---
id: "0011"
type: feature
status: done
priority: p3
area: editor
summary: Ctrl+Shift+F formats the file in the Eclipse keymap
assignee: "cout970"
resolution: "PR #277"
created: 2026-12-17
---

## Description

Format on demand exists as Ctrl+Alt+L (docs/settings.md). Eclipse users expect Ctrl+Shift+F, which in the default keymap is Find in files.

## Steps to reproduce

n/a

## Expected

With the Eclipse keymap (0004), Ctrl+Shift+F formats the current file (or selection) with Prettier. The default keymap keeps Ctrl+Shift+F as Find in files.

## Actual

n/a

## Environment

- Brisa version / commit: master 15056a5
- OS and version: Arch Linux, kernel 6.18.68-1-lts
- Deno / Node versions: Deno 2.9.6, Node 26.15.0

## Acceptance criteria

- [ ] Works with keymap `eclipse`; default unchanged.
- [ ] docs/shortcuts.md updated.

## Notes

Depends on 0004.

PR #266 gave Ctrl+Shift+F to Format file in the Eclipse keymap, with the default unchanged and docs/shortcuts.md updated. Left to do: formatting only the selection; it always formats the whole file.

---
id: "0001"
type: bug
status: done
priority: p1
area: other
summary: Minimizing a card freezes the project
assignee: "cout970"
resolution: "PR #266"
created: 2026-12-17
---

## Description

Minimizing a card (panel) leaves the whole project frozen: the UI stops responding to input until the app is restarted.

## Steps to reproduce

1. Open a project with several cards (Project, editor, Tasks...).
2. Minimize one card, with Cmd/Ctrl+Shift+M from its tab bar or its minimize button.
3. Try to click, type or switch cards.

## Expected

The card minimizes and the rest of the project keeps working.

## Actual

The project stops responding.

## Environment

- Brisa version / commit: master 15056a5
- OS and version: Arch Linux, kernel 6.18.68-1-lts
- Deno / Node versions: Deno 2.9.6, Node 26.15.0

## Acceptance criteria

- [ ] Minimizing and restoring any card, by shortcut and by button, never freezes the project.
- [ ] A test covers minimize and restore.
- [ ] Docs updated.

## Notes

Reported on Linux. See docs/shortcuts.md (Cmd+Shift+M). Check whether the webview hangs (busy loop, layout loop) or only input is lost.

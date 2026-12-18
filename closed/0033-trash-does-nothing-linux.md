---
id: "0033"
type: bug
status: done
priority: p1
area: other
summary: Move to Trash (and every other confirmation) does nothing on Linux
assignee: ""
resolution: "Fixed in #283: dialogs drawn in the app"
created: 2026-12-18
---

## Description

Since the file dialogs moved to the desktop portal (#267), `ask` and `message` from the dialog plugin shell out to zenity or kdialog. Without either installed they answer "cancel" and show nothing, so Move to Trash (and Reset, Force Push, Delete in the Git card and so on) silently does nothing.

## Steps to reproduce

1. On Linux without zenity or kdialog, select a file in the Project card and press Delete or use Move to Trash.

## Expected

A confirmation appears, and the file goes to the Trash.

## Actual

Nothing happens.

## Environment

- Brisa version / commit: master after #267
- OS and version: Linux

## Acceptance criteria

- [ ] Confirmations and messages are drawn by the app, with the same buttons.
- [ ] Move to Trash works.

## Notes

Cause found in rfd's xdg-portal backend, which has no native message dialog.

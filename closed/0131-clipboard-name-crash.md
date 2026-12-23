---
id: "0131"
type: bug
status: done
priority: p1
area: other
summary: Brisa closes when a copied file name has a bare % before a non-English letter
assignee: "Claude"
resolution: "PR #368"
created: 2026-12-23
---

## Description

Reading such a name from the clipboard panics, which ends the app.

## Steps to reproduce

1. Put `file:///x/50%-ñ.txt` on the clipboard as a file.
2. Paste in the Project panel.

## Expected

The file is pasted, or an error is shown.

## Actual

Brisa closes.

## Environment

- Brisa version / commit: f959224
- OS and version: Linux
- Deno / Node versions: n/a

## Acceptance criteria

- [x] Any text on the clipboard is read without a crash.
- [x] Docs updated.

## Notes

n/a

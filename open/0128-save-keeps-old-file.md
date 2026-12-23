---
id: "0128"
type: bug
status: in-progress
priority: p0
area: editor
summary: A save that fails halfway loses the file
assignee: "Claude"
resolution: ""
created: 2026-12-23
---

## Description

The file is emptied before the new text is written, so a full disk or a power cut leaves it empty or cut off.

## Steps to reproduce

1. Open a file on a small, nearly full disk.
2. Make it longer than the room left and save.

## Expected

The old file stays as it was and an error is shown.

## Actual

The file on disk holds only part of the new text.

## Environment

- Brisa version / commit: f959224
- OS and version: Linux
- Deno / Node versions: n/a

## Acceptance criteria

- [ ] A failed save leaves the old text on disk.
- [ ] Permissions, links and hard links of the file are kept.
- [ ] Saving a merge does the same.
- [ ] Docs updated.

## Notes

n/a

---
id: "0178"
type: bug
status: in-progress
priority: p1
area: other
summary: Opening a big folder in any tree holds the window because of a style rule of the Database panel
assignee: "claude"
resolution: ""
created: 2026-12-25
---

## Description

`.dbs-list section.other:not(:has(.row ~ .row))` in `app/client/database/krv/diagram.css` makes WebKit check the whole window for each `.row` that is added anywhere, also with the Database panel closed.

## Steps to reproduce

1. Open a project with a folder of 1,500 files on Linux.
2. Open that folder in the Project panel.

## Expected

The first rows show in about 0.15 s, and closing it is as fast.

## Actual

First rows after 248 ms, window held up for 675 ms in total, closing 236 ms (no GPU, debug build).

## Environment

- Brisa version / commit: acaea8f5
- OS and version: Linux (WebKitGTK)
- Deno / Node versions: n/a

## Acceptance criteria

- [ ] Opening the folder is no slower than with the rule removed.
- [ ] The Database filter still hides the database that shows when nothing in it matches.
- [ ] Docs updated.

## Notes

n/a

---
id: "0034"
type: bug
status: done
priority: p2
area: other
summary: Hovering and typing a new file name in the project tree lag while background processes change files
assignee: "claude"
resolution: "PR #284"
created: 2026-12-18
---

## Description

With background processes running, the row highlight on hover appears late and typing a new file or folder name is choppy (Linux, WebKitGTK).

## Steps to reproduce

1. Open a project with a big tree and run a task that writes files (build, install, watcher).
2. Move the pointer over the rows of the Project card, or start New File and type.

## Expected

Hover and typing stay instant.

## Actual

Late highlight and choppy typing. Every file-change event listed every open folder again and drew every row again (all rows also listened to the workflow runs).

## Environment

- Brisa version / commit: master
- OS and version: Linux (WebKitGTK)
- Deno / Node versions: n/a

## Acceptance criteria

- [ ] A file-change event that changes nothing in a folder or in git draws no rows.
- [ ] Only workflow file rows follow workflow runs.
- [ ] Docs updated.

## Notes

Unconfirmed on the user's machine until tested.

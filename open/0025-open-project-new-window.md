---
id: "0025"
type: feature
status: in-progress
priority: p2
area: other
summary: Open a project from the project list in a new window
assignee: "claude"
resolution: ""
created: 2026-12-18
---

## Description

The project lists (title bar project menu, Recent section, and the welcome screen history) only switch the current window to a project. Add a way to open a listed project in a new window, like `brisa <folder>` does.

## Steps to reproduce

1. n/a

## Expected

- Each listed project (Open and Recent in the title bar menu, history on the welcome screen) has a "New window" action button, and Cmd/Ctrl+click opens it in a new window too.
- The new window opens that folder; the current window stays as it is.
- Missing folders cannot be opened this way.

## Actual

n/a

## Environment

- Brisa version / commit: master
- OS and version: any
- Deno / Node versions: n/a

## Acceptance criteria

- [ ] Backend command opens a new Brisa window on a folder (reuses the relaunch logic of update.rs).
- [ ] Action button and modifier-click in both lists.
- [ ] Docs updated.

## Notes

Reuses `reopening` in app/core/src/update.rs.

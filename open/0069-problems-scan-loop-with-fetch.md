---
id: "0069"
type: bug
status: in-progress
priority: p1
area: editor
summary: "Checking problems" runs in a loop after every auto fetch and freezes typing; git-only changes must not rescan
assignee: claude
resolution: ""
created: 2026-12-20
---

## Description

Auto fetch ends by sending the same `brisa:fs` event as a file change. The type service answers it with a refresh and a whole project scan ("Checking problems"), so every fetch starts a scan, and the scan keeps the task list and the service busy while writing.

## Steps to reproduce

1. Open a large project with git and leave `git.autoFetchMinutes` on.
2. Watch Background tasks: "Fetching" is followed by "Checking problems", again and again.
3. Type, stop for a moment: typing stalls.

## Expected

A fetch or a git status refresh changes no source, so nothing is checked again. A scan with nothing stale shows no task.

## Actual

Each fetch starts a scan and a task entry, in a loop.

## Environment

Brisa on Linux, project with about 300 files.

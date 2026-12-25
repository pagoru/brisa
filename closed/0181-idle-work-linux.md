---
id: "0181"
type: bug
status: done
priority: p2
area: terminal
summary: On Linux, Brisa starts ps and lsof every second and watches every folder of node_modules
assignee: "claude"
resolution: "PR #404"
created: 2026-12-25
---

## Description

The look at ports and running commands starts 2 or 3 programs a second. inotify watches each folder, also those whose events are thrown away.

## Steps to reproduce

1. Open a project with a big `node_modules` and a terminal.
2. Watch the processes, and the CPU during an install.

## Expected

No programs started while nothing happens, and an install costs almost nothing.

## Actual

10.7 ms of CPU a second for the look, and 229 to 1,016 ms for an install of 6,000 files.

## Environment

- Brisa version / commit: acaea8f5
- OS and version: Linux (WebKitGTK)
- Deno / Node versions: n/a

## Acceptance criteria

- [ ] Ports and commands are found as before, from `/proc`.
- [ ] Folders made, moved or linked later are watched.
- [ ] macOS and Windows work as before.
- [ ] Docs updated.

## Notes

n/a

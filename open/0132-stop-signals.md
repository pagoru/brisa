---
id: "0132"
type: bug
status: in-progress
priority: p1
area: other
summary: Stopping Brisa with a signal loses the last edits
assignee: "Claude"
resolution: ""
created: 2026-12-23
---

## Description

Edits kept in memory and the preview's browser are handled only on a normal quit.

## Steps to reproduce

1. Type in a file.
2. Within 5 seconds run `kill <pid of Brisa>`.
3. Look at the file and at the running Chrome processes.

## Expected

The same as quitting: the edit is written and Chrome is closed.

## Actual

The edit is gone and Chrome keeps running.

## Environment

- Brisa version / commit: f959224
- OS and version: Linux
- Deno / Node versions: n/a

## Acceptance criteria

- [ ] SIGTERM, SIGINT and SIGHUP quit Brisa as closing it does.
- [ ] A SIGHUP that `nohup` ignores stays ignored.
- [ ] Edits are written before terminals and other things are closed.
- [ ] Docs updated.

## Notes

n/a

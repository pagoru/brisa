---
id: "0170"
type: bug
status: in-progress
priority: p2
area: other
summary: MySQL backups round FLOAT columns to six digits
assignee: "Claude"
resolution: ""
created: 2026-12-25
---

## Description

A `FLOAT` comes from the server as text with six digits, and the backup writes that.

## Steps to reproduce

1. Have a `FLOAT` with 1234567.
2. Back up and restore.

## Expected

1234567

## Actual

1234570. `DOUBLE` and `DECIMAL` come back right.

## Environment

- Brisa version / commit: acaea8f
- OS and version: any
- Deno / Node versions: n/a

## Acceptance criteria

- [ ] Every `FLOAT` comes back as it was, tested on a real server.
- [ ] Docs updated.

## Notes

Backups made before the fix have the rounded numbers. Related: 0169.

---
id: "0175"
type: bug
status: done
priority: p1
area: other
summary: Database panels lose backups, change typed values and cannot run triggers in migrations
assignee: "Claude"
resolution: "PR #405"
created: 2026-12-25
---

## Description

Several cases where a database panel loses something or does another thing than asked.

## Steps to reproduce

1. SQLite, Query: `SELECT * FROM users WHERE code = :code` with `08001`.
2. SQLite or Deno KRV: make a backup, then move the database.
3. SQLite or Deno KRV: delete a database that has no backup.
4. MySQL: a migration with `CREATE TRIGGER … BEGIN …; END`, or a first migration of a database with functions and triggers.
5. Two windows or requests change what is remembered of the databases at once.

## Expected

The value as typed. The backups follow. Something is left to go back to. The migration runs, and the first one has all of it. Both changes are kept.

## Actual

`8001` is looked for. The backups are not listed any more. The file is gone for good. The trigger is cut at its semicolons, and functions and triggers are left out without a word. One change can get lost, and a damaged file is replaced by an empty one.

## Environment

- Brisa version / commit: acaea8f
- OS and version: any
- Deno / Node versions: n/a

## Acceptance criteria

- [x] Each case has a test, those of MySQL on a real server.
- [x] The `db/mod.ts` of new projects splits migrations as Brisa does.
- [x] Docs updated.

## Notes

Related: 0169.

---
id: "0169"
type: bug
status: done
priority: p1
area: other
summary: Restoring a MySQL backup can leave out rows and still say that it worked
assignee: "Claude"
resolution: "PR #401"
created: 2026-12-25
---

## Description

When the text of a row has certain words that dumps use for the log of a server, restoring a backup, copying a database or loading a file skips the whole `INSERT` with that row, up to 512 KB of rows, and says nothing.

## Steps to reproduce

1. Have a table with a row whose text has `sql_log_bin` or `gtid_purged`, such as an article about MySQL.
2. Back up the database, and restore that backup.

## Expected

All rows are back.

## Actual

The rows of that `INSERT` are missing, and the restore says that it worked.

## Environment

- Brisa version / commit: acaea8f
- OS and version: any
- Deno / Node versions: n/a

## Acceptance criteria

- [x] Only a `SET` statement is skipped for those words.
- [x] Only statements that start by choosing, making or dropping a database are refused.
- [x] A test on a real server restores such rows.
- [x] Docs updated.

## Notes

Backups made before the fix have all their rows: only restoring left them out.

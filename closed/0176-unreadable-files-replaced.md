---
id: "0176"
type: bug
status: done
priority: p1
area: other
summary: A file that cannot be read is taken for empty and written over
assignee: "Claude"
resolution: "PR #405"
created: 2026-12-25
---

## Description

Where Brisa adds a line to `.env`, `.gitignore`, `brisa.json` or an HTTP environment file, one that exists but cannot be read (another encoding, no permission) counts as empty, so saving leaves only the new line.

## Steps to reproduce

1. Have a `.gitignore` with an accent in Latin-1.
2. Make an SQLite database in that folder.

## Expected

A message, and the file as it was.

## Actual

The file has only the new line.

## Environment

- Brisa version / commit: acaea8f
- OS and version: any
- Deno / Node versions: n/a

## Acceptance criteria

- [x] Only a file that does not exist counts as empty.
- [x] Lines go on ending as they did (CRLF).
- [x] Docs updated.

## Notes

Found in S3, MySQL, SQLite, Deno KRV and HTTP Requests.

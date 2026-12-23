---
id: "0129"
type: bug
status: in-progress
priority: p1
area: editor
summary: Files change on disk without being edited, when their line endings are unusual or change
assignee: "Claude"
resolution: ""
created: 2026-12-23
---

## Description

The editor compares its own line endings with the file, takes the difference for an edit and saves it.

## Steps to reproduce

1. Open a file with a lone `\r`, or open an LF file and turn it into CRLF with another program.
2. Click outside the Brisa window.

## Expected

The file stays as it is.

## Actual

It is written back with other line endings.

## Environment

- Brisa version / commit: f959224
- OS and version: Linux
- Deno / Node versions: n/a

## Acceptance criteria

- [ ] Opening and leaving a file never writes it.
- [ ] Line endings changed by another program are kept, also after typing.
- [ ] Docs updated.

## Notes

n/a

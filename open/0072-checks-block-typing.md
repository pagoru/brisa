---
id: "0072"
type: bug
status: in-progress
priority: p1
area: editor
summary: A running file check (diagnostics, colors, deprecated) holds up the completion of the next key in the type service
assignee: "claude"
resolution: ""
created: 2026-12-20
---

## Description

Typing is still slow after 0066/0068/0069/0070. The editor's type service handles one request at a time. A whole-file check started after a pause in typing runs to the end, and the completion of the next key waits behind it.

## Steps to reproduce

1. Open a large TypeScript file, stop typing for a second, then type a letter.

## Expected

The key's completion answers as fast as when nothing else runs.

## Actual

It waits for the check to end (measured on a 450-line file: 262 ms against 50 ms idle; seconds in big files).

## Environment

- Brisa version / commit: master after PR 316
- OS and version: macOS
- Deno / Node versions: pinned by brisa.json

## Acceptance criteria

- [ ] An editing request interrupts a running check; the check runs again afterwards.
- [ ] Measured completion during a check is close to idle.
- [ ] Docs updated (docs/editor-typing.md).

## Notes

Related: 0066, 0068, 0069, 0070.

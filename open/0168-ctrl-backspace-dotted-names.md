---
id: "0168"
type: bug
status: in-progress
priority: p2
area: editor
summary: Ctrl+Backspace deletes a whole dotted name instead of one word per press
assignee: "Claude"
resolution: ""
created: 2026-12-25
---

## Description

In the editor, Ctrl+Backspace (and Option+Backspace) treats a dotted name as one chunk, so one press deletes all of it.

## Steps to reproduce

1. Type `System.api.load.asdasd.asdasd`.
2. Press Ctrl+Backspace.

## Expected

One word goes per press, with the dot after it: `System.api.load.asdasd.`, then `System.api.load.`, then `System.api.`, and so on.

## Actual

The whole name is deleted.

## Environment

- Brisa version / commit: bff3d81
- OS and version: any
- Deno / Node versions: n/a

## Acceptance criteria

- [ ] Each press gives the text listed under Expected.
- [ ] Indentation to the left still stays (issue 0059).
- [ ] Docs updated (docs/editor-word-delete.md).

## Notes

Code: `app/client/editor/wordDelete.ts`. Related: 0059.

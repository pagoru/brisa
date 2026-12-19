---
id: "0059"
type: bug
status: in-progress
priority: p2
area: editor
summary: Ctrl+Backspace after a word on an indented line must keep the indentation to its left
assignee: "claude"
resolution: ""
created: 2026-12-19
---

## Description

Delete-word-backward also removes the indentation left of the word when it is the only thing before it on the line.

## Steps to reproduce

1. Type `const a = {`, Enter, Tab, `foo`.
2. Press Ctrl+Backspace.

## Expected

Only `foo` is deleted; the tab/spaces stay.

## Actual

The indentation is deleted too.

## Environment

- Brisa version / commit: master
- OS and version: any
- Deno / Node versions: n/a

## Acceptance criteria

- [ ] Indentation left of the deleted chunk stays.
- [ ] Docs updated (docs/editor-word-delete.md).

## Notes

Code: app/client/editor/wordDelete.ts.

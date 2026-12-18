---
id: "0002"
type: bug
status: done
priority: p2
area: other
summary: Double Shift ignores the selected text
assignee: "cout970"
resolution: "PR #266"
created: 2026-12-17
---

## Description

With text selected in the editor, double Shift opens Search everywhere with an empty query. The file find bar (Cmd+F) already uses the selection as the query (docs/search.md); Search everywhere should too, as in WebStorm.

## Steps to reproduce

1. Open a file and select a word.
2. Press Shift twice.

## Expected

The popup opens with the selected text as the query, fully selected so typing replaces it.

## Actual

The query is empty.

## Environment

- Brisa version / commit: master 15056a5
- OS and version: Arch Linux, kernel 6.18.68-1-lts
- Deno / Node versions: Deno 2.9.6, Node 26.15.0

## Acceptance criteria

- [ ] A single-line selection fills the query; a multi-line or empty selection leaves it empty.
- [ ] Test in app/client/find/.
- [ ] docs/search.md updated.

## Notes

Code: app/client/find/ (double Shift).

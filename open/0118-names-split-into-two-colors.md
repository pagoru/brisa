---
id: "0118"
type: bug
status: in-progress
priority: p1
area: editor
summary: Names in TypeScript files are sometimes drawn in two colors, after a file is opened again with other text
assignee: "claude"
resolution: ""
created: 2026-12-23
---

## Description

Sometimes a name shows two colors, such as `setupDa` plain and `ta)` orange. Other answers of the type service (unused names in gray, warnings) are wrong at the same time.

The type service (`app/core/types/main.ts`, `overlay`) numbers the text of an open file 1, 2, 3... and `close` forgets the number. A file opened, closed and opened again with other text gets number 1 twice. TypeScript compares only the number, so it keeps the old text and answers with positions of the old text until the next edit.

## Steps to reproduce

1. Send the service `colors` for a file, then `close`, then `colors` with other text for the same path.
2. In the app: open a `.tsx` file, close its tab, change the file outside Brisa, open it again.

## Expected

Every color covers a whole name of the current text.

## Actual

The colors are those of the old text, at its positions.

## Environment

- Brisa version / commit: d80a7d6
- OS and version: Linux
- Deno / Node versions: Deno 2.9.6

## Acceptance criteria

- [ ] A file opened again with other text gets the colors of that text.
- [ ] Unused names are not grayed from an answer about older text.
- [ ] Test and docs updated.

## Notes

n/a

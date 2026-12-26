---
id: "0184"
type: bug
status: in-progress
priority: p1
area: editor
summary: Pasting a copied type, or pasting in a file with errors, often adds no import
assignee: "claude"
resolution: ""
created: 2026-12-26
---

## Description

Import on paste (0183) misses many pastes: types where a value goes, names of files of another environment, and files with syntax errors.

## Steps to reproduce

1. Copy the name of an exported type.
2. Paste it on an empty line of another file, or in a file with a syntax error.

## Expected

Its import is added, for consts, functions, classes, types, interfaces and enums.

## Actual

Only the name is pasted.

## Environment

- Brisa version / commit: 1f6095d
- OS and version: any
- Deno / Node versions: any

## Acceptance criteria

- [ ] Every kind of exported name is imported wherever it lands.
- [ ] Syntax errors in either file do not get in the way.
- [ ] Names shared between Deno and browser code are imported.
- [ ] Docs updated.

## Notes

Auto-import completion, which the first version relied on, offers no types where a value goes. Related: 0183.

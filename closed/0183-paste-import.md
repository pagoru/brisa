---
id: "0183"
type: feature
status: done
priority: p2
area: editor
summary: Pasting a copied exported name in another TypeScript file adds its import
assignee: "claude"
resolution: "PR #408"
created: 2026-12-26
---

## Description

Copying the name of an exported symbol and pasting it in another file shows the intent to use it there, so the import should come with it. It must only happen when the copied text is exactly one exported name.

## Steps to reproduce

n/a

## Expected

- `export const something = 123`, copy `something`, paste in another file: `something` is pasted and its import is added.
- The same from a file that only imports the name, and from inside a library file, for everything the library exports.
- Text only: a name that is not exported (`const something = 123`), a part of a name (`some`), more than a name (`const something =`).

## Actual

n/a

## Environment

- Brisa version / commit: 2e6a761
- OS and version: any
- Deno / Node versions: any

## Acceptance criteria

- [x] The cases above, for Deno and Node projects.
- [x] A name that the file already has, or a paste in a string, a comment or after a dot, adds nothing.
- [x] Undo takes out the import first, then the name.
- [x] A setting on the TypeScript page turns it off.
- [x] Docs updated.

## Notes

The approved mock lights up the new import for a moment.

---
id: "0058"
type: feature
status: in-progress
priority: p2
area: editor
summary: Auto-import in TS/JS writes local file paths with their extension (./a.ts, ./b.js), not extensionless
assignee: "claude"
resolution: ""
created: 2026-12-19
---

## Description

When Brisa adds an import of a local file in TypeScript or JavaScript, the path must keep the file extension, as Deno and browsers need. Bare package specifiers are unchanged.

## Steps to reproduce

n/a

## Expected

Ctrl+Space on a name exported by `a.ts` adds `import { foo } from "./a.ts";`. `.js`, `.tsx` and `index.ts` keep theirs too.

## Actual

The path was extensionless (`./a`).

## Environment

- Brisa version / commit: master 15f9e7a
- OS and version: any
- Deno / Node versions: any

## Acceptance criteria

- [ ] Auto-import of local files includes the extension.
- [ ] Test covers .ts, .js, .tsx and index.ts.
- [ ] Docs updated.

## Notes

Moving or renaming files does not update imports yet; not in scope.

---
id: "0196"
type: bug
status: done
priority: p2
area: editor
summary: Ctrl+Space on `React` adds no import when React has no types installed
assignee: "Claude"
resolution: "PR #421"
created: 2026-12-30
---

## Description

In a project that lists `react` but not `@types/react`, Ctrl+Space on `React` (as in `React.FC`) cannot add the import: TypeScript offers no auto-import for a package without types.

## Steps to reproduce

1. A `deno.json` with `"react": "npm:react@^19"` (or a `package.json` with `react`), without `@types/react`.
2. In a `.tsx` file type `export const App: React.FC = () => null;`.
3. Put the cursor after `React` and press Ctrl+Space.

## Expected

A `React` row from `react`, which adds `import React from "react";`.

## Actual

No row, or a `React` row that adds nothing.

## Environment

- Brisa version / commit: bf85bff
- OS and version: n/a
- Deno / Node versions: Deno 2.9.6

## Acceptance criteria

- [x] `React` and `ReactDOM` add their default import.
- [x] Docs updated.

## Notes

n/a

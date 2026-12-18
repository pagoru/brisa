---
id: "0031"
type: bug
status: in-progress
priority: p0
area: install
summary: Master fails to build on macOS because ErrorText.tsx and errorText.ts collide on a case-insensitive filesystem
assignee: "claude"
resolution: ""
created: 2026-12-18
---

## Description

`import { ErrorText } from "../ErrorText"` resolves to `errorText.ts` on macOS (case-insensitive, `.ts` tried before `.tsx`), so the install build fails with MISSING_EXPORT. CI runs on Linux and cannot see it.

## Steps to reproduce

1. On macOS, run `deno task build:fast` on master (0ef54f7).

## Expected

Build succeeds.

## Actual

`[MISSING_EXPORT] "ErrorText" is not exported by "app/client/ErrorText.ts"`.

## Environment

- Brisa version / commit: 0ef54f7
- OS and version: macOS

## Acceptance criteria

- [ ] Rename `errorText.ts` so no module stems differ only by case.
- [ ] CI fails on case-only collisions among module files.

## Notes

PR 268 added both files.

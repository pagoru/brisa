---
id: "0068"
type: bug
status: done
priority: p1
area: editor
summary: Package searches outside the project (JSR, npm, std) must run only on Ctrl+Space, never while typing
assignee: "claude"
resolution: "PR #314"
created: 2026-12-19
---

## Description

Writing is slow, probably because completion looks up packages on the network after typing pauses. Local and file-reference completions must keep working while typing; outside lookups only on explicit Ctrl+Space.

## Steps to reproduce

1. Open a TS file, type a bare word of 3+ letters and pause.

## Expected

No network request until Ctrl+Space.

## Actual

A registry search starts after about 450 ms.

## Environment

- Brisa version / commit: master b5a7264
- OS and version: macOS
- Deno / Node versions: n/a

## Acceptance criteria

- [x] Registry sources return nothing unless the completion is explicit.
- [x] Settings registry.trigger and registry.delay removed.
- [x] Docs updated (docs/registry-completion.md).

## Notes

Related: 0056, 0066. PR: fix/0068-package-search-ctrl-space.

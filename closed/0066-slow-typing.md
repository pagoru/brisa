---
id: "0066"
type: bug
status: done
priority: p1
area: editor
summary: Typing in the editor became slow; per-keystroke work must stay small and cancel stale work
assignee: "claude"
resolution: "PR #311"
created: 2026-12-19
---

## Description

Typing feels slow, as if the app indexed everything on each key. Suspects: import specifier completion, symbol/registry completion sources, JSDoc widgets (rebuilt on every edit and cursor move), floating-promise and problem checks, project problems scan, git status refresh, file watcher events.

## Steps to reproduce

1. Open a large TS file (thousands of lines) in a large project.
2. Type quickly.

## Expected

Each keystroke costs a few milliseconds on the main thread; background work waits or is cancelled.

## Actual

Typing lags.

## Environment

- Brisa version / commit: master after PR 310
- OS and version: macOS
- Deno / Node versions: pinned by brisa.json

## Acceptance criteria

- [ ] Hot spots measured in a browser harness with a large file, before/after numbers in the PR.
- [ ] Whole-document work per keystroke removed or limited to the viewport/changed lines.
- [ ] Debug setting logs per-keystroke timings.
- [ ] Docs updated.

## Notes

n/a

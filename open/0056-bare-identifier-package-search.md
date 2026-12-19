---
id: "0056"
type: bug
status: in-progress
priority: p2         # p0 | p1 | p2 | p3
area: editor
summary: Package search must run only for a bare identifier, not after a dot, a declaration or an operator; add a delay setting
assignee: "claude"
resolution: ""
created: 2026-12-19
---

## Description

Package completion searches registries for words like `log` in `console.log`, or `a` in `const a`. It should search only a bare identifier (`cons`, `console`). Add a setting for the delay, enabled by default.

## Steps to reproduce

1. Type `console.lo` and press Ctrl+Space.

## Expected

No registry search after a dot, a declaration keyword, or an operator or comma.

## Actual

What happens now (bugs), or n/a.

## Environment

- Brisa version / commit:
- OS and version:
- Deno / Node versions:

## Acceptance criteria

- [ ] Tests for the cases above.
- [ ] `registry.delay` setting.
- [ ] Docs updated.

## Notes

Logs, links, screenshots (as links), related issue ids.

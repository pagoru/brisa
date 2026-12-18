---
id: "0022"
type: feature
status: in-progress
priority: p2
area: docs
summary: Document the branch naming rule <type>/<issue-id>-<slug>
assignee: "claude"
resolution: ""
created: 2026-12-18
---

## Description

Agents must not use `claude/...` branch names. Branches are named `<type>/<issue-id>-<slug>`, for example `feat/0014-php-array-keys`. Types: feat, fix, docs, chore. The issue id comes from the `issues` branch. Document this in `docs/agents.md` and `docs/issues.md`.

## Steps to reproduce

1. n/a

## Expected

The rule is stated in the agent docs.

## Actual

Not documented.

## Environment

- Brisa version / commit: master
- OS and version: n/a
- Deno / Node versions: n/a

## Acceptance criteria

- [ ] Rule added to `docs/agents.md` and `docs/issues.md`.
- [ ] PR links the issue; docs files stay under 4 KB.

## Notes

n/a

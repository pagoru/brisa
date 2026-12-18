---
id: "0020"
type: feature
status: done
priority: p2
area: docs
summary: Document that agents check the issues branch before any task or PR
assignee: "claude"
resolution: "PR #271"
created: 2026-12-18
---

## Description

Agents must check the `issues` branch (`open/`) for an existing issue before starting any task or PR. If none exists, they file one following the template and rules, then link it in the PR. Document this in `docs/agents.md` and `docs/issues.md`.

## Steps to reproduce

1. n/a

## Expected

The rule is stated in the agent docs.

## Actual

`docs/agents.md` only says to take work from the issues branch; it does not require filing one first.

## Environment

- Brisa version / commit: master
- OS and version: n/a
- Deno / Node versions: n/a

## Acceptance criteria

- [ ] Rule added to `docs/agents.md` and `docs/issues.md`.
- [ ] PR links the issue; docs files stay under 4 KB.

## Notes

n/a

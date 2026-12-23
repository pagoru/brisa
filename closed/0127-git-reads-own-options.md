---
id: "0127"
type: feature
status: done
priority: p1
area: git
summary: Brisa's git commands use their own options for background reads
assignee: "Claude"
resolution: "PR #367"
created: 2026-12-23
---

## Description

Brisa asks git for the status, diffs and a fetch in the background. Those should behave the same in every project.

## Steps to reproduce

n/a

## Expected

Background reads and fetches use git's built-in behavior.

## Actual

n/a

## Environment

- Brisa version / commit: f959224
- OS and version: Linux
- Deno / Node versions: n/a

## Acceptance criteria

- [x] Status, diff and log use git's own implementation.
- [x] The automatic fetch runs no hooks.
- [x] Commits and pushes work as before, with hooks.
- [x] Docs updated.

## Notes

n/a

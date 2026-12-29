---
id: "0193"
type: feature
status: in-progress
priority: p2
area: editor
summary: Gray out and warn about TypeScript exports that nothing uses, and unused local names
assignee: "claude"
resolution: ""
created: 2026-12-29
---

## Description

An unused import is grayed and warned about, but an exported name that nothing uses looks like any other. Show it the same way. Unused local names must be marked too.

## Steps to reproduce

n/a

## Expected

A gray name with a warning. An import of the name that is itself unused does not count as a use.

## Actual

n/a

## Environment

- Brisa version / commit: master 33e3506
- OS and version: Linux
- Deno / Node versions: n/a

## Acceptance criteria

- [ ] An export with no usage is gray and has a warning.
- [ ] Unused local variables are gray and have a warning.
- [ ] Typing is not slowed by the search.
- [ ] Docs updated.

## Notes

n/a

---
id: "0195"
type: feature
status: in-progress
priority: p2
area: editor
summary: Warn on duplicated code, as JetBrains does
assignee: "claude"
resolution: ""
created: 2026-12-30
---

## Description

A warning on code that is written somewhere else in the project too, like the "Duplicated code fragment" inspection of the JetBrains IDEs.

## Steps to reproduce

n/a

## Expected

A yellow warning that says how long the fragment is and where the other copy is, with a way to go there.

## Actual

n/a

## Environment

- Brisa version / commit: bf85bff
- OS and version: n/a
- Deno / Node versions: n/a

## Acceptance criteria

- [ ] Copies in TypeScript and JavaScript are warned, also with other local names.
- [ ] The tooltip goes to the other copy.
- [ ] A setting turns it off.
- [ ] Docs updated.

## Notes

Other languages are not covered.

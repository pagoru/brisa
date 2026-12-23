---
id: "0138"
type: feature
status: in-progress
priority: p1
area: git
summary: Ask before Git runs programs that a project's own settings name
assignee: "Claude"
resolution: ""
created: 2026-12-23
---

## Description

A project's own Git settings can name programs for Git to run. Brisa should show them and ask before it uses Git in such a project.

## Steps to reproduce

n/a

## Expected

"Trust this project?" with the list of settings, the first time such a project opens. Until it is trusted, Git is off in it and the rest of Brisa works.

## Actual

n/a

## Environment

- Brisa version / commit: f1437c7
- OS and version: Linux
- Deno / Node versions: n/a

## Acceptance criteria

- [ ] Projects without such settings never ask.
- [ ] The answer is remembered, and asked again when those settings change.
- [ ] After "Not Now" the project can be trusted from the Changes and Log cards.
- [ ] Docs updated.

## Notes

n/a

---
id: "0180"
type: bug
status: in-progress
priority: p2
area: other
summary: At the start the project tree waits for git before it shows
assignee: "claude"
resolution: ""
created: 2026-12-25
---

## Description

`FilesCard.tsx` draws the tree only after `git status` answered.

## Steps to reproduce

1. Open Brisa in a big project.

## Expected

The tree shows with the last known status, corrected when git answers.

## Actual

The tree shows after 1.8 s instead of 1.0 s (no GPU, debug build).

## Environment

- Brisa version / commit: acaea8f5
- OS and version: Linux (WebKitGTK)
- Deno / Node versions: n/a

## Acceptance criteria

- [ ] The tree shows before git answers when the project was open before.
- [ ] A first look at a project still waits, so ignored files do not flash by.
- [ ] Docs updated.

## Notes

n/a

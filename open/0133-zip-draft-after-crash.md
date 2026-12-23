---
id: "0133"
type: bug
status: in-progress
priority: p1
area: editor
summary: Unsaved changes in a zip are lost in a crash
assignee: "Claude"
resolution: ""
created: 2026-12-23
---

## Description

The copy of the changes is only made on a normal quit, and is deleted as soon as it is read back.

## Steps to reproduce

1. Open a zip and edit a file in it.
2. Run `kill -9 <pid of Brisa>`.
3. Open the zip again.

## Expected

The changes come back.

## Actual

They are gone.

## Environment

- Brisa version / commit: f959224
- OS and version: Linux
- Deno / Node versions: n/a

## Acceptance criteria

- [ ] A copy is made seconds after each change.
- [ ] It is deleted only after saving, discarding or undoing everything.
- [ ] Another Brisa that has the zip open does not take the copy.
- [ ] Docs updated.

## Notes

n/a

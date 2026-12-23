---
id: "0133"
type: bug
status: done
priority: p1
area: editor
summary: Unsaved changes in a zip are lost in a crash
assignee: "Claude"
resolution: "PR #369"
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

- [x] A copy is made seconds after each change.
- [x] It is deleted only after saving, discarding or undoing everything.
- [x] Another Brisa that has the zip open does not take the copy.
- [x] Docs updated.

## Notes

n/a

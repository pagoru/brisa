---
id: "0038"
type: bug
status: in-progress
priority: p2
area: install
summary: After restarting into an update on Linux the screen glitches and the rounded window is broken
assignee: "claude"
resolution: ""
created: 2026-12-18
---

## Description

When Brisa restarts after an update (Linux, transparent rounded window from 0030/0032), the new window comes up broken: wrong corners or transparency, and the screen glitches.

## Steps to reproduce

1. Run Brisa on Linux.
2. Update now, then restart.

## Expected

The new window shows with correct rounded corners, no glitch.

## Actual

Corners/transparency are wrong and the screen glitches.

## Environment

- Brisa version / commit: master ecde928
- OS and version: Linux

## Acceptance criteria

- [ ] No glitch after restarting into an update.
- [ ] Docs updated (`docs/window-corners.md`).

## Notes

Suspected: the old window is still on screen when the new process maps its transparent window, and the page is square until the first state check. Related: 0030, 0032, 0035.

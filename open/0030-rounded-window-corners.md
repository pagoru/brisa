---
id: "0030"
type: feature
status: in-progress
priority: p3
area: other
summary: Round the corners of the app window itself
assignee: "claude"
resolution: ""
created: 2026-12-18
---

## Description

The window is square on Linux (no frame, no transparency). Round it where that can be done cleanly.

## Steps to reproduce

n/a

## Expected

- macOS: rounded by the system (already so).
- Linux: transparent window with rounded corners; square when maximized or full screen.
- Windows: unchanged (Windows 11 rounds frameless windows itself).

## Actual

Linux corners are square.

## Environment

- OS: Linux (Wayland)

## Acceptance criteria

- [ ] Linux corners rounded, square when maximized or full screen.
- [ ] Docs updated.

## Notes

PR links this id.

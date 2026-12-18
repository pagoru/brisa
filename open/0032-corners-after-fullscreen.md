---
id: "0032"
type: bug
status: in-progress
priority: p2
area: other
summary: Rounded window corners fail after switching between full screen and a normal window on Linux
assignee: "claude"
resolution: ""
created: 2026-12-18
---

## Description

On Linux the page rounds the window corners (0030, `html.round`). After switching from full screen back to a normal window, or the other way, the corners stay square or stay rounded when they should not.

## Steps to reproduce

1. Open Brisa on Linux in a normal window (corners rounded).
2. Enter full screen, then leave it.

## Expected

Square corners in full screen and maximized; rounded corners in a normal window.

## Actual

The corners do not follow the switch.

## Environment

- Brisa version / commit: master 7369e95
- OS and version: Linux (WebKitGTK)
- Deno / Node versions: n/a

## Acceptance criteria

- [ ] Corners are rounded again after leaving full screen, and square in full screen.
- [ ] Docs updated (`docs/window-corners.md`).

## Notes

Likely cause: GTK sends the resize event before the window state flag changes, so `isFullscreen()`/`isMaximized()` read the old state in `app/client/roundedWindow.ts`. Related: 0030.

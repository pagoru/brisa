---
id: "0190"
type: bug
status: in-progress
priority: p2
area: other
summary: The window's rounded corners look doubled on Linux when the corner radius is above the default
assignee: "claude"
resolution: ""
created: 2026-12-26
---

## Description

Outside the window's border line, each corner shows a second, less round corner in the plain window color.

## Steps to reproduce

1. On Linux, set `appearance.cornerRadius` to 12.
2. Start Brisa and look at the window's corners.

## Expected

One corner: the border line, and the desktop outside it.

## Actual

In the user's picture the line has a radius of 18 px (12 + 6) and the shape behind it 14 px (the default 8 + 6), with a gray line and no glow. That is the empty window that Brisa draws before the settings are loaded. It stays where the later picture is transparent.

## Environment

- Brisa version / commit: not known
- OS and version: Linux (Fedora), WebKitGTK
- Deno / Node versions: n/a

## Acceptance criteria

- [ ] Nothing is drawn before the settings are loaded.
- [ ] All four corners are right at the start, and after maximizing and restoring.
- [ ] Docs updated.

## Notes

In the sandbox (WebKitGTK 2.52.6, software drawing, Wayland and X11) the empty window shows first too, but its corners are cleared, so the leftover itself was only seen on the user's computer.

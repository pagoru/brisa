---
id: "0035"
type: feature
status: in-progress
priority: p3
area: settings
summary: Optional translucent window background (opacity setting) on macOS and Linux.
assignee: "claude"
resolution: ""
created: 2026-12-18
---

## Description

The window background behind the cards should be able to be transparent, like a glass window. Blur was tried and dropped (the compositor must do it; not working on the user's KDE). Opt-in and cheap, because Linux users report lag from background work.

## Steps to reproduce

n/a

## Expected

Settings > Appearance > Glass has a window opacity slider. Cards stay solid.

## Actual

n/a

## Environment

- Brisa version / commit: master b9b29e9
- OS and version: macOS and Linux
- Deno / Node versions: n/a

## Acceptance criteria

- [ ] `appearance.windowOpacity` setting.
- [ ] macOS window is transparent.
- [ ] Linux page background follows the opacity.
- [ ] docs/window-glass.md and settings.md updated.

## Notes

Windows is out of scope.

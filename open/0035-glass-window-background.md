---
id: "0035"
type: feature
status: in-progress
priority: p3
area: settings
summary: Optional glassy window background (translucent, blurred where the system can) on macOS and Linux.
assignee: "claude"
resolution: ""
created: 2026-12-18
---

## Description

The window background behind the cards should be able to be transparent with a blur, like a glass window. Opt-in and cheap, because Linux users report lag from background work.

## Steps to reproduce

n/a

## Expected

Settings > Appearance > Glass has a window opacity slider and a blur toggle. Cards stay solid. macOS blurs with native vibrancy. Linux turns translucent; blur is the compositor's (KDE can), WebKitGTK cannot blur by itself.

## Actual

n/a

## Environment

- Brisa version / commit: master b9b29e9
- OS and version: macOS and Linux
- Deno / Node versions: n/a

## Acceptance criteria

- [ ] `appearance.windowOpacity` and `appearance.windowBlur` settings.
- [ ] macOS window is transparent and gets vibrancy through `set_window_blur`.
- [ ] Linux page background follows the opacity.
- [ ] docs/window-glass.md and settings.md updated.

## Notes

Windows is out of scope.

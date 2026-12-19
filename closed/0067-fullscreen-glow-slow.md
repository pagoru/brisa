---
id: "0067"
type: bug
status: done
priority: p1
area: other
summary: The whole app is slow in full screen because the animated project glow covers too many pixels
assignee: "claude"
resolution: "PR #313"
created: 2026-12-19
---

## Description

After issue 0066 (type service index), the app was still slow on master when in full screen. The user confirmed the cause is the full-screen window. The glow is four window-sized radial-gradient blobs animated with translate and scale, which redraw big layers on each step.

## Steps to reproduce

1. Open a project with the glow on, enter full screen, type or scroll.

## Expected

Smooth at any window size.

## Actual

Everything lags.

## Environment

- Brisa version / commit: master b421e34
- OS and version: macOS

## Acceptance criteria

- [ ] Glow uses translate only, on its own layer.
- [ ] Glow holds still above about 1920 x 1200 CSS pixels.
- [ ] Docs updated (window.md).

## Notes

Related: 0066. Setting Motion: Off is the workaround.

---
id: "0047"
type: bug
status: in-progress
priority: p3
area: other
summary: Dialog and restarting-screen corners still exceed the window radius on Linux
assignee: "claude"
resolution: ""
created: 2026-12-19
---

## Description

After 0045, backdrops got their own 14 px radius, but portals and fixed overlays live in `body`, outside the clipped `#root`, so corners still overflow the rounded background.

## Steps to reproduce

1. Run Brisa on Linux, open a dialog or trigger the restart screen.

## Expected

Nothing paints outside the rounded window corners.

## Actual

Dialog and restarting corners exceed the radius.

## Environment

- OS: Linux (WebKitGTK)

## Acceptance criteria

- [ ] One clip at `body` under `html.round` (radius, overflow hidden, contain paint).
- [ ] Docs updated (`docs/window-corners.md`).

## Notes

Follow-up to 0045.

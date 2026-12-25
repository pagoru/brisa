---
id: "0167"
type: bug
status: in-progress
priority: p1
area: preview
summary: Typing, clicking and moving the mouse in the Web Preview shows late
assignee: "Claude"
resolution: ""
created: 2026-12-25
---

## Description

Using a page in the Web Preview feels really slow: each key, click or move shows late.

## Steps to reproduce

1. Open a page in the Web Preview, in a large card.
2. Type in a field, move over elements with hover styles, or scroll.

## Expected

The page follows the keyboard and mouse closely.

## Actual

In the real app on Linux (no GPU), a key takes about 580 ms to show, against about 120 ms in Chrome alone.

- Every change is packed, sent and unpacked as an exact PNG of the whole page.
- The frame rate cap delays the ack of each frame. Chrome drops what changes meanwhile: in 22 of 40 short changes the last frame was lost, and showed only with the screenshot at rest, about 0.4 s later.
- That screenshot holds keys back for up to 130 ms, and was taken between two keys of slow typing.
- Mouse moves are sent without waiting for the page, so a busy one trails behind.

## Environment

- Brisa version / commit: 8e6412b
- OS and version: Linux (WebKitGTK), Chromium 159
- Deno / Node versions: n/a

## Acceptance criteria

- [ ] A key shows clearly sooner in the real app.
- [ ] At rest, the picture is the same as Chrome's, pixel by pixel.
- [ ] No screenshot is taken while the page is used.
- [ ] Docs updated.

## Notes

The slowness of the whole window is issue 0166.

---
id: "0042"
type: bug
status: in-progress
priority: p3
area: other
summary: The close (×) button in project lists is not centered
assignee: "claude"
resolution: ""
created: 2026-12-19
---

## Description

The × in the Open/Recent lists of the title-bar project menu and in the welcome history sits off-center, and differs from the new-window and star buttons. They were text glyphs, whose placement depends on font metrics and on button flex centering, which the Linux WebKitGTK webview does not apply.

## Steps to reproduce

1. Open the project menu (or the welcome screen) and hover a row.

## Expected

The ×, star, and new-window icons are centered in their boxes alike.

## Actual

The × is off-center.

## Environment

- OS and version: Linux (WebKitGTK)

## Acceptance criteria

- [ ] All row buttons use SVG icons placed from the middle of the box.
- [ ] No layout relies on button flex centering.

## Notes

Related: PR 276 (new-window icon).

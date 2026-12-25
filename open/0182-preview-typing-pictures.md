---
id: "0182"
type: bug
status: in-progress
priority: p1
area: preview
summary: Typing in the Web Preview waits for a picture of the whole page
assignee: "claude"
resolution: ""
created: 2026-12-25
---

## Description

Each change of the page is sent as a PNG of the whole page (`plugins/brisa/preview/src/ChromeScreen.tsx`), and Chrome takes longest to make that.

## Steps to reproduce

1. Type in a field of a page in the Web Preview.

## Expected

A letter shows in about half the time, with exact colors.

## Actual

134 to 146 ms from key to picture in Chrome alone at 1848 x 926.

## Environment

- Brisa version / commit: acaea8f5
- OS and version: Linux (WebKitGTK)
- Deno / Node versions: n/a

## Acceptance criteria

- [ ] Only the changed part of the page is taken in full quality.
- [ ] Colors are exact, and the last frame of a change is never lost.
- [ ] Docs updated.

## Notes

n/a

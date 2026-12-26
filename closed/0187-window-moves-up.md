---
id: "0187"
type: bug
status: done
priority: p1
area: other
summary: The whole window moves up, with an empty strip at the bottom
assignee: "claude"
resolution: "PR #412"
created: 2026-12-26
---

## Description

Everything in the window moves up by about the height of the header and the tab bars. Both are cut off, an empty strip shows at the bottom, and nothing brings it back.

## Steps to reproduce

Seen once by the user, who does not know what started it. The same picture, in WebKitGTK:

1. Add a layer the way dockview adds a new card: 100% high, below its place until it is laid out.
2. Focus a field in it, or call `scrollIntoView` on it.

## Expected

The window's content never moves.

## Actual

`.app` gets a `scrollTop` (66 px in a 760 px window). It has `overflow: hidden`, which the web view can still scroll. `body` can be scrolled too.

## Environment

- Brisa version / commit: 6cd3c86
- OS and version: Linux (Fedora), WebKitGTK
- Deno / Node versions: n/a

## Acceptance criteria

- [x] `body`, `#root` and `.app` cannot be scrolled by a focus, `scrollIntoView` or `scrollTop`.
- [x] The rounded corners on Linux stay.
- [x] Docs updated.

## Notes

What kept the user's window out of place is not known: in the test it goes back once the card is placed.

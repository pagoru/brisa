---
id: "0096"
type: bug
status: in-progress
priority: p1
area: preview
summary: Devtools is empty with Chrome 158 or newer
assignee: "cout970"
resolution: ""
created: 2026-12-22
---

## Description

Two changes in Chrome break the Devtools card, which shows Chrome's Devtools page in an iframe drawn by the system's web view:

- From 158, the page's modules fail to load in WebKitGTK 2.52: `undefined is not an object (evaluating 'new s.InspectorMain.InspectorMainImpl')`. The tools draw, but never connect, so Elements is empty.
- From 159, Chrome sends `Content-Security-Policy: frame-ancestors 'none'` with `/devtools/devtools_app.html`, so the iframe is refused.

## Steps to reproduce

1. On Linux with Chrome 158 or 159, open the Web Preview and press Devtools.

## Expected

The tools show the page.

## Actual

An empty Elements panel (158) or a blank card (159).

## Environment

- Brisa version / commit: 733a724
- OS and version: Linux, WebKitGTK 2.52
- Deno / Node versions: n/a

## Acceptance criteria

- [ ] Devtools works with Chrome 157, 158 and 159, in the card and in the preview window.
- [ ] Docs updated.

## Notes

Found with Chrome for Testing 157.0.8103.78 (works), 158.0.8127.107 and 159.0.8154.112. The page was loaded directly in a WebKitGTK window. An idea: Brisa serves the page itself on 127.0.0.1, passing on Chrome's files without that header. Related: 0095.

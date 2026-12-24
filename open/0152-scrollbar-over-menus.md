---
id: "0152"
type: bug
status: in-progress
priority: p2
area: other
summary: On Linux the scrollbar of a list shows through the project list, menus and Settings
assignee: "claude"
resolution: ""
created: 2026-12-24
---

## Description

With the project list open from the header, the scrollbar of the Project panel's file tree is drawn on top of it. Right-click menus and the Settings dialog have the same problem.

## Steps to reproduce

1. On Linux, open a project with enough files for the Project panel to scroll, and scroll it.
2. Open the project list from the header while the scrollbar is visible.

## Expected

The list covers the scrollbar.

## Actual

The scrollbar is painted over the list.

## Environment

- Brisa version / commit: 4685b80
- OS and version: Fedora (WebKitGTK); reproduced with WebKitGTK 2.52.6 and `WEBKIT_DISABLE_DMABUF_RENDERER=1`
- Deno / Node versions: n/a

## Acceptance criteria

- [ ] No scrollbar shows over the project list, right-click menus or dialogs, with and without GPU layers.
- [ ] macOS and Windows keep their scrollbars.
- [ ] Docs updated.

## Notes

WebKitGTK paints its overlay scrollbars after the whole page when it draws without GPU layers, so no z-index helps. Scrollbars with `::-webkit-scrollbar` styles are painted with their element.

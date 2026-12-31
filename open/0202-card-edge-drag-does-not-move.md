---
id: "0202"
type: bug
status: in-progress
priority: p2
area: other
summary: Dragging the edge between two cards sometimes does not move it
assignee: "cout970"
resolution: ""
created: 2026-12-31
---

## Description

Dragging the edge between two cards sometimes does nothing the first time. The edge turns blue, as if it were being dragged, but does not follow the mouse. Trying again works.

## Steps to reproduce

It does not always happen.

1. Point at the edge between two cards until it turns blue.
2. Press and move the mouse.
3. If the edge moves, release and repeat, also with edges beside an editor, a terminal, the Web Preview and a minimized card.

## Expected

The edge follows the pointer from the first press, every time.

## Actual

The blue bar and the resize cursor show, but the cards keep their size until a second try.

## Environment

- Brisa version / commit: code read at master 6de9f24
- OS and version: Arch Linux, kernel 6.18.71-1-lts
- Deno / Node versions: Deno 2.9.10, Node 26.15.1

## Acceptance criteria

- [ ] The cause is found and written here.
- [ ] The edge follows the pointer on the first try, between cards side by side and stacked.
- [ ] It works when the pointer passes over an editor, a terminal or the Web Preview while dragging.
- [ ] Restoring a minimized card by its edge (0027) still works.
- [ ] A test covers it if the cause can be tested.

## Notes

- Reported on Linux (webview: WebKitGTK).
- Places to look: `app/client/minimizeDrag.ts` (`edgePress` runs before Dockview and may stop the press; `holdCursor` sets the drag cursor even if the edge then does not move), and the limits left on a card by `app/client/minimize.ts`. The stuck card of the issue "A card with the terminal and other tabs gets stuck" may share a cause.

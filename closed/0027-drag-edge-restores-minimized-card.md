---
id: "0027"
type: feature
status: done
priority: p2
area: other
summary: Open a minimized card by dragging its top edge
assignee: "cout970"
resolution: "PR #280"
created: 2026-12-18
---

## Description

A minimized card shows only its tab bar, and it can be restored only with its button or Cmd/Ctrl+Shift+M. Dragging its top edge should open it too, at the height the user drags to.

## Steps to reproduce

n/a

## Expected

- Dragging the top edge of a minimized card up restores it, and its height follows the pointer.
- Its content shows as soon as it opens, and the neighbors give the space.
- A click on the edge, or a drag of a few pixels, leaves it minimized.
- The button and the shortcut work as before.

## Actual

A minimized card has a fixed height (equal minimum and maximum constraints), so dragging its edge does nothing.

## Environment

- Brisa version / commit: master (ba9229a)
- OS and version: any
- Deno / Node versions: n/a

## Acceptance criteria

- [ ] Dragging the top edge up restores the card at the dragged height, never below the minimum height of a card.
- [ ] The restored state and height are saved with the layout and views.
- [ ] Minimizing it again and restoring with the button returns to that height.
- [ ] It works with several minimized cards in one column, and the window never freezes (see 0001).
- [ ] A test covers restoring by dragging.
- [ ] Docs updated.

## Notes

Code: `app/client/minimize.ts` (`fit` sets the constraints, `toggleMinimize` restores). The edge is Dockview's sash. A card at the top of its column has no edge above it, so it keeps only the button and the shortcut. Behavior is described in `docs/vision/cards.md`. Related: 0001.

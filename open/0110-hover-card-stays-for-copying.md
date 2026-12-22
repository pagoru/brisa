---
id: "0110"
type: bug
status: in-progress
priority: p1
area: editor
summary: "The card of an error or warning closes before its text can be selected and copied"
assignee: "claude"
resolution: ""
created: 2026-12-22
---

## Description

The hover card of an error, a warning or a name should stay open while the pointer is on the marked code or on the card, and its text should be easy to copy.

## Steps to reproduce

1. Hover over an error in a TypeScript file and move the pointer down to the card.
2. Drag over the message to select it, then press Ctrl+C (Cmd+C).

## Expected

The card stays open, the text is selected, and the shortcut copies it.

## Actual

- Pressing the mouse button in the card closes it: the editor loses the focus, and `editor/signature.ts` closes every hover on blur.
- The C of the shortcut closes it: `editor/hoverGuard.ts` closes hovers on every key that is not a modifier.
- It closes when a selection is dragged past its edge, and on a slanted way from the code to the card.

## Environment

n/a

## Acceptance criteria

- [ ] The card stays open over the marked code, over itself and on the way between them.
- [ ] Selected text keeps the card open until a click elsewhere, a key or a scroll; the copy shortcut copies it and leaves the card open.
- [ ] A Copy button on each error and warning copies its message.
- [ ] Without a selection the card still closes when the pointer goes elsewhere.
- [ ] Docs updated (`docs/editor-popups.md`).

## Notes

Related: 0051, 0060. PR #355.

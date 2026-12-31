---
id: "0201"
type: bug
status: in-progress
priority: p1
area: other
summary: A card with the terminal and other tabs gets stuck at its minimum size and shows no content
assignee: "cout970"
resolution: ""
created: 2026-12-31
---

## Description

Sometimes the card that holds the terminal and other tabs stays as a bar of tabs with no content, and cannot be made bigger.

## Steps to reproduce

1. Minimize a card that has a terminal.
2. Open another card into that same group, for example a new terminal or a task.
3. Drag its edge, or maximize it.

Dropping an open card on a minimized one, or a minimized tab on an open card, breaks them too.

## Expected

A card that is not minimized shows its content, and can be resized and maximized.

## Actual

Only the tab bar shows. Dragging the edge does nothing, and maximizing still shows a bar with tabs and no content. The way out is to move the tabs to another card.

## Environment

- Brisa version / commit: code read at master 6de9f24
- OS and version: Arch Linux, kernel 6.18.71-1-lts
- Deno / Node versions: Deno 2.9.10, Node 26.15.1

## Acceptance criteria

- [ ] The steps that cause it are found and written here.
- [ ] Opening, moving or closing tabs in a minimized card leaves it either properly minimized or fully restored.
- [ ] Maximizing a card always shows its content.
- [ ] Saved layouts and views that are already stuck open well.
- [ ] A test covers it, and docs are updated.

## Notes

- Cause, reproduced with Dockview in WebKitGTK: in `app/client/minimize.ts` a group counts as minimized only when all its panels have `minimized`. A panel added to a minimized group makes that false, but nothing removes the fixed height, the `data-minimized` attribute and the `visibility: hidden` that `squeeze` set: `onDidLayoutChange` calls only `fitMinimized`, and `applyMinimized`, which does clean up, runs when a layout loads.
- Related: 0001, 0027, 0150.

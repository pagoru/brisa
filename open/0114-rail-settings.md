---
id: "0114"
type: feature
status: in-progress
priority: p2
area: rail
summary: Settings page for the right rail, to show, hide and order its icons, spaces, lines and Background Tasks
assignee: "claude"
resolution: ""
created: 2026-12-22
---

## Description

The rail at the right shows every card's icon. Choosing which ones show, and their order, belongs in Settings. It replaces dragging the buttons in the rail.

## Steps to reproduce

n/a

## Expected

Settings > Right rail lists the icons in one column, one row each with its description, keys and a switch. Rows are reordered there. Spaces, lines and a flexible space, which pushes what follows to the bottom, can be added, moved and removed. The line above Background Tasks and Background Tasks itself are rows like the others.

## Actual

Icons cannot be hidden. Order, spaces and dividers are changed by dragging and right-clicking the rail. The bottom line and Background Tasks are fixed.

## Environment

- Brisa version / commit: b726c58
- OS and version: any
- Deno / Node versions: n/a

## Acceptance criteria

- [ ] Each icon has a switch. A hidden one keeps its place, and its card still opens with its keys or from Search actions.
- [ ] One switch hides the whole rail.
- [ ] Rows are reordered with the mouse and the keyboard; the rail no longer reorders by dragging.
- [ ] Spaces, lines and flexible spaces can be added, moved and removed.
- [ ] The current line and Background Tasks are in the list, and a saved `rail.order` looks the same as before.
- [ ] Docs updated.

## Notes

Mock with two layouts; the simple list was chosen.

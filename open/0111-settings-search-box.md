---
id: "0111"
type: bug
status: in-progress
priority: p2
area: settings
summary: The search box of Settings is squeezed small and does not look like the app's other fields
assignee: "Claude"
resolution: ""
created: 2026-12-22
---

## Description

The search box in the sidebar of Settings is much shorter than the other fields. The sidebar is a flex column that overflows, so the box shrinks to make room, and every page added to Settings makes it smaller. The user chose a mock with the box in the sidebar.

## Steps to reproduce

1. Open Settings at its normal size.
2. Look at the search box at the top of the sidebar.

## Expected

A 32 px box with a search icon, the app's focus border and a button to clear it. It stays in place while the list of pages scrolls.

## Actual

The box is about 18 px tall instead of 28, and scrolls away with the list.

## Environment

- Brisa version / commit: 273451d
- OS and version: any
- Deno / Node versions: n/a

## Acceptance criteria

- [ ] The box keeps its height at any window height.
- [ ] It stays visible while the pages scroll.
- [ ] Esc and the clear button empty it; Esc again closes Settings.
- [ ] Docs updated.

## Notes

n/a

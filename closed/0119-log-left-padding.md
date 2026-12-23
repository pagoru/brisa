---
id: "0119"
type: bug
status: done
priority: p2
area: git
summary: The Log card has no padding on the left, so branches and the selected row touch its edge
assignee: "Claude"
resolution: "PR #363"
created: 2026-12-23
---

## Description

In the Log card, the selected branch reaches the left edge of the card, and the card's title and the branch names start only 6 px from it. The commits beside them are inset, with a rounded selection.

## Steps to reproduce

1. Open the Log card at a width that shows the branches.
2. Click a branch.

## Expected

The branches are inset like the commit list, and their text lines up with the card's title.

## Actual

The selection touches the edge of the card, and the text is nearly on it.

## Environment

- Brisa version / commit: d80a7d6
- OS and version: any
- Deno / Node versions: n/a

## Acceptance criteria

- [x] The selected and hovered branch rows do not touch the left edge, and have rounded corners.
- [x] The title and the branch rows start at the same distance from the edge.
- [x] The Changes card looks as before.
- [x] Docs updated: n/a, no behavior changed.

## Notes

n/a

---
id: "0174"
type: bug
status: in-progress
priority: p2
area: other
summary: Visual problems in panels, dialogs, Settings and plugins
assignee: "Claude"
resolution: ""
created: 2026-12-25
---

## Description

A look at every panel, Settings and the parts of the plugin API found 41 visual problems: buttons cut off in narrow panels, text that cannot be read in the light theme, controls with the look of the system, and wording that differs from place to place.

## Steps to reproduce

1. Rename a name with Shift+F6 in the light theme: the box and its rows have no padding, and the field cannot be read.
2. Open a changed file in Changes and pick Unified, or open a commit in Log: the code has no colors.
3. Make Changes, Database, Docker or HTTP Requests narrow: buttons are cut off.

## Expected

Every panel can be read and used in each theme and at 260 px. A diff has the colors of the Editor card.

## Actual

See above.

## Environment

- Brisa version / commit: acaea8f
- OS and version: Linux
- Deno / Node versions: n/a

## Acceptance criteria

- [ ] The rename box has padding and can be read in every theme.
- [ ] Every diff has the colors of the Editor card.
- [ ] No button is cut off in a narrow panel.
- [ ] Lists, code fonts and names of panels look the same everywhere.
- [ ] Docs updated.

## Notes

The sidebar of Settings stays as it is: it scrolls. The empty Chat page of Settings is a separate question.

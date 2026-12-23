---
id: "0137"
type: bug
status: in-progress
priority: p2
area: other
summary: Faint text, uneven gaps, system checkboxes, misplaced shortcuts and other inconsistent parts of the interface
assignee: "claude"
resolution: ""
created: 2026-12-23
---

## Description

Parts of the interface that work but do not match the rest, or are hard to read.

## Steps to reproduce

1. Go through Settings, the right-click menus, the branch menu, the database form, New Project and a .sqlite file.

## Expected

See the acceptance criteria.

## Actual

- Secondary text has a contrast of 2.75:1 in dialogs. The close button of Settings sits on the problem box. Groups in Settings are 2 or 26 px apart. Checkboxes are the system's. Shortcuts are glued to labels in right-click menus. The branch menu's button follows the name. Lists in the database form are higher than fields. README.md [README.md] in the header. The Project page is below the fold of the Settings sidebar. The problem counter covers line 1. A .sqlite file shows a red error. New Project cuts a row. Some checkboxes have no accessible name.

## Environment

- Brisa version / commit: f959224
- OS and version: Linux, WebKitGTK
- Deno / Node versions: n/a

## Acceptance criteria

- [ ] Secondary text is at least 4.5:1 on dialogs and cards, in the dark and light themes.
- [ ] Settings: the box ends before the close button, gaps are even, and every page of the sidebar shows at 1400 x 900.
- [ ] Checkboxes and radio buttons are drawn by Brisa.
- [ ] Shortcuts and row buttons sit at the right edge of every menu.
- [ ] The database form's fields have one height.
- [ ] The header shows a path only when it adds something.
- [ ] The problem counter does not cover code.
- [ ] A file that is not text says so plainly and can be opened with the system.
- [ ] New Project shows whole rows.
- [ ] Every checkbox has a name.
- [ ] Docs updated.

## Notes

Before and after pictures: https://claude.ai/code/artifact/a16bef3b-9fec-4bec-954b-2d08337a6524

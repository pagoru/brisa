---
id: "0107"
type: feature
status: done
priority: p2
area: other
summary: More icons to choose from when saving a view (layout) in the title bar
assignee: "claude"
resolution: "PR #350"
created: 2026-12-22
---

## Description

The dialog that saves or edits a view offers 9 icons. With several views saved, there are too few to tell them apart, and only one of them shows an arrangement of cards. Add icons that show arrangements (columns, rows, grid, sidebars) and icons for common kinds of work.

## Steps to reproduce

n/a

## Expected

The dialog offers a wide choice in two groups, layouts and subjects, each icon with a name on hover.

## Actual

n/a

## Environment

- Brisa version / commit: 273451d
- OS and version: any
- Deno / Node versions: n/a

## Acceptance criteria

- [x] The dialog offers layout shapes and subject icons, in groups.
- [x] Views saved with an old icon keep it.
- [x] The dialog works with the keyboard without a tab stop per icon.
- [x] Docs updated.

## Notes

Icons live in `viewIcons` in `app/client/icons.tsx`; the dialog is in `app/client/views/ViewBar.tsx`.

---
id: "0117"
type: feature
status: done
priority: p2
area: editor
summary: Point at a change marker beside the line numbers to see what changed there since the last commit, with gray for removed lines
assignee: "cout970"
resolution: "PR #362"
created: 2026-12-23
---

## Description

The editor already marks the lines that differ from the last commit, beside the line numbers: a green bar for added lines, a blue one for modified lines and a small red triangle where lines were removed (`docs/change-markers.md`).

What changed is only shown after a click, which nothing on screen suggests, and the popup has the old lines only. Pointing at the color should be enough to see the change. Removed lines should be gray, as red reads as an error.

## Steps to reproduce

n/a

## Expected

- **Colors:** green for new lines, blue for modified ones, gray where lines were removed.
- **Pointing** at a marker opens a popover with the change it belongs to, without a click:
  - modified: the old lines and the new ones, told apart as in a diff
  - removed: the lines that are gone
  - added: says that they are new
- The popover stays open while the pointer is on it, so its text can be selected and copied, and **Rollback** can be clicked. It closes when the pointer leaves both.
- Passing over the markers on the way to something else opens nothing.

## Actual

n/a

## Acceptance criteria

- [ ] The three colors above, readable in the dark and light themes and apart from the error marks.
- [ ] Pointing at any line of a change, or at the mark of removed lines, opens its popover. The marks are easy to hit, also the one for removed lines.
- [ ] A long change scrolls inside the popover.
- [ ] A click still works, for touch screens and for keeping it open. Escape closes it.
- [ ] Rollback still puts the old lines back in one undo step.
- [ ] Markers and popover follow unsaved edits, and update after a commit or a branch change.
- [ ] Both panes of a split editor have it. Typing in a large or new file is no slower.
- [ ] Tests, and `docs/change-markers.md` updated.

## Notes

- Code: `app/client/editor/changes.ts` (gutter, popup, Rollback) and `lineDiff.ts` (line comparison).
- Related: 0110 (hover cards that stay open), 0085 (typing with many files open).

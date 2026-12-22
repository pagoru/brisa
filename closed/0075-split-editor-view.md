---
id: "0075"
type: feature
status: done
priority: p2
area: editor
summary: A Split item in the tab menu shows the same file in a second, editable editor beside the first
assignee: "claude"
resolution: "PR #325"
created: 2026-12-22
---

## Description

For a large file you often have to read one part and write in another. Right now that means scrolling up and down through one long buffer. A Split item in the menu of an editor tab should show the file twice in the same card: the editor on the left at half the width, and a second editor on the right at the other half, showing the same file, so both sides are visible at the same time.

## Steps to reproduce

1. n/a

## Expected

- Right-clicking an editor tab offers Split; choosing it halves the card and shows the same file in a second editor on the right, with the same colors, line numbers and wrapping.
- The right pane follows the text of the left one as it is typed or reloaded from disk.
- The right pane is editable too: its edits go to the first editor, which owns the file, so the two panes can never disagree about what to save.
- Choosing it again (Unsplit) puts the card back to a single editor.

## Actual

n/a.

## Environment

- Brisa version / commit: master
- OS and version: n/a
- Deno / Node versions: n/a

## Acceptance criteria

- [x] The tab menu of a file tab has Split / Unsplit; other tabs do not see it.
- [x] Splitting shows two editors of the same file side by side in one card, each about half the width.
- [x] The right pane is a full editor too; both show the same text, including disk reloads, with one undo history.
- [x] Unsplitting returns to the normal single editor.
- [x] Tests cover the menu item; docs updated.

## Notes

2026-12-22: PR #325 (`feat/0075-split-editor-full`), built on cout970's `feat/0075-split-editor-view`. The right pane is a full Brisa editor, as decided by pagoru.

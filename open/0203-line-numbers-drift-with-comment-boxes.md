---
id: "0203"
type: bug
status: in-progress
priority: p1
area: editor
summary: Line numbers and mouse selection drift from the text in files with many comments drawn as boxes
assignee: "cout970"
resolution: ""
created: 2026-12-31
---

## Description

In a file with many comments drawn as boxes, the line numbers stop lining up with their lines, and selecting with the mouse picks another place than the one under the pointer.

## Steps to reproduce

1. Open a file with many `/** */` comments that are drawn as formatted boxes, such as a big `.d.ts` file.
2. Scroll down.
3. Compare the line numbers with the lines, and select text with the mouse.

## Expected

Each number is beside its line, and the selection starts and ends under the pointer.

## Actual

The numbers and the text drift apart, and the selection falls on other lines.

## Environment

- Brisa version / commit: code read at master 6de9f24
- OS and version: Arch Linux, kernel 6.18.71-1-lts
- Deno / Node versions: Deno 2.9.10, Node 26.15.1

## Acceptance criteria

- [ ] In a file with more than 100 drawn comments, numbers and lines match at the top, the middle and the end.
- [ ] A click and a drag select what is under the pointer there.
- [ ] It holds after changing the font size, the zoom, the width of the card and after moving the cursor in and out of a comment.
- [ ] Change markers and problem marks line up too.
- [ ] A test or a check in the real app covers it, and docs are updated if the look changes.

## Notes

- Likely cause, not verified: `.cm-jsdoc` in `app/client/editor/theme.ts` has `margin: 4px 0`. The boxes are CodeMirror block widgets (`app/client/editor/jsdoc.ts`), and CodeMirror does not count vertical margins in their height, so each box would add an error of up to 8 px. Use padding on a wrapper instead.
- Also check boxes whose height changes after they are drawn. Related: 0061.

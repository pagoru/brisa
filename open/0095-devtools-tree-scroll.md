---
id: "0095"
type: bug
status: in-progress
priority: p1
area: preview
summary: The Elements tree of the Web Preview's Devtools does not scroll and keeps going back to the top
assignee: "claude"
resolution: ""
created: 2026-12-22
---

## Description

Devtools is Chrome's own page, drawn by the system's web view. Its tree, `#elements-content`, has `height: 100%` in the flex item `#main-content`. WebKitGTK resolves that to the height of the whole tree, so there is only 1 px to scroll. WebKitGTK also has no `requestIdleCallback`, so the Styles pane fails and stays on its spinner.

## Steps to reproduce

1. On Linux, open the Web Preview of a page whose tree is longer than the card.
2. Open Devtools and scroll the tree, or select an element.

## Expected

The tree scrolls and stays where it is, and Styles shows the selected element's rules.

## Actual

The tree goes back to the top, and Styles keeps loading.

## Environment

- Brisa version / commit: 733a724
- OS and version: Linux, WebKitGTK 2.52
- Deno / Node versions: n/a

## Acceptance criteria

- [ ] The tree scrolls and keeps its position after hovering and selecting, in the card and in the preview window.
- [ ] Styles shows the selected element.
- [ ] Docs updated.

## Notes

Measured with Chrome 149, 154, 156 and 157. Newer versions: 0096.

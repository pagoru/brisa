---
id: "0098"
type: bug
status: in-progress
priority: p1
area: editor
summary: "Clicking a row in Problems for a file that is already open selects the place but does not scroll to it"
assignee: "claude"
resolution: ""
created: 2026-12-22
---

## Description

With the file already open in another card, a jump from a list card selects the text, but the editor stays where it was.

## Steps to reproduce

1. Open a long file beside the Problems card, with a problem far down, and scroll the file to the top.
2. Click that problem.

## Expected

The editor scrolls to the problem.

## Actual

The selection is right, the scroll position is the old one.

## Environment

- Brisa version / commit: master 3601080, the real client in Chromium with a stub for Tauri. Not checked in the installed app.
- OS and version: Linux
- Deno / Node versions: n/a

## Acceptance criteria

- [ ] The jump scrolls, from Problems and any other card.
- [ ] Coming back to a hidden card still restores its scroll position.
- [ ] Docs updated, if any describe it.

## Notes

`openEditor` (project.ts) activates the card, then sends `goto`. Activation plans `restoreScroll` for the next frame (`onDidActiveChange` in cards/EditorCard.tsx). CodeMirror scrolls to the target in that same frame, and `restoreScroll` (editor/setup.ts) then puts the old offset back, as the scroll event that updates `scrolled` has not come yet. Skipping `restoreScroll` right after `goTo` fixed it in the mock of 0097.

2026-12-22: PR #343.

---
id: "0081"
type: feature
status: in-progress
priority: p2
area: editor
summary: Go to Line follows Brisa's card design instead of CodeMirror's default bar
assignee: "claude"
resolution: ""
created: 2026-12-22
---

## Description

Go to Line (Cmd+L) opens CodeMirror's own panel: a gray bar at the bottom of the editor with an unstyled field and a "go" button. It should look like the other editor popups (issue 0051).

## Steps to reproduce

n/a

## Expected

A small card over the top of the editor, in the style of the completion dialog, that says which lines exist and marks input it cannot use.

## Actual

n/a

## Environment

- Brisa version / commit: master 4da114c
- OS and version: all
- Deno / Node versions: n/a

## Acceptance criteria

- [ ] The card uses the app's variables, so it follows every theme and `appearance.fontSize`.
- [ ] It opens with the current line selected; Enter goes, Esc closes, both return the focus to the text.
- [ ] `12`, `12:5`, `+3`, `-3` and `50%` work; other input is marked and does nothing.
- [ ] It does not move the text and works in either pane of a split editor (0075).
- [ ] Docs updated.

## Notes

Related: 0051, 0075. PR #328.

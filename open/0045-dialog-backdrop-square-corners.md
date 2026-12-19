---
id: "0045"
type: bug
status: in-progress
priority: p3
area: other
summary: Dialogs such as New Project paint square corners over the rounded Linux window
assignee: "claude"
resolution: n/a
created: 2026-12-19
---

## Description

On Linux the page rounds the window corners (`html.round`). Dialog backdrops are `position: fixed`, so `#root` does not clip them and they paint square corners over the rounded window.

## Steps to reproduce

1. Run Brisa on Linux in a normal window.
2. Open New Project (or Settings, Find, a git dialog).

## Expected

The dim backdrop follows the rounded window corners.

## Actual

The corners look square while the dialog is open.

## Environment

- OS: Linux (WebKitGTK)

## Acceptance criteria

- [ ] Backdrops are rounded like the window under `html.round`.
- [ ] Docs updated (`docs/window-corners.md`).

## Notes

n/a

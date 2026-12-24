---
id: "0158"
type: feature
status: in-progress
priority: p1
area: rail
summary: The rail at the right, the left or the bottom, and Appearance, Keymap and Storage as plugins
assignee: "claude"
resolution: ""
created: 2026-12-24
---

## Description

Second step of `docs/plugins/plan.md` (issue 0154), after 0157. The rail can only be at the right, and without it nothing in the window lists the panels. Appearance, Keymap and Storage cannot be turned off.

## Steps to reproduce

n/a

## Expected

Settings > Rail has a side. With the rail off, a button in the header lists the panels. Appearance, Keymap and Storage are in Settings > Plugins.

## Actual

n/a

## Environment

- Brisa version / commit: 4baf6b8
- OS and version: all
- Deno / Node versions: n/a

## Acceptance criteria

- [x] `rail.side`: right, left or bottom, also from the rail's menu.
- [x] What the rail's buttons open stays inside the window on each side.
- [x] A button in the header lists the panels while the rail is off.
- [x] Off, Appearance and Keymap are as Brisa comes, and keep the choices.
- [x] Docs updated.

## Notes

Related: 0157.

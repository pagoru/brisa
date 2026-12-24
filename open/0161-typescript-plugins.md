---
id: "0161"
type: feature
status: in-progress
priority: p1
area: other
summary: Plugins written in TypeScript run in Brisa while they are typed
assignee: "claude"
resolution: ""
created: 2026-12-24
---

## Description

Stage B of `docs/plugins/plan.md` (issue 0154): people write their own plugins, with panels, commands, menus, settings, hooks and changes to the panels of Brisa.

## Steps to reproduce

n/a

## Expected

New Plugin makes one that runs at once and changes as it is typed, with Plugin Tools and an API panel beside it.

## Actual

n/a

## Environment

- Brisa version / commit: c17600d
- OS and version: all
- Deno / Node versions: n/a

## Acceptance criteria

- [x] New Plugin, Edit, Plugin Tools and the API panel.
- [x] The last version that worked keeps running while the code has an error.
- [x] Permissions in plain words before a plugin is turned on.
- [x] The official panels offer their functions to plugins.
- [x] Docs updated.

## Notes

Related: 0154, 0162, 0163.

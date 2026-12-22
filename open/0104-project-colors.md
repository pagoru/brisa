---
id: "0104"
type: feature
status: in-progress
priority: p2
area: settings
summary: "Choose the background colors of a single project in Settings, synced between computers"
assignee: "claude"
resolution: ""
created: 2026-12-22
---

## Description

The glow behind the window, the project's badge and its card take their colors from a hash of the folder name. Wanted: choose the several colors of a project in Settings, and have them on every computer.

## Steps to reproduce

n/a

## Expected

- Settings > This project > Project > Background: one to four colors, to change, add, remove and reset.
- Kept in the user's settings.json by folder name (`appearance.projectColors`), so settings sync carries them. Not in brisa.json, which teammates share.
- Changing different projects on two computers does not conflict.

## Actual

Only the number of colors and their spread can be set, for all projects at once.

## Environment

- Brisa version / commit: master 3a569d9
- OS and version: all
- Deno / Node versions: n/a

## Acceptance criteria

- [ ] Picked colors show in the glow, badge and card at once and after a restart.
- [ ] Sync merges them per project, with tests.
- [ ] Docs updated (`docs/project-colors.md`).

## Notes

Follows 0102, whose border takes the same colors.

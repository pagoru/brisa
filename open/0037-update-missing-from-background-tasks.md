---
id: "0037"
type: bug
status: in-progress
priority: p2
area: rail
summary: An app update sometimes does not show as a background task.
assignee: claude
resolution: ""
created: 2026-12-18
---

## Description

Only updates started from this window's own code (Settings > Updates, the brisa://update confirm) created a background task. The automatic update at launch, an update started by the `brisa` command, and an update running in another window never showed up. A window opened while an update was already running also showed nothing.

## Steps to reproduce

1. Launch Brisa from Finder or the Dock with automatic updates on, or run `brisa` while an update runs.
2. Open the background tasks icon in the rail.

## Expected

The running update is listed as a task until it ends.

## Actual

No update task.

## Environment

- Brisa version / commit: master ecde928
- OS and version: any
- Deno / Node versions: n/a

## Acceptance criteria

- [ ] Every running update (auto, CLI, other window, link) shows as one task in each window.
- [ ] Failure shows as a failed task.
- [ ] Docs updated.

## Notes

Fix: the window watches update status and follows any running update. PR linked from the thread.

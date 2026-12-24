---
id: "0159"
type: feature
status: done
priority: p1
area: settings
summary: TypeScript, Prettier, Markdown, GitHub and more can be turned off
assignee: "claude"
resolution: "PR #394"
created: 2026-12-24
---

## Description

Part of the second step of `docs/plugins/plan.md` (issue 0154). TypeScript, Prettier, CSS Classes, Markdown, Zip and Tar, GitHub Workflows, GitHub and Settings Sync cannot be turned off, so the sets of the first screen would not be light.

## Steps to reproduce

n/a

## Expected

Each has a switch in Settings > Plugins. Without TypeScript its service does not run.

## Actual

n/a

## Environment

- Brisa version / commit: 322d61b
- OS and version: all
- Deno / Node versions: n/a

## Acceptance criteria

- [x] The eight are in the list, with what they add and need.
- [x] Open files follow the switch and keep their text.
- [x] Turned off, the TypeScript service stops; on, it starts again.
- [x] Docs updated.

## Notes

Related: 0157, 0158.

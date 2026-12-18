---
id: "0007"
type: feature
status: in-progress
priority: p3
area: settings
summary: Setting to open the replace row with Cmd/Ctrl+F
assignee: "cout970"
resolution: ""
created: 2026-12-17
---

## Description

Cmd+F opens only find; Cmd+R adds the replace row (docs/search.md). Add a setting so Cmd+F opens find and replace together.

## Steps to reproduce

n/a

## Expected

New key `editor.findShowsReplace` (default `false`). When `true`, Cmd/Ctrl+F opens the bar with the replace row visible; focus stays in the find field.

## Actual

n/a

## Environment

- Brisa version / commit: master 15056a5
- OS and version: Arch Linux, kernel 6.18.68-1-lts
- Deno / Node versions: Deno 2.9.6, Node 26.15.0

## Acceptance criteria

- [ ] Default unchanged.
- [ ] Setting listed in the Settings card and schema.
- [ ] docs/settings.md and docs/search.md updated.

## Notes

Code: app/client/editor/find.ts.

Pull request: #268. Close this when it merges.

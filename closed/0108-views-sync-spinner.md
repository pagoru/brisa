---
id: "0108"
type: feature
status: done
priority: p2
area: settings
summary: Settings > Views shows a gray spinner while a view syncs, then a plain blue cloud
assignee: "agent"
resolution: "PR #351"
created: 2026-12-22
---

## Description

In Settings > Views, a synced view shows a rotating cloud with a small arc inside while it syncs. A turning cloud makes no sense as a progress icon. When the sync ends, the cloud has a tick inside, which is not needed.

## Steps to reproduce

n/a

## Expected

A simple gray spinner while the view syncs. When it finishes, only a blue cloud, without the tick.

## Actual

n/a

## Environment

- Brisa version / commit: 273451d
- OS and version: n/a
- Deno / Node versions: n/a

## Acceptance criteria

- [x] The row shows the app's usual spinner, in gray, next to "syncing…".
- [x] A view that is up to date shows a blue cloud with nothing inside.
- [x] The text does not move when the sync ends.
- [x] Docs updated.

## Notes

- Related: 0065 (global and synced views). Code: `app/client/views/marks.tsx`.

---
id: "0084"
type: bug
status: done
priority: p1
area: other
summary: Switching between views is still slow, above all with several projects open
assignee: "claude"
resolution: "PR #333"
created: 2026-12-22
---

## Description

After PR 232 a view switch is still noticeably slow. Two causes, found by sampling the real app:

- The speed fix of PR 232 looks up the first card area in the page. With several projects open that is often another project's, so the shown one gets none of it.
- Editors behind other tabs and parked cards are laid out again on each switch, and dockview forces up to 160 layouts.

## Steps to reproduce

1. Open two projects, with three views and about 15 files each.
2. In the second one, click from view to view.

## Expected

The view shows at once.

## Actual

In the real app on Linux without a GPU: 1.7 s with one project, about 6 s in the second of two.

## Environment

- Brisa version / commit: 4da114c
- OS and version: Linux, WebKitGTK
- Deno / Node versions: n/a

## Acceptance criteria

- [x] A switch takes well under half of that in the same test, with one and with two projects.
- [x] Scroll, focus, sizes and minimized cards come back as before.
- [x] Docs updated (docs/views-speed.md).

## Notes

Earlier work: PR 232.

After trying PR 333 the user did not notice a clear improvement on their computer. If it is still slow, ask for a `debug.viewTiming` file from there and file a new issue.

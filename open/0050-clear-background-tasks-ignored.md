---
id: "0050"
type: bug
status: in-progress
priority: p2
area: rail
summary: Clear in the Background Tasks list does nothing for minutes, and new tasks also show late
assignee: "claude"
resolution: ""
created: 2026-12-19
---

## Description

Clear in the rail's Background Tasks list marks finished tasks dismissed, but the list only redraws in the next flush. `schedule()` in `app/client/background.ts` returns early when a timer is pending, and after a flush with finished tasks that timer is set for their 5 minute expiry. So Clear (and any later change) waits for it.

## Steps to reproduce

1. Run something that finishes (an update, a language install) so the list has a finished task.
2. Open Background Tasks and press Clear.

## Expected

Finished and failed tasks vanish at once.

## Actual

They stay until a far-off timer fires.

## Environment

- Brisa version / commit: master 8d37df4
- OS and version: any
- Deno / Node versions: n/a

## Acceptance criteria

- [ ] Clear empties the finished list within a redraw gap.
- [ ] Regression test in `background.test.ts`.

## Notes

Cause: pending long timer blocks earlier redraws. Fix: reschedule earlier when a sooner redraw is needed.

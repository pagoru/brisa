---
id: "0113"
type: feature
status: done
priority: p1
area: terminal
summary: Tasks keep running when their tab closes, with stop and rerun buttons, and their console opens again from anywhere
assignee: "claude"
resolution: "PR #356"
created: 2026-12-22
---

## Description

A task lives in its terminal tab. There is no way to stop or rerun it from the Tasks panel or its own tab, no list of what runs, and a terminal whose process ended stays there and takes no typing.

Wanted: a task and its tab are separate things. Closing the tab only hides the console. Stop is its own, safe action.

## Steps to reproduce

n/a

## Expected

- Tasks panel: a red square in place of the triangle, and a spinner, while a task runs. The square stops it; a click on the row opens its console.
- Task tab: a bar with rerun (stops it and starts it again in the same console) and stop.
- Closing the tab leaves the task running. Opening the console again shows all its output.
- Stop presses Ctrl+C and waits. A second press ends it at once.
- When the task ends the console says how, and is read-only.
- Background Tasks: running and ended tasks with the same buttons, a spinner, and a count on the rail button. A click opens the console.

## Actual

Closing the tab is the only way to end a task besides Ctrl+C and the header's button.

## Environment

- Brisa version / commit: e922d21
- OS and version: Linux (Fedora), any
- Deno / Node versions: any

## Acceptance criteria

- [x] All of the above, for package.json, deno.json, composer and Cargo tasks and Docker commands.
- [x] Nothing is left running after the project or Brisa closes.
- [x] Plain terminals and workflow runs work as before.
- [x] Docs updated.

## Notes

The user approved an interactive mock on 2026-12-22.
PR #356. Run for real on Linux with npm scripts only: Docker, Composer and Cargo tasks, macOS and Windows are untested.

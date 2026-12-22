---
id: "0083"
type: feature
status: done
priority: p1
area: editor
summary: Files open and save without waiting; edits stay in memory and reach the disk less often, with a recovery copy
assignee: "claude"
resolution: "PR #331, PR #332"
created: 2026-12-22
---

## Description

Opening or saving a file sometimes takes a moment. The user wants files kept in memory so not every pause in typing writes to the project, and to lose at most a few seconds or minutes of work if Brisa closes or the computer crashes, with a setting for it.

Measured in the real app (Linux, debug build, this repo, 12 editors open): the write takes 3 ms. About 0.5 s later the file watcher makes every open editor ask git for the whole status and a diff (26 calls, several git processes each). They run on the async threads, so reading any other file waits up to 420 ms behind them, against 2 ms when idle.

## Steps to reproduce

1. Open 12 files of a git project.
2. Save one, and open another half a second later.

## Expected

The new file shows as fast as when nothing was saved.

## Actual

It waits for the git work of all the open editors.

## Environment

- Brisa version / commit: master 4da114c
- OS and version: Linux, WebKitGTK; not measured on macOS
- Deno / Node versions: n/a

## Acceptance criteria

- [x] One save asks git once, whatever the number of open editors, and git never holds up reading a file.
- [x] A file opened before shows from memory, checked against the disk after.
- [x] Auto save delay can go up to 5 minutes; meanwhile a recovery copy outside the project follows every few seconds (setting).
- [x] Cmd+S, leaving the editor, tasks, git actions, moves and quitting write at once.
- [x] After a crash, Brisa offers the edits that never reached the disk, and never overwrites a file that changed since without showing it.
- [x] Docs updated.

## Notes

The user asked for a mock first. Related: 0066, 0070, 0077.

Tried in the real app on Linux (crash, restore, quit, reopen). Not tested on macOS or Windows.

---
id: "0077"
type: bug
status: in-progress
priority: p1
area: terminal
summary: A running task with a lot of output, and the work that waits for a typing pause, hold up the window while typing
assignee: "claude"
resolution: ""
created: 2026-12-22
---

## Description

Tasks run in their own processes, but what they print is handled by the window's only thread. Every read from a terminal is one message to the window, with no limit, so a chatty `deno task` competes with each key press in the editor. The jobs held back while typing (file tree, git status, saves) also all run in one go at the first pause, and a few commands still read the disk on the main thread.

## Steps to reproduce

1. Run a task that prints without stopping, such as `yes "building module"`.
2. Type in an editor.

## Expected

Keys show as fast as when nothing runs.

## Actual

Keys wait for the output to be handled and drawn.

## Environment

- Brisa version / commit: master f82cde5
- OS and version: all
- Deno / Node versions: n/a

## Acceptance criteria

- [ ] The window gets one piece of output at a time and asks for the next, less often while someone types elsewhere.
- [ ] No output is lost, and a terminal's own echo is not delayed.
- [ ] Held-back jobs run one by one and stop when typing starts again.
- [ ] No command that reads the disk or starts a process runs on the main thread.
- [ ] Docs updated.

## Notes

Related: 0066, 0069, 0070, 0072.

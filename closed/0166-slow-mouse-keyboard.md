---
id: "0166"
type: bug
status: done
priority: p1
area: other
summary: With a program running, every mouse move and key in the whole window shows late
assignee: "claude"
resolution: "PR #398"
created: 2026-12-25
---

## Description

Hovering rows, opening folders, Settings or the rail, and typing in the editor all feel slow. On Linux (WebKitGTK) whatever moves on its own makes the web view put the whole window together again, and the mouse and the keyboard wait for it. Since 0164 spinners do that at the screen's full rate, for as long as a program runs in a terminal, and the glow doubles the cost of each redraw.

## Steps to reproduce

1. Open a project and run a program in the terminal, such as `sleep 1000`.
2. Move the pointer over the Project card, then type in the editor.

## Expected

The window answers as fast as with nothing running.

## Actual

In the real app without a GPU: 223 ms from a move until it is drawn, 338 ms from a key.

## Environment

- Brisa version / commit: 8e6412b
- OS and version: Linux, WebKitGTK
- Deno / Node versions: n/a

## Acceptance criteria

- [x] While the mouse or the keyboard is in use, spinners turn in steps and the glow holds still.
- [x] Both go on as before after a pause, without a jump.
- [x] Docs updated.

## Notes

Ruled out: plugins (0154), which cost the same before and after, and the failing fetch (0165). Related: 0148, 0164.

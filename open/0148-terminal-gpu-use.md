---
id: "0148"
type: bug
status: in-progress
priority: p1
area: terminal
summary: High GPU use for as long as a program such as Claude Code is open in the Terminal
assignee: "Claude"
resolution: ""
created: 2026-12-23
---

## Description

With Claude Code open and idle in the Terminal, the desktop shows the GPU at 95%. The spinner on the terminal's tab and the moving glow make the web view compose the whole window again at the screen's full rate.

## Steps to reproduce

1. Open a Terminal card on Linux.
2. Run `claude` and leave it at its prompt.
3. Look at the GPU use.

## Expected

Close to nothing, as nothing on screen changes except a spinner.

## Actual

The whole window is composed 60 times a second or more, also with another app in front.

## Environment

- Brisa version / commit: 5f982ec
- OS and version: Linux (Fedora, KDE)
- Deno / Node versions: n/a

## Acceptance criteria

- [ ] A running program in a terminal causes at most about 12 redraws a second, plus the usage numbers.
- [ ] The glow and the spinners change at the same moments.
- [ ] A test refuses endless smooth animations.
- [ ] Docs updated.

## Notes

Related: 0067 (glow in full screen), 0143 (system usage bars).

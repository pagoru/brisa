---
id: "0155"
type: bug
status: done
priority: p1
area: other
summary: System Usage misses integrated GPUs, or names and measures them wrong
assignee: "claude"
resolution: "PR #389"
created: 2026-12-24
---

## Description

System Usage reads one GPU. On Linux that is the one the desktop starts on, so of an integrated GPU and a graphics card, one never shows. On macOS and Windows the two take turns, whichever is busier. An integrated GPU is also called by its chip's code name (`AMD Phoenix1`), and its memory is told as if it had its own.

## Steps to reproduce

1. On a computer with an integrated GPU and a graphics card, open System Usage.
2. Use the GPU that does not draw the desktop.

## Expected

Each GPU shows, with its name, how busy it is and its memory. Looking does not keep a sleeping one awake.

## Actual

One GPU shows. An AMD integrated one has a code name and shows only the small part of the memory set aside for it.

## Environment

- Brisa version / commit: 92c757f
- OS and version: Linux, and in part macOS and Windows
- Deno / Node versions: n/a

## Acceptance criteria

- [ ] Every GPU has its own chart in the card and its own line in the rail's panel. The header shows the busiest.
- [ ] Integrated GPUs are marked so, with the name they are sold by and the memory they share.
- [ ] A graphics card that sleeps stays asleep.
- [ ] Docs updated.

## Notes

After 0143. A more detailed look at Brisa's own part is a separate mock.

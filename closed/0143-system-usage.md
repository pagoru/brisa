---
id: "0143"
type: feature
status: done
priority: p2
area: other
summary: Show CPU, GPU, memory and disk usage, always in the header and in a card
assignee: "claude"
resolution: "PR #377"
created: 2026-12-23
---

## Description

Show how much of the computer is in use, and how much of that is Brisa and what it runs. Wanted by the user, who approved the mock: https://claude.ai/artifact/HoUcguBjNQaREhv23m4tXH

## Steps to reproduce

n/a

## Expected

- The header always shows CPU, GPU, RAM and disk, with a setting to turn it off (also by right-click).
- The rail has a button drawn as four live bars. Pointing at it shows the numbers and the busiest programs.
- Clicking either opens the System Usage card: charts of 1 min, 10 min and 1 hour with Brisa's share in blue, and a table of programs with a stop button on tasks.
- Memory and disk turn red at 90%, which can be changed.
- Settings > System usage turns all of it off, or single parts, and sets how often it measures.

## Actual

n/a

## Environment

- Brisa version / commit: f4d0883
- OS and version: all
- Deno / Node versions: n/a

## Acceptance criteria

- [x] Real numbers on Linux, macOS and Windows. A GPU that tells nothing says so. (Not tried on a real GPU.)
- [x] Off measures nothing.
- [x] Measuring takes well under 1% of the computer.
- [x] Docs updated.

## Notes

n/a

---
id: "0134"
type: bug
status: done
priority: p2
area: preview
summary: The preview's Chrome keeps running after a crash, also when the next Brisa quits
assignee: "Claude"
resolution: "PR #369"
created: 2026-12-23
---

## Description

The next Brisa uses the browser that was left, but leaves it for the Brisa that is gone to close.

## Steps to reproduce

1. Open a preview.
2. Run `kill -9 <pid of Brisa>`, open Brisa and a preview again.
3. Quit Brisa and look at the running Chrome processes.

## Expected

Chrome closes with the last Brisa.

## Actual

It runs until the computer restarts.

## Environment

- Brisa version / commit: f959224
- OS and version: Linux
- Deno / Node versions: n/a

## Acceptance criteria

- [x] A browser left by a crash is closed by the next Brisa that quits after using it.
- [x] A browser of another running Brisa is left alone.
- [x] Docs updated.

## Notes

n/a

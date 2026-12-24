---
id: "0164"
type: feature
status: in-progress
priority: p2
area: other
summary: Loading spinners turn smoothly, with a tail that fades out
assignee: "Claude"
resolution: ""
created: 2026-12-24
---

## Description

Since 0148 spinners turn in 12 steps a second to spare the GPU, and look choppy. From a mock with the cost of each option, the user picked "Always smooth".

## Steps to reproduce

n/a

## Expected

Every spinner turns without steps. Settings > Terminal > Smooth spinner can be turned off to go back to steps.

## Actual

n/a

## Environment

- Brisa version / commit: 247d373
- OS and version: Linux
- Deno / Node versions: n/a

## Acceptance criteria

- [ ] Spinners on tabs, in the header, lists, HTTP requests and package search, and the ring on the rail, turn smoothly.
- [ ] Turned off, the setting costs 12 redraws a second, as before.
- [ ] Docs updated.

## Notes

Related: 0148. A smooth spinner redraws the window at the screen's full rate while it shows (docs/redraws.md).

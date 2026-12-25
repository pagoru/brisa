---
id: "0173"
type: bug
status: in-progress
priority: p2
area: other
summary: Plugin requests, storage and logs have no limits
assignee: "Claude"
resolution: ""
created: 2026-12-25
---

## Description

A request of a plugin has no end or largest size, and stopping it goes on in the background. With two windows, what a plugin keeps can be lost, as each writes its own. The Rust half can fill the memory with one line of its log. A project counts as trusted for a moment while its answer is read.

## Steps to reproduce

1. Open two windows, and change what a plugin keeps in both.

## Expected

Both changes are kept.

## Actual

The last window to write wins.

## Environment

- Brisa version / commit: acaea8f
- OS and version: any
- Deno / Node versions: n/a

## Acceptance criteria

- [ ] Requests have a time limit and a largest size, and stopping one ends it.
- [ ] Two windows keep the changes of both.
- [ ] Lines of the log are cut, and too many are left out.
- [ ] Nothing runs before it is known whether a project is trusted.
- [ ] Docs updated.

## Notes



---
id: "0163"
type: feature
status: done
priority: p1
area: other
summary: Browse, install, update and publish plugins from the official repository
assignee: "claude"
resolution: "PR #394"
created: 2026-12-24
---

## Description

Stage E of `docs/plugins/plan.md` (issue 0154): plugins are shared through `plugins/` of this repository.

## Steps to reproduce

n/a

## Expected

Settings > Plugins > Browse installs what the release `plugins` has, or what is at a Git address, and Publish opens the pull request.

## Actual

n/a

## Environment

- Brisa version / commit: c17600d
- OS and version: all
- Deno / Node versions: n/a

## Acceptance criteria

- [x] Install and update with a checksum, and an agreement first.
- [x] A harmful plugin stops.
- [x] Publish, tried against a test repository.
- [ ] The workflow fills the release after the merge.
- [x] Docs updated.

## Notes

Related: 0154, 0161, 0162.

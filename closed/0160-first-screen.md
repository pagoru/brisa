---
id: "0160"
type: feature
status: done
priority: p1
area: settings
summary: A first screen with sets of plugins, offers over files, and plugins in brisa.json
assignee: "claude"
resolution: "PR #394"
created: 2026-12-24
---

## Description

Third step of `docs/plugins/plan.md` (issue 0154). Turning things off one by one is slow, and nobody finds what they left out when they need it.

## Steps to reproduce

n/a

## Expected

A first screen asks what to have, from a set or one by one. A line over a file offers the plugin that would do more with it, and `brisa.json` can name what a project works with.

## Actual

n/a

## Environment

- Brisa version / commit: a8f505a
- OS and version: all
- Deno / Node versions: n/a

## Acceptance criteria

- [x] New: Web is picked. With Brisa from before: what is on now is picked, and going on changes nothing.
- [x] It comes once, and again from Settings > Plugins > Choose….
- [x] Offers over files, once for each plugin, with a setting for all.
- [x] `"plugins"` in `brisa.json` asks once.
- [x] Docs updated.

## Notes

Related: 0157, 0158, 0159.

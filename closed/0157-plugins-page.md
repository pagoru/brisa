---
id: "0157"
type: feature
status: done
priority: p1
area: settings
summary: Settings > Plugins turns every part of Brisa on or off
assignee: "claude"
resolution: "PR #394"
created: 2026-12-24
---

## Description

First step of `docs/plugins/plan.md` (issue 0154). Only some panels can be turned off today, each on a page of its own. Everything should be on one page, the essentials (Project, Editor, Terminal, Git) too, so that anyone can have a lighter Brisa.

## Steps to reproduce

n/a

## Expected

Settings > Plugins lists everything with a switch. What is off leaves no card, icon, header part, menu entry, Search action, Settings page or background work.

## Actual

n/a

## Environment

- Brisa version / commit: 247d373
- OS and version: all
- Deno / Node versions: n/a

## Acceptance criteria

- [x] One list of plugins, with what each adds and needs, and tests.
- [x] Settings > Plugins, with a switch and details for each.
- [x] Turning off Git takes Changes, Log and Issues with it, after asking.
- [x] With all of it off the window has no Editor card, and a way back.
- [x] Keys of what is off ask to turn it on.
- [x] Docs updated.

## Notes

Next steps of the same stage: the rail's side, and the first screen.

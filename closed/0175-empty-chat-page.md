---
id: "0175"
type: bug
status: done
priority: p3
area: settings
summary: Settings > Chat is an empty page
assignee: "Claude"
resolution: "PR #407"
created: 2026-12-25
---

## Description

The only setting of Chat is its switch, which Settings > Plugins shows, so its own page has nothing on it.

## Steps to reproduce

1. Open Settings > Chat.

## Expected

A page with nothing on it is not in the list.

## Actual

The page has only its title.

## Environment

- Brisa version / commit: 1bf86ff
- OS and version: any
- Deno / Node versions: n/a

## Acceptance criteria

- [x] Chat is not in the list of Settings, and its switch stays in Plugins.
- [x] The page shows when an installed plugin adds something to it.
- [x] Docs updated (docs/plugins/turning-off.md).

## Notes

Follows from 0174.
